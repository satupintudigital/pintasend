"use client";

import { forwardRef, type ButtonHTMLAttributes } from "react";
import { CircleNotch } from "@phosphor-icons/react";

export type ButtonVariant = "primary" | "secondary" | "outline" | "ghost" | "danger";
export type ButtonSize = "sm" | "md" | "icon" | "iconSm";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    "bg-accent text-accent-ink border border-transparent hover:bg-accent-bright focus-visible:ring-accent/40",
  secondary:
    "bg-surface-2 text-fg border border-transparent hover:bg-line/80 focus-visible:ring-accent/35",
  outline:
    "bg-surface text-fg border border-line hover:border-fg-faint/40 hover:bg-surface-2 focus-visible:ring-accent/35",
  ghost:
    "bg-transparent text-fg-muted border border-transparent hover:bg-surface-2 hover:text-fg focus-visible:ring-accent/35",
  danger:
    "bg-rose-600 text-white border border-transparent hover:bg-rose-700 focus-visible:ring-rose-500/40",
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: "min-h-8 gap-1.5 rounded-full px-3 py-1.5 text-xs",
  md: "min-h-10 gap-2 rounded-full px-4 py-2 text-sm",
  icon: "h-9 w-9 shrink-0 rounded-full p-0",
  iconSm: "h-8 w-8 shrink-0 rounded-full p-0",
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    variant = "primary",
    size = "md",
    loading = false,
    disabled,
    type = "button",
    className = "",
    children,
    ...props
  },
  ref,
) {
  const isDisabled = Boolean(disabled || loading);
  const iconSize = size === "sm" ? 13 : 16;

  return (
    <button
      ref={ref}
      type={type}
      disabled={isDisabled}
      aria-busy={loading || undefined}
      className={`inline-flex items-center justify-center font-semibold transition active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 ${VARIANT_CLASSES[variant]} ${SIZE_CLASSES[size]} ${className}`}
      {...props}
    >
      {loading ? (
        <CircleNotch
          size={iconSize}
          weight="bold"
          className="shrink-0 animate-spin"
          aria-hidden="true"
        />
      ) : null}
      {children}
    </button>
  );
});
