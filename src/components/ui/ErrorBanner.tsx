"use client";

import type { ReactNode } from "react";
import { ArrowClockwise, WarningCircle } from "@phosphor-icons/react";

export interface ErrorBannerProps {
  message: ReactNode;
  onRetry?: () => void;
  className?: string;
}

export function ErrorBanner({ message, onRetry, className = "" }: ErrorBannerProps) {
  return (
    <div
      role="alert"
      className={`flex flex-wrap items-start justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-900 ${className}`}
    >
      <div className="flex min-w-0 flex-1 items-start gap-2.5">
        <WarningCircle
          size={18}
          weight="fill"
          className="mt-0.5 shrink-0 text-rose-600"
          aria-hidden="true"
        />
        <div className="min-w-0 flex-1 leading-relaxed">{message}</div>
      </div>
      {onRetry ? (
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-rose-300 bg-white px-3 py-1 text-xs font-semibold text-rose-800 transition hover:bg-rose-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400"
        >
          <ArrowClockwise size={13} weight="bold" aria-hidden="true" />
          Coba lagi
        </button>
      ) : null}
    </div>
  );
}
