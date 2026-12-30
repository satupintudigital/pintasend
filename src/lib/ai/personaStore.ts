import { kvDelete, kvGetRaw, kvPutRaw } from "@/lib/cache/kv";
import { query, queryOne } from "@/lib/db";
import { uuidv7 } from "@/lib/uuidv7";
import {
  MAX_PERSONAS_PER_TENANT,
  normalizeKeywordList,
  type AiPersonaRecord,
} from "./personaRouting";
import {
  normalizeFallbackMediaType,
  parseFallbackButtons,
  sanitizeFallbackButtons,
  type FallbackButtonItem,
  type FallbackMediaType,
  type FallbackWhatsappMode,
} from "./buttonFallback";

const PERSONA_CACHE_TTL_S = 3600;
const listCacheKey = (tenantId: string) => `tenant:cfg:${tenantId}:ai_personas`;
const itemCacheKey = (tenantId: string, id: string) => `tenant:cfg:${tenantId}:ai_persona:${id}`;

export interface PersonaInput {
  name?: string;
  systemPrompt?: string;
  escalationMessage?: string;
  escalationKeywords?: string[];
  triggerKeywords?: string[];
  kbCategories?: string[];
  kbEntryIds?: string[];
  fallbackMenuEnabled?: boolean;
  fallbackMenuGreeting?: string;
  fallbackMenuMediaUrl?: string | null;
  fallbackMenuMediaType?: FallbackMediaType | null;
  fallbackButtons?: FallbackButtonItem[];
  fallbackWhatsappMode?: FallbackWhatsappMode;
  templateKey?: string | null;
  enabledIntegrations?: string[];
  isActive?: boolean;
}

interface PersonaRow {
  id: string;
  tenantId: string;
  name: string;
  systemPrompt: string;
  escalationMessage: string;
  escalationKeywordsJson: string;
  triggerKeywordsJson: string;
  kbCategoriesJson: string;
  kbEntryIdsJson: string;
  fallbackMenuEnabled: boolean | number;
  fallbackMenuGreeting: string;
  fallbackMenuMediaUrl: string | null;
  fallbackMenuMediaType: string | null;
  fallbackButtonsJson: string;
  fallbackWhatsappMode: string;
  templateKey?: string | null;
  enabledIntegrationsJson?: string;
  isActive: boolean | number;
  createdAt: string | Date;
  updatedAt: string | Date;
}

const DEFAULTS = {
  escalationMessage:
    "Mohon tunggu sebentar, saya hubungkan percakapan ini ke tim kami agar dapat dibantu lebih lanjut.",
  escalationKeywords: ["cs", "admin", "operator", "manusia", "komplain"],
  fallbackMenuGreeting: "",
  fallbackWhatsappMode: "text_menu" as FallbackWhatsappMode,
};

const SELECT_COLUMNS =
  'id, "tenantId", name, "systemPrompt", "escalationMessage", "escalationKeywordsJson", "triggerKeywordsJson", ' +
  '"kbCategoriesJson", "kbEntryIdsJson", "fallbackMenuEnabled", "fallbackMenuGreeting", "fallbackMenuMediaUrl", ' +
  '"fallbackMenuMediaType", "fallbackButtonsJson", "fallbackWhatsappMode", "templateKey", "enabledIntegrationsJson", "isActive", "createdAt", "updatedAt"';

function parseStringArray(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

function toIso(value: string | Date): string {
  return value instanceof Date ? value.toISOString() : value;
}

function mapRow(row: PersonaRow): AiPersonaRecord {
  return {
    id: row.id,
    tenantId: row.tenantId,
    name: row.name,
    systemPrompt: row.systemPrompt,
    escalationMessage: row.escalationMessage,
    escalationKeywords: parseStringArray(row.escalationKeywordsJson),
    triggerKeywords: parseStringArray(row.triggerKeywordsJson),
    kbCategories: parseStringArray(row.kbCategoriesJson),
    kbEntryIds: parseStringArray(row.kbEntryIdsJson),
    fallbackMenuEnabled: Boolean(row.fallbackMenuEnabled),
    fallbackMenuGreeting: row.fallbackMenuGreeting ?? "",
    fallbackMenuMediaUrl: row.fallbackMenuMediaUrl ?? null,
    fallbackMenuMediaType: normalizeFallbackMediaType(
      row.fallbackMenuMediaType === "video" || row.fallbackMenuMediaType === "document"
        ? row.fallbackMenuMediaType
        : row.fallbackMenuMediaType
          ? "image"
          : null,
    ),
    fallbackButtons: parseFallbackButtons(row.fallbackButtonsJson),
    fallbackWhatsappMode: row.fallbackWhatsappMode === "poll" ? "poll" : "text_menu",
    templateKey: row.templateKey ?? null,
    enabledIntegrations: parseStringArray(row.enabledIntegrationsJson),
    isActive: Boolean(row.isActive),
    createdAt: toIso(row.createdAt),
    updatedAt: toIso(row.updatedAt),
  };
}

export async function listPersonas(tenantId: string, onlyActive = false): Promise<AiPersonaRecord[]> {
  const cached = await kvGetRaw(listCacheKey(tenantId));
  if (cached) {
    try {
      const parsed = JSON.parse(cached) as AiPersonaRecord[];
      if (Array.isArray(parsed)) {
        return onlyActive ? parsed.filter((p) => p.isActive) : parsed;
      }
    } catch {}
  }
  const rows = await query<PersonaRow>(
    `SELECT ${SELECT_COLUMNS} FROM "AiPersona" WHERE "tenantId" = $1 ORDER BY "createdAt" ASC, id ASC LIMIT 100`,
    [tenantId],
  );
  const personas = rows.map(mapRow);
  await kvPutRaw(listCacheKey(tenantId), JSON.stringify(personas), PERSONA_CACHE_TTL_S).catch(() => {});
  return onlyActive ? personas.filter((p) => p.isActive) : personas;
}

export async function getPersona(tenantId: string, id: string): Promise<AiPersonaRecord | null> {
  if (!id) return null;
  const cached = await kvGetRaw(itemCacheKey(tenantId, id));
  if (cached !== null) {
    if (cached === "null") return null;
    try {
      return JSON.parse(cached) as AiPersonaRecord;
    } catch {}
  }
  const row = await queryOne<PersonaRow>(
    `SELECT ${SELECT_COLUMNS} FROM "AiPersona" WHERE id = $1 AND "tenantId" = $2 LIMIT 1`,
    [id, tenantId],
  );
  if (!row) {
    await kvPutRaw(itemCacheKey(tenantId, id), "null", 300).catch(() => {});
    return null;
  }
  const persona = mapRow(row);
  await kvPutRaw(itemCacheKey(tenantId, id), JSON.stringify(persona), PERSONA_CACHE_TTL_S).catch(() => {});
  return persona;
}

export async function invalidatePersonaCache(tenantId: string, id?: string): Promise<void> {
  await kvDelete(listCacheKey(tenantId)).catch(() => {});
  if (id) await kvDelete(itemCacheKey(tenantId, id)).catch(() => {});
}

function buildRecord(
  tenantId: string,
  id: string,
  input: PersonaInput,
  existing?: AiPersonaRecord,
): AiPersonaRecord {
  const now = new Date().toISOString();
  const name = input.name !== undefined ? input.name.trim() : (existing?.name ?? "");
  const systemPrompt =
    input.systemPrompt !== undefined ? input.systemPrompt.trim() : (existing?.systemPrompt ?? "");
  if (!name || !systemPrompt) throw new Error("INVALID_PERSONA");
  const mediaTypeRaw =
    input.fallbackMenuMediaType !== undefined
      ? input.fallbackMenuMediaType
      : (existing?.fallbackMenuMediaType ?? null);
  return {
    id,
    tenantId,
    name: name.slice(0, 80),
    systemPrompt: systemPrompt.slice(0, 8000),
    escalationMessage:
      input.escalationMessage !== undefined
        ? input.escalationMessage.trim()
        : (existing?.escalationMessage ?? DEFAULTS.escalationMessage),
    escalationKeywords: normalizeKeywordList(
      input.escalationKeywords !== undefined
        ? input.escalationKeywords
        : (existing?.escalationKeywords ?? DEFAULTS.escalationKeywords),
    ),
    triggerKeywords: normalizeKeywordList(
      input.triggerKeywords !== undefined ? input.triggerKeywords : (existing?.triggerKeywords ?? []),
    ),
    kbCategories: (input.kbCategories !== undefined ? input.kbCategories : (existing?.kbCategories ?? []))
      .map((c) => c.trim())
      .filter(Boolean),
    kbEntryIds: (input.kbEntryIds !== undefined ? input.kbEntryIds : (existing?.kbEntryIds ?? []))
      .map((c) => c.trim())
      .filter(Boolean),
    fallbackMenuEnabled:
      input.fallbackMenuEnabled !== undefined
        ? input.fallbackMenuEnabled
        : (existing?.fallbackMenuEnabled ?? false),
    fallbackMenuGreeting:
      input.fallbackMenuGreeting !== undefined
        ? input.fallbackMenuGreeting.trim().slice(0, 500)
        : (existing?.fallbackMenuGreeting ?? DEFAULTS.fallbackMenuGreeting),
    fallbackMenuMediaUrl:
      input.fallbackMenuMediaUrl !== undefined
        ? input.fallbackMenuMediaUrl?.trim() || null
        : (existing?.fallbackMenuMediaUrl ?? null),
    fallbackMenuMediaType: mediaTypeRaw,
    fallbackButtons: sanitizeFallbackButtons(
      input.fallbackButtons !== undefined ? input.fallbackButtons : (existing?.fallbackButtons ?? []),
    ),
    fallbackWhatsappMode:
      input.fallbackWhatsappMode !== undefined
        ? input.fallbackWhatsappMode
        : (existing?.fallbackWhatsappMode ?? DEFAULTS.fallbackWhatsappMode),
    templateKey:
      input.templateKey !== undefined
        ? input.templateKey?.trim() || null
        : (existing?.templateKey ?? null),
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
        : (existing?.enabledIntegrations ?? []),
    isActive: input.isActive !== undefined ? input.isActive : (existing?.isActive ?? true),
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  };
}

export async function createPersona(tenantId: string, input: PersonaInput): Promise<AiPersonaRecord> {
  const existingList = await listPersonas(tenantId);
  if (existingList.length >= MAX_PERSONAS_PER_TENANT) throw new Error("PERSONA_LIMIT");
  const id = uuidv7();
  const record = buildRecord(tenantId, id, input);
  const now = new Date().toISOString();
  await query(
    'INSERT INTO "AiPersona" (id, "tenantId", name, "systemPrompt", "escalationMessage", "escalationKeywordsJson", ' +
      '"triggerKeywordsJson", "kbCategoriesJson", "kbEntryIdsJson", "fallbackMenuEnabled", "fallbackMenuGreeting", ' +
      '"fallbackMenuMediaUrl", "fallbackMenuMediaType", "fallbackButtonsJson", "fallbackWhatsappMode", "templateKey", "enabledIntegrationsJson", "isActive", ' +
      '"createdAt", "updatedAt") VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20)',
    [
      record.id,
      record.tenantId,
      record.name,
      record.systemPrompt,
      record.escalationMessage,
      JSON.stringify(record.escalationKeywords),
      JSON.stringify(record.triggerKeywords),
      JSON.stringify(record.kbCategories),
      JSON.stringify(record.kbEntryIds),
      record.fallbackMenuEnabled,
      record.fallbackMenuGreeting,
      record.fallbackMenuMediaUrl,
      record.fallbackMenuMediaType,
      JSON.stringify(record.fallbackButtons),
      record.fallbackWhatsappMode,
      record.templateKey ?? null,
      JSON.stringify(record.enabledIntegrations ?? []),
      record.isActive,
      now,
      now,
    ],
  );
  await invalidatePersonaCache(tenantId, id);
  return record;
}

export async function updatePersona(
  tenantId: string,
  id: string,
  patch: PersonaInput,
): Promise<AiPersonaRecord | null> {
  const current = await getPersona(tenantId, id);
  if (!current) return null;
  const record = buildRecord(tenantId, id, patch, current);
  await query(
    'UPDATE "AiPersona" SET name = $1, "systemPrompt" = $2, "escalationMessage" = $3, ' +
      '"escalationKeywordsJson" = $4, "triggerKeywordsJson" = $5, "kbCategoriesJson" = $6, "kbEntryIdsJson" = $7, ' +
      '"fallbackMenuEnabled" = $8, "fallbackMenuGreeting" = $9, "fallbackMenuMediaUrl" = $10, ' +
      '"fallbackMenuMediaType" = $11, "fallbackButtonsJson" = $12, "fallbackWhatsappMode" = $13, ' +
      '"templateKey" = $14, "enabledIntegrationsJson" = $15, "isActive" = $16, "updatedAt" = $17 WHERE id = $18 AND "tenantId" = $19',
    [
      record.name,
      record.systemPrompt,
      record.escalationMessage,
      JSON.stringify(record.escalationKeywords),
      JSON.stringify(record.triggerKeywords),
      JSON.stringify(record.kbCategories),
      JSON.stringify(record.kbEntryIds),
      record.fallbackMenuEnabled,
      record.fallbackMenuGreeting,
      record.fallbackMenuMediaUrl,
      record.fallbackMenuMediaType,
      JSON.stringify(record.fallbackButtons),
      record.fallbackWhatsappMode,
      record.templateKey ?? null,
      JSON.stringify(record.enabledIntegrations ?? []),
      record.isActive,
      record.updatedAt,
      id,
      tenantId,
    ],
  );
  await invalidatePersonaCache(tenantId, id);
  return record;
}

export async function deletePersona(tenantId: string, id: string): Promise<boolean> {
  const rows = await query<{ id: string }>(
    'DELETE FROM "AiPersona" WHERE id = $1 AND "tenantId" = $2 RETURNING id',
    [id, tenantId],
  );
  if (rows.length === 0) return false;
  await invalidatePersonaCache(tenantId, id);
  return true;
}
