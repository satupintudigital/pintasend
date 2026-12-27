"use client";

import type { ReactNode } from "react";
import { FunnelSimple, Tray } from "@phosphor-icons/react";
import { Button } from "./Button";

export interface EmptyStateProps {
  variant?: "empty" | "filtered";
  icon?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  onReset?: () => void;
  className?: string;
}

export function EmptyState({
  variant = "empty",
  icon,
  title,
  description,
  action,
  onReset,
  className = "",
}: EmptyStateProps) {
  const defaultIcon =
    variant === "filtered" ? (
      <FunnelSimple size={24} weight="duotone" aria-hidden="true" />
    ) : (
      <Tray size={24} weight="duotone" aria-hidden="true" />
    );

  return (
    <div
      className={`flex flex-col items-center justify-center rounded-2xl border border-dashed border-line bg-ink-2/60 px-6 py-12 text-center ${className}`}
    >
      <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full border border-line bg-surface text-fg-faint shadow-sm">
        {icon ?? defaultIcon}
      </div>
      <h3 className="font-display text-base font-semibold text-fg">{title}</h3>
      {description ? (
        <p className="mt-1 max-w-md text-sm leading-relaxed text-fg-muted">{description}</p>
      ) : null}
      {action || (variant === "filtered" && onReset) ? (
        <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
          {variant === "filtered" && onReset ? (
            <Button variant="outline" size="sm" onClick={onReset}>
              Reset filter
            </Button>
          ) : null}
          {action}
        </div>
      ) : null}
    </div>
  );
}
