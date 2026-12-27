"use client";

import { Toaster as SonnerToaster } from "sonner";

export function Toaster() {
  return (
    <SonnerToaster
      position="top-right"
      richColors
      closeButton
      theme="light"
      toastOptions={{
        classNames: {
          toast:
            "!rounded-xl !border !border-line !bg-surface !text-fg !shadow-lg !shadow-slate-900/10",
          title: "!text-sm !font-semibold !text-fg",
          description: "!text-xs !text-fg-muted",
          closeButton:
            "!border-line !bg-surface !text-fg-muted hover:!bg-surface-2 hover:!text-fg",
        },
      }}
    />
  );
}
