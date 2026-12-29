"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ShieldCheck, SidebarSimple, UserCircleGear } from "@phosphor-icons/react";
import { PlatformSidebar } from "./PlatformSidebar";
import { SignOutButton } from "@/components/dashboard/SignOutButton";
import { StatusPulseDot } from "@/components/ui/StatusPulseDot";

const STORAGE_KEY = "pintasend.platform.sidebar.collapsed";

export function PlatformSidebarShell({
  name,
  email,
  initial,
}: {
  name: string;
  email: string;
  initial: string;
}) {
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
      className={`sticky top-0 hidden h-[100dvh] shrink-0 flex-col border-r border-line bg-surface transition-[width,padding] duration-200 ease-out md:flex ${
        collapsed ? "w-[76px] p-3" : "w-64 p-5"
      }`}
    >
      <div
        className={`flex shrink-0 items-center ${
          collapsed ? "flex-col gap-3" : "justify-between gap-2"
        }`}
      >
        {collapsed ? (
          <div
            title="Panel Platform"
            className="flex h-9 w-9 items-center justify-center rounded-xl bg-accent/10 text-emerald-700"
          >
            <ShieldCheck size={18} weight="duotone" />
          </div>
        ) : (
          <div className="min-w-0">
            <p className="truncate font-display text-sm font-semibold text-fg">
              Panel Platform
            </p>
            <p className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-fg-faint">
              <StatusPulseDot tone="success" size="sm" />
              Admin Aktif
            </p>
          </div>
        )}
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

      <PlatformSidebar collapsed={collapsed} />

      <div className="mt-auto border-t border-line-soft pt-4">
        {collapsed ? (
          <div className="flex flex-col items-center gap-2.5">
            <div
              title={`${name} (${email})`}
              className="flex h-10 w-10 items-center justify-center rounded-full bg-accent font-display text-sm font-semibold text-accent-ink shadow-sm shadow-accent/20"
            >
              {initial}
            </div>
            <Link
              href="/platform/profile"
              title="Profil & Keamanan"
              aria-label="Profil & Keamanan"
              className="flex h-9 w-9 items-center justify-center rounded-lg text-fg-muted transition-colors hover:bg-surface-2 hover:text-fg"
            >
              <UserCircleGear size={18} />
            </Link>
            <div title="Keluar">
              <SignOutButton compact />
            </div>
          </div>
        ) : (
          <div className="group rounded-xl border border-accent/15 bg-gradient-to-br from-accent/5 via-white/5 to-transparent p-4 shadow-sm transition-shadow hover:shadow-md hover:shadow-accent/10">
            <div className="flex items-center gap-3">
              <div className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-accent font-display text-base font-semibold text-accent-ink shadow-sm shadow-accent/20">
                {initial}
                <div className="absolute inset-0 rounded-full ring-2 ring-accent/20 ring-inset" />
              </div>
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-fg">{name}</p>
                <p className="truncate font-mono text-[11px] text-fg-muted">{email}</p>
              </div>
            </div>

            <div className="mt-3">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-accent/15 bg-accent/5 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-widest text-emerald-700">
                <ShieldCheck size={12} weight="duotone" />
                Operator Platform
              </span>
            </div>

            <div className="mt-3 space-y-1.5">
              <Link
                href="/platform/profile"
                className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-sm font-medium text-fg-muted transition-colors hover:bg-surface-2 hover:text-fg"
              >
                <UserCircleGear size={16} />
                Profil & Keamanan
              </Link>
              <SignOutButton />
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
