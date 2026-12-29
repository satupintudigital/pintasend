"use client";

import { useEffect, useRef, useState } from "react";
import { formatNumber, formatRupiah } from "@/lib/format";

export type AnimatedCounterFormatKind = "number" | "rupiah";

export interface AnimatedCounterProps {
  value: number;
  /** Duration of the count-up animation in milliseconds. Defaults to 650ms. */
  duration?: number;
  /** Serializable formatter kind safe to pass from Server Components. */
  formatKind?: AnimatedCounterFormatKind;
  /** Custom formatter for Client Components (e.g. formatNumber, formatRupiah). */
  format?: (value: number) => string;
  /** Number of decimal places to preserve when interpolating. Defaults to 0. */
  decimals?: number;
  prefix?: string;
  suffix?: string;
  className?: string;
}

function easeOutExpo(t: number): number {
  return t >= 1 ? 1 : 1 - Math.pow(2, -10 * t);
}

export function AnimatedCounter({
  value,
  duration = 650,
  formatKind,
  format,
  decimals = 0,
  prefix = "",
  suffix = "",
  className = "",
}: AnimatedCounterProps) {
  const safeTarget = Number.isFinite(value) ? value : 0;
  // Render final value on SSR / initial paint so there is no hydration mismatch or 0-flash.
  const [display, setDisplay] = useState<number>(safeTarget);
  const prevTargetRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

    if (prefersReduced || duration <= 0) {
      prevTargetRef.current = safeTarget;
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setDisplay(safeTarget);
      return;
    }

    const from = prevTargetRef.current === null ? 0 : prevTargetRef.current;
    prevTargetRef.current = safeTarget;

    if (from === safeTarget) {
      setDisplay(safeTarget);
      return;
    }

    const startTime = performance.now();
    const factor = Math.pow(10, decimals);

    const tick = (now: number) => {
      const elapsed = now - startTime;
      const progress = Math.min(1, elapsed / duration);
      const eased = easeOutExpo(progress);
      const next = from + (safeTarget - from) * eased;
      const rounded = decimals > 0 ? Math.round(next * factor) / factor : Math.round(next);
      setDisplay(progress >= 1 ? safeTarget : rounded);

      if (progress < 1) {
        rafRef.current = requestAnimationFrame(tick);
      } else {
        rafRef.current = null;
      }
    };

    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [safeTarget, duration, decimals]);

  const formatted = format
    ? format(display)
    : formatKind === "rupiah"
      ? formatRupiah(display)
      : formatKind === "number"
        ? formatNumber(display)
        : display.toLocaleString("id-ID", {
            minimumFractionDigits: decimals,
            maximumFractionDigits: decimals,
          });

  return (
    <span className={`bk-tabular ${className}`}>
      {prefix}
      {formatted}
      {suffix}
    </span>
  );
}
