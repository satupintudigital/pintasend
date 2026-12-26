import { kvDelete, kvGetRaw, kvPutRaw } from "@/lib/cache/kv";
import { query, queryOne } from "@/lib/db";
import { uuidv7 } from "@/lib/uuidv7";

const PLATFORM_AI_CACHE_TTL_S = 3600;
const MODEL_MAPPINGS_CACHE_KEY = "platform:ai:model_mappings";
const PRICING_RULES_CACHE_KEY = "platform:ai:pricing_rules";
const PRICING_NOTICE_VERSION_KEY = "platform:ai:pricing_notice_ver";
const pricingNoticeCacheKey = (ver: string, tenantId: string) =>
  `ai:pricing_notice:v${ver}:${tenantId}`;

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

  const existing = await queryOne<LlmModelMapping>(
    'SELECT id, provider, "realModel", "displayName", "inputCostPer1MUsd", "outputCostPer1MUsd", "isActive", "createdAt", "updatedAt" ' +
      'FROM "LlmModelMapping" WHERE id = $1 LIMIT 1',
    [id],
  ).catch(() => null);

  const updated =
    (await queryOne<LlmModelMapping>(
      `UPDATE "LlmModelMapping" SET ${sets.join(", ")} WHERE id = $1 ` +
        'RETURNING id, provider, "realModel", "displayName", "inputCostPer1MUsd", "outputCostPer1MUsd", "isActive", "createdAt", "updatedAt"',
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

export const DEFAULT_MONTHLY_SPEND_CAP_IDR = 500_000;

export interface AiPricingRule {
  id: string;
  tenantId: string | null;
  tenantName?: string | null;
  usdToIdrRate: number;
  markupPercent: number;
  overrideInputPer1MUsd: number | null;
  overrideOutputPer1MUsd: number | null;
  monthlySpendCapIdr?: number | null;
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
        'r."overrideInputPer1MUsd", r."overrideOutputPer1MUsd", r."monthlySpendCapIdr", r.notes, r."createdAt", r."updatedAt" ' +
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
  const notes = input.notes?.trim() || null;

  if (input.tenantId === null) {
    const prevGlobal = await queryOne<AiPricingRule>(
      'SELECT id, "tenantId", "usdToIdrRate", "markupPercent", "overrideInputPer1MUsd", "overrideOutputPer1MUsd", "monthlySpendCapIdr", notes, "createdAt", "updatedAt" ' +
        'FROM "AiPricingRule" WHERE "tenantId" IS NULL LIMIT 1',
      [],
    ).catch(() => null);
    const saved =
      (await queryOne<AiPricingRule>(
        'INSERT INTO "AiPricingRule" (id, "tenantId", "usdToIdrRate", "markupPercent", "overrideInputPer1MUsd", "overrideOutputPer1MUsd", "monthlySpendCapIdr", notes, "createdAt", "updatedAt") ' +
          "VALUES ($1, NULL, $2, $3, $4, $5, $6, $7, NOW(), NOW()) " +
          'ON CONFLICT (id) DO UPDATE SET "usdToIdrRate" = EXCLUDED."usdToIdrRate", "markupPercent" = EXCLUDED."markupPercent", ' +
          '"overrideInputPer1MUsd" = EXCLUDED."overrideInputPer1MUsd", "overrideOutputPer1MUsd" = EXCLUDED."overrideOutputPer1MUsd", ' +
          '"monthlySpendCapIdr" = EXCLUDED."monthlySpendCapIdr", notes = EXCLUDED.notes, "updatedAt" = NOW() ' +
          'RETURNING id, "tenantId", "usdToIdrRate", "markupPercent", "overrideInputPer1MUsd", "overrideOutputPer1MUsd", "monthlySpendCapIdr", notes, "createdAt", "updatedAt"',
        [GLOBAL_PRICING_ID, usdToIdrRate, markupPercent, ovIn, ovOut, spendCap, notes],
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
    'SELECT id, "tenantId", "usdToIdrRate", "markupPercent", "overrideInputPer1MUsd", "overrideOutputPer1MUsd", "monthlySpendCapIdr", notes, "createdAt", "updatedAt" ' +
      'FROM "AiPricingRule" WHERE "tenantId" = $1 LIMIT 1',
    [input.tenantId],
  ).catch(() => null);
  const savedTenant =
    (await queryOne<AiPricingRule>(
      'INSERT INTO "AiPricingRule" (id, "tenantId", "usdToIdrRate", "markupPercent", "overrideInputPer1MUsd", "overrideOutputPer1MUsd", "monthlySpendCapIdr", notes, "createdAt", "updatedAt") ' +
        "VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW(), NOW()) " +
        'ON CONFLICT ("tenantId") DO UPDATE SET "usdToIdrRate" = EXCLUDED."usdToIdrRate", "markupPercent" = EXCLUDED."markupPercent", ' +
        '"overrideInputPer1MUsd" = EXCLUDED."overrideInputPer1MUsd", "overrideOutputPer1MUsd" = EXCLUDED."overrideOutputPer1MUsd", ' +
        '"monthlySpendCapIdr" = EXCLUDED."monthlySpendCapIdr", notes = EXCLUDED.notes, "updatedAt" = NOW() ' +
        'RETURNING id, "tenantId", "usdToIdrRate", "markupPercent", "overrideInputPer1MUsd", "overrideOutputPer1MUsd", "monthlySpendCapIdr", notes, "createdAt", "updatedAt"',
      [uuidv7(), input.tenantId, usdToIdrRate, markupPercent, ovIn, ovOut, spendCap, notes],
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
