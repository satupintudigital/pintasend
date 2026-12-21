import { redirect } from "next/navigation";
import Link from "next/link";
import { auth } from "@/lib/auth";
import { hasPermission, parsePrincipal } from "@/lib/abac";
import { tenantHasCampaignAddon } from "@/lib/campaigns";
import { getTenantActivation } from "@/lib/tenantGate";
import { SignOutButton } from "@/components/dashboard/SignOutButton";
import { SidebarNav } from "@/components/dashboard/SidebarNav";
import { DashboardMainFrame } from "@/components/dashboard/DashboardMainFrame";
import { Logo } from "@/components/Logo";
import { ImpersonationBanner } from "@/components/dashboard/ImpersonationBanner";
import { queryOne } from "@/lib/db";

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
    <div className="min-h-[100dvh] bg-ink">
      <div className="md:flex min-h-[100dvh]">
        {/* Sidebar — desktop */}
        <aside className="sticky top-0 hidden h-[100dvh] w-64 shrink-0 flex-col overflow-hidden border-r border-line bg-surface p-5 md:flex">
          <div className="shrink-0">
            <Brand />
          </div>
          <SidebarNav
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
          <div className="mt-4 shrink-0 space-y-4 border-t border-line-soft pt-5">
            <div className="flex items-center gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-accent/20 bg-accent/5 font-display text-sm font-semibold text-accent-bright">
                {initial}
              </span>
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-fg">{name}</p>
                <p className="truncate font-mono text-[11px] text-fg-faint">{session.user.email}</p>
              </div>
            </div>
            <SignOutButton />
          </div>
        </aside>

        {/* Top bar — mobile */}
        <div className="sticky top-0 z-20 border-b border-line bg-surface px-5 py-4 md:hidden">
          <div className="flex items-center justify-between">
            <Brand />
            <SignOutButton compact />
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
              {trialEndsAt && !trialExpired && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-accent/25 bg-accent/10 px-4 py-2.5 text-sm text-fg">
                  <span>
                    Demo gratis aktif sampai <strong>{trialEndsLabel}</strong> (sisa {trialDaysLeft} hari).
                  </span>
                  <Link
                    href="/langganan"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-accent/40 bg-accent/10 px-3 py-1.5 text-xs font-semibold text-accent-bright transition hover:border-accent"
                  >
                    Lihat paket
                  </Link>
                </div>
              )}
              {trialExpired && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-300/30 bg-rose-300/10 px-4 py-2.5 text-sm text-fg">
                  <span>
                    Masa demo 14 hari sudah berakhir. Pilih paket berbayar untuk melanjutkan.
                  </span>
                  <Link
                    href="/langganan"
                    className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-accent-ink transition hover:bg-accent-bright"
                  >
                    Pilih paket
                  </Link>
                </div>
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
  );
}
