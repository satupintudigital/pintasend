"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowClockwise } from "@phosphor-icons/react";

export interface RefreshButtonProps {
  /**
   * Callback opsional untuk panel client-fetch.
   * Bila tidak diberikan, tombol otomatis menjalankan `router.refresh()`
   * (cocok untuk Server Component `force-dynamic`).
   */
  onRefresh?: () => void | Promise<void>;
  /** Status loading eksternal dari parent (digabung dengan state internal). */
  loading?: boolean;
  /** Label tombol (default: "Muat ulang"). */
  label?: string;
  /** Teks ringkas waktu pembaruan terakhir (mis. Date atau string ISO). */
  lastUpdated?: Date | string | null;
  /** Tampilkan hanya ikon (cocok untuk header sempit seperti sidebar Inbox). */
  iconOnly?: boolean;
  /** Ukuran tombol. */
  size?: "sm" | "md";
  /** Kelas tambahan untuk penyesuaian layout. */
  className?: string;
}

function formatWibTime(value: Date | string): string {
  const date = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleTimeString("id-ID", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
    timeZone: "Asia/Jakarta",
  });
}

export function RefreshButton({
  onRefresh,
  loading = false,
  label = "Muat ulang",
  lastUpdated = null,
  iconOnly = false,
  size = "md",
  className = "",
}: RefreshButtonProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [busy, setBusy] = useState(false);

  const isRefreshing = Boolean(loading || isPending || busy);
  const formattedTime = lastUpdated ? formatWibTime(lastUpdated) : "";

  function handleClick() {
    if (isRefreshing) return;
    if (!onRefresh) {
      startTransition(() => {
        router.refresh();
      });
      return;
    }
    const result = onRefresh();
    if (result && typeof (result as Promise<void>).then === "function") {
      setBusy(true);
      void (result as Promise<void>).finally(() => setBusy(false));
    }
  }

  const sizeClass = iconOnly
    ? size === "sm"
      ? "h-8 w-8 rounded-lg p-0"
      : "h-9 w-9 rounded-full p-0"
    : size === "sm"
      ? "min-h-8 gap-1.5 rounded-full px-3 py-1 text-xs"
      : "min-h-10 gap-2 rounded-full px-3.5 py-2 text-sm";

  const iconSize = size === "sm" ? 13 : 15;

  return (
    <div className="inline-flex items-center gap-2.5">
      {formattedTime && !iconOnly && (
        <span className="bk-tabular hidden text-xs text-fg-faint sm:inline">
          Diperbarui {formattedTime} WIB
        </span>
      )}
      <button
        type="button"
        onClick={handleClick}
        disabled={isRefreshing}
        aria-busy={isRefreshing}
        aria-label={label}
        title={formattedTime ? `${label} (terakhir ${formattedTime} WIB)` : label}
        className={`inline-flex shrink-0 items-center justify-center border border-line bg-surface font-medium text-fg-muted transition-colors hover:bg-surface-2 hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/35 disabled:cursor-not-allowed disabled:opacity-60 ${sizeClass} ${className}`}
      >
        <ArrowClockwise
          size={iconSize}
          weight="bold"
          className={isRefreshing ? "animate-spin text-accent-bright" : ""}
          aria-hidden="true"
        />
        {!iconOnly && <span>{label}</span>}
      </button>
    </div>
  );
}
