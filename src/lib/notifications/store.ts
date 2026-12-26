import { hashApiKey } from "@/lib/apiKeys";
import { queryD1, queryD1One } from "@/lib/d1";
import { query, queryOne } from "@/lib/db";
import { uuidv7 } from "@/lib/uuidv7";
import {
  SENSITIVE_PRESET_KEYS,
  type NotificationCategory,
  type NotificationPresetKey,
  type NotificationTargetMode,
  type TemplateVariable,
} from "./presets";
import { extractTemplateVariables, isValidSlug, MAX_TEMPLATE_VARS } from "./templateEngine";

export const WEBHOOK_TOKEN_PREFIX = "whk_";

export interface NotificationTemplateRecord {
  id: string;
  tenantId: string;
  slug: string;
  name: string;
  presetKey: NotificationPresetKey;
  category: NotificationCategory;
  bodyTemplate: string;
  variables: TemplateVariable[];
  targetMode: NotificationTargetMode;
  defaultTarget: string | null;
  defaultDeviceId: string | null;
  mentions: string[];
  isSensitive: boolean;
  aiFollowUpEnabled: boolean;
  aiPersonaId: string | null;
  aiContextTemplate: string | null;
  webhookTokenPrefix: string;
  isActive: boolean;
  lastTriggeredAt: string | null;
  triggerCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface NotificationTemplateInput {
  slug: string;
  name: string;
  presetKey?: NotificationPresetKey;
  category?: NotificationCategory;
  bodyTemplate: string;
  variables?: TemplateVariable[];
  targetMode?: NotificationTargetMode;
  defaultTarget?: string | null;
  defaultDeviceId?: string | null;
  mentions?: string[];
  isSensitive?: boolean;
  aiFollowUpEnabled?: boolean;
  aiPersonaId?: string | null;
  aiContextTemplate?: string | null;
  isActive?: boolean;
}

interface DbRow {
  id: string;
  tenantId: string;
  slug: string;
  name: string;
  presetKey: string;
  category: string;
  bodyTemplate: string;
  variablesJson: string;
  targetMode: string;
  defaultTarget: string | null;
  defaultDeviceId: string | null;
  mentionsJson: string;
  isSensitive: boolean | number;
  aiFollowUpEnabled: boolean | number;
  aiPersonaId: string | null;
  aiContextTemplate: string | null;
  webhookTokenPrefix: string;
  isActive: boolean | number;
  lastTriggeredAt: string | Date | null;
  triggerCount: number;
  createdAt: string | Date;
  updatedAt: string | Date;
}

const SELECT_COLS =
  'id, "tenantId", slug, name, "presetKey", category, "bodyTemplate", "variablesJson", ' +
  '"targetMode", "defaultTarget", "defaultDeviceId", "mentionsJson", "isSensitive", ' +
  '"aiFollowUpEnabled", "aiPersonaId", "aiContextTemplate", "webhookTokenPrefix", ' +
  '"isActive", "lastTriggeredAt", "triggerCount", "createdAt", "updatedAt"';

const SELECT_COLS_WITH_HASH = `${SELECT_COLS}, "webhookTokenHash"`;

const D1_SELECT_COLS =
  "id, tenantId, slug, name, presetKey, category, bodyTemplate, variablesJson, " +
  "targetMode, defaultTarget, defaultDeviceId, mentionsJson, isSensitive, " +
  "aiFollowUpEnabled, aiPersonaId, aiContextTemplate, webhookTokenPrefix, " +
  "isActive, lastTriggeredAt, triggerCount, createdAt, updatedAt";

interface DbRowWithHash extends DbRow {
  webhookTokenHash: string;
}

function toIso(v: string | Date | null | undefined): string | null {
  if (!v) return null;
  return v instanceof Date ? v.toISOString() : v;
}

function parseJsonArray<T>(raw: string | null | undefined): T[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

function mapRow(row: DbRow): NotificationTemplateRecord {
  const isSensitive = Boolean(row.isSensitive);
  return {
    id: row.id,
    tenantId: row.tenantId,
    slug: row.slug,
    name: row.name,
    presetKey: row.presetKey as NotificationPresetKey,
    category: row.category as NotificationCategory,
    bodyTemplate: row.bodyTemplate,
    variables: parseJsonArray<TemplateVariable>(row.variablesJson),
    targetMode: row.targetMode as NotificationTargetMode,
    defaultTarget: row.defaultTarget ?? null,
    defaultDeviceId: row.defaultDeviceId ?? null,
    mentions: parseJsonArray<string>(row.mentionsJson),
    isSensitive,
    aiFollowUpEnabled: isSensitive ? false : Boolean(row.aiFollowUpEnabled),
    aiPersonaId: isSensitive ? null : (row.aiPersonaId ?? null),
    aiContextTemplate: isSensitive ? null : (row.aiContextTemplate ?? null),
    webhookTokenPrefix: row.webhookTokenPrefix,
    isActive: Boolean(row.isActive),
    lastTriggeredAt: toIso(row.lastTriggeredAt),
    triggerCount: Number(row.triggerCount ?? 0),
    createdAt: toIso(row.createdAt) ?? "",
    updatedAt: toIso(row.updatedAt) ?? "",
  };
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

export async function generateWebhookToken(): Promise<{
  rawToken: string;
  tokenHash: string;
  tokenPrefix: string;
}> {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  const rawToken = `${WEBHOOK_TOKEN_PREFIX}${toBase64Url(bytes)}`;
  const tokenHash = await hashApiKey(rawToken);
  return { rawToken, tokenHash, tokenPrefix: rawToken.slice(0, WEBHOOK_TOKEN_PREFIX.length + 8) };
}

function sanitizeVariables(bodyTemplate: string, inputVars?: TemplateVariable[]): TemplateVariable[] {
  const detected = extractTemplateVariables(bodyTemplate);
  const byKey = new Map(
    (inputVars ?? [])
      .filter((v) => v && typeof v.key === "string" && /^[a-zA-Z0-9_]+$/.test(v.key))
      .map((v) => [
        v.key,
        {
          key: v.key,
          sample: typeof v.sample === "string" ? v.sample.slice(0, 200) : "",
          required: Boolean(v.required),
        },
      ]),
  );
  return detected.slice(0, MAX_TEMPLATE_VARS).map(
    (key) => byKey.get(key) ?? { key, sample: "", required: false },
  );
}

function sanitizeMentions(mentions?: string[]): string[] {
  if (!Array.isArray(mentions)) return [];
  return mentions
    .map((m) => (typeof m === "string" ? m.replace(/\D/g, "") : ""))
    .filter((d) => d.length >= 8 && d.length <= 15)
    .slice(0, 20);
}

function resolveSensitivityAndAi(input: {
  presetKey: NotificationPresetKey;
  isSensitive?: boolean;
  aiFollowUpEnabled?: boolean;
  aiPersonaId?: string | null;
  aiContextTemplate?: string | null;
}) {
  const isSensitive = Boolean(input.isSensitive) || SENSITIVE_PRESET_KEYS.has(input.presetKey);
  if (isSensitive) {
    return {
      isSensitive: true,
      aiFollowUpEnabled: false,
      aiPersonaId: null,
      aiContextTemplate: null,
    };
  }
  const aiFollowUpEnabled = Boolean(input.aiFollowUpEnabled);
  return {
    isSensitive: false,
    aiFollowUpEnabled,
    aiPersonaId: aiFollowUpEnabled && input.aiPersonaId?.trim() ? input.aiPersonaId.trim() : null,
    aiContextTemplate:
      aiFollowUpEnabled && input.aiContextTemplate?.trim()
        ? input.aiContextTemplate.trim().slice(0, 300)
        : null,
  };
}

async function cloneRowToD1(row: DbRowWithHash): Promise<void> {
  try {
    await queryD1(
      "INSERT OR REPLACE INTO NotificationTemplate (" +
        "id, tenantId, slug, name, presetKey, category, bodyTemplate, variablesJson, " +
        "targetMode, defaultTarget, defaultDeviceId, mentionsJson, " +
        "isSensitive, aiFollowUpEnabled, aiPersonaId, aiContextTemplate, " +
        "webhookTokenHash, webhookTokenPrefix, isActive, lastTriggeredAt, triggerCount, createdAt, updatedAt" +
        ") VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
      [
        row.id,
        row.tenantId,
        row.slug,
        row.name,
        row.presetKey,
        row.category,
        row.bodyTemplate,
        row.variablesJson,
        row.targetMode,
        row.defaultTarget ?? null,
        row.defaultDeviceId ?? null,
        row.mentionsJson,
        row.isSensitive ? 1 : 0,
        row.aiFollowUpEnabled ? 1 : 0,
        row.aiPersonaId ?? null,
        row.aiContextTemplate ?? null,
        row.webhookTokenHash,
        row.webhookTokenPrefix,
        row.isActive ? 1 : 0,
        toIso(row.lastTriggeredAt),
        Number(row.triggerCount ?? 0),
        toIso(row.createdAt) ?? new Date().toISOString(),
        toIso(row.updatedAt) ?? new Date().toISOString(),
      ],
    );
  } catch (e) {
    console.error("notifications/store: clone D1 gagal, D1 stale:", e);
  }
}

async function getNeonTemplateById(
  tenantId: string,
  id: string,
): Promise<DbRowWithHash | null> {
  if (!id) return null;
  const row = await queryOne<DbRowWithHash>(
    `SELECT ${SELECT_COLS_WITH_HASH} FROM "NotificationTemplate" WHERE id = $1 AND "tenantId" = $2 LIMIT 1`,
    [id, tenantId],
  );
  return row ?? null;
}

// Semua jalur baca memakai D1 (pintasend-auth) → 0 koneksi Neon di hot path.
export async function listNotificationTemplates(tenantId: string): Promise<NotificationTemplateRecord[]> {
  const rows = await queryD1<DbRow>(
    `SELECT ${D1_SELECT_COLS} FROM NotificationTemplate WHERE tenantId = ? ORDER BY createdAt DESC LIMIT 100`,
    [tenantId],
  );
  return rows.map(mapRow);
}

export async function getNotificationTemplateById(
  tenantId: string,
  id: string,
): Promise<NotificationTemplateRecord | null> {
  if (!id) return null;
  const row = await queryD1One<DbRow>(
    `SELECT ${D1_SELECT_COLS} FROM NotificationTemplate WHERE id = ? AND tenantId = ? LIMIT 1`,
    [id, tenantId],
  );
  return row ? mapRow(row) : null;
}

export async function getNotificationTemplateBySlug(
  tenantId: string,
  slug: string,
): Promise<NotificationTemplateRecord | null> {
  if (!slug) return null;
  const row = await queryD1One<DbRow>(
    `SELECT ${D1_SELECT_COLS} FROM NotificationTemplate WHERE tenantId = ? AND slug = ? LIMIT 1`,
    [tenantId, slug],
  );
  return row ? mapRow(row) : null;
}

export async function getNotificationTemplateByWebhookToken(
  rawToken: string,
): Promise<NotificationTemplateRecord | null> {
  const token = rawToken.trim();
  if (!token.startsWith(WEBHOOK_TOKEN_PREFIX) || token.length < 24) return null;
  const tokenHash = await hashApiKey(token);
  const row = await queryD1One<DbRow>(
    `SELECT ${D1_SELECT_COLS} FROM NotificationTemplate WHERE webhookTokenHash = ? LIMIT 1`,
    [tokenHash],
  );
  return row ? mapRow(row) : null;
}

export async function createNotificationTemplate(
  tenantId: string,
  input: NotificationTemplateInput,
): Promise<{ template: NotificationTemplateRecord; webhookToken: string }> {
  const slug = input.slug.trim().toLowerCase();
  if (!isValidSlug(slug)) throw new Error("INVALID_SLUG");
  const name = input.name.trim().slice(0, 100);
  const bodyTemplate = input.bodyTemplate.trim().slice(0, 4000);
  if (!name || !bodyTemplate) throw new Error("INVALID_TEMPLATE");

  const presetKey: NotificationPresetKey = input.presetKey ?? "custom";
  const category: NotificationCategory = input.category ?? "alert";
  const targetMode: NotificationTargetMode = input.targetMode ?? "number";
  const defaultTarget =
    targetMode === "dynamic" ? null : (input.defaultTarget?.trim() || null);
  if (targetMode !== "dynamic" && !defaultTarget) throw new Error("INVALID_TARGET");
  const variables = sanitizeVariables(bodyTemplate, input.variables);
  const mentions = sanitizeMentions(input.mentions);
  const ai = resolveSensitivityAndAi({
    presetKey,
    isSensitive: input.isSensitive,
    aiFollowUpEnabled: input.aiFollowUpEnabled,
    aiPersonaId: input.aiPersonaId,
    aiContextTemplate: input.aiContextTemplate,
  });
  const token = await generateWebhookToken();
  const id = uuidv7();

  const row = await queryOne<DbRowWithHash>(
    `INSERT INTO "NotificationTemplate" (
      id, "tenantId", slug, name, "presetKey", category, "bodyTemplate", "variablesJson",
      "targetMode", "defaultTarget", "defaultDeviceId", "mentionsJson",
      "isSensitive", "aiFollowUpEnabled", "aiPersonaId", "aiContextTemplate",
      "webhookTokenHash", "webhookTokenPrefix", "isActive"
    ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)
    RETURNING ${SELECT_COLS_WITH_HASH}`,
    [
      id,
      tenantId,
      slug,
      name,
      presetKey,
      category,
      bodyTemplate,
      JSON.stringify(variables),
      targetMode,
      defaultTarget,
      input.defaultDeviceId?.trim() || null,
      JSON.stringify(mentions),
      ai.isSensitive,
      ai.aiFollowUpEnabled,
      ai.aiPersonaId,
      ai.aiContextTemplate,
      token.tokenHash,
      token.tokenPrefix,
      input.isActive ?? true,
    ],
  );
  if (!row) throw new Error("CREATE_FAILED");
  await cloneRowToD1(row);
  return { template: mapRow(row), webhookToken: token.rawToken };
}

export async function updateNotificationTemplate(
  tenantId: string,
  id: string,
  input: Partial<NotificationTemplateInput>,
): Promise<NotificationTemplateRecord | null> {
  const existingRow = await getNeonTemplateById(tenantId, id);
  if (!existingRow) return null;
  const existing = mapRow(existingRow);

  const slug = input.slug !== undefined ? input.slug.trim().toLowerCase() : existing.slug;
  if (!isValidSlug(slug)) throw new Error("INVALID_SLUG");
  const name = (input.name !== undefined ? input.name : existing.name).trim().slice(0, 100);
  const bodyTemplate = (
    input.bodyTemplate !== undefined ? input.bodyTemplate : existing.bodyTemplate
  )
    .trim()
    .slice(0, 4000);
  if (!name || !bodyTemplate) throw new Error("INVALID_TEMPLATE");

  const presetKey = input.presetKey ?? existing.presetKey;
  const category = input.category ?? existing.category;
  const targetMode = input.targetMode ?? existing.targetMode;
  const defaultTarget =
    targetMode === "dynamic"
      ? null
      : input.defaultTarget !== undefined
        ? input.defaultTarget?.trim() || null
        : existing.defaultTarget;
  if (targetMode !== "dynamic" && !defaultTarget) throw new Error("INVALID_TARGET");
  const defaultDeviceId =
    input.defaultDeviceId !== undefined
      ? input.defaultDeviceId?.trim() || null
      : existing.defaultDeviceId;
  const variables = sanitizeVariables(
    bodyTemplate,
    input.variables !== undefined ? input.variables : existing.variables,
  );
  const mentions =
    input.mentions !== undefined ? sanitizeMentions(input.mentions) : existing.mentions;
  const ai = resolveSensitivityAndAi({
    presetKey,
    isSensitive: input.isSensitive !== undefined ? input.isSensitive : existing.isSensitive,
    aiFollowUpEnabled:
      input.aiFollowUpEnabled !== undefined ? input.aiFollowUpEnabled : existing.aiFollowUpEnabled,
    aiPersonaId: input.aiPersonaId !== undefined ? input.aiPersonaId : existing.aiPersonaId,
    aiContextTemplate:
      input.aiContextTemplate !== undefined ? input.aiContextTemplate : existing.aiContextTemplate,
  });

  const row = await queryOne<DbRowWithHash>(
    `UPDATE "NotificationTemplate" SET
      slug = $3, name = $4, "presetKey" = $5, category = $6, "bodyTemplate" = $7,
      "variablesJson" = $8, "targetMode" = $9, "defaultTarget" = $10, "defaultDeviceId" = $11,
      "mentionsJson" = $12, "isSensitive" = $13, "aiFollowUpEnabled" = $14, "aiPersonaId" = $15,
      "aiContextTemplate" = $16, "isActive" = $17, "updatedAt" = NOW()
    WHERE id = $1 AND "tenantId" = $2
    RETURNING ${SELECT_COLS_WITH_HASH}`,
    [
      id,
      tenantId,
      slug,
      name,
      presetKey,
      category,
      bodyTemplate,
      JSON.stringify(variables),
      targetMode,
      defaultTarget,
      defaultDeviceId,
      JSON.stringify(mentions),
      ai.isSensitive,
      ai.aiFollowUpEnabled,
      ai.aiPersonaId,
      ai.aiContextTemplate,
      input.isActive !== undefined ? input.isActive : existing.isActive,
    ],
  );
  if (!row) return null;
  await cloneRowToD1(row);
  return mapRow(row);
}

export async function rotateNotificationWebhookToken(
  tenantId: string,
  id: string,
): Promise<{ template: NotificationTemplateRecord; webhookToken: string } | null> {
  const token = await generateWebhookToken();
  const row = await queryOne<DbRowWithHash>(
    `UPDATE "NotificationTemplate" SET
      "webhookTokenHash" = $3, "webhookTokenPrefix" = $4, "updatedAt" = NOW()
    WHERE id = $1 AND "tenantId" = $2
    RETURNING ${SELECT_COLS_WITH_HASH}`,
    [id, tenantId, token.tokenHash, token.tokenPrefix],
  );
  if (!row) return null;
  await cloneRowToD1(row);
  return { template: mapRow(row), webhookToken: token.rawToken };
}

export async function deleteNotificationTemplate(tenantId: string, id: string): Promise<boolean> {
  const row = await queryOne<{ id: string }>(
    'DELETE FROM "NotificationTemplate" WHERE id = $1 AND "tenantId" = $2 RETURNING id',
    [id, tenantId],
  );
  if (!row) return false;
  try {
    await queryD1("DELETE FROM NotificationTemplate WHERE id = ? AND tenantId = ?", [
      id,
      tenantId,
    ]);
  } catch (e) {
    console.error("notifications/store: delete D1 gagal, D1 stale:", e);
  }
  return true;
}

// Telemetri trigger hanya di D1 (sama seperti ApiKey.lastUsedAt) → 0 Neon write.
export async function recordNotificationTrigger(id: string): Promise<void> {
  await queryD1(
    "UPDATE NotificationTemplate SET lastTriggeredAt = ?, triggerCount = triggerCount + 1 WHERE id = ?",
    [new Date().toISOString(), id],
  ).catch(() => {});
}
