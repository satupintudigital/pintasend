"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { UserSwitch, ArrowUUpLeft } from "@phosphor-icons/react";
import { notify } from "@/lib/notify";

interface ImpersonationBannerProps {
  tenantName?: string;
}

export function ImpersonationBanner({ tenantName }: ImpersonationBannerProps) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);

  async function exitImpersonation() {
    setLoading(true);
    try {
      const res = await fetch("/api/auth/exit-impersonate", { method: "POST" });
      if (!res.ok) throw new Error("Gagal keluar dari impersonasi");
      window.location.href = "/platform";
    } catch (e) {
      notify.error(e instanceof Error ? e.message : "Terjadi kesalahan");
      setLoading(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-amber-950 shadow-sm">
      <div className="flex items-center gap-2.5">
        <UserSwitch size={20} className="shrink-0 text-amber-700" weight="duotone" />
        <div className="text-sm">
          <span className="font-semibold">Mode Impersonasi Aktif</span>
          {tenantName && <span className="ml-1 font-medium text-amber-900">({tenantName})</span>} — Anda sedang melihat dashboard sebagai tenant.
        </div>
      </div>
      <button
        type="button"
        disabled={loading}
        onClick={exitImpersonation}
        className="flex items-center gap-1.5 rounded-lg bg-amber-700 px-3 py-1.5 text-xs font-semibold text-white transition-all hover:bg-amber-800 active:scale-[0.97] disabled:opacity-50"
      >
        <ArrowUUpLeft size={14} weight="bold" />
        {loading ? "Keluar…" : "Kembali ke Platform Admin"}
      </button>
    </div>
  );
}
