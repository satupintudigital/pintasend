"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowRight, Clock, Warning } from "@phosphor-icons/react";

interface DemoTrialBannerProps {
  trialEndsLabel: string | null;
  trialDaysLeft: number;
  trialExpired: boolean;
}

/**
 * Banner status demo global di layout app.
 * Disembunyikan di /langganan & /checkout agar tidak menduplikasi status utama halaman tersebut.
 */
export function DemoTrialBanner({
  trialEndsLabel,
  trialDaysLeft,
  trialExpired,
}: DemoTrialBannerProps) {
  const pathname = usePathname() ?? "";
  if (pathname === "/langganan" || pathname.startsWith("/langganan/") || pathname.startsWith("/checkout")) {
    return null;
  }

  if (trialExpired) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm text-rose-950">
        <span className="inline-flex items-center gap-2">
          <Warning size={16} weight="fill" className="shrink-0 text-rose-600" />
          <span>Masa demo sudah berakhir. Pilih paket berbayar untuk melanjutkan.</span>
        </span>
        <Link
          href="/langganan"
          className="inline-flex items-center gap-1.5 rounded-full bg-accent px-3.5 py-1.5 text-xs font-semibold text-accent-ink transition-colors hover:bg-accent-bright"
        >
          Pilih paket <ArrowRight size={13} weight="bold" />
        </Link>
      </div>
    );
  }

  if (!trialEndsLabel) return null;

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-950">
      <span className="inline-flex items-center gap-2">
        <Clock size={16} weight="fill" className="shrink-0 text-emerald-700" />
        <span>
          Akses demo aktif sampai <strong>{trialEndsLabel}</strong>{" "}
          <span className="bk-tabular text-emerald-900/80">(sisa {trialDaysLeft} hari)</span>.
        </span>
      </span>
      <Link
        href="/langganan"
        className="inline-flex items-center gap-1.5 rounded-full border border-emerald-300 bg-surface px-3.5 py-1.5 text-xs font-semibold text-emerald-800 transition-colors hover:border-emerald-500 hover:bg-emerald-100/60"
      >
        Lihat paket <ArrowRight size={13} weight="bold" />
      </Link>
    </div>
  );
}
