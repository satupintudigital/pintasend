import { kvDelete, kvGetRaw, kvPutRaw } from "@/lib/cache/kv";
import { queryD1 } from "@/lib/d1";
import { getChatD1, queryChatD1, queryChatD1One } from "@/lib/d1Chat";
import { query, queryOne } from "@/lib/db";
import { uuidv7 } from "@/lib/uuidv7";

const AI_CACHE_TTL_S = 3600;
const aiBotCacheKey = (tenantId: string) => `tenant:cfg:${tenantId}:ai_bot`;
const aiKbActiveCacheKey = (tenantId: string) => `tenant:cfg:${tenantId}:ai_kb_active`;
import {
  listLlmModelMappings,
  resolveEffectiveAiPricing,
  resolveMaskedModel,
  sanitizeAiErrorForTenant,
} from "./modelAliases";

import {
  normalizeFallbackMediaType,
  parseFallbackButtons,
  sanitizeFallbackButtons,
  type FallbackButtonItem,
  type FallbackMediaType,
  type FallbackWhatsappMode,
} from "./buttonFallback";

export interface AiBotConfigRecord {
  tenantId: string;
  isActive: boolean;
  personaName: string;
  systemPrompt: string;
  escalationMessage: string;
  escalationKeywords: string[];
  channels: string[];
  fallbackMenuEnabled: boolean;
  fallbackMenuGreeting: string;
  fallbackMenuMediaUrl: string | null;
  fallbackMenuMediaType: FallbackMediaType | null;
  fallbackButtons: FallbackButtonItem[];
  fallbackWhatsappMode: FallbackWhatsappMode;
}

export interface KnowledgeEntryRecord {
  id: string;
  tenantId: string;
  title: string;
  category: string;
  content: string;
  keywords: string;
  isActive: boolean;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

const DEFAULT_CONFIG: Omit<AiBotConfigRecord, "tenantId"> = {
  isActive: false,
  personaName: "Asisten AI",
  systemPrompt:
    "Anda adalah asisten layanan pelanggan yang ramah, akurat, dan menjawab hanya berdasarkan Knowledge Base yang diberikan.",
  escalationMessage:
    "Mohon tunggu sebentar, saya hubungkan percakapan ini ke tim kami agar dapat dibantu lebih lanjut.",
  escalationKeywords: ["cs", "admin", "operator", "manusia", "komplain"],
  channels: ["whatsapp_baileys", "livechat"],
  fallbackMenuEnabled: false,
  fallbackMenuGreeting: "Halo! Saat ini asisten AI sedang nonaktif. Silakan pilih menu di bawah ini:",
  fallbackMenuMediaUrl: null,
  fallbackMenuMediaType: null,
  fallbackButtons: [],
  fallbackWhatsappMode: "text_menu",
};

function parseJsonStringArray(raw: string | null | undefined, fallback: string[]): string[] {
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.filter((x): x is string => typeof x === "string" && x.trim().length > 0);
    }
  } catch {}
  return fallback;
}

export async function getAiBotConfig(tenantId: string): Promise<AiBotConfigRecord> {
  const cached = await kvGetRaw(aiBotCacheKey(tenantId));
  if (cached) {
    try {
      const parsed = JSON.parse(cached) as Partial<AiBotConfigRecord>;
      return {
        ...DEFAULT_CONFIG,
        ...parsed,
        tenantId: parsed.tenantId ?? tenantId,
        fallbackButtons: Array.isArray(parsed.fallbackButtons) ? parsed.fallbackButtons : [],
        fallbackWhatsappMode: parsed.fallbackWhatsappMode === "poll" ? "poll" : "text_menu",
      };
    } catch {}
  }

  const row = await queryOne<{
    tenantId: string;
    isActive: boolean;
    personaName: string;
    systemPrompt: string;
    escalationMessage: string;
    escalationKeywordsJson: string;
    channelsJson: string;
    fallbackMenuEnabled: boolean;
    fallbackMenuGreeting: string;
    fallbackMenuMediaUrl: string | null;
    fallbackMenuMediaType: string | null;
    fallbackButtonsJson: string;
    fallbackWhatsappMode: string;
  }>(
    'SELECT "tenantId", "isActive", "personaName", "systemPrompt", "escalationMessage", "escalationKeywordsJson", "channelsJson", ' +
      '"fallbackMenuEnabled", "fallbackMenuGreeting", "fallbackMenuMediaUrl", "fallbackMenuMediaType", "fallbackButtonsJson", "fallbackWhatsappMode" ' +
      'FROM "AiBotConfig" WHERE "tenantId" = $1 LIMIT 1',
    [tenantId],
  );
  const result: AiBotConfigRecord = !row
    ? { tenantId, ...DEFAULT_CONFIG }
    : {
        tenantId: row.tenantId,
        isActive: Boolean(row.isActive),
        personaName: row.personaName || DEFAULT_CONFIG.personaName,
        systemPrompt: row.systemPrompt || DEFAULT_CONFIG.systemPrompt,
        escalationMessage: row.escalationMessage || DEFAULT_CONFIG.escalationMessage,
        escalationKeywords: parseJsonStringArray(row.escalationKeywordsJson, DEFAULT_CONFIG.escalationKeywords),
        channels: parseJsonStringArray(row.channelsJson, DEFAULT_CONFIG.channels),
        fallbackMenuEnabled: Boolean(row.fallbackMenuEnabled),
        fallbackMenuGreeting: row.fallbackMenuGreeting || DEFAULT_CONFIG.fallbackMenuGreeting,
        fallbackMenuMediaUrl: row.fallbackMenuMediaUrl || null,
        fallbackMenuMediaType: row.fallbackMenuMediaUrl
          ? normalizeFallbackMediaType(row.fallbackMenuMediaType) ?? "image"
          : null,
        fallbackButtons: parseFallbackButtons(row.fallbackButtonsJson),
        fallbackWhatsappMode: row.fallbackWhatsappMode === "poll" ? "poll" : "text_menu",
      };
  await kvPutRaw(aiBotCacheKey(tenantId), JSON.stringify(result), AI_CACHE_TTL_S);
  return result;
}

export async function upsertAiBotConfig(
  tenantId: string,
  input: Partial<Omit<AiBotConfigRecord, "tenantId">>,
): Promise<AiBotConfigRecord> {
  const current = await getAiBotConfig(tenantId);
  const nextMediaUrl =
    input.fallbackMenuMediaUrl !== undefined
      ? input.fallbackMenuMediaUrl?.trim() || null
      : current.fallbackMenuMediaUrl;
  const next: AiBotConfigRecord = {
    tenantId,
    isActive: typeof input.isActive === "boolean" ? input.isActive : current.isActive,
    personaName: input.personaName?.trim() || current.personaName,
    systemPrompt: input.systemPrompt?.trim() || current.systemPrompt,
    escalationMessage: input.escalationMessage?.trim() || current.escalationMessage,
    escalationKeywords: Array.isArray(input.escalationKeywords)
      ? input.escalationKeywords.map((k) => k.trim().toLowerCase()).filter(Boolean)
      : current.escalationKeywords,
    channels: Array.isArray(input.channels)
      ? input.channels.filter((c) => typeof c === "string" && c.trim().length > 0)
      : current.channels,
    fallbackMenuEnabled:
      typeof input.fallbackMenuEnabled === "boolean"
        ? input.fallbackMenuEnabled
        : current.fallbackMenuEnabled,
    fallbackMenuGreeting:
      typeof input.fallbackMenuGreeting === "string"
        ? input.fallbackMenuGreeting.trim() || DEFAULT_CONFIG.fallbackMenuGreeting
        : current.fallbackMenuGreeting,
    fallbackMenuMediaUrl: nextMediaUrl,
    fallbackMenuMediaType: nextMediaUrl
      ? normalizeFallbackMediaType(input.fallbackMenuMediaType) ?? current.fallbackMenuMediaType ?? "image"
      : null,
    fallbackButtons:
      input.fallbackButtons !== undefined
        ? sanitizeFallbackButtons(input.fallbackButtons)
        : current.fallbackButtons,
    fallbackWhatsappMode:
      input.fallbackWhatsappMode === "poll"
        ? "poll"
        : input.fallbackWhatsappMode === "text_menu"
          ? "text_menu"
          : current.fallbackWhatsappMode,
  };

  await query(
    'INSERT INTO "AiBotConfig" (id, "tenantId", "isActive", "personaName", "systemPrompt", "escalationMessage", "escalationKeywordsJson", "channelsJson", ' +
      '"fallbackMenuEnabled", "fallbackMenuGreeting", "fallbackMenuMediaUrl", "fallbackMenuMediaType", "fallbackButtonsJson", "fallbackWhatsappMode") ' +
      "VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14) " +
      'ON CONFLICT ("tenantId") DO UPDATE SET ' +
      '"isActive" = EXCLUDED."isActive", "personaName" = EXCLUDED."personaName", "systemPrompt" = EXCLUDED."systemPrompt", ' +
      '"escalationMessage" = EXCLUDED."escalationMessage", "escalationKeywordsJson" = EXCLUDED."escalationKeywordsJson", ' +
      '"channelsJson" = EXCLUDED."channelsJson", "fallbackMenuEnabled" = EXCLUDED."fallbackMenuEnabled", ' +
      '"fallbackMenuGreeting" = EXCLUDED."fallbackMenuGreeting", "fallbackMenuMediaUrl" = EXCLUDED."fallbackMenuMediaUrl", ' +
      '"fallbackMenuMediaType" = EXCLUDED."fallbackMenuMediaType", "fallbackButtonsJson" = EXCLUDED."fallbackButtonsJson", ' +
      '"fallbackWhatsappMode" = EXCLUDED."fallbackWhatsappMode", "updatedAt" = NOW()',
    [
      uuidv7(),
      tenantId,
      next.isActive,
      next.personaName,
      next.systemPrompt,
      next.escalationMessage,
      JSON.stringify(next.escalationKeywords),
      JSON.stringify(next.channels),
      next.fallbackMenuEnabled,
      next.fallbackMenuGreeting,
      next.fallbackMenuMediaUrl,
      next.fallbackMenuMediaType,
      JSON.stringify(next.fallbackButtons),
      next.fallbackWhatsappMode,
    ],
  );
  await kvPutRaw(aiBotCacheKey(tenantId), JSON.stringify(next), AI_CACHE_TTL_S);
  return next;
}

export async function listKnowledgeEntries(
  tenantId: string,
  onlyActive = false,
): Promise<KnowledgeEntryRecord[]> {
  if (onlyActive) {
    const cached = await kvGetRaw(aiKbActiveCacheKey(tenantId));
    if (cached) {
      try {
        return JSON.parse(cached) as KnowledgeEntryRecord[];
      } catch {}
    }
  }
  const sql =
    'SELECT id, "tenantId", title, category, content, keywords, "isActive", "createdBy", "createdAt", "updatedAt" ' +
    'FROM "KnowledgeEntry" WHERE "tenantId" = $1' +
    (onlyActive ? ' AND "isActive" = true' : "") +
    ' ORDER BY "updatedAt" DESC LIMIT 200';
  const rows = await query<KnowledgeEntryRecord>(sql, [tenantId]);
  if (onlyActive) {
    await kvPutRaw(aiKbActiveCacheKey(tenantId), JSON.stringify(rows), AI_CACHE_TTL_S);
  }
  return rows;
}

export async function createKnowledgeEntry(input: {
  tenantId: string;
  title: string;
  category?: string;
  content: string;
  keywords?: string;
  createdBy?: string | null;
}): Promise<KnowledgeEntryRecord> {
  const row = await queryOne<KnowledgeEntryRecord>(
    'INSERT INTO "KnowledgeEntry" (id, "tenantId", title, category, content, keywords, "createdBy") ' +
      "VALUES ($1, $2, $3, $4, $5, $6, $7) " +
      'RETURNING id, "tenantId", title, category, content, keywords, "isActive", "createdBy", "createdAt", "updatedAt"',
    [
      uuidv7(),
      input.tenantId,
      input.title.trim(),
      input.category?.trim() || "Umum",
      input.content.trim(),
      input.keywords?.trim() || "",
      input.createdBy ?? null,
    ],
  );
  if (!row) throw new Error("Gagal menyimpan KnowledgeEntry");
  await kvDelete(aiKbActiveCacheKey(input.tenantId));
  return row;
}

export async function deleteKnowledgeEntry(tenantId: string, id: string): Promise<void> {
  await query('DELETE FROM "KnowledgeEntry" WHERE id = $1 AND "tenantId" = $2', [id, tenantId]);
  await kvDelete(aiKbActiveCacheKey(tenantId));
}

/**
 * Memilih maksimal `limit` entri Knowledge Base paling relevan terhadap `queryText`
 * menggunakan token overlap pada title, keywords, category, dan content.
 */
export function selectRelevantKnowledge(
  entries: KnowledgeEntryRecord[],
  queryText: string,
  limit = 8,
): KnowledgeEntryRecord[] {
  const active = entries.filter((e) => e.isActive);
  if (active.length <= limit) return active;

  const tokens = Array.from(
    new Set(
      queryText
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, " ")
        .split(/\s+/)
        .filter((t) => t.length >= 2),
    ),
  );

  if (tokens.length === 0) return active.slice(0, limit);

  const scored = active.map((entry, idx) => {
    const title = entry.title.toLowerCase();
    const keywords = entry.keywords.toLowerCase();
    const category = entry.category.toLowerCase();
    const content = entry.content.toLowerCase();
    let score = 0;
    for (const tok of tokens) {
      if (title.includes(tok)) score += 4;
      if (keywords.includes(tok)) score += 3;
      if (category.includes(tok)) score += 2;
      if (content.includes(tok)) score += 1;
    }
    return { entry, score, idx };
  });

  scored.sort((a, b) => (b.score !== a.score ? b.score - a.score : a.idx - b.idx));
  return scored.slice(0, limit).map((s) => s.entry);
}

const USD_TO_IDR = 16000;

export function estimateAiTokenCost(
  model: string,
  promptTokens: number,
  candidatesTokens: number,
  customRates?: {
    inputCostPer1MUsd?: number;
    outputCostPer1MUsd?: number;
    usdToIdrRate?: number;
    markupPercent?: number;
    overrideInputPer1MUsd?: number | null;
    overrideOutputPer1MUsd?: number | null;
  },
): { estimatedCostUsd: number; estimatedCostIdr: number } {
  const m = model.toLowerCase();
  let inPer1M = customRates?.overrideInputPer1MUsd ?? customRates?.inputCostPer1MUsd ?? 0.075;
  let outPer1M = customRates?.overrideOutputPer1MUsd ?? customRates?.outputCostPer1MUsd ?? 0.3;
  if (
    customRates?.overrideInputPer1MUsd == null &&
    customRates?.overrideOutputPer1MUsd == null &&
    customRates?.inputCostPer1MUsd === undefined &&
    customRates?.outputCostPer1MUsd === undefined
  ) {
    if (m.includes("pro")) {
      inPer1M = 1.25;
      outPer1M = 5.0;
    } else if (m.includes("flash") && !m.includes("lite")) {
      inPer1M = 0.15;
      outPer1M = 0.6;
    }
  }
  const markupMultiplier = 1 + Math.max(0, customRates?.markupPercent ?? 0) / 100;
  const usdRate = customRates?.usdToIdrRate ?? USD_TO_IDR;
  const usd =
    ((Math.max(0, promptTokens) / 1_000_000) * inPer1M +
      (Math.max(0, candidatesTokens) / 1_000_000) * outPer1M) *
    markupMultiplier;
  return {
    estimatedCostUsd: Number(usd.toFixed(6)),
    estimatedCostIdr: Math.round(usd * usdRate),
  };
}

export async function getAiUsageSummary(
  tenantId: string,
  options?: { limit?: number; feature?: string },
) {
  const limit = Math.min(Math.max(Number(options?.limit ?? 50) || 50, 1), 200);
  const featureFilter = options?.feature?.trim() || "";
  const d1 = await getChatD1();

  if (d1) {
    const [totals, byFeatureRows, mappings, pricing] = await Promise.all([
      queryChatD1One<{
        totalCalls: number;
        totalPromptTokens: number;
        totalCandidatesTokens: number;
        totalTokens: number;
      }>(
        'SELECT COUNT(*) AS "totalCalls", ' +
          'COALESCE(SUM("promptTokens"), 0) AS "totalPromptTokens", ' +
          'COALESCE(SUM("candidatesTokens"), 0) AS "totalCandidatesTokens", ' +
          'COALESCE(SUM("totalTokens"), 0) AS "totalTokens" ' +
          'FROM "AiUsageLog" WHERE "tenantId" = ?1',
        [tenantId],
        d1,
      ),
      queryChatD1<{
        feature: string;
        model: string;
        calls: number;
        promptTokens: number;
        candidatesTokens: number;
        totalTokens: number;
      }>(
        'SELECT feature, model, COUNT(*) AS calls, ' +
          'COALESCE(SUM("promptTokens"), 0) AS "promptTokens", ' +
          'COALESCE(SUM("candidatesTokens"), 0) AS "candidatesTokens", ' +
          'COALESCE(SUM("totalTokens"), 0) AS "totalTokens" ' +
          'FROM "AiUsageLog" WHERE "tenantId" = ?1 ' +
          'GROUP BY feature, model ORDER BY "totalTokens" DESC',
        [tenantId],
        d1,
      ),
      listLlmModelMappings(),
      resolveEffectiveAiPricing(tenantId),
    ]);

    const byFeature = byFeatureRows.map((r) => {
      const promptTokens = Number(r.promptTokens);
      const candidatesTokens = Number(r.candidatesTokens);
      const masked = resolveMaskedModel(r.model, mappings);
      const cost = estimateAiTokenCost(r.model, promptTokens, candidatesTokens, {
        ...masked,
        ...pricing,
      });
      return {
        feature: r.feature,
        model: masked.displayName,
        calls: Number(r.calls),
        promptTokens,
        candidatesTokens,
        totalTokens: Number(r.totalTokens),
        ...cost,
      };
    });
    const estimatedCostUsd = Number(
      byFeature.reduce((acc, item) => acc + item.estimatedCostUsd, 0).toFixed(6),
    );
    const estimatedCostIdr = byFeature.reduce((acc, item) => acc + item.estimatedCostIdr, 0);

    const logParams: unknown[] = [tenantId];
    let featureSql = "";
    if (featureFilter) {
      logParams.push(featureFilter);
      featureSql = ` AND l.feature = ?${logParams.length}`;
    }
    logParams.push(limit);

    const [recentRows, users] = await Promise.all([
      queryChatD1<{
        id: string;
        feature: string;
        model: string;
        promptTokens: number;
        candidatesTokens: number;
        totalTokens: number;
        latencyMs: number;
        status: string;
        errorMessage: string | null;
        inputPreview: string | null;
        outputPreview: string | null;
        conversationId: string | null;
        contactName: string | null;
        userId: string | null;
        createdAt: string;
      }>(
        'SELECT l.id, l.feature, l.model, l."promptTokens", l."candidatesTokens", l."totalTokens", ' +
          'l."latencyMs", l.status, l."errorMessage", l."inputPreview", l."outputPreview", ' +
          'l."conversationId", ct.name AS "contactName", l."userId", l."createdAt" ' +
          'FROM "AiUsageLog" l ' +
          'LEFT JOIN "Conversation" c ON c.id = l."conversationId" ' +
          'LEFT JOIN "Contact" ct ON ct.id = c."contactId" ' +
          `WHERE l."tenantId" = ?1${featureSql} ` +
          'ORDER BY l."createdAt" DESC ' +
          `LIMIT ?${logParams.length}`,
        logParams,
        d1,
      ),
      queryD1<{ id: string; name: string | null }>(
        'SELECT id, name FROM "User" WHERE "tenantId" = ?',
        [tenantId],
      ).catch(() => []),
    ]);

    const userMap = new Map(users.map((u) => [u.id, u.name]));
    const recentLogs = recentRows.map((row) => {
      const masked = resolveMaskedModel(row.model, mappings);
      return {
        id: row.id,
        feature: row.feature,
        model: masked.displayName,
        promptTokens: Number(row.promptTokens),
        candidatesTokens: Number(row.candidatesTokens),
        totalTokens: Number(row.totalTokens),
        latencyMs: Number(row.latencyMs),
        status: row.status,
        errorMessage: sanitizeAiErrorForTenant(row.errorMessage),
        inputPreview: row.inputPreview,
        outputPreview: row.outputPreview,
        conversationId: row.conversationId,
        contactName: row.contactName,
        userName: row.userId ? (userMap.get(row.userId) ?? null) : null,
        createdAt: row.createdAt,
        ...estimateAiTokenCost(row.model, Number(row.promptTokens), Number(row.candidatesTokens), {
          ...masked,
          ...pricing,
        }),
      };
    });

    return {
      totalCalls: Number(totals?.totalCalls ?? 0),
      totalPromptTokens: Number(totals?.totalPromptTokens ?? 0),
      totalCandidatesTokens: Number(totals?.totalCandidatesTokens ?? 0),
      totalTokens: Number(totals?.totalTokens ?? 0),
      estimatedCostUsd,
      estimatedCostIdr,
      pricing,
      byFeature,
      recentLogs,
    };
  }

  const totals = await queryOne<{
    totalCalls: string;
    totalPromptTokens: string;
    totalCandidatesTokens: string;
    totalTokens: string;
  }>(
    'SELECT COUNT(*)::text AS "totalCalls", ' +
      'COALESCE(SUM("promptTokens"), 0)::text AS "totalPromptTokens", ' +
      'COALESCE(SUM("candidatesTokens"), 0)::text AS "totalCandidatesTokens", ' +
      'COALESCE(SUM("totalTokens"), 0)::text AS "totalTokens" ' +
      'FROM "AiUsageLog" WHERE "tenantId" = $1',
    [tenantId],
  );

  const byFeatureRows = await query<{
    feature: string;
    model: string;
    calls: string;
    promptTokens: string;
    candidatesTokens: string;
    totalTokens: string;
  }>(
    'SELECT feature, model, COUNT(*)::text AS calls, ' +
      'COALESCE(SUM("promptTokens"), 0)::text AS "promptTokens", ' +
      'COALESCE(SUM("candidatesTokens"), 0)::text AS "candidatesTokens", ' +
      'COALESCE(SUM("totalTokens"), 0)::text AS "totalTokens" ' +
      'FROM "AiUsageLog" WHERE "tenantId" = $1 ' +
      'GROUP BY feature, model ORDER BY "totalTokens" DESC',
    [tenantId],
  );

  const [mappings, pricing] = await Promise.all([
    listLlmModelMappings(),
    resolveEffectiveAiPricing(tenantId),
  ]);

  const byFeature = byFeatureRows.map((r) => {
    const promptTokens = Number(r.promptTokens);
    const candidatesTokens = Number(r.candidatesTokens);
    const masked = resolveMaskedModel(r.model, mappings);
    const cost = estimateAiTokenCost(r.model, promptTokens, candidatesTokens, {
      ...masked,
      ...pricing,
    });
    return {
      feature: r.feature,
      model: masked.displayName,
      calls: Number(r.calls),
      promptTokens,
      candidatesTokens,
      totalTokens: Number(r.totalTokens),
      ...cost,
    };
  });

  const estimatedCostUsd = Number(
    byFeature.reduce((acc, item) => acc + item.estimatedCostUsd, 0).toFixed(6),
  );
  const estimatedCostIdr = byFeature.reduce((acc, item) => acc + item.estimatedCostIdr, 0);

  const logParams: unknown[] = [tenantId];
  let featureSql = "";
  if (featureFilter) {
    logParams.push(featureFilter);
    featureSql = ` AND l.feature = $${logParams.length}`;
  }
  logParams.push(limit);

  const recentRows = await query<{
    id: string;
    feature: string;
    model: string;
    promptTokens: number;
    candidatesTokens: number;
    totalTokens: number;
    latencyMs: number;
    status: string;
    errorMessage: string | null;
    inputPreview: string | null;
    outputPreview: string | null;
    conversationId: string | null;
    contactName: string | null;
    userName: string | null;
    createdAt: string;
  }>(
    'SELECT l.id, l.feature, l.model, l."promptTokens", l."candidatesTokens", l."totalTokens", ' +
      'l."latencyMs", l.status, l."errorMessage", ' +
      'COALESCE(l."inputPreview", msg_in.body) AS "inputPreview", ' +
      'COALESCE(l."outputPreview", msg_out.body) AS "outputPreview", ' +
      'l."conversationId", ct.name AS "contactName", u.name AS "userName", l."createdAt" ' +
      'FROM "AiUsageLog" l ' +
      'LEFT JOIN "Conversation" c ON c.id = l."conversationId" ' +
      'LEFT JOIN "Contact" ct ON ct.id = c."contactId" ' +
      'LEFT JOIN "User" u ON u.id = l."userId" ' +
      'LEFT JOIN LATERAL (' +
        'SELECT body FROM "MessageLog" m ' +
        'WHERE m."conversationId" = l."conversationId" AND m."tenantId" = l."tenantId" ' +
        'AND m.direction = \'incoming\' AND m."isInternalNote" = false ' +
        'AND m."createdAt" <= l."createdAt" + interval \'2 seconds\' ' +
        'ORDER BY m."createdAt" DESC LIMIT 1' +
      ') msg_in ON l."inputPreview" IS NULL AND l."conversationId" IS NOT NULL ' +
      'LEFT JOIN LATERAL (' +
        'SELECT body FROM "MessageLog" m ' +
        'WHERE m."conversationId" = l."conversationId" AND m."tenantId" = l."tenantId" ' +
        'AND m.direction = \'outgoing\' AND m."senderType" = \'bot\' ' +
        'AND m."createdAt" >= l."createdAt" - interval \'2 seconds\' ' +
        'AND m."createdAt" <= l."createdAt" + interval \'15 seconds\' ' +
        'ORDER BY m."createdAt" ASC LIMIT 1' +
      ') msg_out ON l."outputPreview" IS NULL AND l."conversationId" IS NOT NULL AND l.status = \'success\' ' +
      `WHERE l."tenantId" = $1${featureSql} ` +
      'ORDER BY l."createdAt" DESC ' +
      `LIMIT $${logParams.length}`,
    logParams,
  );

  const recentLogs = recentRows.map((row) => {
    const masked = resolveMaskedModel(row.model, mappings);
    return {
      ...row,
      model: masked.displayName,
      errorMessage: sanitizeAiErrorForTenant(row.errorMessage),
      ...estimateAiTokenCost(row.model, row.promptTokens, row.candidatesTokens, {
        ...masked,
        ...pricing,
      }),
    };
  });

  return {
    totalCalls: Number(totals?.totalCalls ?? 0),
    totalPromptTokens: Number(totals?.totalPromptTokens ?? 0),
    totalCandidatesTokens: Number(totals?.totalCandidatesTokens ?? 0),
    totalTokens: Number(totals?.totalTokens ?? 0),
    estimatedCostUsd,
    estimatedCostIdr,
    pricing,
    byFeature,
    recentLogs,
  };
}
