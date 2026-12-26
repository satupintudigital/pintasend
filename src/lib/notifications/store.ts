import { hashApiKey } from "@/lib/apiKeys";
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

export async function listNotificationTemplates(tenantId: string): Promise<NotificationTemplateRecord[]> {
  const rows = await query<DbRow>(
    `SELECT ${SELECT_COLS} FROM "NotificationTemplate" WHERE "tenantId" = $1 ORDER BY "createdAt" DESC LIMIT 100`,
    [tenantId],
  );
  return rows.map(mapRow);
}

export async function getNotificationTemplateById(
  tenantId: string,
  id: string,
): Promise<NotificationTemplateRecord | null> {
  if (!id) return null;
  const row = await queryOne<DbRow>(
    `SELECT ${SELECT_COLS} FROM "NotificationTemplate" WHERE id = $1 AND "tenantId" = $2 LIMIT 1`,
    [id, tenantId],
  );
  return row ? mapRow(row) : null;
}

export async function getNotificationTemplateBySlug(
  tenantId: string,
  slug: string,
): Promise<NotificationTemplateRecord | null> {
  if (!slug) return null;
  const row = await queryOne<DbRow>(
    `SELECT ${SELECT_COLS} FROM "NotificationTemplate" WHERE "tenantId" = $1 AND slug = $2 LIMIT 1`,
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
  const row = await queryOne<DbRow>(
    `SELECT ${SELECT_COLS} FROM "NotificationTemplate" WHERE "webhookTokenHash" = $1 LIMIT 1`,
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

  const row = await queryOne<DbRow>(
    `INSERT INTO "NotificationTemplate" (
      id, "tenantId", slug, name, "presetKey", category, "bodyTemplate", "variablesJson",
      "targetMode", "defaultTarget", "defaultDeviceId", "mentionsJson",
      "isSensitive", "aiFollowUpEnabled", "aiPersonaId", "aiContextTemplate",
      "webhookTokenHash", "webhookTokenPrefix", "isActive"
    ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)
    RETURNING ${SELECT_COLS}`,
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
  return { template: mapRow(row), webhookToken: token.rawToken };
}

export async function updateNotificationTemplate(
  tenantId: string,
  id: string,
  input: Partial<NotificationTemplateInput>,
): Promise<NotificationTemplateRecord | null> {
  const existing = await getNotificationTemplateById(tenantId, id);
  if (!existing) return null;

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

  const row = await queryOne<DbRow>(
    `UPDATE "NotificationTemplate" SET
      slug = $3, name = $4, "presetKey" = $5, category = $6, "bodyTemplate" = $7,
      "variablesJson" = $8, "targetMode" = $9, "defaultTarget" = $10, "defaultDeviceId" = $11,
      "mentionsJson" = $12, "isSensitive" = $13, "aiFollowUpEnabled" = $14, "aiPersonaId" = $15,
      "aiContextTemplate" = $16, "isActive" = $17, "updatedAt" = NOW()
    WHERE id = $1 AND "tenantId" = $2
    RETURNING ${SELECT_COLS}`,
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
  return row ? mapRow(row) : null;
}

export async function rotateNotificationWebhookToken(
  tenantId: string,
  id: string,
): Promise<{ template: NotificationTemplateRecord; webhookToken: string } | null> {
  const token = await generateWebhookToken();
  const row = await queryOne<DbRow>(
    `UPDATE "NotificationTemplate" SET
      "webhookTokenHash" = $3, "webhookTokenPrefix" = $4, "updatedAt" = NOW()
    WHERE id = $1 AND "tenantId" = $2
    RETURNING ${SELECT_COLS}`,
    [id, tenantId, token.tokenHash, token.tokenPrefix],
  );
  return row ? { template: mapRow(row), webhookToken: token.rawToken } : null;
}

export async function deleteNotificationTemplate(tenantId: string, id: string): Promise<boolean> {
  const row = await queryOne<{ id: string }>(
    'DELETE FROM "NotificationTemplate" WHERE id = $1 AND "tenantId" = $2 RETURNING id',
    [id, tenantId],
  );
  return Boolean(row);
}

export async function recordNotificationTrigger(id: string): Promise<void> {
  await query(
    'UPDATE "NotificationTemplate" SET "lastTriggeredAt" = NOW(), "triggerCount" = "triggerCount" + 1 WHERE id = $1',
    [id],
  ).catch(() => {});
}
