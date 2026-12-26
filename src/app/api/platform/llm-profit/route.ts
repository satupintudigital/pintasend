import { auth } from "@/lib/auth";
import { resolveAiUsageDateRange, type AiUsagePeriod } from "@/lib/ai/knowledgeStore";
import { getChatD1, queryChatD1 } from "@/lib/d1Chat";
import { query } from "@/lib/db";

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
    const d1 = await getChatD1();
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
        profitIdr: number;
      }
    >();

    const byTenantMap = new Map<
      string,
      {
        tenantId: string;
        tenantName: string;
        calls: number;
        promptTokens: number;
        candidatesTokens: number;
        totalTokens: number;
        realCostUsd: number;
        realCostIdr: number;
        sellCostUsd: number;
        sellCostIdr: number;
        profitIdr: number;
      }
    >();

    for (const r of rows) {
      const promptTokens = toNum(r.promptTokens);
      const candidatesTokens = toNum(r.candidatesTokens);
      const totalTokens = toNum(r.totalTokens);
      const sellCostUsd = toNum(r.costUsd);
      const sellCostIdr = toNum(r.costIdr);
      const hasReal = r.realCostUsd !== null && r.realCostUsd !== undefined;
      const realCostUsd = hasReal ? toNum(r.realCostUsd) : 0;
      const realCostIdr = hasReal ? toNum(r.realCostIdr) : 0;
      const profitIdr = hasReal ? toNum(r.profitIdr) : 0;
      const snap = parseSnapshot(r.pricingSnapshotJson);

      totals.calls += 1;
      totals.promptTokens += promptTokens;
      totals.candidatesTokens += candidatesTokens;
      totals.totalTokens += totalTokens;
      totals.sellCostUsd += sellCostUsd;
      totals.sellCostIdr += sellCostIdr;
      totals.realCostUsd += realCostUsd;
      totals.realCostIdr += realCostIdr;
      totals.profitIdr += profitIdr;
      totals.modelMarginIdr += toNum(snap.modelMarginIdr);
      totals.markupMarginIdr += toNum(snap.markupMarginIdr);
      totals.fxBufferProfitIdr += toNum(snap.fxBufferProfitIdr);
      if (!hasReal) totals.legacyRowsWithoutRealCost += 1;

      const provider =
        r.provider ?? (typeof snap.provider === "string" && snap.provider ? snap.provider : "google");
      const model = r.model ?? "unknown";
      const displayName =
        typeof snap.modelDisplay === "string" && snap.modelDisplay ? snap.modelDisplay : model;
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
        profitIdr: 0,
      };
      existingModel.calls += 1;
      existingModel.promptTokens += promptTokens;
      existingModel.candidatesTokens += candidatesTokens;
      existingModel.totalTokens += totalTokens;
      existingModel.realCostUsd += realCostUsd;
      existingModel.realCostIdr += realCostIdr;
      existingModel.sellCostUsd += sellCostUsd;
      existingModel.sellCostIdr += sellCostIdr;
      existingModel.profitIdr += profitIdr;
      byModelMap.set(modelKey, existingModel);

      const tenantId = r.tenantId ?? "unknown";
      const existingTenant = byTenantMap.get(tenantId) ?? {
        tenantId,
        tenantName: tenantId,
        calls: 0,
        promptTokens: 0,
        candidatesTokens: 0,
        totalTokens: 0,
        realCostUsd: 0,
        realCostIdr: 0,
        sellCostUsd: 0,
        sellCostIdr: 0,
        profitIdr: 0,
      };
      existingTenant.calls += 1;
      existingTenant.promptTokens += promptTokens;
      existingTenant.candidatesTokens += candidatesTokens;
      existingTenant.totalTokens += totalTokens;
      existingTenant.realCostUsd += realCostUsd;
      existingTenant.realCostIdr += realCostIdr;
      existingTenant.sellCostUsd += sellCostUsd;
      existingTenant.sellCostIdr += sellCostIdr;
      existingTenant.profitIdr += profitIdr;
      byTenantMap.set(tenantId, existingTenant);
    }

    totals.marginPercent =
      totals.sellCostIdr > 0
        ? Math.round((totals.profitIdr / totals.sellCostIdr) * 10000) / 100
        : 0;

    const tenantIds = Array.from(byTenantMap.keys()).filter((id) => id !== "unknown");
    if (tenantIds.length > 0) {
      const tenantRows = await query<{ id: string; name: string }>(
        'SELECT id, name FROM "Tenant" WHERE id = ANY($1)',
        [tenantIds],
      ).catch(() => []);
      const nameMap = new Map(tenantRows.map((t) => [t.id, t.name]));
      for (const [id, entry] of byTenantMap.entries()) {
        entry.tenantName = nameMap.get(id) ?? id;
      }
    }

    return Response.json({
      ok: true,
      period,
      range,
      totals,
      byModel: Array.from(byModelMap.values()).sort((a, b) => b.sellCostIdr - a.sellCostIdr),
      byTenant: Array.from(byTenantMap.values()).sort((a, b) => b.sellCostIdr - a.sellCostIdr),
    });
  } catch (err) {
    console.error("platform/llm-profit GET:", err);
    return Response.json({ error: "Gagal memuat laporan profit LLM" }, { status: 500 });
  }
}
