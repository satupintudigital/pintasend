"use client";

import type { ReactNode } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X } from "@phosphor-icons/react";

export type DialogSize = "sm" | "md" | "lg" | "xl" | "full";

export interface DialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  description?: ReactNode;
  size?: DialogSize;
  preventClose?: boolean;
  footer?: ReactNode;
  children: ReactNode;
}

const SIZE_CLASSES: Record<DialogSize, string> = {
  sm: "max-w-sm",
  md: "max-w-lg",
  lg: "max-w-2xl",
  xl: "max-w-4xl",
  full: "max-w-[calc(100vw-2rem)] sm:max-w-[calc(100vw-4rem)] h-[calc(100dvh-2rem)] sm:h-[calc(100dvh-4rem)]",
};

export function Dialog({
  open,
  onOpenChange,
  title,
  description,
  size = "md",
  preventClose = false,
  footer,
  children,
}: DialogProps) {
  return (
    <DialogPrimitive.Root
      open={open}
      onOpenChange={(next) => {
        if (!next && preventClose) return;
        onOpenChange(next);
      }}
    >
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-slate-950/40 backdrop-blur-[2px] data-[state=open]:animate-in data-[state=closed]:animate-out" />
        <DialogPrimitive.Content
          onEscapeKeyDown={(event) => {
            if (preventClose) event.preventDefault();
          }}
          onInteractOutside={(event) => {
            if (preventClose) event.preventDefault();
          }}
          className={`fixed left-1/2 top-1/2 z-50 flex max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] -translate-x-1/2 -translate-y-1/2 flex-col rounded-2xl border border-line bg-surface text-fg shadow-xl shadow-slate-900/10 focus:outline-none ${SIZE_CLASSES[size]}`}
        >
          <div className="flex items-start justify-between gap-4 border-b border-line px-6 py-4">
            <div className="min-w-0">
              <DialogPrimitive.Title className="font-display text-lg font-semibold leading-snug text-fg">
                {title}
              </DialogPrimitive.Title>
              {description ? (
                <DialogPrimitive.Description className="mt-1 text-sm text-fg-muted">
                  {description}
                </DialogPrimitive.Description>
              ) : null}
            </div>
            {!preventClose ? (
              <DialogPrimitive.Close
                aria-label="Tutup dialog"
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-line bg-surface text-fg-muted transition hover:bg-surface-2 hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
              >
                <X size={16} weight="bold" aria-hidden="true" />
              </DialogPrimitive.Close>
            ) : null}
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4">{children}</div>

          {footer ? (
            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line bg-ink-2/60 px-6 py-3.5 rounded-b-2xl">
              {footer}
            </div>
          ) : null}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

export interface DrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  description?: ReactNode;
  side?: "right" | "left";
  preventClose?: boolean;
  footer?: ReactNode;
  children: ReactNode;
}

export function Drawer({
  open,
  onOpenChange,
  title,
  description,
  side = "right",
  preventClose = false,
  footer,
  children,
}: DrawerProps) {
  const sideClasses =
    side === "right"
      ? "right-0 border-l border-line"
      : "left-0 border-r border-line";

  return (
    <DialogPrimitive.Root
      open={open}
      onOpenChange={(next) => {
        if (!next && preventClose) return;
        onOpenChange(next);
      }}
    >
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-slate-950/40 backdrop-blur-[2px]" />
        <DialogPrimitive.Content
          onEscapeKeyDown={(event) => {
            if (preventClose) event.preventDefault();
          }}
          onInteractOutside={(event) => {
            if (preventClose) event.preventDefault();
          }}
          className={`fixed inset-y-0 z-50 flex w-full max-w-md flex-col bg-surface text-fg shadow-2xl shadow-slate-900/15 focus:outline-none ${sideClasses}`}
        >
          <div className="flex items-start justify-between gap-4 border-b border-line px-6 py-4">
            <div className="min-w-0">
              <DialogPrimitive.Title className="font-display text-lg font-semibold leading-snug text-fg">
                {title}
              </DialogPrimitive.Title>
              {description ? (
                <DialogPrimitive.Description className="mt-1 text-sm text-fg-muted">
                  {description}
                </DialogPrimitive.Description>
              ) : null}
            </div>
            {!preventClose ? (
              <DialogPrimitive.Close
                aria-label="Tutup panel"
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-line bg-surface text-fg-muted transition hover:bg-surface-2 hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
              >
                <X size={16} weight="bold" aria-hidden="true" />
              </DialogPrimitive.Close>
            ) : null}
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4">{children}</div>

          {footer ? (
            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line bg-ink-2/60 px-6 py-3.5">
              {footer}
            </div>
          ) : null}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
