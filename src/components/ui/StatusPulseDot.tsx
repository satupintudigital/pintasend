"use client";

import type { ReactNode } from "react";

export type PulseTone = "success" | "warning" | "danger" | "info" | "neutral";

const TONE_MAP: Record<PulseTone, { core: string; ring: string }> = {
  success: { core: "bg-emerald-500", ring: "bg-emerald-400" },
  warning: { core: "bg-amber-500", ring: "bg-amber-400" },
  danger: { core: "bg-rose-500", ring: "bg-rose-400" },
  info: { core: "bg-sky-500", ring: "bg-sky-400" },
  neutral: { core: "bg-slate-400", ring: "bg-slate-300" },
};

const SIZE_MAP = {
  sm: "h-1.5 w-1.5",
  md: "h-2 w-2",
  lg: "h-2.5 w-2.5",
} as const;

export interface StatusPulseDotProps {
  tone?: PulseTone;
  size?: keyof typeof SIZE_MAP;
  active?: boolean;
  label?: ReactNode;
  className?: string;
}

export function StatusPulseDot({
  tone = "success",
  size = "md",
  active = true,
  label,
  className = "",
}: StatusPulseDotProps) {
  const palette = TONE_MAP[tone];
  const dim = SIZE_MAP[size];

  const dot = (
    <span className={`relative inline-flex shrink-0 ${dim}`} aria-hidden="true">
      {active && (
        <span
          className={`absolute inline-flex h-full w-full rounded-full opacity-75 bk-status-ping ${palette.ring}`}
        />
      )}
      <span className={`relative inline-flex rounded-full ${dim} ${palette.core}`} />
    </span>
  );

  if (!label) return dot;

  return (
    <span className={`inline-flex items-center gap-1.5 ${className}`}>
      {dot}
      <span>{label}</span>
    </span>
  );
}
