"use client";

import {
  forwardRef,
  useEffect,
  useRef,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from "react";

/** Shared class recipes for forms and settings surfaces (tokens in globals.css). */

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

const invalidCls =
  "border-rose-400 focus:border-rose-500 focus:ring-rose-500/20";

export function Field({
  label,
  hint,
  error,
  required = false,
  htmlFor,
  className = "",
  children,
}: {
  label: string;
  hint?: ReactNode;
  error?: ReactNode;
  required?: boolean;
  htmlFor?: string;
  className?: string;
  children: ReactNode;
}) {
  const labelContent = (
    <span className={labelCls}>
      {label}
      {required ? (
        <span className="ml-0.5 text-rose-600" aria-hidden="true">
          *
        </span>
      ) : null}
    </span>
  );

  return (
    <div className={className}>
      {htmlFor ? (
        <>
          <label htmlFor={htmlFor} className="block">
            {labelContent}
          </label>
          {children}
        </>
      ) : (
        <label className="block">
          {labelContent}
          {children}
        </label>
      )}
      {error ? (
        <p role="alert" className="mt-1.5 text-[11px] font-medium leading-relaxed text-rose-600">
          {error}
        </p>
      ) : hint ? (
        <p className={helperCls}>{hint}</p>
      ) : null}
    </div>
  );
}

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  invalid?: boolean;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { invalid = false, className = "", ...props },
  ref,
) {
  return (
    <input
      ref={ref}
      aria-invalid={invalid || props["aria-invalid"]}
      className={`${inputCls} ${invalid ? invalidCls : ""} ${className}`}
      {...props}
    />
  );
});

export interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  invalid?: boolean;
}

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(function Textarea(
  { invalid = false, className = "", ...props },
  ref,
) {
  return (
    <textarea
      ref={ref}
      aria-invalid={invalid || props["aria-invalid"]}
      className={`${inputCls} min-h-24 resize-y ${invalid ? invalidCls : ""} ${className}`}
      {...props}
    />
  );
});

export interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  invalid?: boolean;
}

export const Select = forwardRef<HTMLSelectElement, SelectProps>(function Select(
  { invalid = false, className = "", children, ...props },
  ref,
) {
  return (
    <select
      ref={ref}
      aria-invalid={invalid || props["aria-invalid"]}
      className={`${selectCls} ${invalid ? invalidCls : ""} ${className}`}
      {...props}
    >
      {children}
    </select>
  );
});

export interface CheckboxProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "type"> {
  indeterminate?: boolean;
}

export const Checkbox = forwardRef<HTMLInputElement, CheckboxProps>(function Checkbox(
  { indeterminate = false, className = "", ...props },
  ref,
) {
  const innerRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (innerRef.current) {
      innerRef.current.indeterminate = Boolean(indeterminate);
    }
  }, [indeterminate]);

  return (
    <input
      ref={(node) => {
        innerRef.current = node;
        if (typeof ref === "function") {
          ref(node);
        } else if (ref) {
          ref.current = node;
        }
      }}
      type="checkbox"
      className={`h-4 w-4 cursor-pointer rounded border border-slate-300 bg-surface accent-emerald-600 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 focus-visible:ring-offset-1 disabled:cursor-not-allowed disabled:opacity-50 ${className}`}
      {...props}
    />
  );
});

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
