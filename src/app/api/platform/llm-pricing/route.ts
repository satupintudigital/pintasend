import { auth } from "@/lib/auth";
import {
  deleteTenantAiPricingRule,
  listAiPricingRules,
  listLlmModelMappings,
  normalizeChatSummaryCreditCost,
  normalizeFeatureCreditCost,
  normalizeMediaCreditCost,
  normalizeMediaSurchargeIdr,
  upsertAiPricingRule,
  type AiPricingRule,
} from "@/lib/ai/modelAliases";
import { computeEffectiveSellFxRate } from "@/lib/ai/pricingCalc";

function buildEffectiveFx(globalRule: AiPricingRule) {
  const mode = globalRule.fxRateMode === "manual" ? "manual" : "auto_bank";
  const rawBaseRate = globalRule.baseUsdToIdrRate || globalRule.usdToIdrRate || 16000;
  const bufferPercent = Math.max(0, Number(globalRule.fxBufferPercent ?? 5));
  const baseRate =
    mode === "auto_bank" ? Math.ceil(rawBaseRate * (1 + bufferPercent / 100)) : rawBaseRate;
  const sellRate = globalRule.usdToIdrRate || baseRate;
  return {
    baseRate,
    sellRate,
    mode,
    bankCode: globalRule.fxBankCode ?? "bca",
    rateType: globalRule.fxRateType ?? null,
    fetchedDate: globalRule.fxFetchedDate ?? null,
    fetchedAt: globalRule.fxFetchedAt ?? null,
    bufferPercent,
  };
}

export async function GET() {
  const session = await auth();
  if (!session?.user) return Response.json({ error: "Unauthorized" }, { status: 401 });
  if (session.user.role !== "platform_admin") {
    return Response.json({ error: "Forbidden — khusus platform admin" }, { status: 403 });
  }

  try {
    const pricing = await listAiPricingRules();
    const effectiveFx = buildEffectiveFx(pricing.globalRule);
    return Response.json({ ok: true, ...pricing, effectiveFx });
  } catch (err) {
    console.error("platform/llm-pricing GET:", err);
    return Response.json({ error: "Gagal memuat pengaturan harga LLM" }, { status: 500 });
  }
}

export async function PUT(req: Request) {
  const session = await auth();
  if (!session?.user) return Response.json({ error: "Unauthorized" }, { status: 401 });
  if (session.user.role !== "platform_admin") {
    return Response.json({ error: "Forbidden — khusus platform admin" }, { status: 403 });
  }

  const body = (await req.json().catch(() => null)) as {
    tenantId?: unknown;
    usdToIdrRate?: unknown;
    markupPercent?: unknown;
    overrideInputPer1MUsd?: unknown;
    overrideOutputPer1MUsd?: unknown;
    monthlySpendCapIdr?: unknown;
    chatSummaryCreditCost?: unknown;
    aiInsightsCreditCost?: unknown;
    aiMediaSurchargeIdr?: unknown;
    aiMediaCreditCost?: unknown;
    aiFaqMediaSurchargeIdr?: unknown;
    defaultModelId?: unknown;
    fallbackModelId?: unknown;
    fxRateMode?: unknown;
    fxBankCode?: unknown;
    fxBufferPercent?: unknown;
    notes?: unknown;
  } | null;

  if (!body) {
    return Response.json({ error: "Body JSON tidak valid" }, { status: 400 });
  }

  const tenantId =
    typeof body.tenantId === "string" && body.tenantId.trim() ? body.tenantId.trim() : null;
  const usdToIdrRate = Number(body.usdToIdrRate ?? 16000);
  const markupPercent = Number(body.markupPercent ?? 0);
  const overrideInputPer1MUsd =
    body.overrideInputPer1MUsd === null || body.overrideInputPer1MUsd === ""
      ? null
      : typeof body.overrideInputPer1MUsd === "number"
        ? body.overrideInputPer1MUsd
        : Number.isFinite(Number(body.overrideInputPer1MUsd)) && body.overrideInputPer1MUsd !== undefined
          ? Number(body.overrideInputPer1MUsd)
          : null;
  const overrideOutputPer1MUsd =
    body.overrideOutputPer1MUsd === null || body.overrideOutputPer1MUsd === ""
      ? null
      : typeof body.overrideOutputPer1MUsd === "number"
        ? body.overrideOutputPer1MUsd
        : Number.isFinite(Number(body.overrideOutputPer1MUsd)) && body.overrideOutputPer1MUsd !== undefined
          ? Number(body.overrideOutputPer1MUsd)
          : null;
  const monthlySpendCapIdr =
    body.monthlySpendCapIdr === null || body.monthlySpendCapIdr === ""
      ? null
      : typeof body.monthlySpendCapIdr === "number"
        ? body.monthlySpendCapIdr
        : Number.isFinite(Number(body.monthlySpendCapIdr)) && body.monthlySpendCapIdr !== undefined
          ? Number(body.monthlySpendCapIdr)
          : null;

  const chatSummaryCreditCost = normalizeChatSummaryCreditCost(body.chatSummaryCreditCost);
  const aiInsightsCreditCost =
    "aiInsightsCreditCost" in body
      ? normalizeFeatureCreditCost(body.aiInsightsCreditCost)
      : undefined;
  const aiMediaSurchargeIdr =
    "aiMediaSurchargeIdr" in body
      ? normalizeMediaSurchargeIdr(body.aiMediaSurchargeIdr)
      : undefined;
  const aiMediaCreditCost =
    "aiMediaCreditCost" in body
      ? normalizeMediaCreditCost(body.aiMediaCreditCost)
      : undefined;
  const aiFaqMediaSurchargeIdr =
    "aiFaqMediaSurchargeIdr" in body
      ? normalizeMediaSurchargeIdr(body.aiFaqMediaSurchargeIdr)
      : undefined;

  const defaultModelId =
    typeof body.defaultModelId === "string" && body.defaultModelId.trim()
      ? body.defaultModelId.trim()
      : null;

  const fallbackModelId =
    tenantId && typeof body.fallbackModelId === "string" && body.fallbackModelId.trim()
      ? body.fallbackModelId.trim()
      : null;

  if (defaultModelId || fallbackModelId) {
    const mappings = await listLlmModelMappings();
    const activeIds = new Set(mappings.filter((m) => m.isActive).map((m) => m.id));
    if (defaultModelId && !activeIds.has(defaultModelId)) {
      return Response.json({ error: "Model default tidak ditemukan atau tidak aktif." }, { status: 400 });
    }
    if (fallbackModelId && !activeIds.has(fallbackModelId)) {
      return Response.json({ error: "Model fallback tidak ditemukan atau tidak aktif." }, { status: 400 });
    }
    if (defaultModelId && fallbackModelId && defaultModelId === fallbackModelId) {
      return Response.json(
        { error: "Model fallback tidak boleh sama dengan model default tenant." },
        { status: 400 },
      );
    }
  }

  const fxRateMode: "auto_bank" | "manual" =
    body.fxRateMode === "manual" ? "manual" : "auto_bank";

  const fxBankCode: "bca" | "bri" | "mandiri" =
    body.fxBankCode === "bri" || body.fxBankCode === "mandiri" ? body.fxBankCode : "bca";

  const fxBufferPercent =
    typeof body.fxBufferPercent === "number" && Number.isFinite(body.fxBufferPercent)
      ? Math.max(0, body.fxBufferPercent)
      : undefined;

  try {
    const saved = await upsertAiPricingRule({
      tenantId,
      usdToIdrRate,
      markupPercent,
      overrideInputPer1MUsd,
      overrideOutputPer1MUsd,
      monthlySpendCapIdr,
      chatSummaryCreditCost,
      aiInsightsCreditCost,
      aiMediaSurchargeIdr,
      aiMediaCreditCost,
      aiFaqMediaSurchargeIdr,
      defaultModelId,
      fallbackModelId,
      fxRateMode,
      fxBankCode,
      fxBufferPercent,
      notes: typeof body.notes === "string" ? body.notes : null,
    });
    if (!saved) {
      return Response.json({ error: "Gagal menyimpan aturan harga LLM" }, { status: 500 });
    }
    const all = await listAiPricingRules();
    const effectiveFx = buildEffectiveFx(all.globalRule);
    return Response.json({ ok: true, rule: saved, ...all, effectiveFx });
  } catch (err) {
    console.error("platform/llm-pricing PUT:", err);
    return Response.json({ error: "Gagal menyimpan pengaturan harga LLM" }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  const session = await auth();
  if (!session?.user) return Response.json({ error: "Unauthorized" }, { status: 401 });
  if (session.user.role !== "platform_admin") {
    return Response.json({ error: "Forbidden — khusus platform admin" }, { status: 403 });
  }

  const url = new URL(req.url);
  const tenantId = url.searchParams.get("tenantId")?.trim() ?? "";
  if (!tenantId) {
    return Response.json({ error: "tenantId wajib diisi" }, { status: 400 });
  }

  try {
    const deleted = await deleteTenantAiPricingRule(tenantId);
    if (!deleted) {
      return Response.json({ error: "Aturan harga tenant tidak ditemukan" }, { status: 404 });
    }
    const all = await listAiPricingRules();
    return Response.json({ ok: true, ...all });
  } catch (err) {
    console.error("platform/llm-pricing DELETE:", err);
    return Response.json({ error: "Gagal menghapus aturan harga tenant" }, { status: 500 });
  }
}
