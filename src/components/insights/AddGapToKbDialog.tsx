"use client";

import { useEffect, useMemo, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { z } from "zod";
import {
  FormDialog,
  FormField,
  FormInput,
  FormSwitch,
  FormTextarea,
  zodResolver,
} from "@/components/form";
import { evaluateDirectReplySuitability } from "@/lib/ai/directReplyCheck";
import type { SuggestedKbDraft } from "@/lib/ai/insightsEngine";
import { notify } from "@/lib/notify";

export interface AddGapToKbDialogProps {
  open: boolean;
  draft: SuggestedKbDraft | null;
  onClose: () => void;
  onSaved: () => void;
}

const addGapKbSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, "Judul wajib diisi")
    .max(120, "Judul maksimal 120 karakter"),
  category: z
    .string()
    .trim()
    .min(1, "Kategori wajib diisi")
    .max(40, "Kategori maksimal 40 karakter"),
  content: z
    .string()
    .trim()
    .min(1, "Isi pengetahuan wajib diisi")
    .max(2000, "Isi pengetahuan maksimal 2000 karakter"),
  keywords: z
    .string()
    .trim()
    .max(240, "Kata kunci maksimal 240 karakter"),
  directReplyEnabled: z.boolean(),
});

type AddGapKbFormValues = z.infer<typeof addGapKbSchema>;

const EMPTY_VALUES: AddGapKbFormValues = {
  title: "",
  category: "Umum",
  content: "",
  keywords: "",
  directReplyEnabled: false,
};

function draftToFormValues(draft: SuggestedKbDraft | null): AddGapKbFormValues {
  if (!draft) return EMPTY_VALUES;
  return {
    title: (draft.title ?? "").slice(0, 120),
    category: (draft.category?.trim() || "Umum").slice(0, 40),
    content: (draft.content ?? "").slice(0, 2000),
    keywords: (draft.keywords ?? "").slice(0, 240),
    directReplyEnabled: false,
  };
}

export function AddGapToKbDialog({
  open,
  draft,
  onClose,
  onSaved,
}: AddGapToKbDialogProps) {
  const [serverError, setServerError] = useState<string | null>(null);
  const [prevOpen, setPrevOpen] = useState(open);
  const [prevDraft, setPrevDraft] = useState(draft);

  if (prevOpen !== open || prevDraft !== draft) {
    setPrevOpen(open);
    setPrevDraft(draft);
    if (open) {
      setServerError(null);
    }
  }

  const form = useForm<AddGapKbFormValues>({
    resolver: zodResolver(addGapKbSchema),
    defaultValues: EMPTY_VALUES,
  });

  useEffect(() => {
    if (open) {
      form.reset(draftToFormValues(draft));
    }
  }, [open, draft, form]);

  const watchedTitle = useWatch({ control: form.control, name: "title" });
  const watchedCategory = useWatch({ control: form.control, name: "category" });
  const watchedContent = useWatch({ control: form.control, name: "content" });
  const watchedDirect = useWatch({
    control: form.control,
    name: "directReplyEnabled",
  });

  const directEval = useMemo(
    () =>
      evaluateDirectReplySuitability({
        title: watchedTitle ?? "",
        category: watchedCategory ?? "Umum",
        content: watchedContent ?? "",
      }),
    [watchedTitle, watchedCategory, watchedContent],
  );

  async function handleSubmit(values: AddGapKbFormValues) {
    setServerError(null);
    try {
      const res = await fetch("/api/bot/knowledge", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: values.title.trim(),
          category: values.category.trim(),
          content: values.content.trim(),
          keywords: values.keywords.trim(),
          directReplyEnabled: values.directReplyEnabled,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
      };
      if (!res.ok || !json.ok) {
        const message = json.error ?? "Gagal menambah entri Knowledge Base.";
        setServerError(message);
        notify.error(message);
        return;
      }

      form.reset(EMPTY_VALUES);
      setServerError(null);
      notify.success("Entri Knowledge Base berhasil ditambahkan.");
      onSaved();
      onClose();
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : "Gagal menyimpan entri Knowledge Base.";
      setServerError(message);
      notify.error(message);
    }
  }

  return (
    <FormDialog
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          setServerError(null);
          onClose();
        }
      }}
      form={form}
      title="Tambahkan ke Knowledge Base"
      description="Tinjau dan sesuaikan draf jawaban AI sebelum menyimpannya sebagai pengetahuan aktif."
      size="lg"
      submitLabel="Simpan ke KB"
      onSubmit={handleSubmit}
    >
      {serverError ? (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700"
        >
          {serverError}
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <FormField
          name="title"
          label="Judul"
          required
          htmlFor="gap-kb-title"
          className="sm:col-span-2"
        >
          <FormInput
            id="gap-kb-title"
            name="title"
            placeholder="Contoh: Kebijakan Refund"
          />
        </FormField>
        <FormField
          name="category"
          label="Kategori"
          required
          htmlFor="gap-kb-category"
        >
          <FormInput id="gap-kb-category" name="category" placeholder="Umum" />
        </FormField>
      </div>

      <FormField
        name="keywords"
        label="Kata Kunci"
        htmlFor="gap-kb-keywords"
        hint="Opsional, pisahkan dengan koma (mis. refund, batal, pengembalian)."
      >
        <FormInput
          id="gap-kb-keywords"
          name="keywords"
          placeholder="refund, batal, pengembalian"
        />
      </FormField>

      <FormField
        name="content"
        label="Isi Pengetahuan"
        required
        htmlFor="gap-kb-content"
      >
        <FormTextarea
          id="gap-kb-content"
          name="content"
          rows={5}
          placeholder="Tulis jawaban yang akurat dan siap dipakai asisten AI..."
        />
      </FormField>

      <div
        className={`space-y-2 rounded-xl border p-3.5 ${
          !directEval.canEnable && watchedDirect
            ? "border-rose-200 bg-rose-50/60"
            : !directEval.canEnable
              ? "border-rose-200/80 bg-rose-50/40"
              : directEval.level === "recommended"
                ? "border-emerald-200 bg-emerald-50/50"
                : "border-amber-200 bg-amber-50/50"
        }`}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-sm font-medium text-fg">
              Jawab Instan (0 Kredit AI)
            </p>
            <p className="mt-0.5 text-xs text-fg-muted">
              Khusus FAQ pasti &amp; statis. Pertanyaan serupa langsung dijawab tanpa memotong kredit AI.
            </p>
          </div>
          <FormSwitch
            name="directReplyEnabled"
            label="Aktifkan Jawab Instan 0 Kredit"
            size="sm"
          />
        </div>
        {watchedContent && watchedContent.trim().length > 0 ? (
          <p
            className={`text-xs leading-relaxed ${
              !directEval.canEnable
                ? "font-medium text-rose-700"
                : directEval.level === "recommended"
                  ? "text-emerald-800"
                  : "text-amber-800"
            }`}
          >
            {!directEval.canEnable
              ? `Tidak direkomendasikan: ${directEval.summary}`
              : directEval.level === "recommended"
                ? `Cocok: ${directEval.reasons[0]}`
                : `Perlu hati-hati: ${directEval.summary}`}
          </p>
        ) : null}
      </div>
    </FormDialog>
  );
}
