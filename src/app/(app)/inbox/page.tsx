import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { canManageTenantMembers, parsePrincipal } from "@/lib/abac";
import { queryOne } from "@/lib/db";
import { listTenantMembers } from "@/lib/tenantMembers";
import { InboxWorkspace } from "@/components/inbox/InboxWorkspace";
import type { AgentOption } from "@/components/inbox/types";

export default async function InboxPage() {
  const session = await auth();
  if (!session?.user) redirect("/login");

  const currentUser: AgentOption = {
    id: session.user.id ?? "",
    name: session.user.name ?? session.user.email ?? "Agen",
    email: session.user.email ?? "",
    role: session.user.role ?? "member",
  };

  let agents: AgentOption[] = [currentUser];
  const principal = parsePrincipal(session);
  if (principal && canManageTenantMembers(principal, principal.tenantId)) {
    const res = await listTenantMembers(principal.tenantId, {
      page: 1,
      limit: 100,
    }).catch(() => null);
    if (res?.users?.length) {
      agents = res.users.map((u) => ({
        id: u.id,
        name: u.name,
        email: u.email,
        role: u.role,
      }));
    }
  }

  let livechatWidgetKey: string | null = null;
  let aiBotEnabled = false;
  if (principal?.tenantId) {
    const [widgetRow, aiCfgRow] = await Promise.all([
      queryOne<{ widgetKey: string; isActive: boolean }>(
        'SELECT "widgetKey", "isActive" FROM "LivechatWidget" WHERE "tenantId" = $1 LIMIT 1',
        [principal.tenantId],
      ).catch(() => null),
      queryOne<{ isActive: boolean }>(
        'SELECT "isActive" FROM "AiBotConfig" WHERE "tenantId" = $1 LIMIT 1',
        [principal.tenantId],
      ).catch(() => null),
    ]);
    if (widgetRow?.isActive && widgetRow.widgetKey) {
      livechatWidgetKey = widgetRow.widgetKey;
    }
    aiBotEnabled = Boolean(aiCfgRow?.isActive);
  }

  return (
    <InboxWorkspace
      currentUser={currentUser}
      agents={agents}
      livechatWidgetKey={livechatWidgetKey}
      aiBotEnabled={aiBotEnabled}
      isImpersonating={Boolean(
        session.user.impersonatedTenantId || session.user.role === "platform_admin",
      )}
    />
  );
}
