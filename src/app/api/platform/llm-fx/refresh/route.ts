import { auth } from "@/lib/auth";
import { getDailyFxRate, SUPPORTED_FX_BANKS, type FxBankCode } from "@/lib/ai/fxRate";
import { listAiPricingRules } from "@/lib/ai/modelAliases";
import { computeEffectiveSellFxRate } from "@/lib/ai/pricingCalc";

export async function POST(req: Request) {
  const session = await auth();
  if (!session?.user) return Response.json({ error: "Unauthorized" }, { status: 401 });
  if (session.user.role !== "platform_admin") {
    return Response.json({ error: "Forbidden — khusus platform admin" }, { status: 403 });
  }

  const body = (await req.json().catch(() => null)) as { bankCode?: unknown } | null;
  const requestedRaw = typeof body?.bankCode === "string" ? body.bankCode.trim().toLowerCase() : "";
  const requested: FxBankCode | undefined = SUPPORTED_FX_BANKS.includes(requestedRaw as FxBankCode)
    ? (requestedRaw as FxBankCode)
    : undefined;

  try {
    const { globalRule } = await listAiPricingRules();
    const bankCode = requested ?? (globalRule.fxBankCode as FxBankCode) ?? "bca";
    const fx = await getDailyFxRate({
      bankCode,
      forceRefresh: true,
      fallbackRate: globalRule.baseUsdToIdrRate ?? undefined,
      fallbackRateType: globalRule.fxRateType,
      fallbackFetchedDate: globalRule.fxFetchedDate,
      fallbackFetchedAt: globalRule.fxFetchedAt,
    });
    const sellRate = computeEffectiveSellFxRate({
      fxRateMode: globalRule.fxRateMode === "manual" ? "manual" : "auto_bank",
      baseUsdToIdrRate: fx.rate,
      manualUsdToIdrRate: globalRule.usdToIdrRate,
      fxBufferPercent: globalRule.fxBufferPercent ?? 5,
    });
    return Response.json({ ok: true, fx, sellRate });
  } catch (err) {
    console.error("platform/llm-fx/refresh POST:", err);
    return Response.json({ error: "Gagal memperbarui kurs USD/IDR" }, { status: 500 });
  }
}
