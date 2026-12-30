// ─── FAQ Matcher & D1+KV Vector Store (0 CU Neon di hot path) ────────────────
// Layer 0A: Exact/normalized match terhadap title/sampleQuestions (Rp 0, 0 kredit).
// Layer 0B: Semantic Int8 cosine match via KV (TTL 7 hari) -> fallback D1 BLOB.
//   - Direct Reply (0 kredit): directReplyEnabled && score >= 0.84 && margin >= 0.03
//     && lolos checkDirectReplyGuards().
//   - Semantic RAG (LLM 1x): score >= 0.62 -> kirim top-5 ke LLM.
//   - Fallback mulus bila D1/KV/embedding API belum siap atau timeout.

import { kvDelete, kvGetRaw, kvPutRaw } from "@/lib/cache/kv";
import { getChatD1, queryChatD1, queryChatD1One } from "@/lib/d1Chat";
import { embedGeminiContent } from "@/lib/ocr/geminiVision";
import { checkDirectReplyGuards } from "./entityGuard";
import {
  FAQ_EMBEDDING_DIMS,
  FAQ_EMBEDDING_MODEL,
  blobToInt8Array,
  buildEmbedTextForEntry,
  computeKbContentHash,
  cosineFloatVsInt8,
  int8ToBlobBytes,
  normalizeFaqQuery,
  packInt8Base64,
  parseSampleQuestions,
  quantizeInt8,
  unpackInt8Base64,
} from "./faqVector";
import type { KnowledgeEntryRecord } from "./knowledgeStore";
import { filterKnowledgeForPersona, type AiPersonaRecord } from "./personaRouting";

export const KB_VEC_KV_TTL_S = 7 * 24 * 3600; // 7 hari
export const KB_VEC_MAX_KV_BYTES = 18 * 1024 * 1024; // aman di bawah batas KV 25 MB
export const FAQ_INSTANT_THRESHOLD = Number(process.env.FAQ_INSTANT_THRESHOLD || 0.84);
export const FAQ_MARGIN_MIN = Number(process.env.FAQ_MARGIN_MIN || 0.03);
export const RAG_MIN_THRESHOLD = Number(process.env.RAG_MIN_THRESHOLD || 0.62);
export const FAQ_EMBED_TIMEOUT_MS = 4000;

export const kbVecCacheKey = (tenantId: string) => `tenant:cfg:${tenantId}:ai_kb_vec`;

export interface CachedKbVectorItem {
  id: string;
  title: string;
  category: string;
  content: string;
  keywords: string;
  sampleQuestions: string;
  directReplyEnabled: boolean;
  scaleF32: number;
  vecB64: string;
}

export interface CachedKbVectorPack {
  v: 1;
  embeddingModel: string;
  dims: number;
  updatedAt: string;
  items: CachedKbVectorItem[];
}

export interface FaqRankedEntry {
  entry: KnowledgeEntryRecord;
  score: number;
}

export type FaqMatchOutcome =
  | {
      mode: "direct_exact";
      entry: KnowledgeEntryRecord;
      score: 1;
      topEntries: FaqRankedEntry[];
      embedTokens: 0;
      latencyMs: number;
      model: "exact_match";
      guardReason: null;
    }
  | {
      mode: "direct_semantic";
      entry: KnowledgeEntryRecord;
      score: number;
      topEntries: FaqRankedEntry[];
      embedTokens: number;
      latencyMs: number;
      model: string;
      guardReason: null;
    }
  | {
      mode: "rag_candidates";
      entry: KnowledgeEntryRecord | null;
      score: number;
      topEntries: FaqRankedEntry[];
      embedTokens: number;
      latencyMs: number;
      model: string;
      guardReason: string | null;
    }
  | {
      mode: "none";
      entry: null;
      score: number;
      topEntries: [];
      embedTokens: number;
      latencyMs: number;
      model: string | null;
      guardReason: string | null;
    };

export async function invalidateKbVectorCache(tenantId: string): Promise<void> {
  await kvDelete(kbVecCacheKey(tenantId)).catch(() => {});
}

function itemToKnowledgeRecord(tenantId: string, item: CachedKbVectorItem, updatedAt: string): KnowledgeEntryRecord {
  return {
    id: item.id,
    tenantId,
    title: item.title,
    category: item.category,
    content: item.content,
    keywords: item.keywords,
    isActive: true,
    directReplyEnabled: item.directReplyEnabled,
    sampleQuestions: item.sampleQuestions,
    createdBy: null,
    createdAt: updatedAt,
    updatedAt,
  };
}

/** Muat paket vektor Int8 dari KV (TTL 7 hari) -> fallback D1 (0 query Neon). */
export async function loadKbVectorPack(tenantId: string): Promise<CachedKbVectorPack | null> {
  const key = kbVecCacheKey(tenantId);
  const raw = await kvGetRaw(key).catch(() => null);
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as CachedKbVectorPack;
      if (parsed && parsed.v === 1 && Array.isArray(parsed.items)) {
        return parsed;
      }
    } catch {
      // Abaikan cache korup & muat ulang dari D1
    }
  }

  const d1 = await getChatD1();
  if (!d1) return null;

  try {
    const rows = await queryChatD1<{
      entryId: string;
      title: string;
      category: string;
      content: string;
      keywords: string;
      sampleQuestions: string;
      directReplyEnabled: number;
      embeddingModel: string;
      dims: number;
      embeddingI8: unknown;
      scaleF32: number;
      updatedAt: string;
    }>(
      'SELECT "entryId", title, category, content, keywords, "sampleQuestions", "directReplyEnabled", ' +
        '"embeddingModel", dims, "embeddingI8", "scaleF32", "updatedAt" ' +
        'FROM "KnowledgeVector" WHERE "tenantId" = ?1 AND "isActive" = 1 ' +
        'ORDER BY "updatedAt" DESC LIMIT 500',
      [tenantId],
      d1,
    );
    if (rows.length === 0) return null;

    const pack: CachedKbVectorPack = {
      v: 1,
      embeddingModel: rows[0].embeddingModel || FAQ_EMBEDDING_MODEL,
      dims: Number(rows[0].dims || FAQ_EMBEDDING_DIMS),
      updatedAt: new Date().toISOString(),
      items: rows.map((r) => ({
        id: r.entryId,
        title: r.title,
        category: r.category || "Umum",
        content: r.content,
        keywords: r.keywords || "",
        sampleQuestions: r.sampleQuestions || "",
        directReplyEnabled: Boolean(r.directReplyEnabled),
        scaleF32: Number(r.scaleF32 || 1),
        vecB64: packInt8Base64(blobToInt8Array(r.embeddingI8)),
      })),
    };

    const encoded = JSON.stringify(pack);
    if (encoded.length <= KB_VEC_MAX_KV_BYTES) {
      await kvPutRaw(key, encoded, KB_VEC_KV_TTL_S).catch(() => {});
    }
    return pack;
  } catch {
    // Tabel belum dimigrasi atau D1 gangguan sementara — caller degrade mulus.
    return null;
  }
}

/** Layer 0A: Exact match terhadap title / sampleQuestions pada FAQ directReplyEnabled. */
export function matchExactFaq(
  query: string,
  entries: KnowledgeEntryRecord[],
): KnowledgeEntryRecord | null {
  const normQ = normalizeFaqQuery(query);
  if (!normQ || normQ.length < 3) return null;
  if ((query.match(/\?/g) ?? []).length >= 2) return null;

  for (const entry of entries) {
    if (!entry.isActive || !entry.directReplyEnabled) continue;
    if (normalizeFaqQuery(entry.title) === normQ) return entry;
    const samples = parseSampleQuestions(entry.sampleQuestions);
    for (const s of samples) {
      if (normalizeFaqQuery(s) === normQ) return entry;
    }
  }
  return null;
}

/**
 * Pipeline Layer 0A (exact, Rp 0) + Layer 0B (semantic Int8 cosine via D1/KV).
 * Tidak pernah melempar error ke hot path auto-reply; gagal -> mode "none".
 */
export async function matchFaqInstantOrRag(input: {
  tenantId: string;
  query: string;
  persona?: AiPersonaRecord | null;
  allowDirectReply?: boolean;
  skipEmbeddingApi?: boolean;
  fetchImpl?: typeof fetch;
}): Promise<FaqMatchOutcome> {
  const startedAt = Date.now();
  const pack = await loadKbVectorPack(input.tenantId);
  if (!pack || pack.items.length === 0) {
    return {
      mode: "none",
      entry: null,
      score: 0,
      topEntries: [],
      embedTokens: 0,
      latencyMs: Date.now() - startedAt,
      model: null,
      guardReason: "no_vectors",
    };
  }

  let candidateEntries = pack.items.map((it) =>
    itemToKnowledgeRecord(input.tenantId, it, pack.updatedAt),
  );
  if (input.persona) {
    candidateEntries = filterKnowledgeForPersona(candidateEntries, input.persona);
  }
  if (candidateEntries.length === 0) {
    return {
      mode: "none",
      entry: null,
      score: 0,
      topEntries: [],
      embedTokens: 0,
      latencyMs: Date.now() - startedAt,
      model: null,
      guardReason: "empty_persona_kb",
    };
  }

  const allowDirect = input.allowDirectReply !== false;

  // Layer 0A: Exact match (Rp 0, 0 embedding, 0 kredit)
  if (allowDirect) {
    const exact = matchExactFaq(input.query, candidateEntries);
    if (exact) {
      return {
        mode: "direct_exact",
        entry: exact,
        score: 1,
        topEntries: [{ entry: exact, score: 1 }],
        embedTokens: 0,
        latencyMs: Date.now() - startedAt,
        model: "exact_match",
        guardReason: null,
      };
    }
  }

  if (input.skipEmbeddingApi) {
    return {
      mode: "none",
      entry: null,
      score: 0,
      topEntries: [],
      embedTokens: 0,
      latencyMs: Date.now() - startedAt,
      model: null,
      guardReason: "embedding_skipped",
    };
  }

  // Layer 0B: Semantic cosine scan (Int8)
  const allowedIds = new Set(candidateEntries.map((e) => e.id));
  const entryMap = new Map(candidateEntries.map((e) => [e.id, e]));
  const embedRes = await embedGeminiContent({
    model: pack.embeddingModel || FAQ_EMBEDDING_MODEL,
    text: input.query.slice(0, 1000),
    outputDimensionality: pack.dims || FAQ_EMBEDDING_DIMS,
    timeoutMs: FAQ_EMBED_TIMEOUT_MS,
    fetchImpl: input.fetchImpl,
  }).catch(() => null);

  if (!embedRes || !embedRes.ok || !embedRes.embedding || embedRes.embedding.length === 0) {
    return {
      mode: "none",
      entry: null,
      score: 0,
      topEntries: [],
      embedTokens: 0,
      latencyMs: Date.now() - startedAt,
      model: pack.embeddingModel || null,
      guardReason: "embed_unavailable",
    };
  }

  const qVec = embedRes.embedding;
  const ranked: FaqRankedEntry[] = [];
  for (const item of pack.items) {
    if (!allowedIds.has(item.id)) continue;
    const entry = entryMap.get(item.id);
    if (!entry) continue;
    const int8 = unpackInt8Base64(item.vecB64);
    if (int8.length !== qVec.length) continue;
    const score = cosineFloatVsInt8(qVec, int8);
    ranked.push({ entry, score });
  }
  ranked.sort((a, b) => b.score - a.score);
  const top5 = ranked.slice(0, 5);
  const top1 = top5[0];
  const top2 = top5[1];

  if (!top1) {
    return {
      mode: "none",
      entry: null,
      score: 0,
      topEntries: [],
      embedTokens: embedRes.usage.promptTokens || 0,
      latencyMs: Date.now() - startedAt,
      model: embedRes.model,
      guardReason: "no_matching_dims",
    };
  }

  if (top1.score < RAG_MIN_THRESHOLD) {
    return {
      mode: "none",
      entry: null,
      score: top1.score,
      topEntries: [],
      embedTokens: embedRes.usage.promptTokens || 0,
      latencyMs: Date.now() - startedAt,
      model: embedRes.model,
      guardReason: "below_rag_threshold",
    };
  }

  // Evaluasi kelayakan Direct Reply (0 kredit)
  let guardReason: string | null = null;
  if (allowDirect && top1.entry.directReplyEnabled) {
    if (top1.score < FAQ_INSTANT_THRESHOLD) {
      guardReason = "below_instant_threshold";
    } else if (top2 && top1.score - top2.score < FAQ_MARGIN_MIN) {
      guardReason = "ambiguous_margin";
    } else {
      const guard = checkDirectReplyGuards(
        input.query,
        {
          id: top1.entry.id,
          title: top1.entry.title,
          category: top1.entry.category,
          keywords: top1.entry.keywords,
          sampleQuestions: top1.entry.sampleQuestions,
          content: top1.entry.content,
          score: top1.score,
        },
        top2
          ? {
              id: top2.entry.id,
              title: top2.entry.title,
              category: top2.entry.category,
              keywords: top2.entry.keywords,
              sampleQuestions: top2.entry.sampleQuestions,
              content: top2.entry.content,
              score: top2.score,
            }
          : null,
      );
      if (guard.allowed) {
        return {
          mode: "direct_semantic",
          entry: top1.entry,
          score: top1.score,
          topEntries: top5,
          embedTokens: embedRes.usage.promptTokens || 0,
          latencyMs: Date.now() - startedAt,
          model: embedRes.model,
          guardReason: null,
        };
      }
      guardReason = guard.reason;
    }
  } else if (!top1.entry.directReplyEnabled) {
    guardReason = "direct_reply_disabled";
  }

  return {
    mode: "rag_candidates",
    entry: top1.entry,
    score: top1.score,
    topEntries: top5,
    embedTokens: embedRes.usage.promptTokens || 0,
    latencyMs: Date.now() - startedAt,
    model: embedRes.model,
    guardReason,
  };
}

/**
 * Upsert vektor Int8 satu KnowledgeEntry ke Cloudflare D1.
 * Skip pemanggilan API embedding bila `contentHash` sama persis (hemat kuota & biaya).
 */
export async function upsertKnowledgeVector(
  entry: KnowledgeEntryRecord,
  options?: { force?: boolean; model?: string; fetchImpl?: typeof fetch },
): Promise<{ ok: boolean; skipped?: boolean; error?: string; statusCode?: number }> {
  const d1 = await getChatD1();
  if (!d1) return { ok: false, error: "D1 tidak tersedia" };

  const model = options?.model || FAQ_EMBEDDING_MODEL;
  const embedText = buildEmbedTextForEntry(entry);
  const contentHash = await computeKbContentHash(embedText, model);
  const now = new Date().toISOString();

  if (!options?.force) {
    const existing = await queryChatD1One<{ contentHash: string }>(
      'SELECT "contentHash" FROM "KnowledgeVector" WHERE "entryId" = ?1 AND "tenantId" = ?2 LIMIT 1',
      [entry.id, entry.tenantId],
      d1,
    ).catch(() => null);

    if (existing && existing.contentHash === contentHash) {
      // Tetap sinkronkan metadata non-embedding (directReplyEnabled / isActive)
      await queryChatD1(
        'UPDATE "KnowledgeVector" SET title = ?1, category = ?2, content = ?3, keywords = ?4, ' +
          '"sampleQuestions" = ?5, "directReplyEnabled" = ?6, "isActive" = ?7, "updatedAt" = ?8 ' +
          'WHERE "entryId" = ?9 AND "tenantId" = ?10',
        [
          entry.title,
          entry.category,
          entry.content,
          entry.keywords,
          entry.sampleQuestions ?? "",
          entry.directReplyEnabled ? 1 : 0,
          entry.isActive ? 1 : 0,
          now,
          entry.id,
          entry.tenantId,
        ],
        d1,
      );
      await invalidateKbVectorCache(entry.tenantId);
      return { ok: true, skipped: true };
    }
  }

  const embedRes = await embedGeminiContent({
    model,
    text: embedText,
    outputDimensionality: FAQ_EMBEDDING_DIMS,
    timeoutMs: 8000,
    fetchImpl: options?.fetchImpl,
  });

  if (!embedRes.ok || !embedRes.embedding || embedRes.embedding.length === 0) {
    return {
      ok: false,
      error: embedRes.error || "Gagal membuat embedding FAQ",
      statusCode: embedRes.statusCode,
    };
  }

  const { int8, scale } = quantizeInt8(embedRes.embedding);
  const blob = int8ToBlobBytes(int8);

  await queryChatD1(
    'INSERT INTO "KnowledgeVector" (' +
      '"entryId", "tenantId", title, category, content, keywords, "sampleQuestions", ' +
      '"directReplyEnabled", "isActive", "embeddingModel", dims, "embeddingI8", "scaleF32", "contentHash", "updatedAt"' +
      ") VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15) " +
      'ON CONFLICT ("entryId") DO UPDATE SET ' +
      'title = excluded.title, category = excluded.category, content = excluded.content, ' +
      'keywords = excluded.keywords, "sampleQuestions" = excluded."sampleQuestions", ' +
      '"directReplyEnabled" = excluded."directReplyEnabled", "isActive" = excluded."isActive", ' +
      '"embeddingModel" = excluded."embeddingModel", dims = excluded.dims, ' +
      '"embeddingI8" = excluded."embeddingI8", "scaleF32" = excluded."scaleF32", ' +
      '"contentHash" = excluded."contentHash", "updatedAt" = excluded."updatedAt"',
    [
      entry.id,
      entry.tenantId,
      entry.title,
      entry.category,
      entry.content,
      entry.keywords,
      entry.sampleQuestions ?? "",
      entry.directReplyEnabled ? 1 : 0,
      entry.isActive ? 1 : 0,
      embedRes.model,
      embedRes.embedding.length,
      blob,
      scale,
      contentHash,
      now,
    ],
    d1,
  );
  await invalidateKbVectorCache(entry.tenantId);
  return { ok: true, skipped: false };
}

export async function deleteKnowledgeVector(tenantId: string, entryId: string): Promise<void> {
  const d1 = await getChatD1();
  if (!d1) return;
  await queryChatD1(
    'DELETE FROM "KnowledgeVector" WHERE "entryId" = ?1 AND "tenantId" = ?2',
    [entryId, tenantId],
    d1,
  ).catch(() => {});
  await invalidateKbVectorCache(tenantId);
}
