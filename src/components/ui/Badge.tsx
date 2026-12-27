import type { ReactNode } from "react";
import {
  getStatusMeta,
  getStatusToneClasses,
  type BadgeTone,
  type StatusDomain,
} from "@/lib/statusMeta";

export interface BadgeProps {
  tone?: BadgeTone;
  children: ReactNode;
  className?: string;
}

export function Badge({ tone = "neutral", children, className = "" }: BadgeProps) {
  return (
    <span
      className={`inline-flex items-center whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[11px] font-medium leading-4 ${getStatusToneClasses(tone)} ${className}`}
    >
      {children}
    </span>
  );
}

export interface StatusBadgeProps {
  domain: StatusDomain;
  value: string | null | undefined;
  label?: string;
  className?: string;
}

export function StatusBadge({ domain, value, label, className = "" }: StatusBadgeProps) {
  const meta = getStatusMeta(domain, value);
  return (
    <Badge tone={meta.tone} className={className}>
      {label ?? meta.label}
    </Badge>
  );
}
