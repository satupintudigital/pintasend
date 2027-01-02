import { kvDelete, kvGetRaw, kvPutRaw } from "@/lib/cache/kv";
import { queryD1 } from "@/lib/d1";
import { getChatD1, queryChatD1, queryChatD1One } from "@/lib/d1Chat";
import { query, queryOne } from "@/lib/db";
import { checkFaqQuota } from "@/lib/quota";
import { uuidv7 } from "@/lib/uuidv7";
import { evaluateDirectReplySuitability } from "./directReplyCheck";
import {
  classifyImportRows,
  type KnowledgeImportStatus,
  type ParsedKnowledgeRow,
} from "./knowledgeImport";
import {
  parseKnowledgeMediaJson,
  sanitizeKnowledgeMediaItems,
  type KnowledgeMediaItem,
} from "./knowledgeMedia";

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
  primaryModelId?: string | null;
  fallbackModelId?: string | null;
  templateKey?: string | null;
  enabledIntegrations?: string[];
  mediaReplyEnabled?: boolean;
  maxMediaPerReply?: number;
}

export interface KnowledgeEntryRecord {
  id: string;
  tenantId: string;
  title: string;
  category: string;
  content: string;
  keywords: string;
  isActive: boolean;
  directReplyEnabled?: boolean;
  sampleQuestions?: string;
  mediaUrls?: KnowledgeMediaItem[];
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

type KnowledgeEntryRow = Omit<KnowledgeEntryRecord, "mediaUrls"> & {
  mediaUrlsJson?: string | null;
  mediaUrls?: KnowledgeMediaItem[];
};

function mapKnowledgeEntryRow(row: KnowledgeEntryRow): KnowledgeEntryRecord {
  const mediaUrls = Array.isArray(row.mediaUrls)
    ? sanitizeKnowledgeMediaItems(row.mediaUrls)
    : parseKnowledgeMediaJson(row.mediaUrlsJson);
  const { mediaUrlsJson: _mediaUrlsJson, ...rest } = row;
  void _mediaUrlsJson;
  return {
    ...rest,
    mediaUrls,
  };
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
  primaryModelId: null,
  fallbackModelId: null,
  templateKey: null,
  enabledIntegrations: [],
  mediaReplyEnabled: true,
  maxMediaPerReply: 2,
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
        primaryModelId:
          typeof parsed.primaryModelId === "string" && parsed.primaryModelId.trim()
            ? parsed.primaryModelId.trim()
            : null,
        fallbackModelId:
          typeof parsed.fallbackModelId === "string" && parsed.fallbackModelId.trim()
            ? parsed.fallbackModelId.trim()
            : null,
        templateKey:
          typeof parsed.templateKey === "string" && parsed.templateKey.trim()
            ? parsed.templateKey.trim()
            : null,
        enabledIntegrations: Array.isArray(parsed.enabledIntegrations)
          ? parsed.enabledIntegrations.filter((x): x is string => typeof x === "string" && x.trim().length > 0)
          : [],
        mediaReplyEnabled:
          typeof parsed.mediaReplyEnabled === "boolean"
            ? parsed.mediaReplyEnabled
            : DEFAULT_CONFIG.mediaReplyEnabled,
        maxMediaPerReply:
          typeof parsed.maxMediaPerReply === "number" && Number.isFinite(parsed.maxMediaPerReply)
            ? Math.max(0, Math.min(2, Math.trunc(parsed.maxMediaPerReply)))
            : DEFAULT_CONFIG.maxMediaPerReply,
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
    primaryModelId: string | null;
    fallbackModelId: string | null;
    templateKey: string | null;
    enabledIntegrationsJson: string;
    mediaReplyEnabled?: boolean | null;
    maxMediaPerReply?: number | null;
  }>(
    'SELECT "tenantId", "isActive", "personaName", "systemPrompt", "escalationMessage", "escalationKeywordsJson", "channelsJson", ' +
      '"fallbackMenuEnabled", "fallbackMenuGreeting", "fallbackMenuMediaUrl", "fallbackMenuMediaType", "fallbackButtonsJson", "fallbackWhatsappMode", "primaryModelId", "fallbackModelId", "templateKey", "enabledIntegrationsJson", "mediaReplyEnabled", "maxMediaPerReply" ' +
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
        primaryModelId: row.primaryModelId || null,
        fallbackModelId: row.fallbackModelId || null,
        templateKey: row.templateKey || null,
        enabledIntegrations: parseJsonStringArray(row.enabledIntegrationsJson, []),
        mediaReplyEnabled:
          typeof row.mediaReplyEnabled === "boolean" ? row.mediaReplyEnabled : true,
        maxMediaPerReply:
          typeof row.maxMediaPerReply === "number" && Number.isFinite(row.maxMediaPerReply)
            ? Math.max(0, Math.min(2, Math.trunc(row.maxMediaPerReply)))
            : 2,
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
    primaryModelId:
      input.primaryModelId !== undefined
        ? input.primaryModelId?.trim() || null
        : current.primaryModelId,
    fallbackModelId:
      input.fallbackModelId !== undefined
        ? input.fallbackModelId?.trim() || null
        : current.fallbackModelId,
    templateKey:
      input.templateKey !== undefined
        ? input.templateKey?.trim() || null
        : (current.templateKey ?? null),
    enabledIntegrations:
      input.enabledIntegrations !== undefined
        ? Array.from(
            new Set(
              input.enabledIntegrations
                .filter((x): x is string => typeof x === "string")
                .map((x) => x.trim().toLowerCase())
                .filter(Boolean),
            ),
          )
        : (current.enabledIntegrations ?? []),
    mediaReplyEnabled:
      typeof input.mediaReplyEnabled === "boolean"
        ? input.mediaReplyEnabled
        : (current.mediaReplyEnabled ?? true),
    maxMediaPerReply:
      typeof input.maxMediaPerReply === "number" && Number.isFinite(input.maxMediaPerReply)
        ? Math.max(0, Math.min(2, Math.trunc(input.maxMediaPerReply)))
        : (current.maxMediaPerReply ?? 2),
  };

  await query(
    'INSERT INTO "AiBotConfig" (id, "tenantId", "isActive", "personaName", "systemPrompt", "escalationMessage", "escalationKeywordsJson", "channelsJson", ' +
      '"fallbackMenuEnabled", "fallbackMenuGreeting", "fallbackMenuMediaUrl", "fallbackMenuMediaType", "fallbackButtonsJson", "fallbackWhatsappMode", "primaryModelId", "fallbackModelId", "templateKey", "enabledIntegrationsJson", "mediaReplyEnabled", "maxMediaPerReply") ' +
      "VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20) " +
      'ON CONFLICT ("tenantId") DO UPDATE SET ' +
      '"isActive" = EXCLUDED."isActive", "personaName" = EXCLUDED."personaName", "systemPrompt" = EXCLUDED."systemPrompt", ' +
      '"escalationMessage" = EXCLUDED."escalationMessage", "escalationKeywordsJson" = EXCLUDED."escalationKeywordsJson", ' +
      '"channelsJson" = EXCLUDED."channelsJson", "fallbackMenuEnabled" = EXCLUDED."fallbackMenuEnabled", ' +
      '"fallbackMenuGreeting" = EXCLUDED."fallbackMenuGreeting", "fallbackMenuMediaUrl" = EXCLUDED."fallbackMenuMediaUrl", ' +
      '"fallbackMenuMediaType" = EXCLUDED."fallbackMenuMediaType", "fallbackButtonsJson" = EXCLUDED."fallbackButtonsJson", ' +
      '"fallbackWhatsappMode" = EXCLUDED."fallbackWhatsappMode", "primaryModelId" = EXCLUDED."primaryModelId", "fallbackModelId" = EXCLUDED."fallbackModelId", ' +
      '"templateKey" = EXCLUDED."templateKey", "enabledIntegrationsJson" = EXCLUDED."enabledIntegrationsJson", ' +
      '"mediaReplyEnabled" = EXCLUDED."mediaReplyEnabled", "maxMediaPerReply" = EXCLUDED."maxMediaPerReply", "updatedAt" = NOW()',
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
      next.primaryModelId,
      next.fallbackModelId,
      next.templateKey ?? null,
      JSON.stringify(next.enabledIntegrations ?? []),
      next.mediaReplyEnabled ?? true,
      next.maxMediaPerReply ?? 2,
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
        const parsed = JSON.parse(cached) as KnowledgeEntryRow[];
        return Array.isArray(parsed) ? parsed.map(mapKnowledgeEntryRow) : [];
      } catch {}
    }
  }
  const sql =
    'SELECT id, "tenantId", title, category, content, keywords, "isActive", "directReplyEnabled", "sampleQuestions", "mediaUrlsJson", "createdBy", "createdAt", "updatedAt" ' +
    'FROM "KnowledgeEntry" WHERE "tenantId" = $1' +
    (onlyActive ? ' AND "isActive" = true' : "") +
    ' ORDER BY "updatedAt" DESC LIMIT 200';
  const rows = await query<KnowledgeEntryRow>(sql, [tenantId]);
  const mapped = rows.map(mapKnowledgeEntryRow);
  if (onlyActive) {
    await kvPutRaw(aiKbActiveCacheKey(tenantId), JSON.stringify(mapped), AI_CACHE_TTL_S);
  }
  return mapped;
}

export async function createKnowledgeEntry(input: {
  tenantId: string;
  title: string;
  category?: string;
  content: string;
  keywords?: string;
  directReplyEnabled?: boolean;
  sampleQuestions?: string;
  mediaUrls?: unknown;
  createdBy?: string | null;
}): Promise<KnowledgeEntryRecord> {
  const mediaUrls = sanitizeKnowledgeMediaItems(input.mediaUrls);
  const row = await queryOne<KnowledgeEntryRow>(
    'INSERT INTO "KnowledgeEntry" (id, "tenantId", title, category, content, keywords, "directReplyEnabled", "sampleQuestions", "mediaUrlsJson", "createdBy") ' +
      "VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) " +
      'RETURNING id, "tenantId", title, category, content, keywords, "isActive", "directReplyEnabled", "sampleQuestions", "mediaUrlsJson", "createdBy", "createdAt", "updatedAt"',
    [
      uuidv7(),
      input.tenantId,
      input.title.trim(),
      input.category?.trim() || "Umum",
      input.content.trim(),
      input.keywords?.trim() || "",
      Boolean(input.directReplyEnabled),
      input.sampleQuestions?.trim() || "",
      JSON.stringify(mediaUrls),
      input.createdBy ?? null,
    ],
  );
  if (!row) throw new Error("Gagal menyimpan KnowledgeEntry");
  const mapped = mapKnowledgeEntryRow(row);
  await kvDelete(aiKbActiveCacheKey(input.tenantId));
  import("./kbIndexer")
    .then(({ enqueueRagIndexJob }) =>
      enqueueRagIndexJob({ tenantId: input.tenantId, sourceId: mapped.id }),
    )
    .catch(() => {});
  return mapped;
}

export class DuplicateKnowledgeTitleError extends Error {
  constructor(title: string) {
    super(`Judul "${title}" sudah ada di Knowledge Base.`);
    this.name = "DuplicateKnowledgeTitleError";
  }
}

export class InvalidDirectReplyError extends Error {
  constructor(reason: string) {
    super(`Tidak dapat mengaktifkan Jawab Instan (0 Kredit): ${reason}`);
    this.name = "InvalidDirectReplyError";
  }
}

export interface UpdateKnowledgeEntryInput {
  title?: string;
  category?: string;
  content?: string;
  keywords?: string;
  isActive?: boolean;
  directReplyEnabled?: boolean;
  sampleQuestions?: string;
  mediaUrls?: unknown;
}

export async function updateKnowledgeEntry(
  tenantId: string,
  id: string,
  input: UpdateKnowledgeEntryInput,
): Promise<KnowledgeEntryRecord | null> {
  const existing = await queryOne<KnowledgeEntryRow>(
    'SELECT id, "tenantId", title, category, content, keywords, "isActive", "directReplyEnabled", "sampleQuestions", "mediaUrlsJson", "createdBy", "createdAt", "updatedAt" ' +
      'FROM "KnowledgeEntry" WHERE id = $1 AND "tenantId" = $2 LIMIT 1',
    [id, tenantId],
  );
  if (!existing) return null;

  const nextTitle = input.title !== undefined ? input.title.trim() : existing.title;
  const nextCategory =
    input.category !== undefined ? input.category.trim() || "Umum" : existing.category;
  const nextContent = input.content !== undefined ? input.content.trim() : existing.content;
  const nextKeywords = input.keywords !== undefined ? input.keywords.trim() : existing.keywords;
  const nextIsActive = input.isActive !== undefined ? input.isActive : existing.isActive;
  const nextDirectReply =
    input.directReplyEnabled !== undefined
      ? Boolean(input.directReplyEnabled)
      : Boolean(existing.directReplyEnabled);
  const nextSampleQuestions =
    input.sampleQuestions !== undefined
      ? input.sampleQuestions.trim()
      : existing.sampleQuestions ?? "";
  const nextMediaUrls =
    input.mediaUrls !== undefined
      ? sanitizeKnowledgeMediaItems(input.mediaUrls)
      : parseKnowledgeMediaJson(existing.mediaUrlsJson);

  if (nextDirectReply) {
    const check = evaluateDirectReplySuitability({
      title: nextTitle,
      category: nextCategory,
      content: nextContent,
      sampleQuestions: nextSampleQuestions,
    });
    if (!check.canEnable) {
      throw new InvalidDirectReplyError(check.summary);
    }
  }

  if (input.title !== undefined) {
    const dup = await queryOne<{ id: string }>(
      'SELECT id FROM "KnowledgeEntry" ' +
        'WHERE "tenantId" = $1 AND id <> $2 AND LOWER(TRIM(title)) = LOWER(TRIM($3)) LIMIT 1',
      [tenantId, id, nextTitle],
    );
    if (dup) throw new DuplicateKnowledgeTitleError(nextTitle);
  }

  const row = await queryOne<KnowledgeEntryRow>(
    'UPDATE "KnowledgeEntry" ' +
      'SET title = $1, category = $2, content = $3, keywords = $4, "isActive" = $5, "directReplyEnabled" = $6, "sampleQuestions" = $7, "mediaUrlsJson" = $8, "updatedAt" = NOW() ' +
      'WHERE id = $9 AND "tenantId" = $10 ' +
      'RETURNING id, "tenantId", title, category, content, keywords, "isActive", "directReplyEnabled", "sampleQuestions", "mediaUrlsJson", "createdBy", "createdAt", "updatedAt"',
    [
      nextTitle,
      nextCategory,
      nextContent,
      nextKeywords,
      nextIsActive,
      nextDirectReply,
      nextSampleQuestions,
      JSON.stringify(nextMediaUrls),
      id,
      tenantId,
    ],
  );
  if (!row) return null;
  const mapped = mapKnowledgeEntryRow(row);
  await kvDelete(aiKbActiveCacheKey(tenantId));
  import("./kbIndexer")
    .then(({ enqueueRagIndexJob }) =>
      enqueueRagIndexJob({ tenantId, sourceId: mapped.id }),
    )
    .catch(() => {});
  return mapped;
}

export async function deleteKnowledgeEntry(tenantId: string, id: string): Promise<boolean> {
  const rows = await query<{ id: string }>(
    'DELETE FROM "KnowledgeEntry" WHERE id = $1 AND "tenantId" = $2 RETURNING id',
    [id, tenantId],
  );
  if (rows.length === 0) return false;
  await kvDelete(aiKbActiveCacheKey(tenantId));
  import("./faqMatcher")
    .then(({ deleteKnowledgeVector }) => deleteKnowledgeVector(tenantId, id))
    .catch(() => {});
  return true;
}

export interface KnowledgeImportWarning {
  rowNumber: number;
  title: string;
  status: Exclude<KnowledgeImportStatus, "ready">;
  reason: string;
}

export interface BulkImportKnowledgeResult {
  inserted: KnowledgeEntryRecord[];
  summary: {
    total: number;
    imported: number;
    skippedDuplicate: number;
    skippedQuota: number;
    skippedInvalid: number;
  };
  warnings: KnowledgeImportWarning[];
  quota: { used: number; max: number | null };
}

/**
 * Mengimpor banyak entri Knowledge Base sekaligus dengan 1 query duplikat +
 * 1 cek kuota, 1 multi-row INSERT, dan 1 invalidasi cache KV bila ada baris masuk.
 */
export async function bulkCreateKnowledgeEntries(input: {
  tenantId: string;
  entries: ParsedKnowledgeRow[];
  createdBy?: string | null;
}): Promise<BulkImportKnowledgeResult> {
  const [existingRows, quota] = await Promise.all([
    query<{ norm_title: string }>(
      'SELECT LOWER(TRIM(title)) AS norm_title FROM "KnowledgeEntry" WHERE "tenantId" = $1',
      [input.tenantId],
    ),
    checkFaqQuota(input.tenantId),
  ]);

  const existingTitleSet = new Set(
    existingRows
      .map((row) => row.norm_title)
      .filter((t) => typeof t === "string" && t.length > 0),
  );
  const remainingQuota = quota.max === null ? null : Math.max(0, quota.max - quota.used);

  const { rows: classified, summary } = classifyImportRows(
    input.entries,
    existingTitleSet,
    remainingQuota,
  );

  const readyRows = classified.filter((row) => row.status === "ready");
  const warnings: KnowledgeImportWarning[] = classified
    .filter(
      (row): row is typeof row & { status: Exclude<KnowledgeImportStatus, "ready"> } =>
        row.status !== "ready",
    )
    .map((row) => ({
      rowNumber: row.rowNumber,
      title: row.title,
      status: row.status,
      reason: row.reason ?? "Baris dilewati.",
    }));

  if (readyRows.length === 0) {
    return {
      inserted: [],
      summary: {
        total: summary.total,
        imported: 0,
        skippedDuplicate: summary.skippedDuplicate,
        skippedQuota: summary.skippedQuota,
        skippedInvalid: summary.skippedInvalid,
      },
      warnings,
      quota: { used: quota.used, max: quota.max },
    };
  }

  const valuesPlaceholders: string[] = [];
  const params: unknown[] = [];

  readyRows.forEach((row, idx) => {
    const base = idx * 8;
    valuesPlaceholders.push(
      `($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5}, $${base + 6}, $${base + 7}, $${base + 8})`,
    );
    params.push(
      uuidv7(),
      input.tenantId,
      row.title.trim(),
      row.category.trim() || "Umum",
      row.content.trim(),
      row.keywords.trim(),
      Boolean(row.isActive),
      input.createdBy ?? null,
    );
  });

  const inserted = await query<KnowledgeEntryRecord>(
    'INSERT INTO "KnowledgeEntry" (id, "tenantId", title, category, content, keywords, "isActive", "createdBy") ' +
      `VALUES ${valuesPlaceholders.join(", ")} ` +
      'RETURNING id, "tenantId", title, category, content, keywords, "isActive", "createdBy", "createdAt", "updatedAt"',
    params,
  );

  if (inserted.length > 0) {
    await kvDelete(aiKbActiveCacheKey(input.tenantId));
    import("./kbIndexer")
      .then(({ enqueueAllKnowledgeReindex }) =>
        enqueueAllKnowledgeReindex(input.tenantId, inserted),
      )
      .catch(() => {});
  }

  return {
    inserted,
    summary: {
      total: summary.total,
      imported: inserted.length,
      skippedDuplicate: summary.skippedDuplicate,
      skippedQuota: summary.skippedQuota,
      skippedInvalid: summary.skippedInvalid,
    },
    warnings,
    quota: {
      used: quota.used + inserted.length,
      max: quota.max,
    },
  };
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

function parseMediaUsageFromSnapshot(raw: string | null | undefined): {
  mediaCount: number;
  mediaSurchargeIdr: number;
  mediaCreditBonus: number;
  mediaItems: KnowledgeMediaItem[];
} {
  if (!raw || typeof raw !== "string") {
    return { mediaCount: 0, mediaSurchargeIdr: 0, mediaCreditBonus: 0, mediaItems: [] };
  }
  try {
    const parsed = JSON.parse(raw) as {
      mediaCount?: unknown;
      mediaSurchargeIdr?: unknown;
      mediaCreditBonus?: unknown;
      mediaItems?: unknown;
    };
    const mediaCount = Math.max(0, Math.trunc(Number(parsed?.mediaCount ?? 0) || 0));
    const mediaSurchargeIdr = Math.max(0, Math.round(Number(parsed?.mediaSurchargeIdr ?? 0) || 0));
    const mediaCreditBonus = Math.max(0, Number(parsed?.mediaCreditBonus ?? 0) || 0);
    const mediaItems = sanitizeKnowledgeMediaItems(parsed?.mediaItems);
    return { mediaCount, mediaSurchargeIdr, mediaCreditBonus, mediaItems };
  } catch {
    return { mediaCount: 0, mediaSurchargeIdr: 0, mediaCreditBonus: 0, mediaItems: [] };
  }
}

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

export type AiUsagePeriod = "daily" | "monthly" | "custom" | "all";

export interface AiUsageFilterOptions {
  period?: AiUsagePeriod;
  date?: string;
  month?: string;
  startDate?: string;
  endDate?: string;
  feature?: string;
  status?: "all" | "success" | "error";
  search?: string;
  page?: number;
  pageSize?: number;
  limit?: number;
}

function wibDateToUtcStartIso(dateStr: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return null;
  const d = new Date(`${dateStr}T00:00:00+07:00`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function addDaysToYmd(dateStr: string, days: number): string {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function resolveAiUsageDateRange(options: {
  period?: AiUsagePeriod;
  date?: string;
  month?: string;
  startDate?: string;
  endDate?: string;
}): { startIso: string; endIso: string } | null {
  const period = options.period ?? "all";
  if (period === "all") return null;

  const todayWib = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);

  if (period === "daily") {
    const day = options.date && /^\d{4}-\d{2}-\d{2}$/.test(options.date) ? options.date : todayWib;
    const startIso = wibDateToUtcStartIso(day);
    const endIso = wibDateToUtcStartIso(addDaysToYmd(day, 1));
    return startIso && endIso ? { startIso, endIso } : null;
  }

  if (period === "monthly") {
    const ym =
      options.month && /^\d{4}-\d{2}$/.test(options.month)
        ? options.month
        : todayWib.slice(0, 7);
    const [yStr, mStr] = ym.split("-");
    const y = Number(yStr);
    const m = Number(mStr);
    const nextY = m === 12 ? y + 1 : y;
    const nextM = m === 12 ? 1 : m + 1;
    const startIso = wibDateToUtcStartIso(`${ym}-01`);
    const endIso = wibDateToUtcStartIso(`${nextY}-${String(nextM).padStart(2, "0")}-01`);
    return startIso && endIso ? { startIso, endIso } : null;
  }

  if (period === "custom") {
    const s = options.startDate && /^\d{4}-\d{2}-\d{2}$/.test(options.startDate) ? options.startDate : todayWib;
    const e = options.endDate && /^\d{4}-\d{2}-\d{2}$/.test(options.endDate) ? options.endDate : s;
    const [startYmd, endYmd] = s <= e ? [s, e] : [e, s];
    const startIso = wibDateToUtcStartIso(startYmd);
    const endIso = wibDateToUtcStartIso(addDaysToYmd(endYmd, 1));
    return startIso && endIso ? { startIso, endIso } : null;
  }

  return null;
}

export async function getAiUsageSummary(
  tenantId: string,
  options?: AiUsageFilterOptions,
) {
  const pageSize = Math.min(
    Math.max(Number(options?.pageSize ?? options?.limit ?? 50) || 50, 1),
    200,
  );
  const page = Math.max(1, Math.floor(Number(options?.page ?? 1) || 1));
  const offset = (page - 1) * pageSize;

  const period = options?.period ?? "all";
  const range = resolveAiUsageDateRange({
    period,
    date: options?.date,
    month: options?.month,
    startDate: options?.startDate,
    endDate: options?.endDate,
  });
  const featureFilter =
    options?.feature && options.feature !== "all" ? options.feature.trim() : "";
  const statusFilter =
    options?.status === "success" || options?.status === "error" ? options.status : "";
  const searchFilter = options?.search?.trim() || "";
  const includeDailyBreakdown = period === "monthly" || period === "custom";

  const d1 = await getChatD1();

  if (d1) {
    const d1Params: unknown[] = [tenantId];
    const d1Conds: string[] = ['l."tenantId" = ?1', "l.feature != 'ai_insights_sandbox'"];
    if (range) {
      d1Params.push(range.startIso);
      d1Conds.push(`l."createdAt" >= ?${d1Params.length}`);
      d1Params.push(range.endIso);
      d1Conds.push(`l."createdAt" < ?${d1Params.length}`);
    }
    if (featureFilter) {
      d1Params.push(featureFilter);
      d1Conds.push(`l.feature = ?${d1Params.length}`);
    }
    if (statusFilter) {
      d1Params.push(statusFilter);
      d1Conds.push(`l.status = ?${d1Params.length}`);
    }
    let d1SearchJoin = "";
    if (searchFilter) {
      d1SearchJoin =
        'LEFT JOIN "Conversation" c ON c.id = l."conversationId" ' +
        'LEFT JOIN "Contact" ct ON ct.id = c."contactId" ';
      d1Params.push(`%${searchFilter.toLowerCase()}%`);
      const pIdx = d1Params.length;
      d1Conds.push(
        `LOWER(COALESCE(l."inputPreview", '') || ' ' || COALESCE(l."outputPreview", '') || ' ' || COALESCE(ct.name, '')) LIKE ?${pIdx}`,
      );
    }
    const d1Where = d1Conds.join(" AND ");

    const [totals, byFeatureRows, mappings, pricing] = await Promise.all([
      queryChatD1One<{
        totalCalls: number;
        totalPromptTokens: number;
        totalCandidatesTokens: number;
        totalTokens: number;
      }>(
        'SELECT COUNT(*) AS "totalCalls", ' +
          'COALESCE(SUM(l."promptTokens"), 0) AS "totalPromptTokens", ' +
          'COALESCE(SUM(l."candidatesTokens"), 0) AS "totalCandidatesTokens", ' +
          'COALESCE(SUM(l."totalTokens"), 0) AS "totalTokens" ' +
          `FROM "AiUsageLog" l ${d1SearchJoin}WHERE ${d1Where}`,
        d1Params,
        d1,
      ),
      queryChatD1<{
        feature: string;
        model: string;
        calls: number;
        promptTokens: number;
        candidatesTokens: number;
        totalTokens: number;
        snapshottedCostUsd?: number;
        snapshottedCostIdr?: number;
        legacyPromptTokens?: number;
        legacyCandidatesTokens?: number;
      }>(
        'SELECT l.feature, l.model, COUNT(*) AS calls, ' +
          'COALESCE(SUM(l."promptTokens"), 0) AS "promptTokens", ' +
          'COALESCE(SUM(l."candidatesTokens"), 0) AS "candidatesTokens", ' +
          'COALESCE(SUM(l."totalTokens"), 0) AS "totalTokens", ' +
          'COALESCE(SUM(CASE WHEN l."costUsd" IS NOT NULL THEN l."costUsd" ELSE 0 END), 0) AS "snapshottedCostUsd", ' +
          'COALESCE(SUM(CASE WHEN l."costIdr" IS NOT NULL THEN l."costIdr" ELSE 0 END), 0) AS "snapshottedCostIdr", ' +
          'COALESCE(SUM(CASE WHEN l."costUsd" IS NULL THEN l."promptTokens" ELSE 0 END), 0) AS "legacyPromptTokens", ' +
          'COALESCE(SUM(CASE WHEN l."costUsd" IS NULL THEN l."candidatesTokens" ELSE 0 END), 0) AS "legacyCandidatesTokens" ' +
          `FROM "AiUsageLog" l ${d1SearchJoin}WHERE ${d1Where} ` +
          'GROUP BY l.feature, l.model ORDER BY "totalTokens" DESC',
        d1Params,
        d1,
      ),
      listLlmModelMappings(),
      resolveEffectiveAiPricing(tenantId),
    ]);

    const dailyRaw = includeDailyBreakdown
      ? await queryChatD1<{
          date: string;
          model: string;
          calls: number;
          promptTokens: number;
          candidatesTokens: number;
          totalTokens: number;
          snapshottedCostUsd?: number;
          snapshottedCostIdr?: number;
          legacyPromptTokens?: number;
          legacyCandidatesTokens?: number;
        }>(
          'SELECT substr(datetime(l."createdAt", \'+7 hours\'), 1, 10) AS date, l.model, COUNT(*) AS calls, ' +
            'COALESCE(SUM(l."promptTokens"), 0) AS "promptTokens", ' +
            'COALESCE(SUM(l."candidatesTokens"), 0) AS "candidatesTokens", ' +
            'COALESCE(SUM(l."totalTokens"), 0) AS "totalTokens", ' +
            'COALESCE(SUM(CASE WHEN l."costUsd" IS NOT NULL THEN l."costUsd" ELSE 0 END), 0) AS "snapshottedCostUsd", ' +
            'COALESCE(SUM(CASE WHEN l."costIdr" IS NOT NULL THEN l."costIdr" ELSE 0 END), 0) AS "snapshottedCostIdr", ' +
            'COALESCE(SUM(CASE WHEN l."costUsd" IS NULL THEN l."promptTokens" ELSE 0 END), 0) AS "legacyPromptTokens", ' +
            'COALESCE(SUM(CASE WHEN l."costUsd" IS NULL THEN l."candidatesTokens" ELSE 0 END), 0) AS "legacyCandidatesTokens" ' +
            `FROM "AiUsageLog" l ${d1SearchJoin}WHERE ${d1Where} ` +
            'GROUP BY date, l.model ORDER BY date DESC',
          d1Params,
          d1,
        )
      : [];

    const byFeature = byFeatureRows.map((r) => {
      const promptTokens = Number(r.promptTokens);
      const candidatesTokens = Number(r.candidatesTokens);
      const masked = resolveMaskedModel(r.model, mappings);
      const hasSnapshotCols =
        r.snapshottedCostUsd !== undefined || r.legacyPromptTokens !== undefined;
      const legacyCost = estimateAiTokenCost(
        r.model,
        hasSnapshotCols ? Number(r.legacyPromptTokens ?? 0) : promptTokens,
        hasSnapshotCols ? Number(r.legacyCandidatesTokens ?? 0) : candidatesTokens,
        {
          ...masked,
          ...pricing,
        },
      );
      const estimatedCostUsd = Number(
        (Number(r.snapshottedCostUsd ?? 0) + legacyCost.estimatedCostUsd).toFixed(6),
      );
      const estimatedCostIdr = Math.round(
        Number(r.snapshottedCostIdr ?? 0) + legacyCost.estimatedCostIdr,
      );
      return {
        feature: r.feature,
        model: masked.displayName,
        calls: Number(r.calls),
        promptTokens,
        candidatesTokens,
        totalTokens: Number(r.totalTokens),
        estimatedCostUsd,
        estimatedCostIdr,
      };
    });

    const dailyMap = new Map<
      string,
      {
        date: string;
        calls: number;
        promptTokens: number;
        candidatesTokens: number;
        totalTokens: number;
        estimatedCostUsd: number;
        estimatedCostIdr: number;
      }
    >();
    for (const r of dailyRaw) {
      const promptTokens = Number(r.promptTokens);
      const candidatesTokens = Number(r.candidatesTokens);
      const masked = resolveMaskedModel(r.model, mappings);
      const hasSnapshotCols =
        r.snapshottedCostUsd !== undefined || r.legacyPromptTokens !== undefined;
      const legacyCost = estimateAiTokenCost(
        r.model,
        hasSnapshotCols ? Number(r.legacyPromptTokens ?? 0) : promptTokens,
        hasSnapshotCols ? Number(r.legacyCandidatesTokens ?? 0) : candidatesTokens,
        { ...masked, ...pricing },
      );
      const usd = Number(r.snapshottedCostUsd ?? 0) + legacyCost.estimatedCostUsd;
      const idr = Number(r.snapshottedCostIdr ?? 0) + legacyCost.estimatedCostIdr;
      const prev = dailyMap.get(r.date) ?? {
        date: r.date,
        calls: 0,
        promptTokens: 0,
        candidatesTokens: 0,
        totalTokens: 0,
        estimatedCostUsd: 0,
        estimatedCostIdr: 0,
      };
      prev.calls += Number(r.calls);
      prev.promptTokens += promptTokens;
      prev.candidatesTokens += candidatesTokens;
      prev.totalTokens += Number(r.totalTokens);
      prev.estimatedCostUsd = Number((prev.estimatedCostUsd + usd).toFixed(6));
      prev.estimatedCostIdr = Math.round(prev.estimatedCostIdr + idr);
      dailyMap.set(r.date, prev);
    }
    const dailyBreakdown = Array.from(dailyMap.values());

    const estimatedCostUsd = Number(
      byFeature.reduce((acc, item) => acc + item.estimatedCostUsd, 0).toFixed(6),
    );
    const estimatedCostIdr = byFeature.reduce((acc, item) => acc + item.estimatedCostIdr, 0);

    const logParams: unknown[] = [...d1Params, pageSize, offset];
    const limitIdx = d1Params.length + 1;
    const offsetIdx = d1Params.length + 2;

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
        costUsd?: number | null;
        costIdr?: number | null;
        weight?: number | null;
        pricingSnapshotJson?: string | null;
        createdAt: string;
      }>(
        'SELECT l.id, l.feature, l.model, l."promptTokens", l."candidatesTokens", l."totalTokens", ' +
          'l."latencyMs", l.status, l."errorMessage", l."inputPreview", l."outputPreview", ' +
          'l."conversationId", ct.name AS "contactName", l."userId", l."costUsd", l."costIdr", l.weight, l."pricingSnapshotJson", l."createdAt" ' +
          'FROM "AiUsageLog" l ' +
          'LEFT JOIN "Conversation" c ON c.id = l."conversationId" ' +
          'LEFT JOIN "Contact" ct ON ct.id = c."contactId" ' +
          `WHERE ${d1Where} ` +
          'ORDER BY l."createdAt" DESC ' +
          `LIMIT ?${limitIdx} OFFSET ?${offsetIdx}`,
        logParams,
        d1,
      ),
      queryD1<{ id: string; name: string | null }>(
        'SELECT id, name FROM "User" WHERE "tenantId" = ?',
        [tenantId],
      ).catch(() => []),
    ]);

    const userMap = new Map(users.map((u) => [u.id, u.name]));
    const recentLogs = await Promise.all(recentRows.map(async (row) => {
      const masked = resolveMaskedModel(row.model, mappings);
      const hasSnapshot = row.costUsd != null && row.costIdr != null;
      const cost = hasSnapshot
        ? { estimatedCostUsd: Number(row.costUsd), estimatedCostIdr: Number(row.costIdr) }
        : estimateAiTokenCost(row.model, Number(row.promptTokens), Number(row.candidatesTokens), {
            ...masked,
            ...pricing,
          });
      const mediaUsage = parseMediaUsageFromSnapshot(row.pricingSnapshotJson);
      if (mediaUsage.mediaCount > 0 && mediaUsage.mediaItems.length === 0 && row.conversationId) {
        const logMs = new Date(row.createdAt).getTime();
        if (Number.isFinite(logMs)) {
          const fromIso = new Date(logMs - 30_000).toISOString();
          const toIso = new Date(logMs + 5_000).toISOString();
          const msgMediaRows = await queryChatD1<{ mediaUrl: string | null; body: string | null }>(
            'SELECT "mediaUrl", body FROM "MessageLog" ' +
              'WHERE "tenantId" = ?1 AND "conversationId" = ?2 ' +
              'AND direction = \'outgoing\' AND "senderType" = \'bot\' AND type = \'image\' ' +
              'AND "mediaUrl" IS NOT NULL AND "createdAt" >= ?3 AND "createdAt" <= ?4 ' +
              'ORDER BY "createdAt" ASC LIMIT ?5',
            [tenantId, row.conversationId, fromIso, toIso, mediaUsage.mediaCount],
            d1,
          ).catch(() => []);
          mediaUsage.mediaItems = sanitizeKnowledgeMediaItems(
            msgMediaRows
              .filter((m) => Boolean(m.mediaUrl))
              .map((m, idx) => ({
                url: m.mediaUrl as string,
                caption: idx > 0 && m.body ? m.body.slice(0, 200) : undefined,
              })),
          );
        }
      }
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
        outputPreview:
          row.status === "error"
            ? sanitizeAiErrorForTenant(row.outputPreview)
            : row.outputPreview,
        conversationId: row.conversationId,
        contactName: row.contactName,
        userName: row.userId ? (userMap.get(row.userId) ?? null) : null,
        createdAt: row.createdAt,
        weight: row.weight != null ? Number(row.weight) : undefined,
        ...mediaUsage,
        ...cost,
      };
    }));

    const total = Number(totals?.totalCalls ?? 0);
    return {
      totalCalls: total,
      totalPromptTokens: Number(totals?.totalPromptTokens ?? 0),
      totalCandidatesTokens: Number(totals?.totalCandidatesTokens ?? 0),
      totalTokens: Number(totals?.totalTokens ?? 0),
      estimatedCostUsd,
      estimatedCostIdr,
      pricing,
      byFeature,
      dailyBreakdown,
      recentLogs,
      pagination: {
        page,
        pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / pageSize)),
      },
    };
  }

  const pgParams: unknown[] = [tenantId];
  const pgConds: string[] = ['l."tenantId" = $1', "l.feature != 'ai_insights_sandbox'"];
  if (range) {
    pgParams.push(range.startIso);
    pgConds.push(`l."createdAt" >= $${pgParams.length}`);
    pgParams.push(range.endIso);
    pgConds.push(`l."createdAt" < $${pgParams.length}`);
  }
  if (featureFilter) {
    pgParams.push(featureFilter);
    pgConds.push(`l.feature = $${pgParams.length}`);
  }
  if (statusFilter) {
    pgParams.push(statusFilter);
    pgConds.push(`l.status = $${pgParams.length}`);
  }
  let pgSearchJoin = "";
  if (searchFilter) {
    pgSearchJoin =
      'LEFT JOIN "Conversation" c ON c.id = l."conversationId" ' +
      'LEFT JOIN "Contact" ct ON ct.id = c."contactId" ' +
      'LEFT JOIN "User" u ON u.id = l."userId" ';
    pgParams.push(`%${searchFilter}%`);
    const pIdx = pgParams.length;
    pgConds.push(
      `(COALESCE(l."inputPreview", '') || ' ' || COALESCE(l."outputPreview", '') || ' ' || COALESCE(ct.name, '') || ' ' || COALESCE(u.name, '')) ILIKE $${pIdx}`,
    );
  }
  const pgWhere = pgConds.join(" AND ");

  const [totals, byFeatureRows, mappings, pricing] = await Promise.all([
    queryOne<{
      totalCalls: string;
      totalPromptTokens: string;
      totalCandidatesTokens: string;
      totalTokens: string;
    }>(
      'SELECT COUNT(*)::text AS "totalCalls", ' +
        'COALESCE(SUM(l."promptTokens"), 0)::text AS "totalPromptTokens", ' +
        'COALESCE(SUM(l."candidatesTokens"), 0)::text AS "totalCandidatesTokens", ' +
        'COALESCE(SUM(l."totalTokens"), 0)::text AS "totalTokens" ' +
        `FROM "AiUsageLog" l ${pgSearchJoin}WHERE ${pgWhere}`,
      pgParams,
    ),
    query<{
      feature: string;
      model: string;
      calls: string;
      promptTokens: string;
      candidatesTokens: string;
      totalTokens: string;
      snapshottedCostUsd?: string;
      snapshottedCostIdr?: string;
      legacyPromptTokens?: string;
      legacyCandidatesTokens?: string;
    }>(
      'SELECT l.feature, l.model, COUNT(*)::text AS calls, ' +
        'COALESCE(SUM(l."promptTokens"), 0)::text AS "promptTokens", ' +
        'COALESCE(SUM(l."candidatesTokens"), 0)::text AS "candidatesTokens", ' +
        'COALESCE(SUM(l."totalTokens"), 0)::text AS "totalTokens", ' +
        'COALESCE(SUM(CASE WHEN l."costUsd" IS NOT NULL THEN l."costUsd" ELSE 0 END), 0)::text AS "snapshottedCostUsd", ' +
        'COALESCE(SUM(CASE WHEN l."costIdr" IS NOT NULL THEN l."costIdr" ELSE 0 END), 0)::text AS "snapshottedCostIdr", ' +
        'COALESCE(SUM(CASE WHEN l."costUsd" IS NULL THEN l."promptTokens" ELSE 0 END), 0)::text AS "legacyPromptTokens", ' +
        'COALESCE(SUM(CASE WHEN l."costUsd" IS NULL THEN l."candidatesTokens" ELSE 0 END), 0)::text AS "legacyCandidatesTokens" ' +
        `FROM "AiUsageLog" l ${pgSearchJoin}WHERE ${pgWhere} ` +
        'GROUP BY l.feature, l.model ORDER BY "totalTokens" DESC',
      pgParams,
    ),
    listLlmModelMappings(),
    resolveEffectiveAiPricing(tenantId),
  ]);

  const dailyRaw = includeDailyBreakdown
    ? await query<{
        date: string;
        model: string;
        calls: string;
        promptTokens: string;
        candidatesTokens: string;
        totalTokens: string;
        snapshottedCostUsd?: string;
        snapshottedCostIdr?: string;
        legacyPromptTokens?: string;
        legacyCandidatesTokens?: string;
      }>(
        'SELECT to_char(l."createdAt" AT TIME ZONE \'Asia/Jakarta\', \'YYYY-MM-DD\') AS date, l.model, COUNT(*)::text AS calls, ' +
          'COALESCE(SUM(l."promptTokens"), 0)::text AS "promptTokens", ' +
          'COALESCE(SUM(l."candidatesTokens"), 0)::text AS "candidatesTokens", ' +
          'COALESCE(SUM(l."totalTokens"), 0)::text AS "totalTokens", ' +
          'COALESCE(SUM(CASE WHEN l."costUsd" IS NOT NULL THEN l."costUsd" ELSE 0 END), 0)::text AS "snapshottedCostUsd", ' +
          'COALESCE(SUM(CASE WHEN l."costIdr" IS NOT NULL THEN l."costIdr" ELSE 0 END), 0)::text AS "snapshottedCostIdr", ' +
          'COALESCE(SUM(CASE WHEN l."costUsd" IS NULL THEN l."promptTokens" ELSE 0 END), 0)::text AS "legacyPromptTokens", ' +
          'COALESCE(SUM(CASE WHEN l."costUsd" IS NULL THEN l."candidatesTokens" ELSE 0 END), 0)::text AS "legacyCandidatesTokens" ' +
          `FROM "AiUsageLog" l ${pgSearchJoin}WHERE ${pgWhere} ` +
          'GROUP BY date, l.model ORDER BY date DESC',
        pgParams,
      )
    : [];

  const byFeature = byFeatureRows.map((r) => {
    const promptTokens = Number(r.promptTokens);
    const candidatesTokens = Number(r.candidatesTokens);
    const masked = resolveMaskedModel(r.model, mappings);
    const hasSnapshotCols =
      r.snapshottedCostUsd !== undefined || r.legacyPromptTokens !== undefined;
    const legacyCost = estimateAiTokenCost(
      r.model,
      hasSnapshotCols ? Number(r.legacyPromptTokens ?? 0) : promptTokens,
      hasSnapshotCols ? Number(r.legacyCandidatesTokens ?? 0) : candidatesTokens,
      {
        ...masked,
        ...pricing,
      },
    );
    const estimatedCostUsd = Number(
      (Number(r.snapshottedCostUsd ?? 0) + legacyCost.estimatedCostUsd).toFixed(6),
    );
    const estimatedCostIdr = Math.round(
      Number(r.snapshottedCostIdr ?? 0) + legacyCost.estimatedCostIdr,
    );
    return {
      feature: r.feature,
      model: masked.displayName,
      calls: Number(r.calls),
      promptTokens,
      candidatesTokens,
      totalTokens: Number(r.totalTokens),
      estimatedCostUsd,
      estimatedCostIdr,
    };
  });

  const dailyMap = new Map<
    string,
    {
      date: string;
      calls: number;
      promptTokens: number;
      candidatesTokens: number;
      totalTokens: number;
      estimatedCostUsd: number;
      estimatedCostIdr: number;
    }
  >();
  for (const r of dailyRaw) {
    const promptTokens = Number(r.promptTokens);
    const candidatesTokens = Number(r.candidatesTokens);
    const masked = resolveMaskedModel(r.model, mappings);
    const hasSnapshotCols =
      r.snapshottedCostUsd !== undefined || r.legacyPromptTokens !== undefined;
    const legacyCost = estimateAiTokenCost(
      r.model,
      hasSnapshotCols ? Number(r.legacyPromptTokens ?? 0) : promptTokens,
      hasSnapshotCols ? Number(r.legacyCandidatesTokens ?? 0) : candidatesTokens,
      { ...masked, ...pricing },
    );
    const usd = Number(r.snapshottedCostUsd ?? 0) + legacyCost.estimatedCostUsd;
    const idr = Number(r.snapshottedCostIdr ?? 0) + legacyCost.estimatedCostIdr;
    const prev = dailyMap.get(r.date) ?? {
      date: r.date,
      calls: 0,
      promptTokens: 0,
      candidatesTokens: 0,
      totalTokens: 0,
      estimatedCostUsd: 0,
      estimatedCostIdr: 0,
    };
    prev.calls += Number(r.calls);
    prev.promptTokens += promptTokens;
    prev.candidatesTokens += candidatesTokens;
    prev.totalTokens += Number(r.totalTokens);
    prev.estimatedCostUsd = Number((prev.estimatedCostUsd + usd).toFixed(6));
    prev.estimatedCostIdr = Math.round(prev.estimatedCostIdr + idr);
    dailyMap.set(r.date, prev);
  }
  const dailyBreakdown = Array.from(dailyMap.values());

  const estimatedCostUsd = Number(
    byFeature.reduce((acc, item) => acc + item.estimatedCostUsd, 0).toFixed(6),
  );
  const estimatedCostIdr = byFeature.reduce((acc, item) => acc + item.estimatedCostIdr, 0);

  const logParams: unknown[] = [...pgParams, pageSize, offset];
  const pgLimitIdx = pgParams.length + 1;
  const pgOffsetIdx = pgParams.length + 2;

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
    costUsd?: number | null;
    costIdr?: number | null;
    weight?: number | null;
    pricingSnapshotJson?: string | null;
    createdAt: string;
  }>(
    'SELECT l.id, l.feature, l.model, l."promptTokens", l."candidatesTokens", l."totalTokens", ' +
      'l."latencyMs", l.status, l."errorMessage", ' +
      'COALESCE(l."inputPreview", msg_in.body) AS "inputPreview", ' +
      'COALESCE(l."outputPreview", msg_out.body) AS "outputPreview", ' +
      'l."conversationId", ct.name AS "contactName", u.name AS "userName", l."costUsd", l."costIdr", l.weight, l."pricingSnapshotJson", l."createdAt" ' +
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
      `WHERE ${pgWhere} ` +
      'ORDER BY l."createdAt" DESC ' +
      `LIMIT $${pgLimitIdx} OFFSET $${pgOffsetIdx}`,
    logParams,
  );

  const recentLogs = recentRows.map((row) => {
    const masked = resolveMaskedModel(row.model, mappings);
    const hasSnapshot = row.costUsd != null && row.costIdr != null;
    const cost = hasSnapshot
      ? { estimatedCostUsd: Number(row.costUsd), estimatedCostIdr: Number(row.costIdr) }
      : estimateAiTokenCost(row.model, row.promptTokens, row.candidatesTokens, {
          ...masked,
          ...pricing,
        });
    const { pricingSnapshotJson: _snap, ...safeRow } = row;
    void _snap;
    return {
      ...safeRow,
      model: masked.displayName,
      errorMessage: sanitizeAiErrorForTenant(row.errorMessage),
      outputPreview:
        row.status === "error"
          ? sanitizeAiErrorForTenant(row.outputPreview)
          : row.outputPreview,
      weight: row.weight != null ? Number(row.weight) : undefined,
      ...parseMediaUsageFromSnapshot(row.pricingSnapshotJson),
      ...cost,
    };
  });

  const total = Number(totals?.totalCalls ?? 0);
  return {
    totalCalls: total,
    totalPromptTokens: Number(totals?.totalPromptTokens ?? 0),
    totalCandidatesTokens: Number(totals?.totalCandidatesTokens ?? 0),
    totalTokens: Number(totals?.totalTokens ?? 0),
    estimatedCostUsd,
    estimatedCostIdr,
    pricing,
    byFeature,
    dailyBreakdown,
    recentLogs,
    pagination: {
      page,
      pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    },
  };
}
