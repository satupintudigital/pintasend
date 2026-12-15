import { query, queryOne } from "@/lib/db";
import { uuidv7 } from "@/lib/uuidv7";

export interface AiBotConfigRecord {
  tenantId: string;
  isActive: boolean;
  personaName: string;
  systemPrompt: string;
  escalationMessage: string;
  escalationKeywords: string[];
  channels: string[];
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
  const row = await queryOne<{
    tenantId: string;
    isActive: boolean;
    personaName: string;
    systemPrompt: string;
    escalationMessage: string;
    escalationKeywordsJson: string;
    channelsJson: string;
  }>(
    'SELECT "tenantId", "isActive", "personaName", "systemPrompt", "escalationMessage", "escalationKeywordsJson", "channelsJson" ' +
      'FROM "AiBotConfig" WHERE "tenantId" = $1 LIMIT 1',
    [tenantId],
  );
  if (!row) return { tenantId, ...DEFAULT_CONFIG };
  return {
    tenantId: row.tenantId,
    isActive: Boolean(row.isActive),
    personaName: row.personaName || DEFAULT_CONFIG.personaName,
    systemPrompt: row.systemPrompt || DEFAULT_CONFIG.systemPrompt,
    escalationMessage: row.escalationMessage || DEFAULT_CONFIG.escalationMessage,
    escalationKeywords: parseJsonStringArray(row.escalationKeywordsJson, DEFAULT_CONFIG.escalationKeywords),
    channels: parseJsonStringArray(row.channelsJson, DEFAULT_CONFIG.channels),
  };
}

export async function upsertAiBotConfig(
  tenantId: string,
  input: Partial<Omit<AiBotConfigRecord, "tenantId">>,
): Promise<AiBotConfigRecord> {
  const current = await getAiBotConfig(tenantId);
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
  };

  await query(
    'INSERT INTO "AiBotConfig" (id, "tenantId", "isActive", "personaName", "systemPrompt", "escalationMessage", "escalationKeywordsJson", "channelsJson") ' +
      "VALUES ($1, $2, $3, $4, $5, $6, $7, $8) " +
      'ON CONFLICT ("tenantId") DO UPDATE SET ' +
      '"isActive" = EXCLUDED."isActive", "personaName" = EXCLUDED."personaName", "systemPrompt" = EXCLUDED."systemPrompt", ' +
      '"escalationMessage" = EXCLUDED."escalationMessage", "escalationKeywordsJson" = EXCLUDED."escalationKeywordsJson", ' +
      '"channelsJson" = EXCLUDED."channelsJson", "updatedAt" = NOW()',
    [
      uuidv7(),
      tenantId,
      next.isActive,
      next.personaName,
      next.systemPrompt,
      next.escalationMessage,
      JSON.stringify(next.escalationKeywords),
      JSON.stringify(next.channels),
    ],
  );
  return next;
}

export async function listKnowledgeEntries(
  tenantId: string,
  onlyActive = false,
): Promise<KnowledgeEntryRecord[]> {
  const sql =
    'SELECT id, "tenantId", title, category, content, keywords, "isActive", "createdBy", "createdAt", "updatedAt" ' +
    'FROM "KnowledgeEntry" WHERE "tenantId" = $1' +
    (onlyActive ? ' AND "isActive" = true' : "") +
    ' ORDER BY "updatedAt" DESC LIMIT 200';
  return query<KnowledgeEntryRecord>(sql, [tenantId]);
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
  return row;
}

export async function deleteKnowledgeEntry(tenantId: string, id: string): Promise<void> {
  await query('DELETE FROM "KnowledgeEntry" WHERE id = $1 AND "tenantId" = $2', [id, tenantId]);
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

export async function getAiUsageSummary(tenantId: string) {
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

  const byFeature = await query<{
    feature: string;
    model: string;
    calls: string;
    totalTokens: string;
  }>(
    'SELECT feature, model, COUNT(*)::text AS calls, COALESCE(SUM("totalTokens"), 0)::text AS "totalTokens" ' +
      'FROM "AiUsageLog" WHERE "tenantId" = $1 ' +
      'GROUP BY feature, model ORDER BY "totalTokens" DESC',
    [tenantId],
  );

  return {
    totalCalls: Number(totals?.totalCalls ?? 0),
    totalPromptTokens: Number(totals?.totalPromptTokens ?? 0),
    totalCandidatesTokens: Number(totals?.totalCandidatesTokens ?? 0),
    totalTokens: Number(totals?.totalTokens ?? 0),
    byFeature: byFeature.map((r) => ({
      feature: r.feature,
      model: r.model,
      calls: Number(r.calls),
      totalTokens: Number(r.totalTokens),
    })),
  };
}
