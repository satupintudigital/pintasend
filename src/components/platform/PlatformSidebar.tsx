"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { Icon } from "@phosphor-icons/react";
import {
  ChartLineUp,
  ClipboardText,
  DeviceMobile,
  GearSix,
  HardDrives,
  House,
  Invoice,
  Megaphone,
  Pulse,
  PuzzlePiece,
  Receipt,
  Robot,
  Stack,
  UsersThree,
} from "@phosphor-icons/react";

type PlatformMenuItem = {
  href: string;
  label: string;
  icon: Icon;
  group: string;
};

const GROUPS = [
  { id: "utama", label: "Utama" },
  { id: "pelanggan", label: "Pelanggan" },
  { id: "komersial", label: "Komersial" },
  { id: "sistem", label: "Sistem" },
] as const;

const ITEMS: PlatformMenuItem[] = [
  { href: "/platform", label: "Ringkasan", icon: House, group: "utama" },
  { href: "/platform/metrics", label: "Metrik", icon: ChartLineUp, group: "utama" },
  { href: "/platform/tenants", label: "Tenant", icon: UsersThree, group: "pelanggan" },
  { href: "/platform/devices", label: "Devices", icon: DeviceMobile, group: "pelanggan" },
  { href: "/platform/broadcasts", label: "Broadcast", icon: Megaphone, group: "pelanggan" },
  { href: "/platform/plans", label: "Plan", icon: Stack, group: "komersial" },
  { href: "/platform/addons", label: "Addon", icon: PuzzlePiece, group: "komersial" },
  { href: "/platform/llm-models", label: "Model LLM", icon: Robot, group: "komersial" },
  { href: "/platform/orders", label: "Orders", icon: Receipt, group: "komersial" },
  { href: "/platform/invoices", label: "Invoice", icon: Invoice, group: "komersial" },
  { href: "/platform/workers", label: "Workers", icon: Pulse, group: "sistem" },
  { href: "/platform/audit", label: "Audit", icon: ClipboardText, group: "sistem" },
  { href: "/platform/storage", label: "Storage", icon: HardDrives, group: "sistem" },
  { href: "/platform/settings", label: "Pengaturan", icon: GearSix, group: "sistem" },
];

export function PlatformSidebar({ horizontal = false }: { horizontal?: boolean }) {
  const pathname = usePathname();

  const isActive = (href: string) =>
    pathname === href ||
    (href !== "/platform" && pathname.startsWith(href + "/"));

  const renderLink = (it: PlatformMenuItem) => {
    const active = isActive(it.href);
    return (
      <Link
        key={it.href}
        href={it.href}
        aria-current={active ? "page" : undefined}
        className={`group flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm font-medium transition-all ${
          horizontal ? "shrink-0" : ""
        } ${
          active
            ? "bg-surface-2 text-fg font-semibold shadow-sm shadow-accent/10"
            : "text-fg-muted hover:bg-surface-2/60 hover:text-fg hover:shadow-sm"
        }`}
      >
        <span
          className={`relative flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-colors ${
            active
              ? "bg-accent/10 text-emerald-700"
              : "text-fg-muted group-hover:bg-accent/10 group-hover:text-emerald-700"
          }`}
        >
          <it.icon size={16} weight={active ? "duotone" : "regular"} />
        </span>
        <span className="truncate">{it.label}</span>
      </Link>
    );
  };

  if (horizontal) {
    return (
      <nav
        aria-label="Navigasi platform"
        className="flex items-center gap-1 overflow-x-auto"
      >
        {ITEMS.map(renderLink)}
      </nav>
    );
  }

  return (
    <nav
      aria-label="Navigasi platform"
      className="mt-8 min-h-0 flex-1 space-y-5 overflow-y-auto pr-1"
    >
      {GROUPS.map((group) => {
        const groupItems = ITEMS.filter((it) => it.group === group.id);
        if (groupItems.length === 0) return null;
        return (
          <div key={group.id}>
            <p className="px-3 pb-2 font-mono text-[10px] uppercase tracking-[0.2em] text-fg-muted">
              {group.label}
            </p>
            <div className="space-y-1">{groupItems.map(renderLink)}</div>
          </div>
        );
      })}
    </nav>
  );
}
