import { redirect } from "next/navigation";
import { InsightsDashboard } from "@/components/insights/InsightsDashboard";
import { hasPermission, parsePrincipal } from "@/lib/abac";
import {
  canViewInsights,
  getInsightSnapshot,
  listInsightSnapshots,
  resolveAiInsightsCreditCost,
  resolveInsightAccess,
  type AiInsightSnapshotMeta,
  type AiInsightSnapshotRecord,
} from "@/lib/ai/insightsEngine";
import { auth } from "@/lib/auth";
import { DEFAULT_AI_INSIGHTS_CREDIT_COST } from "@/lib/ai/modelAliases";
import { checkAiReplyQuota } from "@/lib/quota";

export const metadata = {
  title: "AI Insights — PintaSend",
  description:
    "Analisis intent pelanggan, jam sibuk WIB, kualitas jawaban AI, dan rekomendasi Knowledge Base.",
};

export default async function InsightsPage() {
  const session = await auth();
  const principal = parsePrincipal(session);
  if (!principal) redirect("/login");
  if (!canViewInsights(principal)) redirect("/home");

  const isImpersonating = Boolean(
    principal.impersonatedTenantId || principal.role === "platform_admin",
  );
  const access = resolveInsightAccess(principal);
  const filter = { scope: access.scope, ownerUserId: access.ownerUserId };
  const canManageBot = hasPermission(principal, "bot:manage");

  const [snapshots, creditCost, quotaCheck] = await Promise.all([
    listInsightSnapshots(principal.tenantId, 20, filter).catch((err) => {
      console.error("insights/page listInsightSnapshots:", err);
      return [] as AiInsightSnapshotMeta[];
    }),
    access.scope === "sandbox"
      ? Promise.resolve(0)
      : resolveAiInsightsCreditCost(principal.tenantId).catch((err) => {
          console.error("insights/page resolveAiInsightsCreditCost:", err);
          return DEFAULT_AI_INSIGHTS_CREDIT_COST;
        }),
    access.scope === "sandbox" || !access.canGenerate
      ? Promise.resolve(null)
      : checkAiReplyQuota(principal.tenantId).catch((err) => {
          console.error("insights/page checkAiReplyQuota:", err);
          return null;
        }),
  ]);

  const initialLatest: AiInsightSnapshotRecord | null = snapshots[0]?.id
    ? await getInsightSnapshot(principal.tenantId, snapshots[0].id, filter).catch((err) => {
        console.error("insights/page getInsightSnapshot:", err);
        return null;
      })
    : null;

  const initialQuota = quotaCheck
    ? {
        used: quotaCheck.used,
        max: quotaCheck.max,
        remaining:
          quotaCheck.max === null
            ? null
            : Math.max(0, Math.round((quotaCheck.max - quotaCheck.used) * 100) / 100),
      }
    : null;

  return (
    <InsightsDashboard
      initialSnapshots={snapshots}
      initialLatest={initialLatest}
      initialCreditCost={creditCost}
      initialScope={access.scope}
      canSwitchScope={access.canSwitchScope}
      canGenerate={access.canGenerate}
      canDelete={access.canDelete}
      canManageBot={canManageBot}
      isImpersonating={isImpersonating}
      initialQuota={initialQuota}
    />
  );
}
