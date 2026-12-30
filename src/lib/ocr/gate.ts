import {
  DEMO_OCR_DAILY_QUOTA,
  DEMO_OCR_OVERFLOW_AI_WEIGHT,
  DEMO_OCR_TIER,
  demoOcrPeriodKey,
  OCR_OVERAGE_PRICE_IDR,
  OCR_TIER_QUOTAS,
  type OcrTier,
} from "@/lib/addonKeys";
import { debitAiWallet, getAiWalletBalance, refundAiWallet } from "@/lib/ai/wallet";
import { queryOne } from "@/lib/db";
import { DEMO_PLAN_ID } from "@/lib/demoTrial";
import { countRawAiRepliesToday } from "@/lib/quota";
import { currentDateKeyWib, currentMonthKey } from "@/lib/quotaCounter";
import { getTenantConfig, type TenantAddonConfig } from "@/lib/tenantConfig";
import { getTenantActivation, type TenantActivation } from "@/lib/tenantGate";
import { isAllowedOcrMimetype, normalizeMimetype } from "./mediaGuard";

export type OcrAccessSource = "addon" | "demo_trial";

export type OcrGateReason =
  | "ok"
  | "tenant_inactive"
  | "tenant_suspended"
  | "trial_expired"
  | "unsupported_media"
  | "addon_required"
  | "quota_exceeded"
  | "gate_error";

export interface OcrEntitlement {
  tier: OcrTier | null;
  source: OcrAccessSource | null;
  maxQuota: number;
  baseQuota: number;
  periodKey: string | null;
}

export interface OcrAccessResult {
  allowed: boolean;
  tier: OcrTier | null;
  source: OcrAccessSource | null;
  used: number;
  max: number;
  baseQuota: number;
  overflowUsed: number;
  overflowAiUnits: number;
  periodKey: string | null;
  reason: OcrGateReason;
  isOverage?: boolean;
  overageChargeIdr?: number;
  overageRefId?: string | null;
}

export interface OcrMediaInput {
  type?: string | null;
  mimetype?: string | null;
}

export interface OcrAccessOptions {
  media?: OcrMediaInput;
  now?: Date;
  overageRefId?: string | null;
}

function denied(reason: OcrGateReason, partial?: Partial<OcrAccessResult>): OcrAccessResult {
  return {
    allowed: false,
    tier: null,
    source: null,
    used: 0,
    max: 0,
    baseQuota: 0,
    overflowUsed: 0,
    overflowAiUnits: 0,
    periodKey: null,
    reason,
    ...partial,
  };
}

function computeDemoOverflow(source: OcrAccessSource | null, used: number) {
  if (source !== "demo_trial") {
    return { overflowUsed: 0, overflowAiUnits: 0 };
  }
  const overflowUsed = Math.max(0, used - DEMO_OCR_DAILY_QUOTA);
  return {
    overflowUsed,
    overflowAiUnits: overflowUsed * DEMO_OCR_OVERFLOW_AI_WEIGHT,
  };
}

export function isOcrImageMedia(input: OcrMediaInput): boolean {
  const type = input.type?.trim().toLowerCase() ?? "";
  const mimetype = normalizeMimetype(input.mimetype);
  if (mimetype) return isAllowedOcrMimetype(mimetype);
  return type === "image";
}

export function resolveTenantOcrEntitlement(
  addons: TenantAddonConfig,
  activation: Pick<TenantActivation, "planId" | "trialEndsAt" | "trialExpired">,
  now = new Date(),
): OcrEntitlement {
  const monthKey = currentMonthKey(now);
  if (addons.ocrSmart === true) {
    const q = OCR_TIER_QUOTAS.smart;
    return { tier: "smart", source: "addon", maxQuota: q, baseQuota: q, periodKey: monthKey };
  }
  if (addons.ocrStandard === true) {
    const q = OCR_TIER_QUOTAS.standard;
    return { tier: "standard", source: "addon", maxQuota: q, baseQuota: q, periodKey: monthKey };
  }
  if (addons.ocrBasic === true) {
    const q = OCR_TIER_QUOTAS.basic;
    return { tier: "basic", source: "addon", maxQuota: q, baseQuota: q, periodKey: monthKey };
  }

  const isDemo = activation.planId === DEMO_PLAN_ID || Boolean(activation.trialEndsAt);
  if (isDemo && !activation.trialExpired) {
    return {
      tier: DEMO_OCR_TIER,
      source: "demo_trial",
      maxQuota: DEMO_OCR_DAILY_QUOTA,
      baseQuota: DEMO_OCR_DAILY_QUOTA,
      periodKey: demoOcrPeriodKey(currentDateKeyWib(now)),
    };
  }

  return { tier: null, source: null, maxQuota: 0, baseQuota: 0, periodKey: null };
}

interface ResolvedGateContext {
  ok: true;
  entitlement: OcrEntitlement & { tier: OcrTier; source: OcrAccessSource; periodKey: string };
  effectiveMax: number;
}

async function resolveGateContext(
  tenantId: string,
  opts?: OcrAccessOptions,
): Promise<ResolvedGateContext | { ok: false; result: OcrAccessResult }> {
  if (opts?.media && !isOcrImageMedia(opts.media)) {
    return { ok: false, result: denied("unsupported_media") };
  }

  const now = opts?.now ?? new Date();
  const [cfg, activation] = await Promise.all([
    getTenantConfig(tenantId),
    getTenantActivation(tenantId, { includePlanId: true }),
  ]);

  if (activation.suspendedAt !== null) {
    return { ok: false, result: denied("tenant_suspended") };
  }
  if (activation.trialExpired) {
    return { ok: false, result: denied("trial_expired") };
  }
  if (activation.pending) {
    return { ok: false, result: denied("tenant_inactive") };
  }

  const ent = resolveTenantOcrEntitlement(cfg.addons, activation, now);
  if (!ent.tier || !ent.source || !ent.periodKey) {
    return { ok: false, result: denied("addon_required") };
  }

  let effectiveMax = ent.maxQuota;
  if (ent.source === "demo_trial") {
    let maxAiRepliesPerDay = cfg.plan.maxAiRepliesPerDay;
    if (maxAiRepliesPerDay === undefined) {
      const planRow = await queryOne<{ maxAiRepliesPerDay: number | null }>(
        'SELECT p."maxAiRepliesPerDay" FROM "Tenant" t LEFT JOIN "Plan" p ON p.id = t."planId" WHERE t.id = $1',
        [tenantId],
      );
      maxAiRepliesPerDay = planRow?.maxAiRepliesPerDay ?? null;
    }
    if (
      maxAiRepliesPerDay !== null &&
      (typeof maxAiRepliesPerDay !== "number" || !Number.isFinite(maxAiRepliesPerDay))
    ) {
      return { ok: false, result: denied("gate_error") };
    }
    const autoReplyUsedToday = await countRawAiRepliesToday(tenantId, now);
    if (typeof autoReplyUsedToday !== "number" || !Number.isFinite(autoReplyUsedToday)) {
      return { ok: false, result: denied("gate_error") };
    }
    const safeAutoReplyUsed = Math.max(0, autoReplyUsedToday);
    const overflowSlots =
      maxAiRepliesPerDay !== null && maxAiRepliesPerDay > 0
        ? Math.floor(Math.max(0, maxAiRepliesPerDay - safeAutoReplyUsed) / DEMO_OCR_OVERFLOW_AI_WEIGHT)
        : 0;
    effectiveMax = DEMO_OCR_DAILY_QUOTA + overflowSlots;
  }

  if (!Number.isFinite(effectiveMax)) {
    return { ok: false, result: denied("gate_error") };
  }
  if (effectiveMax <= 0) {
    return {
      ok: false,
      result: denied("quota_exceeded", {
        tier: ent.tier,
        source: ent.source,
        max: 0,
        baseQuota: ent.baseQuota,
        periodKey: ent.periodKey,
      }),
    };
  }

  return {
    ok: true,
    entitlement: ent as OcrEntitlement & { tier: OcrTier; source: OcrAccessSource; periodKey: string },
    effectiveMax,
  };
}

export async function checkOcrAccess(
  tenantId: string,
  opts?: OcrAccessOptions,
): Promise<OcrAccessResult> {
  try {
    const ctx = await resolveGateContext(tenantId, opts);
    if (!ctx.ok) return ctx.result;

    const { entitlement, effectiveMax } = ctx;
    const row = await queryOne<{ used: number }>(
      'SELECT "used" FROM "OcrQuotaCounter" WHERE "tenantId" = $1 AND "periodKey" = $2',
      [tenantId, entitlement.periodKey],
    );
    const used = Number(row?.used ?? 0);
    if (!Number.isFinite(used)) return denied("gate_error");

    const { overflowUsed, overflowAiUnits } = computeDemoOverflow(entitlement.source, used);
    if (used >= effectiveMax) {
      // Untuk add-on OCR berbayar, izinkan lewat checkOcrAccess bila saldo AI Wallet cukup untuk overage.
      if (entitlement.source === "addon") {
        const chargeIdr = OCR_OVERAGE_PRICE_IDR[entitlement.tier];
        const walletBalance = await getAiWalletBalance(tenantId).catch(() => 0);
        if (walletBalance >= chargeIdr) {
          return {
            allowed: true,
            tier: entitlement.tier,
            source: entitlement.source,
            used,
            max: effectiveMax,
            baseQuota: entitlement.baseQuota,
            overflowUsed: Math.max(0, used - entitlement.baseQuota),
            overflowAiUnits: 0,
            periodKey: entitlement.periodKey,
            reason: "ok",
            isOverage: true,
            overageChargeIdr: chargeIdr,
          };
        }
      }
      return denied("quota_exceeded", {
        tier: entitlement.tier,
        source: entitlement.source,
        used,
        max: effectiveMax,
        baseQuota: entitlement.baseQuota,
        overflowUsed,
        overflowAiUnits,
        periodKey: entitlement.periodKey,
      });
    }

    return {
      allowed: true,
      tier: entitlement.tier,
      source: entitlement.source,
      used,
      max: effectiveMax,
      baseQuota: entitlement.baseQuota,
      overflowUsed,
      overflowAiUnits,
      periodKey: entitlement.periodKey,
      reason: "ok",
    };
  } catch {
    return denied("gate_error");
  }
}

export async function reserveOcrSlot(
  tenantId: string,
  opts?: OcrAccessOptions,
): Promise<OcrAccessResult> {
  try {
    const ctx = await resolveGateContext(tenantId, opts);
    if (!ctx.ok) return ctx.result;

    const { entitlement, effectiveMax } = ctx;
    const row = await queryOne<{ used: number }>(
      `INSERT INTO "OcrQuotaCounter" ("tenantId", "periodKey", "used", "updatedAt")
       VALUES ($1, $2, 1, now())
       ON CONFLICT ("tenantId", "periodKey")
       DO UPDATE SET "used" = "OcrQuotaCounter"."used" + 1, "updatedAt" = now()
       WHERE "OcrQuotaCounter"."used" < $3
       RETURNING "used"`,
      [tenantId, entitlement.periodKey, effectiveMax],
    );

    if (!row) {
      let actualUsed = effectiveMax;
      try {
        const cur = await queryOne<{ used: number }>(
          'SELECT "used" FROM "OcrQuotaCounter" WHERE "tenantId" = $1 AND "periodKey" = $2',
          [tenantId, entitlement.periodKey],
        );
        const n = Number(cur?.used);
        if (cur && Number.isFinite(n)) {
          actualUsed = Math.max(0, n);
        }
      } catch {
        // Fallback to effectiveMax when lookup fails
      }

      // Add-on OCR berbayar: bila kuota habis, potong overage atomik dari AI Wallet.
      if (entitlement.source === "addon") {
        const chargeIdr = OCR_OVERAGE_PRICE_IDR[entitlement.tier];
        const overageRefId = opts?.overageRefId ?? `ocr_overage:${tenantId}:${entitlement.periodKey}:${Date.now()}:${actualUsed + 1}`;
        const debit = await debitAiWallet({
          tenantId,
          amountIdr: chargeIdr,
          reason: "ocr_overage",
          feature: "ocr_vision",
          refId: overageRefId,
        }).catch(() => ({ ok: false, balanceIdr: 0, insufficient: true }));
        if (debit.ok) {
          const bumped = await queryOne<{ used: number }>(
            `UPDATE "OcrQuotaCounter"
             SET "used" = "OcrQuotaCounter"."used" + 1, "updatedAt" = now()
             WHERE "tenantId" = $1 AND "periodKey" = $2
             RETURNING "used"`,
            [tenantId, entitlement.periodKey],
          );
          return {
            allowed: true,
            tier: entitlement.tier,
            source: entitlement.source,
            used: Number(bumped?.used ?? actualUsed + 1),
            max: effectiveMax,
            baseQuota: entitlement.baseQuota,
            overflowUsed: Math.max(0, Number(bumped?.used ?? actualUsed + 1) - entitlement.baseQuota),
            overflowAiUnits: 0,
            periodKey: entitlement.periodKey,
            reason: "ok",
            isOverage: true,
            overageChargeIdr: chargeIdr,
            overageRefId,
          };
        }
      }

      const { overflowUsed, overflowAiUnits } = computeDemoOverflow(entitlement.source, actualUsed);
      return denied("quota_exceeded", {
        tier: entitlement.tier,
        source: entitlement.source,
        used: actualUsed,
        max: effectiveMax,
        baseQuota: entitlement.baseQuota,
        overflowUsed,
        overflowAiUnits,
        periodKey: entitlement.periodKey,
      });
    }

    const used = Number(row.used);
    if (!Number.isFinite(used)) return denied("gate_error");
    const { overflowUsed, overflowAiUnits } = computeDemoOverflow(entitlement.source, used);
    return {
      allowed: true,
      tier: entitlement.tier,
      source: entitlement.source,
      used,
      max: effectiveMax,
      baseQuota: entitlement.baseQuota,
      overflowUsed,
      overflowAiUnits,
      periodKey: entitlement.periodKey,
      reason: "ok",
    };
  } catch {
    return denied("gate_error");
  }
}

export async function releaseOcrSlot(
  tenantId: string,
  periodKey: string,
  overage?: { chargeIdr?: number; refId?: string | null },
): Promise<number | null> {
  if (overage?.chargeIdr && overage.chargeIdr > 0 && overage.refId) {
    await refundAiWallet({
      tenantId,
      amountIdr: overage.chargeIdr,
      feature: "ocr_vision",
      refId: overage.refId,
    }).catch(() => {});
  }
  try {
    const row = await queryOne<{ used: number }>(
      `UPDATE "OcrQuotaCounter"
       SET "used" = GREATEST("used" - 1, 0), "updatedAt" = now()
       WHERE "tenantId" = $1 AND "periodKey" = $2
       RETURNING "used"`,
      [tenantId, periodKey],
    );
    if (!row) return null;
    const used = Number(row.used);
    return Number.isFinite(used) ? used : null;
  } catch {
    return null;
  }
}
