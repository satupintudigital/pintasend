"use client";

import { useEffect, useState } from "react";
import { SidebarSimple } from "@phosphor-icons/react";
import { Logo } from "@/components/Logo";
import { NotificationBell } from "@/components/notifications/NotificationBell";
import { SidebarNav } from "./SidebarNav";
import { SignOutButton } from "./SignOutButton";

const STORAGE_KEY = "pintasend.sidebar.collapsed";

export interface DashboardSidebarShellProps {
  name: string;
  email: string;
  initial: string;
  canManageUsers: boolean;
  isOwner: boolean;
  isPlatformAdmin: boolean;
  hasCampaign: boolean;
  pending: boolean;
  canManageBot: boolean;
  canManageDevices: boolean;
  canManageMessages: boolean;
  canManageLabels: boolean;
  canManageInbox: boolean;
}

export function DashboardSidebarShell({
  name,
  email,
  initial,
  canManageUsers,
  isOwner,
  isPlatformAdmin,
  hasCampaign,
  pending,
  canManageBot,
  canManageDevices,
  canManageMessages,
  canManageLabels,
  canManageInbox,
}: DashboardSidebarShellProps) {
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (saved === "1") setCollapsed(true);
    } catch {
      // ignore storage errors
    }
  }, []);

  const toggle = () => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(STORAGE_KEY, next ? "1" : "0");
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  return (
    <aside
      data-collapsed={collapsed ? "true" : "false"}
      className={`sticky top-0 hidden h-[100dvh] shrink-0 flex-col overflow-hidden border-r border-line bg-surface transition-[width,padding] duration-200 ease-out md:flex ${
        collapsed ? "w-[76px] p-3" : "w-64 p-5"
      }`}
    >
      <div
        className={`flex shrink-0 items-center ${
          collapsed ? "flex-col gap-3" : "justify-between gap-2"
        }`}
      >
        {collapsed ? (
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-accent/10 font-display text-sm font-bold text-accent-bright">
            P
          </div>
        ) : (
          <Logo className="h-9 md:h-10" />
        )}
        <div
          className={`flex shrink-0 items-center ${
            collapsed ? "flex-col gap-2" : "gap-1.5"
          }`}
        >
          <NotificationBell collapsed={collapsed} align="left" />
          <button
            type="button"
            onClick={toggle}
            aria-label={collapsed ? "Perluas sidebar" : "Ciutkan sidebar"}
            aria-expanded={!collapsed}
            title={collapsed ? "Perluas sidebar" : "Ciutkan sidebar"}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-line/70 text-fg-muted transition-colors hover:bg-surface-2 hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <SidebarSimple size={16} weight={collapsed ? "duotone" : "regular"} />
          </button>
        </div>
      </div>

      <SidebarNav
        collapsed={collapsed}
        canManageUsers={canManageUsers}
        isOwner={isOwner}
        isPlatformAdmin={isPlatformAdmin}
        hasCampaign={hasCampaign}
        pending={pending}
        canManageBot={canManageBot}
        canManageDevices={canManageDevices}
        canManageMessages={canManageMessages}
        canManageLabels={canManageLabels}
        canManageInbox={canManageInbox}
      />

      <div
        className={`mt-4 shrink-0 border-t border-line-soft pt-4 ${
          collapsed ? "flex flex-col items-center gap-3" : "space-y-4"
        }`}
      >
        <div className={`flex items-center ${collapsed ? "justify-center" : "gap-3"}`}>
          <span
            title={collapsed ? `${name} (${email})` : undefined}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-accent/20 bg-accent/5 font-display text-sm font-semibold text-accent-bright"
          >
            {initial}
          </span>
          {!collapsed && (
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-fg">{name}</p>
              <p className="truncate font-mono text-[11px] text-fg-faint">{email}</p>
            </div>
          )}
        </div>
        {collapsed ? (
          <div title="Keluar">
            <SignOutButton compact />
          </div>
        ) : (
          <SignOutButton />
        )}
      </div>
    </aside>
  );
}
