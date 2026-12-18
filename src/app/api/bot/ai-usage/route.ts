import { auth } from "@/lib/auth";
import { forbidden, hasPermission, parsePrincipal, unauthorized } from "@/lib/abac";
import { getAiUsageSummary, type AiUsagePeriod } from "@/lib/ai/knowledgeStore";
import { getLatestPricingNoticeForTenant } from "@/lib/ai/modelAliases";
import { checkTenantSpendCap } from "@/lib/ai/spendCap";

const VALID_PERIODS = new Set<AiUsagePeriod>(["daily", "monthly", "custom", "all"]);

export async function GET(req: Request) {
  const principal = parsePrincipal(await auth());
  if (!principal || !principal.tenantId) return unauthorized();
  if (!hasPermission(principal, "bot:manage")) {
    return forbidden("Hanya Supervisor, Admin Tenant, atau Owner yang dapat melihat pemakaian AI.");
  }

  const url = new URL(req.url);
  const periodRaw = url.searchParams.get("period") as AiUsagePeriod | null;
  const period: AiUsagePeriod = periodRaw && VALID_PERIODS.has(periodRaw) ? periodRaw : "all";
  const date = url.searchParams.get("date") ?? undefined;
  const month = url.searchParams.get("month") ?? undefined;
  const startDate = url.searchParams.get("startDate") ?? undefined;
  const endDate = url.searchParams.get("endDate") ?? undefined;
  const feature = url.searchParams.get("feature") ?? undefined;
  const statusRaw = url.searchParams.get("status");
  const status = statusRaw === "success" || statusRaw === "error" ? statusRaw : "all";
  const search = url.searchParams.get("search") ?? undefined;
  const pageRaw = url.searchParams.get("page");
  const page = pageRaw ? Number(pageRaw) : undefined;
  const pageSizeRaw = url.searchParams.get("pageSize") ?? url.searchParams.get("limit");
  const pageSize = pageSizeRaw ? Number(pageSizeRaw) : undefined;

  const isBillingRole = principal.role === "owner" || principal.role === "tenant_admin";

  try {
    const [summary, pricingNotice, spendCap] = await Promise.all([
      getAiUsageSummary(principal.tenantId, {
        period,
        date,
        month,
        startDate,
        endDate,
        feature,
        status,
        search,
        page,
        pageSize,
      }),
      isBillingRole ? getLatestPricingNoticeForTenant(principal.tenantId) : Promise.resolve(null),
      checkTenantSpendCap(principal.tenantId).catch(() => null),
    ]);

    if (!isBillingRole) {
      const redactedByFeature = summary.byFeature.map((f) => ({
        feature: f.feature,
        model: f.model,
        calls: f.calls,
        promptTokens: f.promptTokens,
        candidatesTokens: f.candidatesTokens,
        totalTokens: f.totalTokens,
      }));
      const redactedDaily = summary.dailyBreakdown.map((d) => ({
        date: d.date,
        calls: d.calls,
        promptTokens: d.promptTokens,
        candidatesTokens: d.candidatesTokens,
        totalTokens: d.totalTokens,
      }));
      const redactedLogs = summary.recentLogs.map((l) => ({
        id: l.id,
        feature: l.feature,
        model: l.model,
        promptTokens: l.promptTokens,
        candidatesTokens: l.candidatesTokens,
        totalTokens: l.totalTokens,
        latencyMs: l.latencyMs,
        status: l.status,
        errorMessage: l.errorMessage,
        inputPreview: l.inputPreview,
        outputPreview: l.outputPreview,
        conversationId: l.conversationId,
        contactName: l.contactName,
        userName: l.userName,
        createdAt: l.createdAt,
      }));
      return Response.json({
        ok: true,
        data: {
          canViewCost: false,
          totalCalls: summary.totalCalls,
          totalPromptTokens: summary.totalPromptTokens,
          totalCandidatesTokens: summary.totalCandidatesTokens,
          totalTokens: summary.totalTokens,
          estimatedCostUsd: null,
          estimatedCostIdr: null,
          pricing: null,
          pricingNotice: null,
          spendCap: spendCap
            ? {
                exceeded: spendCap.exceeded,
                percentUsed: spendCap.percentUsed,
                month: spendCap.month,
                updatedAt: spendCap.updatedAt,
              }
            : null,
          byFeature: redactedByFeature,
          dailyBreakdown: redactedDaily,
          recentLogs: redactedLogs,
          pagination: summary.pagination,
        },
      });
    }

    return Response.json({
      ok: true,
      data: { ...summary, canViewCost: true, pricingNotice, spendCap },
    });
  } catch (err) {
    console.error("api/bot/ai-usage GET:", err);
    return Response.json({ error: "Gagal memuat statistik pemakaian AI" }, { status: 500 });
  }
}
