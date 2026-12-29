"use client";

import type { ReactNode } from "react";
import { Spotlight } from "@/components/Spotlight";
import { AnimatedCounter } from "./AnimatedCounter";
import { InteractiveSparkline, type SparklinePoint } from "./InteractiveSparkline";
import { StatusPulseDot, type PulseTone } from "./StatusPulseDot";

export interface KpiCardProps {
  label: string;
  /** Raw numeric value for animated counting. */
  value?: number;
  /** Formatted string fallback when value is non-numeric (e.g. plan name). */
  displayValue?: ReactNode;
  format?: (value: number) => string;
  decimals?: number;
  prefix?: string;
  suffix?: string;
  /** Secondary inline suffix next to the big number (e.g. "/ 20 ready"). */
  inlineNote?: ReactNode;
  icon?: ReactNode;
  iconClassName?: string;
  footer?: ReactNode;
  sparklineData?: SparklinePoint[];
  sparklineLabel?: string;
  sparklineFormat?: (value: number) => string;
  pulseTone?: PulseTone;
  pulseActive?: boolean;
  accent?: boolean;
  className?: string;
}

export function KpiCard({
  label,
  value,
  displayValue,
  format,
  decimals,
  prefix,
  suffix,
  inlineNote,
  icon,
  iconClassName = "bg-accent/10 text-emerald-700 border-accent/15",
  footer,
  sparklineData,
  sparklineLabel,
  sparklineFormat,
  pulseTone,
  pulseActive = true,
  accent = false,
  className = "",
}: KpiCardProps) {
  return (
    <Spotlight
      className={`group rounded-2xl border p-5 transition-all duration-200 ${
        accent
          ? "border-accent/35 bg-accent/5 hover:border-accent/55 hover:shadow-md hover:shadow-accent/10"
          : "border-line bg-surface hover:border-accent/30 hover:shadow-md hover:shadow-ink/5"
      } ${className}`}
    >
      <div className="flex items-start justify-between gap-2.5">
        <div className="flex min-w-0 items-center gap-1.5">
          {pulseTone && <StatusPulseDot tone={pulseTone} size="sm" active={pulseActive} />}
          <span
            className={`truncate text-xs font-medium ${
              accent ? "text-emerald-800" : "text-fg-muted"
            }`}
          >
            {label}
          </span>
        </div>
        {icon && (
          <span
            className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border transition-transform duration-200 group-hover:scale-105 ${iconClassName}`}
          >
            {icon}
          </span>
        )}
      </div>

      <div className="mt-3 flex flex-wrap items-baseline gap-x-1.5">
        <p className="bk-tabular font-display text-2xl font-semibold tracking-tight text-fg">
          {value !== undefined ? (
            <AnimatedCounter
              value={value}
              format={format}
              decimals={decimals}
              prefix={prefix}
              suffix={suffix}
            />
          ) : (
            displayValue
          )}
        </p>
        {inlineNote && <span className="text-xs font-normal text-fg-faint">{inlineNote}</span>}
      </div>

      {sparklineData && sparklineData.length > 0 && (
        <div className="mt-3">
          <InteractiveSparkline
            data={sparklineData}
            height={36}
            valueLabel={sparklineLabel}
            valueFormat={sparklineFormat ?? format}
            ariaLabel={`Tren ${label}`}
          />
        </div>
      )}

      {footer && <div className="mt-2.5 text-xs text-fg-faint">{footer}</div>}
    </Spotlight>
  );
}
