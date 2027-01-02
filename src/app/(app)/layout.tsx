import { redirect } from "next/navigation";
import Link from "next/link";
import { auth } from "@/lib/auth";
import { hasPermission, parsePrincipal } from "@/lib/abac";
import { tenantHasCampaignAddon } from "@/lib/campaigns";
import { getTenantActivation } from "@/lib/tenantGate";
import { SignOutButton } from "@/components/dashboard/SignOutButton";
import { SidebarNav } from "@/components/dashboard/SidebarNav";
import { DashboardSidebarShell } from "@/components/dashboard/DashboardSidebarShell";
import { DashboardMainFrame } from "@/components/dashboard/DashboardMainFrame";
import { Logo } from "@/components/Logo";
import { ImpersonationBanner } from "@/components/dashboard/ImpersonationBanner";
import { DemoTrialBanner } from "@/components/dashboard/DemoTrialBanner";
import { OperatorNotificationProvider } from "@/components/notifications/OperatorNotificationProvider";
import { NotificationBell } from "@/components/notifications/NotificationBell";
import { queryOne } from "@/lib/db";
import { runAfterResponse } from "@/lib/cf";
import { stopTenantDevicesForExpiredTrial } from "@/lib/trialEnforcement";

function Brand() {
  return <Logo className="h-9 md:h-10" />;
}

export default async function DashboardLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const session = await auth();
  if (!session?.user) redirect("/login");

  const impersonatedId = session.user.impersonatedTenantId;
  const tenantInfo = impersonatedId
    ? await queryOne<{ name: string }>('SELECT name FROM "Tenant" WHERE id = $1', [impersonatedId]).catch(() => null)
    : null;

  const hasCampaign = session.user.tenantId
    ? await tenantHasCampaignAddon(session.user.tenantId).catch(() => false)
    : false;

  const activation = session.user.tenantId
    ? await getTenantActivation(session.user.tenantId).catch(() => ({
        pending: false,
        trialEndsAt: null,
        trialExpired: false,
      }))
    : { pending: false, trialEndsAt: null, trialExpired: false };

  const isPlatformAdmin = session.user.role === "platform_admin";
  const principal = parsePrincipal(session);
  const name = session.user.name ?? session.user.email;
  const initial = (name ?? "?").charAt(0).toUpperCase();

  const trialEndsAt = activation.trialEndsAt ?? null;
  const trialExpired = Boolean(activation.trialExpired);
  const restricted = activation.pending || trialExpired;
  if (trialExpired && session.user.tenantId) {
    // Trial habis: putuskan koneksi WhatsApp tenant (best-effort, setelah
    // response) supaya AI/bot/gateway berhenti untuk tenant tersebut.
    runAfterResponse(
      stopTenantDevicesForExpiredTrial(session.user.tenantId).catch(() => {}),
    );
  }
  const trialEndsLabel = trialEndsAt
    ? new Intl.DateTimeFormat("id-ID", {
        day: "numeric",
        month: "long",
        year: "numeric",
        timeZone: "Asia/Jakarta",
      }).format(new Date(trialEndsAt))
    : null;
  const trialDaysLeft = trialEndsAt
    ? Math.max(0, Math.ceil((new Date(trialEndsAt).getTime() - Date.now()) / 86_400_000))
    : 0;

  return (
    <OperatorNotificationProvider
      tenantId={session.user.tenantId ?? ""}
      userId={session.user.id ?? ""}
      isImpersonating={Boolean(impersonatedId || isPlatformAdmin)}
    >
      <div className="min-h-[100dvh] bg-ink">
      <div className="md:flex min-h-[100dvh]">
        {/* Sidebar — desktop (collapsible rail) */}
        <DashboardSidebarShell
          name={name ?? ""}
          email={session.user.email ?? ""}
          initial={initial}
          canManageUsers={
            session.user.role === "owner" || session.user.role === "tenant_admin"
          }
          isOwner={session.user.role === "owner"}
          isPlatformAdmin={isPlatformAdmin}
          hasCampaign={hasCampaign}
          pending={restricted}
          canManageBot={principal ? hasPermission(principal, "bot:manage") : false}
          canManageDevices={principal ? hasPermission(principal, "devices:manage") : false}
          canManageMessages={principal ? hasPermission(principal, "messages:manage") : false}
          canManageLabels={principal ? hasPermission(principal, "labels:manage") : false}
          canManageInbox={principal ? hasPermission(principal, "inbox:manage") : false}
        />

        {/* Top bar — mobile */}
        <div className="sticky top-0 z-20 border-b border-line bg-surface px-5 py-4 md:hidden">
          <div className="flex items-center justify-between">
            <Brand />
            <div className="flex items-center gap-2">
              <NotificationBell align="right" />
              <SignOutButton compact />
            </div>
          </div>
          <SidebarNav
            horizontal
            canManageUsers={
              session.user.role === "owner" || session.user.role === "tenant_admin"
            }
            isOwner={session.user.role === "owner"}
            isPlatformAdmin={isPlatformAdmin}
            hasCampaign={hasCampaign}
            pending={restricted}
            canManageBot={principal ? hasPermission(principal, "bot:manage") : false}
            canManageDevices={principal ? hasPermission(principal, "devices:manage") : false}
            canManageMessages={principal ? hasPermission(principal, "messages:manage") : false}
            canManageLabels={principal ? hasPermission(principal, "labels:manage") : false}
            canManageInbox={principal ? hasPermission(principal, "inbox:manage") : false}
          />
        </div>

        <DashboardMainFrame
          banners={
            <>
              {(trialEndsAt || trialExpired) && (
                <DemoTrialBanner
                  trialEndsLabel={trialEndsLabel}
                  trialDaysLeft={trialDaysLeft}
                  trialExpired={trialExpired}
                />
              )}
              {(impersonatedId || (isPlatformAdmin && !impersonatedId)) && (
              <>
                {impersonatedId && <ImpersonationBanner tenantName={tenantInfo?.name} />}
                {isPlatformAdmin && !impersonatedId && (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-accent/25 bg-accent/10 px-4 py-2.5 text-sm text-fg">
                    <span>
                      Anda sedang membuka <strong>User Dashboard</strong> dengan role{" "}
                      <strong className="text-accent-bright">Platform Admin</strong>.
                    </span>
                    <Link
                      href="/platform"
                      className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-accent-ink transition-opacity hover:opacity-90"
                    >
                      Buka Panel Platform →
                    </Link>
                  </div>
                )}
              </>
              )}
            </>
          }
        >
          {children}
        </DashboardMainFrame>
      </div>
    </div>
    </OperatorNotificationProvider>
  );
}
