import type { ReactNode } from "react";

/** Shared class recipes for the LLM settings surfaces (tokens in globals.css). */

export const inputCls =
  "w-full rounded-xl border border-fg-faint/30 bg-ink-2 px-3 py-2.5 text-base text-fg placeholder:text-fg-faint/80 transition-colors focus:border-accent focus:bg-surface focus:outline-none focus:ring-2 focus:ring-accent/20 disabled:cursor-not-allowed disabled:opacity-50 sm:text-sm";

export const inputMonoCls = `${inputCls} bk-tabular font-mono`;

export const selectCls = `${inputCls} pr-8`;

export const compactInputCls =
  "w-full rounded-lg border border-fg-faint/30 bg-ink-2 px-2 py-1.5 text-xs text-fg placeholder:text-fg-faint/80 transition-colors focus:border-accent focus:bg-surface focus:outline-none focus:ring-2 focus:ring-accent/20 disabled:cursor-not-allowed disabled:opacity-50";

export const compactMonoCls = `${compactInputCls} bk-tabular font-mono`;

export const btnPrimary =
  "inline-flex items-center justify-center gap-1.5 rounded-full bg-accent px-4 py-2.5 text-xs font-semibold text-accent-ink transition hover:bg-accent-bright active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50 sm:py-2";

export const btnSecondary =
  "inline-flex items-center justify-center gap-1.5 rounded-full border border-line bg-surface px-4 py-2.5 text-xs font-semibold text-fg transition hover:border-fg-faint/40 hover:bg-surface-2 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50 sm:py-2";

export const btnDanger =
  "inline-flex items-center justify-center gap-1.5 rounded-full bg-rose-600 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-rose-700 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50 sm:py-2";

export const iconBtn =
  "inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-line bg-surface text-fg-muted transition hover:border-fg-faint/40 hover:bg-surface-2 hover:text-fg active:scale-95 disabled:cursor-not-allowed disabled:opacity-50";

export const labelCls = "mb-1.5 block text-xs font-medium text-fg-muted";

export const helperCls = "mt-1.5 text-[11px] leading-relaxed text-fg-faint";

export const sectionTitleCls = "font-display text-base font-semibold text-fg";

export const sectionDescCls = "mt-1 max-w-[65ch] text-sm leading-relaxed text-fg-muted";

export function Field({
  label,
  hint,
  className = "",
  children,
}: {
  label: string;
  hint?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={className}>
      <label className="block">
        <span className={labelCls}>{label}</span>
        {children}
      </label>
      {hint && <p className={helperCls}>{hint}</p>}
    </div>
  );
}

export function Switch({
  checked,
  onChange,
  label,
  disabled = false,
  size = "md",
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  disabled?: boolean;
  size?: "sm" | "md";
}) {
  const track = size === "sm" ? "h-5 w-9" : "h-6 w-11";
  const knob = size === "sm" ? "h-4 w-4" : "h-5 w-5";
  const shift = size === "sm" ? "translate-x-[18px]" : "translate-x-[22px]";
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex shrink-0 items-center rounded-full transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 ${track} ${
        checked ? "bg-accent" : "bg-slate-300"
      }`}
    >
      <span
        className={`absolute left-0.5 inline-block rounded-full bg-white shadow-sm transition-transform duration-200 ${knob} ${
          checked ? shift : "translate-x-0"
        }`}
      />
    </button>
  );
}
