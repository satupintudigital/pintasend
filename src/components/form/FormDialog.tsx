"use client";

import { useId, useState, type ReactNode } from "react";
import {
  FormProvider,
  type FieldValues,
  type SubmitHandler,
  type UseFormReturn,
} from "react-hook-form";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Dialog, Drawer, type DialogSize } from "@/components/ui/Dialog";
import { FormActions } from "./FormFields";
import { useUnsavedChangesGuard } from "./useUnsavedChangesGuard";

const DISCARD_TITLE = "Buang perubahan yang belum disimpan?";
const DISCARD_DESCRIPTION =
  "Perubahan yang telah Anda buat akan hilang jika formulir ditutup sekarang.";

export interface FormDialogProps<TFieldValues extends FieldValues> {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  form: UseFormReturn<TFieldValues>;
  title: ReactNode;
  description?: ReactNode;
  size?: DialogSize;
  onSubmit: SubmitHandler<TFieldValues>;
  submitLabel?: string;
  cancelLabel?: string;
  children: ReactNode;
}

export function FormDialog<TFieldValues extends FieldValues>({
  open,
  onOpenChange,
  form,
  title,
  description,
  size = "md",
  onSubmit,
  submitLabel = "Simpan",
  cancelLabel = "Batal",
  children,
}: FormDialogProps<TFieldValues>) {
  const formId = useId();
  const [confirmDiscardOpen, setConfirmDiscardOpen] = useState(false);
  const [prevOpen, setPrevOpen] = useState(open);

  if (prevOpen !== open) {
    setPrevOpen(open);
    if (!open) {
      setConfirmDiscardOpen(false);
    }
  }

  const { isDirty, isSubmitting } = form.formState;
  useUnsavedChangesGuard(open && isDirty);

  function handleOpenChange(next: boolean) {
    if (!next) {
      if (isSubmitting) return;
      if (isDirty) {
        setConfirmDiscardOpen(true);
        return;
      }
    }
    onOpenChange(next);
  }

  function handleConfirmDiscard() {
    setConfirmDiscardOpen(false);
    form.reset();
    onOpenChange(false);
  }

  return (
    <FormProvider {...form}>
      <Dialog
        open={open}
        onOpenChange={handleOpenChange}
        title={title}
        description={description}
        size={size}
        preventClose={isSubmitting}
        footer={
          <FormActions
            submitLabel={submitLabel}
            cancelLabel={cancelLabel}
            loading={isSubmitting}
            formId={formId}
            onCancel={() => handleOpenChange(false)}
          />
        }
      >
        <form
          id={formId}
          onSubmit={form.handleSubmit(onSubmit)}
          noValidate
          className="space-y-4"
        >
          {children}
        </form>
      </Dialog>

      <ConfirmDialog
        open={confirmDiscardOpen}
        onOpenChange={setConfirmDiscardOpen}
        title={DISCARD_TITLE}
        description={DISCARD_DESCRIPTION}
        confirmLabel="Buang Perubahan"
        cancelLabel="Tetap Edit"
        tone="warning"
        onConfirm={handleConfirmDiscard}
      />
    </FormProvider>
  );
}

export interface FormDrawerProps<TFieldValues extends FieldValues> {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  form: UseFormReturn<TFieldValues>;
  title: ReactNode;
  description?: ReactNode;
  side?: "right" | "left";
  onSubmit: SubmitHandler<TFieldValues>;
  submitLabel?: string;
  cancelLabel?: string;
  children: ReactNode;
}

export function FormDrawer<TFieldValues extends FieldValues>({
  open,
  onOpenChange,
  form,
  title,
  description,
  side = "right",
  onSubmit,
  submitLabel = "Simpan",
  cancelLabel = "Batal",
  children,
}: FormDrawerProps<TFieldValues>) {
  const formId = useId();
  const [confirmDiscardOpen, setConfirmDiscardOpen] = useState(false);
  const [prevOpen, setPrevOpen] = useState(open);

  if (prevOpen !== open) {
    setPrevOpen(open);
    if (!open) {
      setConfirmDiscardOpen(false);
    }
  }

  const { isDirty, isSubmitting } = form.formState;
  useUnsavedChangesGuard(open && isDirty);

  function handleOpenChange(next: boolean) {
    if (!next) {
      if (isSubmitting) return;
      if (isDirty) {
        setConfirmDiscardOpen(true);
        return;
      }
    }
    onOpenChange(next);
  }

  function handleConfirmDiscard() {
    setConfirmDiscardOpen(false);
    form.reset();
    onOpenChange(false);
  }

  return (
    <FormProvider {...form}>
      <Drawer
        open={open}
        onOpenChange={handleOpenChange}
        title={title}
        description={description}
        side={side}
        preventClose={isSubmitting}
        footer={
          <FormActions
            submitLabel={submitLabel}
            cancelLabel={cancelLabel}
            loading={isSubmitting}
            formId={formId}
            onCancel={() => handleOpenChange(false)}
          />
        }
      >
        <form
          id={formId}
          onSubmit={form.handleSubmit(onSubmit)}
          noValidate
          className="space-y-4"
        >
          {children}
        </form>
      </Drawer>

      <ConfirmDialog
        open={confirmDiscardOpen}
        onOpenChange={setConfirmDiscardOpen}
        title={DISCARD_TITLE}
        description={DISCARD_DESCRIPTION}
        confirmLabel="Buang Perubahan"
        cancelLabel="Tetap Edit"
        tone="warning"
        onConfirm={handleConfirmDiscard}
      />
    </FormProvider>
  );
}
