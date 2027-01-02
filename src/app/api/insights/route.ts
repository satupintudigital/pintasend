import { requireInboxPrincipal } from "@/app/api/inbox/_access";
import { forbidden } from "@/lib/abac";
import {
  canViewInsights,
  getInsightSnapshot,
  getTenantInsightBillingInfo,
  listInsightSnapshots,
  resolveAiInsightsCreditCost,
  resolveInsightAccess,
} from "@/lib/ai/insightsEngine";
import { checkAiReplyQuota } from "@/lib/quota";

export async function GET(req: Request) {
  try {
    const authResult = await requireInboxPrincipal();
    if (!authResult.ok) return authResult.response;
    const { principal } = authResult;

    if (!canViewInsights(principal)) {
      return forbidden("Anda tidak memiliki akses ke insight AI.");
    }

    const requestedScope = new URL(req.url).searchParams.get("scope");
    const access = resolveInsightAccess(principal, requestedScope);
    const filter = { scope: access.scope, ownerUserId: access.ownerUserId };
    const isImpersonating = Boolean(
      principal.impersonatedTenantId || principal.role === "platform_admin",
    );

    const [snapshots, creditCost, quotaCheck, insightBilling] = await Promise.all([
      listInsightSnapshots(principal.tenantId, 20, filter),
      access.scope === "sandbox"
        ? Promise.resolve(0)
        : resolveAiInsightsCreditCost(principal.tenantId),
      access.scope === "sandbox" || !access.canGenerate
        ? Promise.resolve(null)
        : checkAiReplyQuota(principal.tenantId),
      access.scope === "tenant" && access.canGenerate
        ? getTenantInsightBillingInfo(principal.tenantId)
        : Promise.resolve(null),
    ]);

    const latest = snapshots[0]?.id
      ? await getInsightSnapshot(principal.tenantId, snapshots[0].id, filter)
      : null;

    const quota = quotaCheck
      ? {
          used: quotaCheck.used,
          max: quotaCheck.max,
          remaining:
            quotaCheck.max === null
              ? null
              : Math.max(0, Math.round((quotaCheck.max - quotaCheck.used) * 100) / 100),
        }
      : null;

    return Response.json({
      ok: true,
      data: {
        scope: access.scope,
        canSwitchScope: access.canSwitchScope,
        snapshots,
        latest,
        creditCost,
        canGenerate: access.canGenerate,
        canDelete: access.canDelete,
        isImpersonating,
        quota,
        insightBilling,
      },
    });
  } catch (err) {
    console.error("api/insights GET:", err);
    return Response.json({ ok: false, error: "Gagal memuat insight AI" }, { status: 500 });
  }
}
