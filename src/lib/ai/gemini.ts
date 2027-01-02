import { getChatD1, queryChatD1 } from "@/lib/d1Chat";
import { query } from "@/lib/db";
import { uuidv7 } from "@/lib/uuidv7";
import { markWorkSignal } from "@/lib/workSignal";
import { getTenantConfig } from "@/lib/tenantConfig";
import { getDailyFxRate } from "./fxRate";
import { sanitizeKnowledgeMediaItems, type KnowledgeMediaItem } from "./knowledgeMedia";
import {
  DEFAULT_AI_FAQ_MEDIA_SURCHARGE_IDR,
  DEFAULT_AI_MEDIA_CREDIT_COST,
  DEFAULT_AI_MEDIA_SURCHARGE_IDR,
  listLlmModelMappings,
  normalizeUsageWeight,
  resolveEffectiveAiPricing,
  resolveEffectiveAiWeight,
  resolveMaskedModel,
  type AiFeatureKey,
} from "./modelAliases";
import { callLlmJson } from "./modelRouter";
import { computeEffectiveSellFxRate, computeTokenCostBreakdown } from "./pricingCalc";
import { bumpMonthlyAiSpendCache } from "./spendCap";

export type AiFeature = AiFeatureKey;

export interface GeminiUsage {
  promptTokens: number;
  candidatesTokens: number;
  totalTokens: number;
}

export interface GeminiCallResult<T> {
  ok: boolean;
  data?: T;
  provider?: string;
  model: string;
  usage: GeminiUsage;
  latencyMs: number;
  statusCode?: number;
  error?: string;
  attempts?: number;
}

export async function callGeminiJson<T>(input: {
  prompt: string;
  temperature?: number;
  timeoutMs?: number;
  maxAttempts?: number;
  retryDelayMs?: number;
  tenantId?: string | null;
  feature?: AiFeatureKey | string | null;
  modelId?: string | null;
}): Promise<GeminiCallResult<T>> {
  return callLlmJson<T>(input);
}

export async function recordAiUsage(input: {
  tenantId: string;
  userId?: string | null;
  conversationId?: string | null;
  feature: AiFeature | "ai_insights_sandbox";
  provider?: string;
  model: string;
  usage: GeminiUsage;
  latencyMs: number;
  status: "success" | "error";
  errorMessage?: string | null;
  inputPreview?: string | null;
  outputPreview?: string | null;
  weight?: number;
  walletChargedIdr?: number;
  mediaCount?: number;
  mediaItems?: KnowledgeMediaItem[];
  mediaSurchargePerUnitIdr?: number;
  mediaCreditPerUnit?: number;
  overrideBaseCostIdr?: number;
}): Promise<void> {
  try {
    const id = uuidv7();
    let provider: string = input.provider ?? "unknown";
    let weight =
      input.weight !== undefined ? normalizeUsageWeight(input.weight, 1) : 1;
    const walletChargedIdr =
      typeof input.walletChargedIdr === "number" && Number.isFinite(input.walletChargedIdr) && input.walletChargedIdr > 0
        ? Math.trunc(input.walletChargedIdr)
        : 0;
    let costUsd: number | null = null;
    let costIdr: number | null = null;
    let realCostUsd: number | null = null;
    let realCostIdr: number | null = null;
    let profitIdr: number | null = null;
    let fxBaseRate: number | null = null;
    let fxSellRate: number | null = null;
    let pricingSnapshotJson: string | null = null;

    try {
      const [mappings, pricing, tenantCfg] = await Promise.all([
        listLlmModelMappings(),
        resolveEffectiveAiPricing(input.tenantId),
        getTenantConfig(input.tenantId).catch(() => null),
      ]);
      const normalizedModel = (input.model || "").trim().toLowerCase();
      const matchedMapping =
        mappings.find((m) => m.isActive && m.realModel.trim().toLowerCase() === normalizedModel) ??
        mappings.find((m) => m.realModel.trim().toLowerCase() === normalizedModel);
      if (!input.provider && matchedMapping?.provider) {
        provider = matchedMapping.provider;
      }
      if (input.weight === undefined && matchedMapping?.aiWeight !== undefined) {
        weight = resolveEffectiveAiWeight({
          baseWeight: matchedMapping.aiWeight,
          displayName: matchedMapping.displayName,
          firstPaidAt: tenantCfg?.firstPaidAt ?? null,
        });
      }

      const masked = resolveMaskedModel(input.model, mappings);
      const sellIn =
        pricing.overrideInputPer1MUsd ??
        matchedMapping?.inputCostPer1MUsd ??
        masked.inputCostPer1MUsd ??
        0.075;
      const sellOut =
        pricing.overrideOutputPer1MUsd ??
        matchedMapping?.outputCostPer1MUsd ??
        masked.outputCostPer1MUsd ??
        0.3;
      const realIn = matchedMapping?.realInputCostPer1MUsd ?? sellIn;
      const realOut = matchedMapping?.realOutputCostPer1MUsd ?? sellOut;

      const fxRateMode = pricing.fxRateMode ?? "auto_bank";
      const fxBankCode = pricing.fxBankCode ?? "bca";
      const fxBufferPercent = pricing.fxBufferPercent ?? 2;

      let baseUsdToIdrRate = pricing.baseUsdToIdrRate ?? pricing.usdToIdrRate;
      let fxRateType: string | null = pricing.fxRateType ?? null;
      let fxSource: string = "manual";

      if (fxRateMode === "auto_bank") {
        const fxRes = await getDailyFxRate({
          bankCode: fxBankCode,
          fallbackRate: pricing.baseUsdToIdrRate ?? pricing.usdToIdrRate,
          fallbackRateType: pricing.fxRateType ?? null,
          fallbackFetchedDate: pricing.fxFetchedDate ?? null,
          fallbackFetchedAt: pricing.fxFetchedAt ?? null,
        });
        baseUsdToIdrRate = fxRes.rate;
        fxRateType = fxRes.rateType;
        fxSource = fxRes.source;
      }

      const sellUsdToIdrRate = computeEffectiveSellFxRate({
        fxRateMode,
        baseUsdToIdrRate,
        manualUsdToIdrRate: pricing.usdToIdrRate,
        fxBufferPercent,
      });

      const breakdown = computeTokenCostBreakdown({
        promptTokens: input.usage.promptTokens,
        completionTokens: input.usage.candidatesTokens,
        realInputCostPer1MUsd: realIn,
        realOutputCostPer1MUsd: realOut,
        sellInputCostPer1MUsd: sellIn,
        sellOutputCostPer1MUsd: sellOut,
        markupPercent: pricing.markupPercent,
        baseUsdToIdrRate,
        sellUsdToIdrRate,
      });

      const sanitizedMediaItems = sanitizeKnowledgeMediaItems(input.mediaItems);
      const mediaCount = Math.max(0, Math.trunc(Number(input.mediaCount ?? 0)));
      const mediaSurchargePerUnitIdr =
        typeof input.mediaSurchargePerUnitIdr === "number" && Number.isFinite(input.mediaSurchargePerUnitIdr)
          ? Math.max(0, Math.round(input.mediaSurchargePerUnitIdr))
          : input.feature === "faq_instant"
            ? (pricing.aiFaqMediaSurchargeIdr ?? DEFAULT_AI_FAQ_MEDIA_SURCHARGE_IDR)
            : (pricing.aiMediaSurchargeIdr ?? DEFAULT_AI_MEDIA_SURCHARGE_IDR);
      const mediaSurchargeIdr = mediaCount * mediaSurchargePerUnitIdr;
      const mediaCreditPerUnit =
        input.feature === "faq_instant"
          ? 0
          : typeof input.mediaCreditPerUnit === "number" && Number.isFinite(input.mediaCreditPerUnit)
            ? Math.max(0, input.mediaCreditPerUnit)
            : (pricing.aiMediaCreditCost ?? DEFAULT_AI_MEDIA_CREDIT_COST);
      const mediaCreditBonus =
        mediaCount > 0 ? Math.round(mediaCount * mediaCreditPerUnit * 100) / 100 : 0;
      if (mediaCreditBonus > 0) {
        weight = normalizeUsageWeight(weight + mediaCreditBonus, weight);
      }

      const useOverrideBase =
        typeof input.overrideBaseCostIdr === "number" && Number.isFinite(input.overrideBaseCostIdr);
      const baseSellCostIdr = useOverrideBase
        ? Math.max(0, Math.round(input.overrideBaseCostIdr!))
        : breakdown.sellCostIdr;
      const baseRealCostIdr = useOverrideBase ? 0 : breakdown.realCostIdr;
      const baseRealCostUsd = useOverrideBase ? 0 : breakdown.realCostUsd;
      const baseSellCostUsd = useOverrideBase
        ? (sellUsdToIdrRate > 0 ? Number((baseSellCostIdr / sellUsdToIdrRate).toFixed(6)) : 0)
        : breakdown.sellCostUsd;
      const mediaSurchargeUsd =
        sellUsdToIdrRate > 0 ? Number((mediaSurchargeIdr / sellUsdToIdrRate).toFixed(6)) : 0;

      costUsd = Number((baseSellCostUsd + mediaSurchargeUsd).toFixed(6));
      costIdr = baseSellCostIdr + mediaSurchargeIdr;
      realCostUsd = baseRealCostUsd;
      realCostIdr = baseRealCostIdr;
      profitIdr = costIdr - realCostIdr;
      fxBaseRate = baseUsdToIdrRate;
      fxSellRate = sellUsdToIdrRate;

      pricingSnapshotJson = JSON.stringify({
        source: pricing.source,
        provider,
        modelDisplay: matchedMapping?.displayName ?? masked.displayName,
        inputPer1MUsd: sellIn,
        outputPer1MUsd: sellOut,
        realInputPer1MUsd: realIn,
        realOutputPer1MUsd: realOut,
        usdToIdrRate: sellUsdToIdrRate,
        fxBaseRate: baseUsdToIdrRate,
        fxSellRate: sellUsdToIdrRate,
        fxRateMode,
        fxBankCode,
        fxRateType,
        fxBufferPercent,
        fxSource,
        markupPercent: pricing.markupPercent,
        realCostUsd,
        realCostIdr,
        profitIdr,
        modelMarginIdr: useOverrideBase ? 0 : breakdown.modelMarginIdr,
        markupMarginIdr: useOverrideBase ? 0 : breakdown.markupMarginIdr,
        fxBufferProfitIdr: useOverrideBase ? 0 : breakdown.fxBufferProfitIdr,
        marginPercent: costIdr > 0 ? Math.round((profitIdr / costIdr) * 10000) / 100 : 0,
        ...(mediaCount > 0
          ? {
              mediaCount,
              mediaSurchargePerUnitIdr,
              mediaSurchargeIdr,
              mediaCreditPerUnit,
              mediaCreditBonus,
              ...(sanitizedMediaItems.length > 0 ? { mediaItems: sanitizedMediaItems } : {}),
            }
          : {}),
      });
    } catch {
      // best-effort snapshot
    }

    const params = [
      id,
      input.tenantId,
      input.userId ?? null,
      input.conversationId ?? null,
      input.feature,
      provider,
      input.model,
      input.usage.promptTokens,
      input.usage.candidatesTokens,
      input.usage.totalTokens,
      input.latencyMs,
      input.status,
      input.errorMessage ? input.errorMessage.slice(0, 400) : null,
      input.inputPreview ? input.inputPreview.trim().slice(0, 500) : null,
      input.outputPreview ? input.outputPreview.trim().slice(0, 2000) : null,
      costUsd,
      costIdr,
      realCostUsd,
      realCostIdr,
      profitIdr,
      fxBaseRate,
      fxSellRate,
      weight,
      walletChargedIdr,
      pricingSnapshotJson,
    ];
    const d1 = await getChatD1();
    if (d1) {
      await queryChatD1(
        'INSERT INTO "AiUsageLog" (id, "tenantId", "userId", "conversationId", feature, provider, model, "promptTokens", "candidatesTokens", "totalTokens", "latencyMs", status, "errorMessage", "inputPreview", "outputPreview", "costUsd", "costIdr", "realCostUsd", "realCostIdr", "profitIdr", "fxBaseRate", "fxSellRate", weight, "walletChargedIdr", "pricingSnapshotJson", "createdAt") ' +
          "VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20, ?21, ?22, ?23, ?24, ?25, ?26)",
        [...params, new Date().toISOString()],
        d1,
      );
      if (costIdr && costIdr > 0) {
        await bumpMonthlyAiSpendCache(input.tenantId, costIdr).catch(() => {});
      }
      await markWorkSignal("ai-spend-sync").catch(() => {});
      return;
    }

    await query(
      'INSERT INTO "AiUsageLog" (id, "tenantId", "userId", "conversationId", feature, provider, model, "promptTokens", "candidatesTokens", "totalTokens", "latencyMs", status, "errorMessage", "inputPreview", "outputPreview", "costUsd", "costIdr", "realCostUsd", "realCostIdr", "profitIdr", "fxBaseRate", "fxSellRate", weight, "walletChargedIdr", "pricingSnapshotJson") ' +
        "VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, $24, $25)",
      params,
    );
    if (costIdr && costIdr > 0) {
      await bumpMonthlyAiSpendCache(input.tenantId, costIdr).catch(() => {});
    }
    await markWorkSignal("ai-spend-sync").catch(() => {});
  } catch (err) {
    console.error("[aiUsage] failed to record usage:", err);
  }
}
