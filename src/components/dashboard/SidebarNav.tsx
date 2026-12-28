"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { Icon } from "@phosphor-icons/react";
import {
  ChatCircleText,
  CreditCard,
  Devices,
  House,
  Key,
  Megaphone,
  Users,
  UsersThree,
  WebhooksLogo,
  Tag,
  Radio,
  UserCircle,
  Robot,
  Tray,
  ShieldCheck,
  ChartBar,
  SlidersHorizontal,
  HardDrive,
  ListChecks,
  PlugsConnected,
  Receipt,
  Cpu,
  Scan,
} from "@phosphor-icons/react";

type MenuItem = {
  href: string;
  label: string;
  icon: Icon;
  group: string;
};

const GROUPS = [
  { id: "utama", label: "Utama" },
  { id: "operasional", label: "Operasional" },
  { id: "pengaturan", label: "Pengaturan" },
  { id: "akun", label: "Akun" },
] as const;

const coreItems: (MenuItem & { area: string })[] = [
  { href: "/home", label: "Beranda", icon: House, area: "core", group: "utama" },
  { href: "/inbox", label: "Inbox", icon: Tray, area: "core", group: "utama" },
  { href: "/kontak", label: "Kontak", icon: Users, area: "core", group: "utama" },
];

const areaItems: (MenuItem & { area: string })[] = [
  { href: "/devices", label: "Device", icon: Devices, area: "devices", group: "operasional" },
  { href: "/channels", label: "Channels", icon: Radio, area: "devices", group: "operasional" },
  { href: "/pesan", label: "Riwayat Pesan", icon: ChatCircleText, area: "messages", group: "operasional" },
  { href: "/labels", label: "Labels", icon: Tag, area: "labels", group: "operasional" },
  { href: "/bot", label: "Auto-Reply Bot", icon: Robot, area: "bot", group: "operasional" },
  { href: "/ai-usage", label: "Penggunaan AI", icon: Cpu, area: "bot", group: "operasional" },
  { href: "/ocr", label: "OCR Gambar", icon: Scan, area: "bot", group: "operasional" },
  { href: "/polls", label: "Polling", icon: ListChecks, area: "core", group: "operasional" },
  { href: "/analytics", label: "Analitik Inbox", icon: ChartBar, area: "inbox_admin", group: "pengaturan" },
  { href: "/inbox/settings", label: "Pengaturan Inbox", icon: SlidersHorizontal, area: "inbox_admin", group: "pengaturan" },
  { href: "/profile", label: "Profil", icon: UserCircle, area: "devices", group: "akun" },
];

// Langganan (billing self-serve) — owner & tenant_admin; TETAP tampil saat
// tenant pending agar aktivasi bisa diselesaikan.
const billingItem: MenuItem[] = [
  { href: "/langganan", label: "Langganan", icon: CreditCard, group: "akun" },
  { href: "/billing", label: "Billing & Invoice", icon: Receipt, group: "akun" },
];

// Storage media tenant — dapat diakses semua user tenant (termasuk operator).
const storageItem: MenuItem[] = [
  { href: "/storage", label: "Storage", icon: HardDrive, group: "akun" },
];

// Kelola member tenant (owner & tenant_admin) — halaman Members.
const memberAdminItems: MenuItem[] = [
  { href: "/members", label: "Members", icon: UsersThree, group: "pengaturan" },
];

// Owner-only: kelola API key & webhook tenant.
const ownerItems: MenuItem[] = [
  { href: "/integrasi", label: "Integrasi", icon: PlugsConnected, group: "pengaturan" },
  { href: "/api-keys", label: "API Key", icon: Key, group: "pengaturan" },
  { href: "/webhook", label: "Webhook", icon: WebhooksLogo, group: "pengaturan" },
];

// Modul WA Campaign — hanya tampil bila tenant punya addon 'campaign' aktif.
const campaignItems: MenuItem[] = [
  { href: "/campaign", label: "Campaign", icon: Megaphone, group: "operasional" },
];

export function SidebarNav({
  horizontal = false,
  canManageUsers = false,
  isOwner = false,
  isPlatformAdmin = false,
  hasCampaign = false,
  pending = false,
  canManageBot = false,
  canManageDevices = false,
  canManageMessages = false,
  canManageLabels = false,
  canManageInbox = false,
}: {
  horizontal?: boolean;
  canManageUsers?: boolean;
  isOwner?: boolean;
  isPlatformAdmin?: boolean;
  hasCampaign?: boolean;
  /** Tenant pending (belum bayar paket) → sembunyikan menu operasional. */
  pending?: boolean;
  canManageBot?: boolean;
  canManageDevices?: boolean;
  canManageMessages?: boolean;
  canManageLabels?: boolean;
  canManageInbox?: boolean;
}) {
  const pathname = usePathname();
  // Saat pending hanya Beranda, Profil, dan Langganan yang tampil — sisanya
  // aktif setelah pembayaran pertama lunas.
  const canSeeArea = (area: string) => {
    if (area === "core") return true;
    if (area === "bot") return canManageBot;
    if (area === "devices") return canManageDevices;
    if (area === "messages") return canManageMessages;
    if (area === "labels") return canManageLabels;
    if (area === "inbox_admin") return canManageInbox;
    return false;
  };
  const allVisible: MenuItem[] = pending
    ? [
        coreItems[0],
        coreItems[1],
        ...areaItems.filter((it) => it.href === "/profile"),
        ...storageItem,
        ...billingItem,
      ]
    : [
        ...coreItems.filter((it) => canSeeArea(it.area)),
        ...areaItems.filter((it) => canSeeArea(it.area)),
        ...(hasCampaign && isOwner ? campaignItems : []),
        ...(canManageUsers ? [...memberAdminItems, ...billingItem] : []),
        ...storageItem,
        ...(isOwner ? ownerItems : []),
      ];

  const linkClass = (active: boolean) =>
    `flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${
      active ? "bg-surface-2 text-fg font-semibold" : "text-fg-muted hover:bg-surface-2/60 hover:text-fg"
    }`;

  const isActive = (href: string) =>
    pathname === href ||
    (href !== "/home" && href !== "/inbox" && pathname.startsWith(href + "/"));

  const renderLink = (it: MenuItem) => {
    const active = isActive(it.href);
    return (
      <Link
        key={it.href}
        href={it.href}
        aria-current={active ? "page" : undefined}
        className={`${linkClass(active)} ${horizontal ? "shrink-0" : ""}`}
      >
        <it.icon size={17} className={active ? "text-accent-bright" : undefined} />
        {it.label}
        {active && !horizontal && (
          <span className="bk-pop ml-auto h-1.5 w-1.5 rounded-full bg-accent" />
        )}
      </Link>
    );
  };

  return (
    <nav
      className={
        horizontal
          ? "flex items-center gap-1 overflow-x-auto"
          : "mt-6 min-h-0 flex-1 space-y-5 overflow-y-auto pr-1"
      }
    >
      {horizontal
        ? allVisible.map(renderLink)
        : GROUPS.map((group) => {
            const groupItems = allVisible.filter((it) => it.group === group.id);
            if (groupItems.length === 0) return null;
            return (
              <div key={group.id}>
                <p className="px-3 pb-2 font-mono text-[10px] uppercase tracking-[0.2em] text-fg-faint">
                  {group.label}
                </p>
                <div className="space-y-1">{groupItems.map(renderLink)}</div>
              </div>
            );
          })}
      {isPlatformAdmin && (
        <Link
          href="/platform"
          className={`flex items-center gap-2.5 rounded-lg border border-accent/25 bg-accent/10 px-3 py-2.5 text-sm font-semibold text-accent-bright transition-colors hover:bg-accent/15 ${
            horizontal ? "shrink-0" : "mt-3"
          }`}
        >
          <ShieldCheck size={17} className="shrink-0 text-accent-bright" />
          Panel Platform
        </Link>
      )}
    </nav>
  );
}
