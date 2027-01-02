import { kvDelete, kvGetRaw, kvPutRaw } from "@/lib/cache/kv";
import { query, queryOne } from "@/lib/db";
import { uuidv7 } from "@/lib/uuidv7";

const PLATFORM_AI_CACHE_TTL_S = 3600;
const MODEL_MAPPINGS_CACHE_KEY = "platform:ai:model_mappings";
const PRICING_RULES_CACHE_KEY = "platform:ai:pricing_rules";
const FEATURE_ROUTES_CACHE_KEY = "platform:ai:feature_routes";
const PRICING_NOTICE_VERSION_KEY = "platform:ai:pricing_notice_ver";
const pricingNoticeCacheKey = (ver: string, tenantId: string) =>
  `ai:pricing_notice:v${ver}:${tenantId}`;

export const AI_FEATURES = [
  "auto_reply",
  "auto_reply_planner",
  "playground",
  "system_prompt_generate",
  "campaign_generate",
  "template_generate",
  "chat_audit",
  "ocr_vision",
  "ocr_embedding",
  "faq_instant",
  "chat_summary",
  "ai_insights",
] as const;

export type AiFeatureKey = (typeof AI_FEATURES)[number];

export type AiFeatureGroup = "Chat & Bot" | "Generator" | "Analitik & QA" | "OCR";

export interface AiFeatureMeta {
  key: AiFeatureKey;
  label: string;
  shortLabel: string;
  group: AiFeatureGroup;
  hint?: string;
}

export const AI_FEATURE_META: readonly AiFeatureMeta[] = [
  { key: "auto_reply", label: "Auto Reply WA / Livechat", shortLabel: "Chat Bot", group: "Chat & Bot" },
  { key: "auto_reply_planner", label: "Planner Auto Reply", shortLabel: "Planner", group: "Chat & Bot" },
  { key: "playground", label: "Playground Simulasi AI", shortLabel: "Playground", group: "Chat & Bot" },
  { key: "faq_instant", label: "FAQ Instan", shortLabel: "FAQ Instan", group: "Chat & Bot" },
  { key: "system_prompt_generate", label: "Generator System Prompt", shortLabel: "Gen Prompt", group: "Generator" },
  { key: "campaign_generate", label: "Generator Campaign Broadcast", shortLabel: "Gen Campaign", group: "Generator" },
  { key: "template_generate", label: "Generator Template Pesan", shortLabel: "Gen Template", group: "Generator" },
  { key: "ai_insights", label: "AI Intent & Insights", shortLabel: "AI Insight", group: "Analitik & QA" },
  { key: "chat_summary", label: "Ringkasan Chat Operator", shortLabel: "Ringkasan", group: "Analitik & QA" },
  { key: "chat_audit", label: "Audit Chat QA", shortLabel: "Audit QA", group: "Analitik & QA" },
  {
    key: "ocr_vision",
    label: "OCR Vision (Analisa Gambar)",
    shortLabel: "OCR Vision",
    group: "OCR",
    hint: "Primary = OCR Basic, Fallback = OCR Standard / Escalation.",
  },
  {
    key: "ocr_embedding",
    label: "OCR Embedding (Filter & Duplikat)",
    shortLabel: "OCR Embed",
    group: "OCR",
    hint: "Hanya untuk model embedding (contoh: gemini-embedding-2).",
  },
] as const;

export const DEFAULT_TEXT_AI_FEATURES: readonly AiFeatureKey[] = [
  "auto_reply",
  "auto_reply_planner",
  "playground",
  "faq_instant",
  "system_prompt_generate",
  "campaign_generate",
  "template_generate",
  "ai_insights",
  "chat_summary",
  "chat_audit",
];

const AI_FEATURE_SET = new Set<string>(AI_FEATURES);

/** Parse allowedFeatures dari JSON string atau array; fallback aman ke DEFAULT_TEXT_AI_FEATURES. */
export function parseAllowedFeatures(
  raw: unknown,
  fallback: readonly AiFeatureKey[] = DEFAULT_TEXT_AI_FEATURES,
): AiFeatureKey[] {
  let list: unknown = raw;
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) return [...fallback];
    try {
      list = JSON.parse(trimmed);
    } catch {
      return [...fallback];
    }
  }
  if (!Array.isArray(list)) return [...fallback];
  const seen = new Set<AiFeatureKey>();
  const out: AiFeatureKey[] = [];
  for (const item of list) {
    if (typeof item !== "string") continue;
    const key = item.trim();
    if (!AI_FEATURE_SET.has(key)) continue;
    const typed = key as AiFeatureKey;
    if (seen.has(typed)) continue;
    seen.add(typed);
    out.push(typed);
  }
  return out.length > 0 ? out : [...fallback];
}

/** Validasi ketat input allowedFeatures dari API admin (menolak kosong & key tak dikenal). */
export function validateAllowedFeaturesInput(
  raw: unknown,
): { ok: true; features: AiFeatureKey[] } | { ok: false; error: string } {
  if (!Array.isArray(raw)) {
    return { ok: false, error: "allowedFeatures harus berupa array" };
  }
  if (raw.length === 0) {
    return { ok: false, error: "Pilih minimal satu fitur AI untuk model ini." };
  }
  const seen = new Set<AiFeatureKey>();
  const features: AiFeatureKey[] = [];
  for (const item of raw) {
    if (typeof item !== "string" || !AI_FEATURE_SET.has(item.trim())) {
      return { ok: false, error: `Fitur AI tidak valid: '${String(item)}'` };
    }
    const key = item.trim() as AiFeatureKey;
    if (!seen.has(key)) {
      seen.add(key);
      features.push(key);
    }
  }
  return { ok: true, features };
}

export function modelSupportsFeature(
  model: { allowedFeaturesJson?: string | null; allowedFeatures?: readonly string[] } | null | undefined,
  feature: AiFeatureKey | string,
): boolean {
  if (!model || !AI_FEATURE_SET.has(feature)) return false;
  const list = Array.isArray(model.allowedFeatures)
    ? parseAllowedFeatures(model.allowedFeatures)
    : parseAllowedFeatures(model.allowedFeaturesJson);
  return list.includes(feature as AiFeatureKey);
}

export const AI_WEIGHT_MIN = 0.01;
export const AI_WEIGHT_MAX = 50;
export const FIRST_PAID_PROMO_DAYS = 30;
export const FIRST_PAID_MEDIUM_PROMO_WEIGHT = 1;

/** Normalize decimal cost-unit weight (rounded to 2 decimals, clamped to [0.01, 50]). */
export function normalizeAiWeight(raw: unknown, fallback = 1): number {
  const n = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isFinite(n) || n <= 0) return fallback;
  const rounded = Math.round(n * 100) / 100;
  return Math.max(AI_WEIGHT_MIN, Math.min(AI_WEIGHT_MAX, rounded));
}

/** Normalize recorded usage weight (allows 0 for FAQ Instan, preserves up to 2 decimals). */
export function normalizeUsageWeight(raw: unknown, fallback = 1): number {
  const n = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isFinite(n) || n < 0) return fallback;
  return Math.round(n * 100) / 100;
}

/** True when tenant is within the first 30 days since firstPaidAt (first paid subscription). */
export function isWithinFirstPaidPromo(
  firstPaidAt: string | Date | null | undefined,
  now: Date = new Date(),
): boolean {
  if (!firstPaidAt) return false;
  const start = firstPaidAt instanceof Date ? firstPaidAt : new Date(firstPaidAt);
  if (!Number.isFinite(start.getTime())) return false;
  const elapsedMs = now.getTime() - start.getTime();
  return elapsedMs >= 0 && elapsedMs < FIRST_PAID_PROMO_DAYS * 24 * 60 * 60 * 1000;
}

/**
 * Effective credit weight for a model mapping.
 * During the first 30 days since `firstPaidAt`, Medium tier (displayName matches /\bmedium\b/i)
 * with base weight > 1 is discounted to 1× credit.
 */
export function resolveEffectiveAiWeight(input: {
  baseWeight: unknown;
  displayName?: string | null;
  firstPaidAt?: string | Date | null;
  now?: Date;
}): number {
  const base = normalizeAiWeight(input.baseWeight, 1);
  if (
    base > FIRST_PAID_MEDIUM_PROMO_WEIGHT &&
    typeof input.displayName === "string" &&
    /\bmedium\b/i.test(input.displayName) &&
    isWithinFirstPaidPromo(input.firstPaidAt, input.now)
  ) {
    return FIRST_PAID_MEDIUM_PROMO_WEIGHT;
  }
  return base;
}

export interface LlmModelMapping {
  id: string;
  provider: string;
  realModel: string;
  displayName: string;
  inputCostPer1MUsd: number;
  outputCostPer1MUsd: number;
  realInputCostPer1MUsd: number;
  realOutputCostPer1MUsd: number;
  isDefault: boolean;
  baseUrl: string | null;
  apiKeyEnv: string | null;
  aiWeight?: number;
  allowedFeaturesJson?: string;
  allowedFeatures?: AiFeatureKey[];
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

const MODEL_MAPPING_COLUMNS =
  'id, provider, "realModel", "displayName", "inputCostPer1MUsd", "outputCostPer1MUsd", ' +
  '"realInputCostPer1MUsd", "realOutputCostPer1MUsd", "isDefault", "baseUrl", "apiKeyEnv", "aiWeight", ' +
  '"allowedFeaturesJson", "isActive", "createdAt", "updatedAt"';

const DEFAULT_FALLBACK_DISPLAY = "Basic LLM";

export async function listLlmModelMappings(): Promise<LlmModelMapping[]> {
  const cached = await kvGetRaw(MODEL_MAPPINGS_CACHE_KEY);
  if (cached) {
    try {
      return JSON.parse(cached) as LlmModelMapping[];
    } catch {}
  }
  try {
    const rows = await query<LlmModelMapping>(
      `SELECT ${MODEL_MAPPING_COLUMNS} FROM "LlmModelMapping" ORDER BY "createdAt" ASC`,
    );
    if (rows.length > 0) {
      await kvPutRaw(MODEL_MAPPINGS_CACHE_KEY, JSON.stringify(rows), PLATFORM_AI_CACHE_TTL_S);
    }
    return rows;
  } catch {
    return [];
  }
}

export async function createLlmModelMapping(input: {
  provider: string;
  realModel: string;
  displayName: string;
  inputCostPer1MUsd?: number;
  outputCostPer1MUsd?: number;
  realInputCostPer1MUsd?: number;
  realOutputCostPer1MUsd?: number;
  isDefault?: boolean;
  baseUrl?: string | null;
  apiKeyEnv?: string | null;
  aiWeight?: number;
  allowedFeatures?: AiFeatureKey[];
  isActive?: boolean;
}): Promise<{ ok: true; data: LlmModelMapping } | { ok: false; conflict: boolean }> {
  const existing = await queryOne<{ id: string }>(
    'SELECT id FROM "LlmModelMapping" WHERE LOWER("realModel") = LOWER($1) LIMIT 1',
    [input.realModel.trim()],
  );
  if (existing) return { ok: false, conflict: true };

  const newId = uuidv7();
  const isDefault = Boolean(input.isDefault);
  if (isDefault) {
    await query(
      'UPDATE "LlmModelMapping" SET "isDefault" = false, "updatedAt" = NOW() WHERE "isDefault" = true AND id <> $1',
      [newId],
    );
  }

  const sellIn = Number(input.inputCostPer1MUsd ?? 0.075);
  const sellOut = Number(input.outputCostPer1MUsd ?? 0.3);
  const realIn = Number(input.realInputCostPer1MUsd ?? sellIn);
  const realOut = Number(input.realOutputCostPer1MUsd ?? sellOut);
  const aiWeight = normalizeAiWeight(input.aiWeight, 1);
  const allowedFeatures = parseAllowedFeatures(input.allowedFeatures, DEFAULT_TEXT_AI_FEATURES);
  const allowedFeaturesJson = JSON.stringify(allowedFeatures);

  const row = await queryOne<LlmModelMapping>(
    'INSERT INTO "LlmModelMapping" (id, provider, "realModel", "displayName", "inputCostPer1MUsd", "outputCostPer1MUsd", ' +
      '"realInputCostPer1MUsd", "realOutputCostPer1MUsd", "isDefault", "baseUrl", "apiKeyEnv", "aiWeight", "allowedFeaturesJson", "isActive", "createdAt", "updatedAt") ' +
      "VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, NOW(), NOW()) " +
      `RETURNING ${MODEL_MAPPING_COLUMNS}`,
    [
      newId,
      input.provider.trim(),
      input.realModel.trim(),
      input.displayName.trim(),
      sellIn,
      sellOut,
      realIn,
      realOut,
      isDefault,
      input.baseUrl?.trim() || null,
      input.apiKeyEnv?.trim() || null,
      aiWeight,
      allowedFeaturesJson,
      input.isActive ?? true,
    ],
  );
  if (!row) return { ok: false, conflict: false };
  await kvDelete(MODEL_MAPPINGS_CACHE_KEY);
  return { ok: true, data: row };
}

export async function updateLlmModelMapping(
  id: string,
  patch: Partial<{
    provider: string;
    realModel: string;
    displayName: string;
    inputCostPer1MUsd: number;
    outputCostPer1MUsd: number;
    realInputCostPer1MUsd: number;
    realOutputCostPer1MUsd: number;
    isDefault: boolean;
    baseUrl: string | null;
    apiKeyEnv: string | null;
    aiWeight: number;
    allowedFeatures: AiFeatureKey[];
    isActive: boolean;
  }>,
): Promise<LlmModelMapping | null> {
  const sets: string[] = [];
  const params: unknown[] = [id];
  if (typeof patch.provider === "string" && patch.provider.trim()) {
    params.push(patch.provider.trim());
    sets.push(`provider = $${params.length}`);
  }
  if (typeof patch.realModel === "string" && patch.realModel.trim()) {
    params.push(patch.realModel.trim());
    sets.push(`"realModel" = $${params.length}`);
  }
  if (typeof patch.displayName === "string" && patch.displayName.trim()) {
    params.push(patch.displayName.trim());
    sets.push(`"displayName" = $${params.length}`);
  }
  if (typeof patch.inputCostPer1MUsd === "number" && Number.isFinite(patch.inputCostPer1MUsd)) {
    params.push(Math.max(0, patch.inputCostPer1MUsd));
    sets.push(`"inputCostPer1MUsd" = $${params.length}`);
  }
  if (typeof patch.outputCostPer1MUsd === "number" && Number.isFinite(patch.outputCostPer1MUsd)) {
    params.push(Math.max(0, patch.outputCostPer1MUsd));
    sets.push(`"outputCostPer1MUsd" = $${params.length}`);
  }
  if (typeof patch.realInputCostPer1MUsd === "number" && Number.isFinite(patch.realInputCostPer1MUsd)) {
    params.push(Math.max(0, patch.realInputCostPer1MUsd));
    sets.push(`"realInputCostPer1MUsd" = $${params.length}`);
  }
  if (typeof patch.realOutputCostPer1MUsd === "number" && Number.isFinite(patch.realOutputCostPer1MUsd)) {
    params.push(Math.max(0, patch.realOutputCostPer1MUsd));
    sets.push(`"realOutputCostPer1MUsd" = $${params.length}`);
  }
  if (typeof patch.isDefault === "boolean") {
    if (patch.isDefault) {
      await query(
        'UPDATE "LlmModelMapping" SET "isDefault" = false, "updatedAt" = NOW() WHERE "isDefault" = true AND id <> $1',
        [id],
      );
    }
    params.push(patch.isDefault);
    sets.push(`"isDefault" = $${params.length}`);
  }
  if (patch.baseUrl !== undefined) {
    params.push(patch.baseUrl?.trim() || null);
    sets.push(`"baseUrl" = $${params.length}`);
  }
  if (patch.apiKeyEnv !== undefined) {
    params.push(patch.apiKeyEnv?.trim() || null);
    sets.push(`"apiKeyEnv" = $${params.length}`);
  }
  if (typeof patch.aiWeight === "number" && Number.isFinite(patch.aiWeight)) {
    params.push(normalizeAiWeight(patch.aiWeight, 1));
    sets.push(`"aiWeight" = $${params.length}`);
  }
  if (Array.isArray(patch.allowedFeatures) && patch.allowedFeatures.length > 0) {
    params.push(JSON.stringify(parseAllowedFeatures(patch.allowedFeatures)));
    sets.push(`"allowedFeaturesJson" = $${params.length}`);
  }
  if (typeof patch.isActive === "boolean") {
    params.push(patch.isActive);
    sets.push(`"isActive" = $${params.length}`);
  }
  if (sets.length === 0) return null;
  sets.push('"updatedAt" = NOW()');

  const existing = await queryOne<LlmModelMapping>(
    `SELECT ${MODEL_MAPPING_COLUMNS} FROM "LlmModelMapping" WHERE id = $1 LIMIT 1`,
    [id],
  ).catch(() => null);

  const updated =
    (await queryOne<LlmModelMapping>(
      `UPDATE "LlmModelMapping" SET ${sets.join(", ")} WHERE id = $1 RETURNING ${MODEL_MAPPING_COLUMNS}`,
      params,
    )) ?? null;
  if (updated) {
    await kvDelete(MODEL_MAPPINGS_CACHE_KEY);
    if (
      updated.isActive &&
      existing &&
      (existing.inputCostPer1MUsd !== updated.inputCostPer1MUsd ||
        existing.outputCostPer1MUsd !== updated.outputCostPer1MUsd)
    ) {
      const parts: string[] = [];
      if (existing.inputCostPer1MUsd !== updated.inputCostPer1MUsd) {
        parts.push(`Input: $${existing.inputCostPer1MUsd}/1M -> $${updated.inputCostPer1MUsd}/1M`);
      }
      if (existing.outputCostPer1MUsd !== updated.outputCostPer1MUsd) {
        parts.push(`Output: $${existing.outputCostPer1MUsd}/1M -> $${updated.outputCostPer1MUsd}/1M`);
      }
      await insertPricingChangeLog({
        scope: "model",
        tenantId: null,
        modelDisplay: updated.displayName,
        summaryText: `Tarif ${updated.displayName} diperbarui (${parts.join("; ")})`,
        previousJson: JSON.stringify({
          inputCostPer1MUsd: existing.inputCostPer1MUsd,
          outputCostPer1MUsd: existing.outputCostPer1MUsd,
        }),
        nextJson: JSON.stringify({
          inputCostPer1MUsd: updated.inputCostPer1MUsd,
          outputCostPer1MUsd: updated.outputCostPer1MUsd,
        }),
      });
    }
  }
  return updated;
}

export async function deleteLlmModelMapping(id: string): Promise<boolean> {
  const row = await queryOne<{ id: string; isDefault: boolean }>(
    'DELETE FROM "LlmModelMapping" WHERE id = $1 RETURNING id, "isDefault"',
    [id],
  );
  if (row) {
    if (row.isDefault) {
      const oldest = await queryOne<{ id: string }>(
        'SELECT id FROM "LlmModelMapping" WHERE "isActive" = true ORDER BY "createdAt" ASC LIMIT 1',
      );
      if (oldest) {
        await query(
          'UPDATE "LlmModelMapping" SET "isDefault" = true, "updatedAt" = NOW() WHERE id = $1',
          [oldest.id],
        );
      }
    }
    await kvDelete(MODEL_MAPPINGS_CACHE_KEY);
  }
  return Boolean(row);
}

// ─── ROUTING MODEL PER FITUR AI ───────────────────────────────────────────────

export interface AiFeatureRouteRecord {
  id: string;
  feature: AiFeatureKey;
  modelId: string;
  fallbackModelId: string | null;
  updatedAt: string;
}

export async function listAiFeatureModelRoutes(): Promise<AiFeatureRouteRecord[]> {
  const cached = await kvGetRaw(FEATURE_ROUTES_CACHE_KEY);
  if (cached) {
    try {
      return JSON.parse(cached) as AiFeatureRouteRecord[];
    } catch {}
  }
  try {
    const rows = await query<AiFeatureRouteRecord>(
      'SELECT id, feature, "modelId", "fallbackModelId", "updatedAt" ' +
        'FROM "AiFeatureModelRoute" ORDER BY feature ASC',
    );
    await kvPutRaw(FEATURE_ROUTES_CACHE_KEY, JSON.stringify(rows), PLATFORM_AI_CACHE_TTL_S);
    return rows;
  } catch {
    return [];
  }
}

export async function upsertAiFeatureModelRoutes(
  routes: Array<{ feature: AiFeatureKey; modelId: string; fallbackModelId?: string | null }>,
): Promise<AiFeatureRouteRecord[]> {
  const results: AiFeatureRouteRecord[] = [];
  for (const r of routes) {
    if (!AI_FEATURES.includes(r.feature)) continue;
    const saved = await queryOne<AiFeatureRouteRecord>(
      'INSERT INTO "AiFeatureModelRoute" (id, feature, "modelId", "fallbackModelId", "updatedAt") ' +
        "VALUES ($1, $2, $3, $4, NOW()) " +
        'ON CONFLICT (feature) DO UPDATE SET "modelId" = EXCLUDED."modelId", ' +
        '"fallbackModelId" = EXCLUDED."fallbackModelId", "updatedAt" = NOW() ' +
        'RETURNING id, feature, "modelId", "fallbackModelId", "updatedAt"',
      [uuidv7(), r.feature, r.modelId, r.fallbackModelId ?? null],
    );
    if (saved) results.push(saved);
  }
  await kvDelete(FEATURE_ROUTES_CACHE_KEY);
  return results;
}

/**
 * Mengubah nama model/provider asli menjadi nama alias yang aman untuk tenant.
 * Jangan pernah membocorkan nama vendor/model asli ke tenant jika belum di-mapping.
 */
export function resolveMaskedModel(
  realModel: string,
  mappings: LlmModelMapping[],
): { displayName: string; inputCostPer1MUsd?: number; outputCostPer1MUsd?: number } {
  const normalized = (realModel || "").trim().toLowerCase();
  const found = mappings.find(
    (m) => m.isActive && m.realModel.trim().toLowerCase() === normalized,
  );
  if (found) {
    return {
      displayName: found.displayName,
      inputCostPer1MUsd: found.inputCostPer1MUsd,
      outputCostPer1MUsd: found.outputCostPer1MUsd,
    };
  }
  return { displayName: DEFAULT_FALLBACK_DISPLAY };
}

/**
 * Menyensor nama provider/model jika muncul di pesan error untuk tampilan tenant.
 */
export function sanitizeAiErrorForTenant(errorMessage: string | null): string | null {
  if (!errorMessage) return null;
  return errorMessage
    .replace(/Gemini API error\s*\((\d+)\)/gi, "Layanan AI error ($1)")
    .replace(/(gemini|claude|deepseek|gpt)-[a-z0-9._-]+/gi, "LLM")
    .replace(/\b(gemini|openai|anthropic|claude|deepseek|groq)\b/gi, "AI");
}

// ─── PENGATURAN HARGA LLM (GLOBAL DEFAULT & CUSTOM PER TENANT) ────────────────

export const DEFAULT_MONTHLY_SPEND_CAP_IDR = 500_000;
export const DEFAULT_CHAT_SUMMARY_CREDIT_COST = 2;
export const DEFAULT_AI_INSIGHTS_CREDIT_COST = 5;
export const DEFAULT_AI_MEDIA_SURCHARGE_IDR = 150;
export const DEFAULT_AI_MEDIA_CREDIT_COST = 1;
export const DEFAULT_AI_FAQ_MEDIA_SURCHARGE_IDR = 50;

export const MAX_MEDIA_SURCHARGE_IDR = 100_000;
export const MAX_MEDIA_CREDIT_COST = 10;

/** Normalize media surcharge in IDR (integer clamped [0, 100_000]; empty/null -> null). */
export function normalizeMediaSurchargeIdr(raw: unknown): number | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === "string" && raw.trim() === "") return null;
  const n = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isFinite(n)) return null;
  return Math.max(0, Math.min(MAX_MEDIA_SURCHARGE_IDR, Math.round(n)));
}

/** Normalize media credit bonus per sent image (2 decimals clamped [0, 10]; empty/null -> null). */
export function normalizeMediaCreditCost(raw: unknown): number | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === "string" && raw.trim() === "") return null;
  const n = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isFinite(n)) return null;
  const clamped = Math.max(0, Math.min(MAX_MEDIA_CREDIT_COST, n));
  return Math.round(clamped * 100) / 100;
}

/** Normalize feature credit cost (rounded to 2 decimals, clamped to [0, 50]; empty/null -> null). */
export function normalizeFeatureCreditCost(raw: unknown): number | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === "string" && raw.trim() === "") return null;
  const n = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isFinite(n)) return null;
  const clamped = Math.max(0, Math.min(AI_WEIGHT_MAX, n));
  return Math.round(clamped * 100) / 100;
}

/** Normalize chat summary credit cost (rounded to 2 decimals, clamped to [0, 50]; empty/null -> null). */
export function normalizeChatSummaryCreditCost(raw: unknown): number | null {
  return normalizeFeatureCreditCost(raw);
}

export interface AiPricingRule {
  id: string;
  tenantId: string | null;
  tenantName?: string | null;
  usdToIdrRate: number;
  markupPercent: number;
  overrideInputPer1MUsd: number | null;
  overrideOutputPer1MUsd: number | null;
  monthlySpendCapIdr?: number | null;
  chatSummaryCreditCost?: number | null;
  aiInsightsCreditCost?: number | null;
  aiMediaSurchargeIdr?: number | null;
  aiMediaCreditCost?: number | null;
  aiFaqMediaSurchargeIdr?: number | null;
  defaultModelId?: string | null;
  fallbackModelId?: string | null;
  fxRateMode?: "auto_bank" | "manual";
  fxBankCode?: "bca" | "bri" | "mandiri";
  fxBufferPercent?: number;
  baseUsdToIdrRate?: number | null;
  fxRateType?: string | null;
  fxFetchedDate?: string | null;
  fxFetchedAt?: string | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface EffectiveAiPricing {
  source: "tenant" | "global" | "default";
  usdToIdrRate: number;
  markupPercent: number;
  overrideInputPer1MUsd: number | null;
  overrideOutputPer1MUsd: number | null;
  /** null = tanpa batas (explicitly set 0), >0 = batas bulanan dalam Rupiah */
  monthlySpendCapIdr?: number | null;
  chatSummaryCreditCost?: number;
  aiInsightsCreditCost?: number;
  aiMediaSurchargeIdr?: number;
  aiMediaCreditCost?: number;
  aiFaqMediaSurchargeIdr?: number;
  defaultModelId?: string | null;
  fallbackModelId?: string | null;
  fxRateMode?: "auto_bank" | "manual";
  fxBankCode?: "bca" | "bri" | "mandiri";
  fxBufferPercent?: number;
  baseUsdToIdrRate?: number | null;
  fxRateType?: string | null;
  fxFetchedDate?: string | null;
  fxFetchedAt?: string | null;
}

const PRICING_RULE_COLUMNS =
  'id, "tenantId", "usdToIdrRate", "markupPercent", "overrideInputPer1MUsd", "overrideOutputPer1MUsd", ' +
  '"monthlySpendCapIdr", "chatSummaryCreditCost", "aiInsightsCreditCost", "aiMediaSurchargeIdr", "aiMediaCreditCost", "aiFaqMediaSurchargeIdr", "defaultModelId", "fallbackModelId", "fxRateMode", "fxBankCode", "fxBufferPercent", ' +
  '"baseUsdToIdrRate", "fxRateType", "fxFetchedDate", "fxFetchedAt", notes, "createdAt", "updatedAt"';

const GLOBAL_PRICING_ID = "00000000-0000-7000-8000-000000000950";

export async function listAiPricingRules(): Promise<{
  globalRule: AiPricingRule;
  tenantRules: AiPricingRule[];
}> {
  const cached = await kvGetRaw(PRICING_RULES_CACHE_KEY);
  if (cached) {
    try {
      return JSON.parse(cached) as { globalRule: AiPricingRule; tenantRules: AiPricingRule[] };
    } catch {}
  }
  try {
    const rows = await query<AiPricingRule>(
      'SELECT r.id, r."tenantId", t.name AS "tenantName", r."usdToIdrRate", r."markupPercent", ' +
        'r."overrideInputPer1MUsd", r."overrideOutputPer1MUsd", r."monthlySpendCapIdr", r."chatSummaryCreditCost", r."aiInsightsCreditCost", ' +
        'r."aiMediaSurchargeIdr", r."aiMediaCreditCost", r."aiFaqMediaSurchargeIdr", ' +
        'r."defaultModelId", r."fallbackModelId", r."fxRateMode", r."fxBankCode", r."fxBufferPercent", ' +
        'r."baseUsdToIdrRate", r."fxRateType", r."fxFetchedDate", r."fxFetchedAt", ' +
        'r.notes, r."createdAt", r."updatedAt" ' +
        'FROM "AiPricingRule" r ' +
        'LEFT JOIN "Tenant" t ON t.id = r."tenantId" ' +
        'ORDER BY r."tenantId" IS NOT NULL ASC, t.name ASC',
    );
    const foundGlobal = rows.find((r) => r.tenantId === null);
    const globalRule: AiPricingRule = foundGlobal ?? {
      id: GLOBAL_PRICING_ID,
      tenantId: null,
      usdToIdrRate: 16000,
      markupPercent: 0,
      overrideInputPer1MUsd: null,
      overrideOutputPer1MUsd: null,
      monthlySpendCapIdr: DEFAULT_MONTHLY_SPEND_CAP_IDR,
      chatSummaryCreditCost: DEFAULT_CHAT_SUMMARY_CREDIT_COST,
      aiInsightsCreditCost: DEFAULT_AI_INSIGHTS_CREDIT_COST,
      aiMediaSurchargeIdr: DEFAULT_AI_MEDIA_SURCHARGE_IDR,
      aiMediaCreditCost: DEFAULT_AI_MEDIA_CREDIT_COST,
      aiFaqMediaSurchargeIdr: DEFAULT_AI_FAQ_MEDIA_SURCHARGE_IDR,
      defaultModelId: null,
      fallbackModelId: null,
      fxRateMode: "auto_bank",
      fxBankCode: "bca",
      fxBufferPercent: 2,
      baseUsdToIdrRate: null,
      fxRateType: null,
      fxFetchedDate: null,
      fxFetchedAt: null,
      notes: "Global default LLM pricing",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    const result = {
      globalRule,
      tenantRules: rows.filter((r) => r.tenantId !== null),
    };
    await kvPutRaw(PRICING_RULES_CACHE_KEY, JSON.stringify(result), PLATFORM_AI_CACHE_TTL_S);
    return result;
  } catch {
    return {
      globalRule: {
        id: GLOBAL_PRICING_ID,
        tenantId: null,
        usdToIdrRate: 16000,
        markupPercent: 0,
        overrideInputPer1MUsd: null,
        overrideOutputPer1MUsd: null,
        monthlySpendCapIdr: DEFAULT_MONTHLY_SPEND_CAP_IDR,
        chatSummaryCreditCost: DEFAULT_CHAT_SUMMARY_CREDIT_COST,
        aiInsightsCreditCost: DEFAULT_AI_INSIGHTS_CREDIT_COST,
        aiMediaSurchargeIdr: DEFAULT_AI_MEDIA_SURCHARGE_IDR,
        aiMediaCreditCost: DEFAULT_AI_MEDIA_CREDIT_COST,
        aiFaqMediaSurchargeIdr: DEFAULT_AI_FAQ_MEDIA_SURCHARGE_IDR,
        defaultModelId: null,
        fallbackModelId: null,
        fxRateMode: "auto_bank",
        fxBankCode: "bca",
        fxBufferPercent: 2,
        baseUsdToIdrRate: null,
        fxRateType: null,
        fxFetchedDate: null,
        fxFetchedAt: null,
        notes: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
      tenantRules: [],
    };
  }
}

export async function upsertAiPricingRule(input: {
  tenantId: string | null;
  usdToIdrRate: number;
  markupPercent: number;
  overrideInputPer1MUsd?: number | null;
  overrideOutputPer1MUsd?: number | null;
  monthlySpendCapIdr?: number | null;
  chatSummaryCreditCost?: number | null;
  aiInsightsCreditCost?: number | null;
  aiMediaSurchargeIdr?: number | null;
  aiMediaCreditCost?: number | null;
  aiFaqMediaSurchargeIdr?: number | null;
  defaultModelId?: string | null;
  fallbackModelId?: string | null;
  fxRateMode?: "auto_bank" | "manual";
  fxBankCode?: "bca" | "bri" | "mandiri";
  fxBufferPercent?: number;
  notes?: string | null;
}): Promise<AiPricingRule | null> {
  const usdToIdrRate = Math.max(1000, Math.round(Number(input.usdToIdrRate) || 16000));
  const markupPercent = Math.max(0, Number(input.markupPercent) || 0);
  const ovIn =
    typeof input.overrideInputPer1MUsd === "number" && Number.isFinite(input.overrideInputPer1MUsd)
      ? Math.max(0, input.overrideInputPer1MUsd)
      : null;
  const ovOut =
    typeof input.overrideOutputPer1MUsd === "number" && Number.isFinite(input.overrideOutputPer1MUsd)
      ? Math.max(0, input.overrideOutputPer1MUsd)
      : null;
  const spendCap =
    typeof input.monthlySpendCapIdr === "number" && Number.isFinite(input.monthlySpendCapIdr)
      ? Math.max(0, Math.round(input.monthlySpendCapIdr))
      : input.tenantId === null
        ? DEFAULT_MONTHLY_SPEND_CAP_IDR
        : null;
  const chatSummaryCreditCost =
    normalizeChatSummaryCreditCost(input.chatSummaryCreditCost) ??
    (input.tenantId === null ? DEFAULT_CHAT_SUMMARY_CREDIT_COST : null);
  const defaultModelId = input.defaultModelId?.trim() || null;
  const fallbackModelId = input.fallbackModelId?.trim() || null;
  const fxRateMode: "auto_bank" | "manual" =
    input.fxRateMode === "manual" ? "manual" : "auto_bank";
  const fxBankCode: "bca" | "bri" | "mandiri" =
    input.fxBankCode === "bri" || input.fxBankCode === "mandiri" ? input.fxBankCode : "bca";
  const fxBufferPercent =
    typeof input.fxBufferPercent === "number" && Number.isFinite(input.fxBufferPercent)
      ? Math.max(0, input.fxBufferPercent)
      : 2;
  const notes = input.notes?.trim() || null;

  if (input.tenantId === null) {
    const prevGlobal = await queryOne<AiPricingRule>(
      `SELECT ${PRICING_RULE_COLUMNS} FROM "AiPricingRule" WHERE "tenantId" IS NULL LIMIT 1`,
      [],
    ).catch(() => null);
    const aiInsightsCreditCost =
      (input.aiInsightsCreditCost === undefined
        ? normalizeFeatureCreditCost(prevGlobal?.aiInsightsCreditCost)
        : normalizeFeatureCreditCost(input.aiInsightsCreditCost)) ??
      DEFAULT_AI_INSIGHTS_CREDIT_COST;
    const aiMediaSurchargeIdr =
      (input.aiMediaSurchargeIdr === undefined
        ? normalizeMediaSurchargeIdr(prevGlobal?.aiMediaSurchargeIdr)
        : normalizeMediaSurchargeIdr(input.aiMediaSurchargeIdr)) ??
      DEFAULT_AI_MEDIA_SURCHARGE_IDR;
    const aiMediaCreditCost =
      (input.aiMediaCreditCost === undefined
        ? normalizeMediaCreditCost(prevGlobal?.aiMediaCreditCost)
        : normalizeMediaCreditCost(input.aiMediaCreditCost)) ??
      DEFAULT_AI_MEDIA_CREDIT_COST;
    const aiFaqMediaSurchargeIdr =
      (input.aiFaqMediaSurchargeIdr === undefined
        ? normalizeMediaSurchargeIdr(prevGlobal?.aiFaqMediaSurchargeIdr)
        : normalizeMediaSurchargeIdr(input.aiFaqMediaSurchargeIdr)) ??
      DEFAULT_AI_FAQ_MEDIA_SURCHARGE_IDR;
    const saved =
      (await queryOne<AiPricingRule>(
        'INSERT INTO "AiPricingRule" (id, "tenantId", "usdToIdrRate", "markupPercent", "overrideInputPer1MUsd", "overrideOutputPer1MUsd", "monthlySpendCapIdr", "chatSummaryCreditCost", "aiInsightsCreditCost", "aiMediaSurchargeIdr", "aiMediaCreditCost", "aiFaqMediaSurchargeIdr", "defaultModelId", "fallbackModelId", "fxRateMode", "fxBankCode", "fxBufferPercent", notes, "createdAt", "updatedAt") ' +
          "VALUES ($1, NULL, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, NOW(), NOW()) " +
          'ON CONFLICT (id) DO UPDATE SET "usdToIdrRate" = EXCLUDED."usdToIdrRate", "markupPercent" = EXCLUDED."markupPercent", ' +
          '"overrideInputPer1MUsd" = EXCLUDED."overrideInputPer1MUsd", "overrideOutputPer1MUsd" = EXCLUDED."overrideOutputPer1MUsd", ' +
          '"monthlySpendCapIdr" = EXCLUDED."monthlySpendCapIdr", "chatSummaryCreditCost" = EXCLUDED."chatSummaryCreditCost", "aiInsightsCreditCost" = EXCLUDED."aiInsightsCreditCost", ' +
          '"aiMediaSurchargeIdr" = EXCLUDED."aiMediaSurchargeIdr", "aiMediaCreditCost" = EXCLUDED."aiMediaCreditCost", "aiFaqMediaSurchargeIdr" = EXCLUDED."aiFaqMediaSurchargeIdr", ' +
          '"defaultModelId" = EXCLUDED."defaultModelId", "fallbackModelId" = EXCLUDED."fallbackModelId", ' +
          '"fxRateMode" = EXCLUDED."fxRateMode", "fxBankCode" = EXCLUDED."fxBankCode", "fxBufferPercent" = EXCLUDED."fxBufferPercent", ' +
          'notes = EXCLUDED.notes, "updatedAt" = NOW() ' +
          `RETURNING ${PRICING_RULE_COLUMNS}`,
        [GLOBAL_PRICING_ID, usdToIdrRate, markupPercent, ovIn, ovOut, spendCap, chatSummaryCreditCost, aiInsightsCreditCost, aiMediaSurchargeIdr, aiMediaCreditCost, aiFaqMediaSurchargeIdr, defaultModelId, fallbackModelId, fxRateMode, fxBankCode, fxBufferPercent, notes],
      )) ?? null;
    if (saved) {
      await kvDelete(PRICING_RULES_CACHE_KEY);
      const diffSummary = buildRuleDiffSummary(prevGlobal ?? null, saved);
      if (diffSummary) {
        await insertPricingChangeLog({
          scope: "global",
          tenantId: null,
          modelDisplay: null,
          summaryText: diffSummary,
          previousJson: prevGlobal ? JSON.stringify(prevGlobal) : null,
          nextJson: JSON.stringify(saved),
        });
      }
    }
    return saved;
  }

  const prevTenant = await queryOne<AiPricingRule>(
    `SELECT ${PRICING_RULE_COLUMNS} FROM "AiPricingRule" WHERE "tenantId" = $1 LIMIT 1`,
    [input.tenantId],
  ).catch(() => null);
  const aiInsightsCreditCost =
    input.aiInsightsCreditCost === undefined
      ? normalizeFeatureCreditCost(prevTenant?.aiInsightsCreditCost)
      : normalizeFeatureCreditCost(input.aiInsightsCreditCost);
  const aiMediaSurchargeIdr =
    input.aiMediaSurchargeIdr === undefined
      ? normalizeMediaSurchargeIdr(prevTenant?.aiMediaSurchargeIdr)
      : normalizeMediaSurchargeIdr(input.aiMediaSurchargeIdr);
  const aiMediaCreditCost =
    input.aiMediaCreditCost === undefined
      ? normalizeMediaCreditCost(prevTenant?.aiMediaCreditCost)
      : normalizeMediaCreditCost(input.aiMediaCreditCost);
  const aiFaqMediaSurchargeIdr =
    input.aiFaqMediaSurchargeIdr === undefined
      ? normalizeMediaSurchargeIdr(prevTenant?.aiFaqMediaSurchargeIdr)
      : normalizeMediaSurchargeIdr(input.aiFaqMediaSurchargeIdr);
  const savedTenant =
    (await queryOne<AiPricingRule>(
      'INSERT INTO "AiPricingRule" (id, "tenantId", "usdToIdrRate", "markupPercent", "overrideInputPer1MUsd", "overrideOutputPer1MUsd", "monthlySpendCapIdr", "chatSummaryCreditCost", "aiInsightsCreditCost", "aiMediaSurchargeIdr", "aiMediaCreditCost", "aiFaqMediaSurchargeIdr", "defaultModelId", "fallbackModelId", "fxRateMode", "fxBankCode", "fxBufferPercent", notes, "createdAt", "updatedAt") ' +
        "VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, NOW(), NOW()) " +
        'ON CONFLICT ("tenantId") DO UPDATE SET "usdToIdrRate" = EXCLUDED."usdToIdrRate", "markupPercent" = EXCLUDED."markupPercent", ' +
        '"overrideInputPer1MUsd" = EXCLUDED."overrideInputPer1MUsd", "overrideOutputPer1MUsd" = EXCLUDED."overrideOutputPer1MUsd", ' +
        '"monthlySpendCapIdr" = EXCLUDED."monthlySpendCapIdr", "chatSummaryCreditCost" = EXCLUDED."chatSummaryCreditCost", "aiInsightsCreditCost" = EXCLUDED."aiInsightsCreditCost", ' +
        '"aiMediaSurchargeIdr" = EXCLUDED."aiMediaSurchargeIdr", "aiMediaCreditCost" = EXCLUDED."aiMediaCreditCost", "aiFaqMediaSurchargeIdr" = EXCLUDED."aiFaqMediaSurchargeIdr", ' +
        '"defaultModelId" = EXCLUDED."defaultModelId", "fallbackModelId" = EXCLUDED."fallbackModelId", ' +
        '"fxRateMode" = EXCLUDED."fxRateMode", "fxBankCode" = EXCLUDED."fxBankCode", "fxBufferPercent" = EXCLUDED."fxBufferPercent", ' +
        'notes = EXCLUDED.notes, "updatedAt" = NOW() ' +
        `RETURNING ${PRICING_RULE_COLUMNS}`,
      [uuidv7(), input.tenantId, usdToIdrRate, markupPercent, ovIn, ovOut, spendCap, chatSummaryCreditCost, aiInsightsCreditCost, aiMediaSurchargeIdr, aiMediaCreditCost, aiFaqMediaSurchargeIdr, defaultModelId, fallbackModelId, fxRateMode, fxBankCode, fxBufferPercent, notes],
    )) ?? null;
  if (savedTenant) {
    await kvDelete(PRICING_RULES_CACHE_KEY);
    const diffSummary = buildRuleDiffSummary(prevTenant ?? null, savedTenant);
    if (diffSummary) {
      await insertPricingChangeLog({
        scope: "tenant",
        tenantId: input.tenantId,
        modelDisplay: null,
        summaryText: diffSummary,
        previousJson: prevTenant ? JSON.stringify(prevTenant) : null,
        nextJson: JSON.stringify(savedTenant),
      });
    }
  }
  return savedTenant;
}

export async function deleteTenantAiPricingRule(tenantId: string): Promise<boolean> {
  const row = await queryOne<{ id: string }>(
    'DELETE FROM "AiPricingRule" WHERE "tenantId" = $1 RETURNING id',
    [tenantId],
  );
  if (row) {
    await kvDelete(PRICING_RULES_CACHE_KEY);
    await insertPricingChangeLog({
      scope: "tenant",
      tenantId,
      modelDisplay: null,
      summaryText: "Aturan tarif khusus dihapus; tarif kembali mengikuti aturan global.",
      previousJson: null,
      nextJson: null,
    });
  }
  return Boolean(row);
}

export async function resolveEffectiveAiPricing(tenantId: string): Promise<EffectiveAiPricing> {
  try {
    // Reuse KV cache from listAiPricingRules() so hot-path AI calls, spendCap,
    // /ai-usage, and ai-spend-sync never wake Neon on cache hit.
    const { globalRule, tenantRules } = await listAiPricingRules();
    const tenantRule = tenantRules.find((r) => r.tenantId === tenantId);
    const globalCap =
      globalRule?.monthlySpendCapIdr === 0
        ? null
        : (globalRule?.monthlySpendCapIdr ?? DEFAULT_MONTHLY_SPEND_CAP_IDR);
    const globalChatSummaryCost =
      normalizeChatSummaryCreditCost(globalRule?.chatSummaryCreditCost) ??
      DEFAULT_CHAT_SUMMARY_CREDIT_COST;
    const globalAiInsightsCost =
      normalizeFeatureCreditCost(globalRule?.aiInsightsCreditCost) ??
      DEFAULT_AI_INSIGHTS_CREDIT_COST;
    const globalMediaSurchargeIdr =
      normalizeMediaSurchargeIdr(globalRule?.aiMediaSurchargeIdr) ??
      DEFAULT_AI_MEDIA_SURCHARGE_IDR;
    const globalMediaCreditCost =
      normalizeMediaCreditCost(globalRule?.aiMediaCreditCost) ??
      DEFAULT_AI_MEDIA_CREDIT_COST;
    const globalFaqMediaSurchargeIdr =
      normalizeMediaSurchargeIdr(globalRule?.aiFaqMediaSurchargeIdr) ??
      DEFAULT_AI_FAQ_MEDIA_SURCHARGE_IDR;
    if (tenantRule) {
      const cap =
        tenantRule.monthlySpendCapIdr === 0
          ? null
          : tenantRule.monthlySpendCapIdr != null
            ? tenantRule.monthlySpendCapIdr
            : globalCap;
      return {
        source: "tenant",
        usdToIdrRate: tenantRule.usdToIdrRate,
        markupPercent: tenantRule.markupPercent,
        overrideInputPer1MUsd: tenantRule.overrideInputPer1MUsd,
        overrideOutputPer1MUsd: tenantRule.overrideOutputPer1MUsd,
        monthlySpendCapIdr: cap,
        chatSummaryCreditCost:
          normalizeChatSummaryCreditCost(tenantRule.chatSummaryCreditCost) ??
          globalChatSummaryCost,
        aiInsightsCreditCost:
          normalizeFeatureCreditCost(tenantRule.aiInsightsCreditCost) ??
          globalAiInsightsCost,
        aiMediaSurchargeIdr:
          normalizeMediaSurchargeIdr(tenantRule.aiMediaSurchargeIdr) ??
          globalMediaSurchargeIdr,
        aiMediaCreditCost:
          normalizeMediaCreditCost(tenantRule.aiMediaCreditCost) ??
          globalMediaCreditCost,
        aiFaqMediaSurchargeIdr:
          normalizeMediaSurchargeIdr(tenantRule.aiFaqMediaSurchargeIdr) ??
          globalFaqMediaSurchargeIdr,
        defaultModelId: tenantRule.defaultModelId ?? globalRule?.defaultModelId ?? null,
        fallbackModelId: tenantRule.fallbackModelId ?? globalRule?.fallbackModelId ?? null,
        fxRateMode: tenantRule.fxRateMode ?? globalRule?.fxRateMode ?? "auto_bank",
        fxBankCode: tenantRule.fxBankCode ?? globalRule?.fxBankCode ?? "bca",
        fxBufferPercent: tenantRule.fxBufferPercent ?? globalRule?.fxBufferPercent ?? 2,
        baseUsdToIdrRate: tenantRule.baseUsdToIdrRate ?? globalRule?.baseUsdToIdrRate ?? null,
        fxRateType: tenantRule.fxRateType ?? globalRule?.fxRateType ?? null,
        fxFetchedDate: tenantRule.fxFetchedDate ?? globalRule?.fxFetchedDate ?? null,
        fxFetchedAt: tenantRule.fxFetchedAt ?? globalRule?.fxFetchedAt ?? null,
      };
    }
    if (globalRule) {
      return {
        source: "global",
        usdToIdrRate: globalRule.usdToIdrRate,
        markupPercent: globalRule.markupPercent,
        overrideInputPer1MUsd: globalRule.overrideInputPer1MUsd,
        overrideOutputPer1MUsd: globalRule.overrideOutputPer1MUsd,
        monthlySpendCapIdr: globalCap,
        chatSummaryCreditCost: globalChatSummaryCost,
        aiInsightsCreditCost: globalAiInsightsCost,
        aiMediaSurchargeIdr: globalMediaSurchargeIdr,
        aiMediaCreditCost: globalMediaCreditCost,
        aiFaqMediaSurchargeIdr: globalFaqMediaSurchargeIdr,
        defaultModelId: globalRule.defaultModelId ?? null,
        fallbackModelId: globalRule.fallbackModelId ?? null,
        fxRateMode: globalRule.fxRateMode ?? "auto_bank",
        fxBankCode: globalRule.fxBankCode ?? "bca",
        fxBufferPercent: globalRule.fxBufferPercent ?? 2,
        baseUsdToIdrRate: globalRule.baseUsdToIdrRate ?? null,
        fxRateType: globalRule.fxRateType ?? null,
        fxFetchedDate: globalRule.fxFetchedDate ?? null,
        fxFetchedAt: globalRule.fxFetchedAt ?? null,
      };
    }
  } catch {
    // Fallback to safe defaults if cache/table is unavailable in tests
  }
  return {
    source: "default",
    usdToIdrRate: 16000,
    markupPercent: 0,
    overrideInputPer1MUsd: null,
    overrideOutputPer1MUsd: null,
    monthlySpendCapIdr: DEFAULT_MONTHLY_SPEND_CAP_IDR,
    chatSummaryCreditCost: DEFAULT_CHAT_SUMMARY_CREDIT_COST,
    aiInsightsCreditCost: DEFAULT_AI_INSIGHTS_CREDIT_COST,
    aiMediaSurchargeIdr: DEFAULT_AI_MEDIA_SURCHARGE_IDR,
    aiMediaCreditCost: DEFAULT_AI_MEDIA_CREDIT_COST,
    aiFaqMediaSurchargeIdr: DEFAULT_AI_FAQ_MEDIA_SURCHARGE_IDR,
    defaultModelId: null,
    fxRateMode: "auto_bank",
    fxBankCode: "bca",
    fxBufferPercent: 2,
    baseUsdToIdrRate: null,
    fxRateType: null,
    fxFetchedDate: null,
    fxFetchedAt: null,
  };
}

export interface AiPricingNotice {
  changeId: string;
  scope: "global" | "tenant" | "model";
  summaryText: string;
  createdAt: string;
}

function formatIdrPlain(value: number): string {
  return `Rp ${Math.round(value).toLocaleString("id-ID")}`;
}

function buildRuleDiffSummary(prev: AiPricingRule | null, next: AiPricingRule): string | null {
  if (!prev) {
    return `Tarif AI ditetapkan (Kurs USD/IDR: ${formatIdrPlain(next.usdToIdrRate)}; Markup: ${next.markupPercent}%)`;
  }
  const parts: string[] = [];
  if (prev.usdToIdrRate !== next.usdToIdrRate) {
    parts.push(`Kurs USD/IDR: ${formatIdrPlain(prev.usdToIdrRate)} -> ${formatIdrPlain(next.usdToIdrRate)}`);
  }
  if (prev.markupPercent !== next.markupPercent) {
    parts.push(`Markup: ${prev.markupPercent}% -> ${next.markupPercent}%`);
  }
  if (prev.overrideInputPer1MUsd !== next.overrideInputPer1MUsd) {
    parts.push(
      `Override Input/1M: ${prev.overrideInputPer1MUsd ?? "auto"} -> ${next.overrideInputPer1MUsd ?? "auto"}`,
    );
  }
  if (prev.overrideOutputPer1MUsd !== next.overrideOutputPer1MUsd) {
    parts.push(
      `Override Output/1M: ${prev.overrideOutputPer1MUsd ?? "auto"} -> ${next.overrideOutputPer1MUsd ?? "auto"}`,
    );
  }
  if ((prev.monthlySpendCapIdr ?? null) !== (next.monthlySpendCapIdr ?? null)) {
    const fmtCap = (v: number | null | undefined) =>
      v === 0 ? "Tanpa batas" : v == null ? "Ikut global" : formatIdrPlain(v);
    parts.push(`Spend Cap Bulanan: ${fmtCap(prev.monthlySpendCapIdr)} -> ${fmtCap(next.monthlySpendCapIdr)}`);
  }
  if ((prev.chatSummaryCreditCost ?? null) !== (next.chatSummaryCreditCost ?? null)) {
    const fmtCost = (v: number | null | undefined) =>
      v === 0 ? "Gratis (0 kredit)" : v == null ? "Ikut global" : `${v} kredit`;
    parts.push(
      `Biaya Ringkasan AI: ${fmtCost(prev.chatSummaryCreditCost)} -> ${fmtCost(next.chatSummaryCreditCost)}`,
    );
  }
  if ((prev.aiInsightsCreditCost ?? null) !== (next.aiInsightsCreditCost ?? null)) {
    const fmtCost = (v: number | null | undefined) =>
      v === 0 ? "Gratis (0 kredit)" : v == null ? "Ikut global" : `${v} kredit`;
    parts.push(
      `Biaya AI Insights: ${fmtCost(prev.aiInsightsCreditCost)} -> ${fmtCost(next.aiInsightsCreditCost)}`,
    );
  }
  if ((prev.aiMediaSurchargeIdr ?? null) !== (next.aiMediaSurchargeIdr ?? null)) {
    const fmtIdr = (v: number | null | undefined) =>
      v == null ? "Ikut global" : formatIdrPlain(v);
    parts.push(
      `Surcharge Gambar AI: ${fmtIdr(prev.aiMediaSurchargeIdr)} -> ${fmtIdr(next.aiMediaSurchargeIdr)}`,
    );
  }
  if ((prev.aiMediaCreditCost ?? null) !== (next.aiMediaCreditCost ?? null)) {
    const fmtCost = (v: number | null | undefined) =>
      v === 0 ? "0 kredit" : v == null ? "Ikut global" : `${v} kredit`;
    parts.push(
      `Kredit Gambar AI: ${fmtCost(prev.aiMediaCreditCost)} -> ${fmtCost(next.aiMediaCreditCost)}`,
    );
  }
  if ((prev.aiFaqMediaSurchargeIdr ?? null) !== (next.aiFaqMediaSurchargeIdr ?? null)) {
    const fmtIdr = (v: number | null | undefined) =>
      v == null ? "Ikut global" : formatIdrPlain(v);
    parts.push(
      `Surcharge Gambar FAQ Instan: ${fmtIdr(prev.aiFaqMediaSurchargeIdr)} -> ${fmtIdr(next.aiFaqMediaSurchargeIdr)}`,
    );
  }
  return parts.length > 0 ? parts.join("; ") : null;
}

async function insertPricingChangeLog(input: {
  scope: "global" | "tenant" | "model";
  tenantId: string | null;
  modelDisplay: string | null;
  summaryText: string;
  previousJson: string | null;
  nextJson: string | null;
}): Promise<void> {
  try {
    await query(
      'INSERT INTO "AiPricingChangeLog" (id, scope, "tenantId", "modelDisplay", "summaryText", "previousJson", "nextJson", "createdAt") ' +
        "VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())",
      [
        uuidv7(),
        input.scope,
        input.tenantId,
        input.modelDisplay,
        input.summaryText,
        input.previousJson,
        input.nextJson,
      ],
    );
    // Bump global notice cache version so tenants see new pricing changes immediately.
    await kvPutRaw(PRICING_NOTICE_VERSION_KEY, String(Date.now()), 30 * 24 * 3600).catch(() => {});
  } catch (err) {
    console.error("[aiPricing] failed to log pricing change:", err);
  }
}

export async function getLatestPricingNoticeForTenant(
  tenantId: string,
): Promise<AiPricingNotice | null> {
  try {
    const ver = (await kvGetRaw(PRICING_NOTICE_VERSION_KEY).catch(() => null)) ?? "0";
    const cacheKey = pricingNoticeCacheKey(ver, tenantId);
    const cached = await kvGetRaw(cacheKey).catch(() => null);
    if (cached !== null) {
      if (cached === "null") return null;
      try {
        return JSON.parse(cached) as AiPricingNotice;
      } catch {
        // Fall through to DB refresh on corrupt cache entry
      }
    }

    const [tenantRule, globalRule] = await Promise.all([
      queryOne<AiPricingRule>(
        'SELECT id, "tenantId", "usdToIdrRate", "markupPercent", "overrideInputPer1MUsd", "overrideOutputPer1MUsd" ' +
          'FROM "AiPricingRule" WHERE "tenantId" = $1 LIMIT 1',
        [tenantId],
      ),
      queryOne<AiPricingRule>(
        'SELECT id, "tenantId", "usdToIdrRate", "markupPercent", "overrideInputPer1MUsd", "overrideOutputPer1MUsd" ' +
          'FROM "AiPricingRule" WHERE "tenantId" IS NULL LIMIT 1',
        [],
      ),
    ]);

    const hasCustomRule = Boolean(tenantRule);
    const hasOverride = hasCustomRule
      ? tenantRule?.overrideInputPer1MUsd != null && tenantRule?.overrideOutputPer1MUsd != null
      : globalRule?.overrideInputPer1MUsd != null && globalRule?.overrideOutputPer1MUsd != null;

    const scopes: string[] = [hasCustomRule ? "tenant" : "global"];
    if (!hasOverride) scopes.push("model");

    const latest = await queryOne<{
      id: string;
      scope: "global" | "tenant" | "model";
      summaryText: string;
      createdAt: string | Date;
    }>(
      'SELECT id, scope, "summaryText", "createdAt" FROM "AiPricingChangeLog" ' +
        'WHERE (scope = ANY($1) AND ("tenantId" IS NULL OR "tenantId" = $2)) ' +
        'ORDER BY "createdAt" DESC LIMIT 1',
      [scopes, tenantId],
    );
    if (!latest) {
      await kvPutRaw(cacheKey, "null", PLATFORM_AI_CACHE_TTL_S).catch(() => {});
      return null;
    }

    const ack = await queryOne<{ lastAckChangeId: string }>(
      'SELECT "lastAckChangeId" FROM "AiPricingNoticeAck" WHERE "tenantId" = $1 LIMIT 1',
      [tenantId],
    );
    if (ack?.lastAckChangeId === latest.id) {
      await kvPutRaw(cacheKey, "null", PLATFORM_AI_CACHE_TTL_S).catch(() => {});
      return null;
    }

    const notice: AiPricingNotice = {
      changeId: latest.id,
      scope: latest.scope,
      summaryText: latest.summaryText,
      createdAt:
        latest.createdAt instanceof Date
          ? latest.createdAt.toISOString()
          : String(latest.createdAt),
    };
    await kvPutRaw(cacheKey, JSON.stringify(notice), PLATFORM_AI_CACHE_TTL_S).catch(() => {});
    return notice;
  } catch {
    return null;
  }
}

export async function acknowledgePricingNotice(
  tenantId: string,
  changeId: string,
  userId?: string | null,
): Promise<void> {
  await query(
    'INSERT INTO "AiPricingNoticeAck" ("tenantId", "lastAckChangeId", "ackByUserId", "ackAt") ' +
      "VALUES ($1, $2, $3, NOW()) " +
      'ON CONFLICT ("tenantId") DO UPDATE SET "lastAckChangeId" = EXCLUDED."lastAckChangeId", ' +
      '"ackByUserId" = EXCLUDED."ackByUserId", "ackAt" = NOW()',
    [tenantId, changeId, userId ?? null],
  );
  const ver = (await kvGetRaw(PRICING_NOTICE_VERSION_KEY).catch(() => null)) ?? "0";
  await kvPutRaw(pricingNoticeCacheKey(ver, tenantId), "null", PLATFORM_AI_CACHE_TTL_S).catch(() => {});
}
