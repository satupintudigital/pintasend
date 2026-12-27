"use client";

import { useState, type ReactNode } from "react";
import { notify } from "@/lib/notify";
import { Button, type ButtonVariant } from "./Button";
import { Dialog } from "./Dialog";
import { ErrorBanner } from "./ErrorBanner";
import { Field, Input } from "./controls";

export type ConfirmTone = "danger" | "warning" | "default";

export interface ConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  description: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: ConfirmTone;
  loading?: boolean;
  requireConfirmText?: string;
  onConfirm: () => void | Promise<void>;
}

const TONE_BUTTON_VARIANT: Record<ConfirmTone, ButtonVariant> = {
  danger: "danger",
  warning: "primary",
  default: "primary",
};

export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel = "Konfirmasi",
  cancelLabel = "Batal",
  tone = "default",
  loading = false,
  requireConfirmText,
  onConfirm,
}: ConfirmDialogProps) {
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [typedText, setTypedText] = useState("");
  const [prevOpen, setPrevOpen] = useState(open);

  if (prevOpen !== open) {
    setPrevOpen(open);
    if (!open) {
      setError(null);
      setTypedText("");
      setSubmitting(false);
    }
  }

  const isBusy = Boolean(loading || submitting);
  const requiresMatch = Boolean(requireConfirmText);
  const isMatched = !requiresMatch || typedText === requireConfirmText;

  async function handleConfirm() {
    if (isBusy || !isMatched) return;
    setError(null);
    setSubmitting(true);
    try {
      await onConfirm();
    } catch (err) {
      const message =
        err instanceof Error && err.message.trim()
          ? err.message
          : "Operasi gagal. Silakan coba lagi.";
      setError(message);
      notify.error(message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && isBusy) return;
        onOpenChange(next);
      }}
      title={title}
      description={description}
      size="sm"
      preventClose={isBusy}
      footer={
        <>
          <Button
            variant="outline"
            size="sm"
            disabled={isBusy}
            onClick={() => onOpenChange(false)}
          >
            {cancelLabel}
          </Button>
          <Button
            variant={TONE_BUTTON_VARIANT[tone]}
            size="sm"
            loading={isBusy}
            disabled={!isMatched}
            onClick={handleConfirm}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {error ? <ErrorBanner message={error} /> : null}

        {requiresMatch ? (
          <Field
            label={`Ketik "${requireConfirmText}" untuk melanjutkan`}
            htmlFor="confirm-dialog-input"
            required
          >
            <Input
              id="confirm-dialog-input"
              type="text"
              value={typedText}
              onChange={(event) => setTypedText(event.target.value)}
              placeholder={requireConfirmText}
              autoComplete="off"
              disabled={isBusy}
              invalid={typedText.length > 0 && !isMatched}
            />
          </Field>
        ) : (
          <p className="text-sm text-fg-muted">
            Pastikan tindakan ini sudah sesuai sebelum melanjutkan.
          </p>
        )}
      </div>
    </Dialog>
  );
}
