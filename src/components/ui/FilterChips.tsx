"use client";

import type { ReactNode } from "react";

export interface FilterChipOption<T extends string = string> {
  value: T;
  label: ReactNode;
  count?: number;
}

export interface FilterChipsProps<T extends string = string> {
  options: ReadonlyArray<FilterChipOption<T>>;
  value: T;
  onChange: (value: T) => void;
  ariaLabel?: string;
  size?: "sm" | "md";
  className?: string;
}

export function FilterChips<T extends string = string>({
  options,
  value,
  onChange,
  ariaLabel = "Filter",
  size = "sm",
  className = "",
}: FilterChipsProps<T>) {
  const padClass = size === "sm" ? "px-3 py-1.5 text-xs" : "px-4 py-2 text-sm";

  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className={`inline-flex flex-wrap items-center gap-1 rounded-full border border-line bg-surface-2/80 p-1 ${className}`}
    >
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(option.value)}
            className={`bk-chip relative inline-flex items-center gap-1.5 rounded-full font-medium transition-all duration-200 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-1 ${padClass} ${
              active
                ? "bg-surface text-fg shadow-sm shadow-fg/10 scale-[1.01]"
                : "text-fg-muted hover:bg-surface/60 hover:text-fg"
            }`}
          >
            <span>{option.label}</span>
            {option.count !== undefined && (
              <span
                className={`bk-tabular rounded-full px-1.5 py-0.5 font-mono text-[10px] leading-none transition-colors duration-200 ${
                  active ? "bg-accent/15 text-emerald-700" : "bg-line/70 text-fg-faint"
                }`}
              >
                {option.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
