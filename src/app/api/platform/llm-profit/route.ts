import { auth } from "@/lib/auth";
import { resolveAiUsageDateRange, type AiUsagePeriod } from "@/lib/ai/knowledgeStore";
import { listAiPricingRules, listLlmModelMappings, type LlmModelMapping } from "@/lib/ai/modelAliases";
import { getChatD1, queryChatD1 } from "@/lib/d1Chat";
import { query } from "@/lib/db";
import { DEMO_PLAN_ID } from "@/lib/demoTrial";
import { PLATFORM_INTERNAL_TENANT_IDS } from "@/lib/platform";

export type TenantBillingClass = "paid" | "lead" | "internal";

interface RawUsageRow {
  tenantId: string | null;
  provider: string | null;
  model: string | null;
  promptTokens: number | string | null;
  candidatesTokens: number | string | null;
  totalTokens: number | string | null;
  costUsd: number | string | null;
  costIdr: number | string | null;
  realCostUsd: number | string | null;
  realCostIdr: number | string | null;
  profitIdr: number | string | null;
  pricingSnapshotJson: string | null;
}

interface ParsedSnapshot {
  provider?: string;
  modelDisplay?: string;
  modelMarginIdr?: number;
  markupMarginIdr?: number;
  fxBufferProfitIdr?: number;
}

interface TenantMetaRow {
  id: string;
  name: string;
  planId: string | null;
  trialEndsAt: string | Date | null;
}

const INTERNAL_TENANT_SET = new Set<string>(PLATFORM_INTERNAL_TENANT_IDS);
const BILLING_SORT_ORDER: Record<TenantBillingClass, number> = {
  paid: 0,
  lead: 1,
  internal: 2,
};

function toNum(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

function parseSnapshot(raw: string | null): ParsedSnapshot {
  if (!raw) return {};
  try {
    const obj = JSON.parse(raw) as ParsedSnapshot;
    return obj && typeof obj === "object" ? obj : {};
  } catch {
    return {};
  }
}

function classifyTenant(
  tenantId: string,
  meta: TenantMetaRow | undefined,
): TenantBillingClass {
  if (INTERNAL_TENANT_SET.has(tenantId)) return "internal";
  if (meta?.planId === DEMO_PLAN_ID || Boolean(meta?.trialEndsAt)) return "lead";
  return "paid";
}

function findMappingForRow(
  mappings: LlmModelMapping[],
  model: string,
  displayName: string,
): LlmModelMapping | undefined {
  const modelKey = model.trim().toLowerCase();
  if (modelKey) {
    const byModel = mappings.find((m) => m.realModel.trim().toLowerCase() === modelKey);
    if (byModel) return byModel;
  }
  const displayKey = displayName.trim().toLowerCase();
  if (displayKey) {
    return mappings.find((m) => m.displayName.trim().toLowerCase() === displayKey);
  }
  return undefined;
}

export async function GET(req: Request) {
  const session = await auth();
  if (!session?.user) return Response.json({ error: "Unauthorized" }, { status: 401 });
  if (session.user.role !== "platform_admin") {
    return Response.json({ error: "Forbidden — khusus platform admin" }, { status: 403 });
  }

  const url = new URL(req.url);
  const periodParam = url.searchParams.get("period") ?? "monthly";
  const period: AiUsagePeriod =
    periodParam === "daily" ||
    periodParam === "monthly" ||
    periodParam === "custom" ||
    periodParam === "all"
      ? periodParam
      : "monthly";
  const range = resolveAiUsageDateRange({
    period,
    date: url.searchParams.get("date") ?? undefined,
    month: url.searchParams.get("month") ?? undefined,
    startDate: url.searchParams.get("startDate") ?? undefined,
    endDate: url.searchParams.get("endDate") ?? undefined,
  });

  try {
    const [d1, mappings, pricing] = await Promise.all([
      getChatD1(),
      listLlmModelMappings().catch(() => []),
      listAiPricingRules().catch(() => null),
    ]);

    const globalRule = pricing?.globalRule;
    const rawBaseFx = globalRule?.baseUsdToIdrRate || globalRule?.usdToIdrRate || 16000;
    const fxBufferPercent = Math.max(0, Number(globalRule?.fxBufferPercent ?? 5));
    const estimatedBaseFxRate =
      globalRule?.fxRateMode === "manual"
        ? Math.round(rawBaseFx)
        : Math.ceil(rawBaseFx * (1 + fxBufferPercent / 100));

    let rows: RawUsageRow[] = [];

    if (d1) {
      const conditions: string[] = [];
      const params: unknown[] = [];
      if (range) {
        conditions.push("createdAt >= ?");
        params.push(range.startIso);
        conditions.push("createdAt < ?");
        params.push(range.endIso);
      }
      const where = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
      rows = await queryChatD1<RawUsageRow>(
        `SELECT tenantId, provider, model, promptTokens, candidatesTokens, totalTokens, costUsd, costIdr, realCostUsd, realCostIdr, profitIdr, pricingSnapshotJson FROM AiUsageLog ${where}`,
        params,
      );
    } else {
      const conditions: string[] = [];
      const params: unknown[] = [];
      if (range) {
        params.push(range.startIso);
        conditions.push(`"createdAt" >= $${params.length}`);
        params.push(range.endIso);
        conditions.push(`"createdAt" < $${params.length}`);
      }
      const where = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
      rows = await query<RawUsageRow>(
        `SELECT "tenantId", provider, model, "promptTokens", "candidatesTokens", "totalTokens", "costUsd", "costIdr", "realCostUsd", "realCostIdr", "profitIdr", "pricingSnapshotJson" FROM "AiUsageLog" ${where}`,
        params,
      );
    }

    const tenantIds = Array.from(
      new Set(rows.map((r) => r.tenantId ?? "unknown").filter((id) => id !== "unknown")),
    );
    const tenantMetaMap = new Map<string, TenantMetaRow>();
    if (tenantIds.length > 0) {
      const tenantRows = await query<TenantMetaRow>(
        'SELECT id, name, "planId", "trialEndsAt" FROM "Tenant" WHERE id = ANY($1)',
        [tenantIds],
      ).catch(() => []);
      for (const t of tenantRows) tenantMetaMap.set(t.id, t);
    }

    const totals = {
      calls: 0,
      promptTokens: 0,
      candidatesTokens: 0,
      totalTokens: 0,
      realCostUsd: 0,
      realCostIdr: 0,
      sellCostUsd: 0,
      sellCostIdr: 0,
      profitIdr: 0,
      marginPercent: 0,
      modelMarginIdr: 0,
      markupMarginIdr: 0,
      fxBufferProfitIdr: 0,
      legacyRowsWithoutRealCost: 0,
      estimatedLegacyCount: 0,
      unestimatedLegacyCount: 0,
    };

    const costLeads = {
      calls: 0,
      promptTokens: 0,
      candidatesTokens: 0,
      totalTokens: 0,
      realCostUsd: 0,
      realCostIdr: 0,
      estimatedCostIdr: 0,
      simulatedBillIdr: 0,
      estimatedLegacyCount: 0,
    };

    const costInternal = {
      calls: 0,
      promptTokens: 0,
      candidatesTokens: 0,
      totalTokens: 0,
      realCostUsd: 0,
      realCostIdr: 0,
      estimatedCostIdr: 0,
      simulatedBillIdr: 0,
      estimatedLegacyCount: 0,
    };

    const byModelMap = new Map<
      string,
      {
        provider: string;
        model: string;
        displayName: string;
        calls: number;
        promptTokens: number;
        candidatesTokens: number;
        totalTokens: number;
        realCostUsd: number;
        realCostIdr: number;
        sellCostUsd: number;
        sellCostIdr: number;
        simulatedBillIdr: number;
        profitIdr: number;
        estimatedLegacyCount: number;
      }
    >();

    const byTenantMap = new Map<
      string,
      {
        tenantId: string;
        tenantName: string;
        billingClass: TenantBillingClass;
        calls: number;
        promptTokens: number;
        candidatesTokens: number;
        totalTokens: number;
        realCostUsd: number;
        realCostIdr: number;
        sellCostUsd: number;
        sellCostIdr: number;
        simulatedBillIdr: number;
        profitIdr: number;
        estimatedLegacyCount: number;
      }
    >();

    for (const r of rows) {
      const promptTokens = toNum(r.promptTokens);
      const candidatesTokens = toNum(r.candidatesTokens);
      const totalTokens = toNum(r.totalTokens);
      const rowCostUsd = toNum(r.costUsd);
      const rowCostIdr = toNum(r.costIdr);
      const snap = parseSnapshot(r.pricingSnapshotJson);

      const provider =
        r.provider ?? (typeof snap.provider === "string" && snap.provider ? snap.provider : "google");
      const model = r.model ?? "unknown";
      const displayName =
        typeof snap.modelDisplay === "string" && snap.modelDisplay ? snap.modelDisplay : model;

      const hasReal = r.realCostUsd !== null && r.realCostUsd !== undefined;
      let realCostUsd = 0;
      let realCostIdr = 0;
      let isEstimated = false;

      if (hasReal) {
        realCostUsd = toNum(r.realCostUsd);
        realCostIdr = toNum(r.realCostIdr);
      } else {
        totals.legacyRowsWithoutRealCost += 1;
        const matched = findMappingForRow(mappings, model, displayName);
        const estIn = matched ? Math.max(0, toNum(matched.realInputCostPer1MUsd)) : 0;
        const estOut = matched ? Math.max(0, toNum(matched.realOutputCostPer1MUsd)) : 0;
        if (matched && (estIn > 0 || estOut > 0)) {
          realCostUsd = (promptTokens * estIn + candidatesTokens * estOut) / 1_000_000;
          realCostIdr = Math.round(realCostUsd * estimatedBaseFxRate);
          isEstimated = true;
          totals.estimatedLegacyCount += 1;
        } else {
          totals.unestimatedLegacyCount += 1;
        }
      }

      const tenantId = r.tenantId ?? "unknown";
      const tenantMeta = tenantMetaMap.get(tenantId);
      const billingClass = classifyTenant(tenantId, tenantMeta);

      let rowSellCostUsd = 0;
      let rowSellCostIdr = 0;
      let rowProfitIdr = 0;
      let rowSimulatedBillIdr = 0;

      if (billingClass === "paid") {
        rowSellCostUsd = rowCostUsd;
        rowSellCostIdr = rowCostIdr;
        rowProfitIdr = hasReal
          ? toNum(r.profitIdr)
          : isEstimated && rowCostIdr > 0
            ? rowCostIdr - realCostIdr
            : 0;

        totals.calls += 1;
        totals.promptTokens += promptTokens;
        totals.candidatesTokens += candidatesTokens;
        totals.totalTokens += totalTokens;
        totals.sellCostUsd += rowSellCostUsd;
        totals.sellCostIdr += rowSellCostIdr;
        totals.realCostUsd += realCostUsd;
        totals.realCostIdr += realCostIdr;
        totals.profitIdr += rowProfitIdr;
        totals.modelMarginIdr += toNum(snap.modelMarginIdr);
        totals.markupMarginIdr += toNum(snap.markupMarginIdr);
        totals.fxBufferProfitIdr += toNum(snap.fxBufferProfitIdr);
      } else {
        rowSimulatedBillIdr = rowCostIdr;
        const bucket = billingClass === "lead" ? costLeads : costInternal;
        bucket.calls += 1;
        bucket.promptTokens += promptTokens;
        bucket.candidatesTokens += candidatesTokens;
        bucket.totalTokens += totalTokens;
        bucket.realCostUsd += realCostUsd;
        bucket.realCostIdr += realCostIdr;
        bucket.simulatedBillIdr += rowSimulatedBillIdr;
        if (isEstimated) {
          bucket.estimatedCostIdr += realCostIdr;
          bucket.estimatedLegacyCount += 1;
        }
      }

      const modelKey = `${provider}::${model}::${displayName}`;
      const existingModel = byModelMap.get(modelKey) ?? {
        provider,
        model,
        displayName,
        calls: 0,
        promptTokens: 0,
        candidatesTokens: 0,
        totalTokens: 0,
        realCostUsd: 0,
        realCostIdr: 0,
        sellCostUsd: 0,
        sellCostIdr: 0,
        simulatedBillIdr: 0,
        profitIdr: 0,
        estimatedLegacyCount: 0,
      };
      existingModel.calls += 1;
      existingModel.promptTokens += promptTokens;
      existingModel.candidatesTokens += candidatesTokens;
      existingModel.totalTokens += totalTokens;
      existingModel.realCostUsd += realCostUsd;
      existingModel.realCostIdr += realCostIdr;
      existingModel.sellCostUsd += rowSellCostUsd;
      existingModel.sellCostIdr += rowSellCostIdr;
      existingModel.simulatedBillIdr += rowSimulatedBillIdr;
      existingModel.profitIdr += rowProfitIdr;
      if (isEstimated) existingModel.estimatedLegacyCount += 1;
      byModelMap.set(modelKey, existingModel);

      const existingTenant = byTenantMap.get(tenantId) ?? {
        tenantId,
        tenantName: tenantMeta?.name ?? tenantId,
        billingClass,
        calls: 0,
        promptTokens: 0,
        candidatesTokens: 0,
        totalTokens: 0,
        realCostUsd: 0,
        realCostIdr: 0,
        sellCostUsd: 0,
        sellCostIdr: 0,
        simulatedBillIdr: 0,
        profitIdr: 0,
        estimatedLegacyCount: 0,
      };
      existingTenant.calls += 1;
      existingTenant.promptTokens += promptTokens;
      existingTenant.candidatesTokens += candidatesTokens;
      existingTenant.totalTokens += totalTokens;
      existingTenant.realCostUsd += realCostUsd;
      existingTenant.realCostIdr += realCostIdr;
      existingTenant.sellCostUsd += rowSellCostUsd;
      existingTenant.sellCostIdr += rowSellCostIdr;
      existingTenant.simulatedBillIdr += rowSimulatedBillIdr;
      existingTenant.profitIdr += rowProfitIdr;
      if (isEstimated) existingTenant.estimatedLegacyCount += 1;
      byTenantMap.set(tenantId, existingTenant);
    }

    totals.marginPercent =
      totals.sellCostIdr > 0
        ? Math.round((totals.profitIdr / totals.sellCostIdr) * 10000) / 100
        : 0;

    return Response.json({
      ok: true,
      period,
      range,
      estimatedBaseFxRate,
      totals,
      costLeads,
      costInternal,
      byModel: Array.from(byModelMap.values()).sort(
        (a, b) =>
          b.sellCostIdr - a.sellCostIdr ||
          b.realCostIdr - a.realCostIdr ||
          b.calls - a.calls,
      ),
      byTenant: Array.from(byTenantMap.values()).sort(
        (a, b) =>
          BILLING_SORT_ORDER[a.billingClass] - BILLING_SORT_ORDER[b.billingClass] ||
          b.sellCostIdr - a.sellCostIdr ||
          b.realCostIdr - a.realCostIdr ||
          b.calls - a.calls,
      ),
    });
  } catch (err) {
    console.error("platform/llm-profit GET:", err);
    return Response.json({ error: "Gagal memuat laporan profit LLM" }, { status: 500 });
  }
}
