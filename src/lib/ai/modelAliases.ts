import { kvDelete, kvGetRaw, kvPutRaw } from "@/lib/cache/kv";
import { query, queryOne } from "@/lib/db";
import { uuidv7 } from "@/lib/uuidv7";

const PLATFORM_AI_CACHE_TTL_S = 3600;
const MODEL_MAPPINGS_CACHE_KEY = "platform:ai:model_mappings";
const PRICING_RULES_CACHE_KEY = "platform:ai:pricing_rules";

export interface LlmModelMapping {
  id: string;
  provider: string;
  realModel: string;
  displayName: string;
  inputCostPer1MUsd: number;
  outputCostPer1MUsd: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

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
      'SELECT id, provider, "realModel", "displayName", "inputCostPer1MUsd", "outputCostPer1MUsd", "isActive", "createdAt", "updatedAt" ' +
        'FROM "LlmModelMapping" ORDER BY "createdAt" ASC',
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
  isActive?: boolean;
}): Promise<{ ok: true; data: LlmModelMapping } | { ok: false; conflict: boolean }> {
  const existing = await queryOne<{ id: string }>(
    'SELECT id FROM "LlmModelMapping" WHERE LOWER("realModel") = LOWER($1) LIMIT 1',
    [input.realModel.trim()],
  );
  if (existing) return { ok: false, conflict: true };

  const row = await queryOne<LlmModelMapping>(
    'INSERT INTO "LlmModelMapping" (id, provider, "realModel", "displayName", "inputCostPer1MUsd", "outputCostPer1MUsd", "isActive", "createdAt", "updatedAt") ' +
      "VALUES ($1, $2, $3, $4, $5, $6, $7, NOW(), NOW()) " +
      'RETURNING id, provider, "realModel", "displayName", "inputCostPer1MUsd", "outputCostPer1MUsd", "isActive", "createdAt", "updatedAt"',
    [
      uuidv7(),
      input.provider.trim(),
      input.realModel.trim(),
      input.displayName.trim(),
      Number(input.inputCostPer1MUsd ?? 0.075),
      Number(input.outputCostPer1MUsd ?? 0.3),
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
  if (typeof patch.isActive === "boolean") {
    params.push(patch.isActive);
    sets.push(`"isActive" = $${params.length}`);
  }
  if (sets.length === 0) return null;
  sets.push('"updatedAt" = NOW()');

  const updated =
    (await queryOne<LlmModelMapping>(
      `UPDATE "LlmModelMapping" SET ${sets.join(", ")} WHERE id = $1 ` +
        'RETURNING id, provider, "realModel", "displayName", "inputCostPer1MUsd", "outputCostPer1MUsd", "isActive", "createdAt", "updatedAt"',
      params,
    )) ?? null;
  if (updated) await kvDelete(MODEL_MAPPINGS_CACHE_KEY);
  return updated;
}

export async function deleteLlmModelMapping(id: string): Promise<boolean> {
  const row = await queryOne<{ id: string }>(
    'DELETE FROM "LlmModelMapping" WHERE id = $1 RETURNING id',
    [id],
  );
  if (row) await kvDelete(MODEL_MAPPINGS_CACHE_KEY);
  return Boolean(row);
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
    .replace(/gemini-[a-z0-9.-]+/gi, "LLM")
    .replace(/\b(gemini|openai|anthropic|claude|deepseek|groq|gpt-[a-z0-9.-]+)\b/gi, "AI");
}

// ─── PENGATURAN HARGA LLM (GLOBAL DEFAULT & CUSTOM PER TENANT) ────────────────

export interface AiPricingRule {
  id: string;
  tenantId: string | null;
  tenantName?: string | null;
  usdToIdrRate: number;
  markupPercent: number;
  overrideInputPer1MUsd: number | null;
  overrideOutputPer1MUsd: number | null;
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
}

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
        'r."overrideInputPer1MUsd", r."overrideOutputPer1MUsd", r.notes, r."createdAt", r."updatedAt" ' +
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
  const notes = input.notes?.trim() || null;

  if (input.tenantId === null) {
    const saved =
      (await queryOne<AiPricingRule>(
        'INSERT INTO "AiPricingRule" (id, "tenantId", "usdToIdrRate", "markupPercent", "overrideInputPer1MUsd", "overrideOutputPer1MUsd", notes, "createdAt", "updatedAt") ' +
          "VALUES ($1, NULL, $2, $3, $4, $5, $6, NOW(), NOW()) " +
          'ON CONFLICT (id) DO UPDATE SET "usdToIdrRate" = EXCLUDED."usdToIdrRate", "markupPercent" = EXCLUDED."markupPercent", ' +
          '"overrideInputPer1MUsd" = EXCLUDED."overrideInputPer1MUsd", "overrideOutputPer1MUsd" = EXCLUDED."overrideOutputPer1MUsd", ' +
          'notes = EXCLUDED.notes, "updatedAt" = NOW() ' +
          'RETURNING id, "tenantId", "usdToIdrRate", "markupPercent", "overrideInputPer1MUsd", "overrideOutputPer1MUsd", notes, "createdAt", "updatedAt"',
        [GLOBAL_PRICING_ID, usdToIdrRate, markupPercent, ovIn, ovOut, notes],
      )) ?? null;
    if (saved) await kvDelete(PRICING_RULES_CACHE_KEY);
    return saved;
  }

  const savedTenant =
    (await queryOne<AiPricingRule>(
      'INSERT INTO "AiPricingRule" (id, "tenantId", "usdToIdrRate", "markupPercent", "overrideInputPer1MUsd", "overrideOutputPer1MUsd", notes, "createdAt", "updatedAt") ' +
        "VALUES ($1, $2, $3, $4, $5, $6, $7, NOW(), NOW()) " +
        'ON CONFLICT ("tenantId") DO UPDATE SET "usdToIdrRate" = EXCLUDED."usdToIdrRate", "markupPercent" = EXCLUDED."markupPercent", ' +
        '"overrideInputPer1MUsd" = EXCLUDED."overrideInputPer1MUsd", "overrideOutputPer1MUsd" = EXCLUDED."overrideOutputPer1MUsd", ' +
        'notes = EXCLUDED.notes, "updatedAt" = NOW() ' +
        'RETURNING id, "tenantId", "usdToIdrRate", "markupPercent", "overrideInputPer1MUsd", "overrideOutputPer1MUsd", notes, "createdAt", "updatedAt"',
      [uuidv7(), input.tenantId, usdToIdrRate, markupPercent, ovIn, ovOut, notes],
    )) ?? null;
  if (savedTenant) await kvDelete(PRICING_RULES_CACHE_KEY);
  return savedTenant;
}

export async function deleteTenantAiPricingRule(tenantId: string): Promise<boolean> {
  const row = await queryOne<{ id: string }>(
    'DELETE FROM "AiPricingRule" WHERE "tenantId" = $1 RETURNING id',
    [tenantId],
  );
  if (row) await kvDelete(PRICING_RULES_CACHE_KEY);
  return Boolean(row);
}

export async function resolveEffectiveAiPricing(tenantId: string): Promise<EffectiveAiPricing> {
  try {
    const rows = await query<AiPricingRule>(
      'SELECT id, "tenantId", "usdToIdrRate", "markupPercent", "overrideInputPer1MUsd", "overrideOutputPer1MUsd", notes, "createdAt", "updatedAt" ' +
        'FROM "AiPricingRule" WHERE "tenantId" IS NULL OR "tenantId" = $1',
      [tenantId],
    );
    const tenantRule = rows.find((r) => r.tenantId === tenantId);
    const globalRule = rows.find((r) => r.tenantId === null);
    if (tenantRule) {
      return {
        source: "tenant",
        usdToIdrRate: tenantRule.usdToIdrRate,
        markupPercent: tenantRule.markupPercent,
        overrideInputPer1MUsd: tenantRule.overrideInputPer1MUsd,
        overrideOutputPer1MUsd: tenantRule.overrideOutputPer1MUsd,
      };
    }
    if (globalRule) {
      return {
        source: "global",
        usdToIdrRate: globalRule.usdToIdrRate,
        markupPercent: globalRule.markupPercent,
        overrideInputPer1MUsd: globalRule.overrideInputPer1MUsd,
        overrideOutputPer1MUsd: globalRule.overrideOutputPer1MUsd,
      };
    }
  } catch {
    // Fallback to safe defaults if table is unavailable in tests
  }
  return {
    source: "default",
    usdToIdrRate: 16000,
    markupPercent: 0,
    overrideInputPer1MUsd: null,
    overrideOutputPer1MUsd: null,
  };
}
