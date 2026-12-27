"use client";

import { useCallback, useEffect, useState } from "react";
import { useForm, useWatch, type FieldErrors } from "react-hook-form";
import { z } from "zod";
import {
  Image as ImageIcon,
  PencilSimple,
  Plus,
  Robot,
  SpinnerGap,
  Trash,
  UploadSimple,
  X,
} from "@phosphor-icons/react";
import {
  FormDialog,
  FormField,
  FormInput,
  FormSelect,
  FormSwitch,
  FormTextarea,
  zodResolver,
} from "@/components/form";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { ErrorBanner } from "@/components/ui/ErrorBanner";
import { RefreshButton } from "@/components/ui/RefreshButton";
import { Checkbox } from "@/components/ui/controls";
import type {
  FallbackButtonAction,
  FallbackButtonItem,
  FallbackMediaType,
} from "@/lib/ai/buttonFallback";
import { notify } from "@/lib/notify";

interface PersonaItem {
  id: string;
  name: string;
  systemPrompt: string;
  triggerKeywords: string[];
  kbCategories: string[];
  kbEntryIds: string[];
  isActive: boolean;
  escalationMessage: string;
  escalationKeywords: string[];
  fallbackMenuEnabled: boolean;
  fallbackMenuGreeting: string;
  fallbackMenuMediaUrl: string | null;
  fallbackMenuMediaType: FallbackMediaType | null;
  fallbackButtons: FallbackButtonItem[];
  fallbackWhatsappMode: "poll" | "text_menu";
}

interface KbOption {
  id: string;
  title: string;
  category: string;
  isActive: boolean;
}

interface KbResponse {
  categories: string[];
  entries: KbOption[];
}

const fallbackButtonSchema = z.object({
  id: z.string(),
  label: z.string().trim().min(1, "Label tombol wajib diisi").max(60, "Maksimal 60 karakter"),
  action: z.enum(["reply", "escalate_operator", "open_url"]),
  replyText: z.string().max(1500, "Maksimal 1.500 karakter"),
  url: z.string().max(500, "Maksimal 500 karakter"),
  mediaUrl: z.string().nullable(),
  mediaType: z.enum(["image", "video", "document"]).nullable(),
});

const personaSchema = z.object({
  name: z.string().trim().min(1, "Nama persona wajib diisi").max(80, "Maksimal 80 karakter"),
  systemPrompt: z
    .string()
    .trim()
    .min(1, "System prompt wajib diisi")
    .max(8000, "Maksimal 8.000 karakter"),
  triggerKeywordsText: z.string(),
  kbCategories: z.array(z.string()),
  kbEntryIds: z.array(z.string()),
  escalationMessage: z.string().max(1000, "Maksimal 1.000 karakter"),
  escalationKeywordsText: z.string(),
  fallbackMenuEnabled: z.boolean(),
  fallbackMenuGreeting: z.string().max(500, "Maksimal 500 karakter"),
  fallbackWhatsappMode: z.enum(["text_menu", "poll"]),
  fallbackMenuMediaUrl: z.string().nullable(),
  fallbackMenuMediaType: z.enum(["image", "video", "document"]).nullable(),
  fallbackButtons: z.array(fallbackButtonSchema).max(5, "Maksimal 5 tombol"),
  isActive: z.boolean(),
});

type PersonaFormValues = z.infer<typeof personaSchema>;

const EMPTY_FORM: PersonaFormValues = {
  name: "",
  systemPrompt: "",
  triggerKeywordsText: "",
  kbCategories: [],
  kbEntryIds: [],
  escalationMessage: "",
  escalationKeywordsText: "cs, admin, operator, manusia, komplain",
  fallbackMenuEnabled: false,
  fallbackMenuGreeting: "",
  fallbackWhatsappMode: "text_menu",
  fallbackMenuMediaUrl: null,
  fallbackMenuMediaType: null,
  fallbackButtons: [],
  isActive: true,
};

function splitCsv(s: string): string[] {
  return s
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);
}

function getButtonFieldError(
  errors: FieldErrors<PersonaFormValues>,
  idx: number,
  field: "label" | "url" | "replyText",
): string | undefined {
  const flatKey = `fallbackButtons.${idx}.${field}` as keyof FieldErrors<PersonaFormValues>;
  const flatErr = errors[flatKey] as { message?: string } | undefined;
  if (typeof flatErr?.message === "string" && flatErr.message) return flatErr.message;
  const list = errors.fallbackButtons;
  const nested = Array.isArray(list)
    ? (list[idx]?.[field] as { message?: string } | undefined)
    : undefined;
  return typeof nested?.message === "string" && nested.message ? nested.message : undefined;
}

const compactInputClass =
  "rounded-xl border border-line bg-ink-2 px-3 py-2 text-xs text-fg transition-colors placeholder:text-fg-faint focus:border-accent focus:bg-surface focus:outline-none focus:ring-2 focus:ring-accent/20 disabled:cursor-not-allowed disabled:opacity-60";

export function PersonaPanel({ canManage }: { canManage: boolean }) {
  const [personas, setPersonas] = useState<PersonaItem[]>([]);
  const [kb, setKb] = useState<KbResponse>({ categories: [], entries: [] });
  const [maxPersonas, setMaxPersonas] = useState(20);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [deletingPersona, setDeletingPersona] = useState<PersonaItem | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [uploadingTarget, setUploadingTarget] = useState<string | null>(null);

  const form = useForm<PersonaFormValues>({
    resolver: zodResolver(personaSchema),
    defaultValues: EMPTY_FORM,
  });

  const kbCategories = useWatch({ control: form.control, name: "kbCategories" });
  const kbEntryIds = useWatch({ control: form.control, name: "kbEntryIds" });
  const fallbackMenuEnabled = useWatch({ control: form.control, name: "fallbackMenuEnabled" });
  const fallbackMenuMediaUrl = useWatch({ control: form.control, name: "fallbackMenuMediaUrl" });
  const fallbackMenuMediaType = useWatch({ control: form.control, name: "fallbackMenuMediaType" });
  const fallbackButtons = useWatch({ control: form.control, name: "fallbackButtons" });
  const isActiveValue = useWatch({ control: form.control, name: "isActive" });

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/bot/personas");
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        data?: PersonaItem[];
        maxPersonas?: number;
        kb?: KbResponse;
        error?: string;
      };
      if (!res.ok || !json.ok) {
        throw new Error(json.error ?? "Gagal memuat persona");
      }
      setPersonas(json.data ?? []);
      setKb(json.kb ?? { categories: [], entries: [] });
      setMaxPersonas(json.maxPersonas ?? 20);
      setLastUpdated(new Date());
    } catch (e) {
      const message = e instanceof Error ? e.message : "Gagal memuat persona";
      setError(message);
      notify.error(message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  function startNew() {
    setEditingId(null);
    form.reset(EMPTY_FORM);
    setDialogOpen(true);
  }

  function startEdit(p: PersonaItem) {
    setEditingId(p.id);
    form.reset({
      name: p.name,
      systemPrompt: p.systemPrompt,
      triggerKeywordsText: p.triggerKeywords.join(", "),
      kbCategories: p.kbCategories ?? [],
      kbEntryIds: p.kbEntryIds ?? [],
      escalationMessage: p.escalationMessage ?? "",
      escalationKeywordsText: (p.escalationKeywords ?? []).join(", "),
      fallbackMenuEnabled: Boolean(p.fallbackMenuEnabled),
      fallbackMenuGreeting: p.fallbackMenuGreeting ?? "",
      fallbackWhatsappMode: p.fallbackWhatsappMode === "poll" ? "poll" : "text_menu",
      fallbackMenuMediaUrl: p.fallbackMenuMediaUrl ?? null,
      fallbackMenuMediaType: p.fallbackMenuMediaType ?? null,
      fallbackButtons: (p.fallbackButtons ?? []).map((b) => ({
        id: b.id,
        label: b.label,
        action: b.action,
        replyText: b.replyText ?? "",
        url: b.url ?? "",
        mediaUrl: b.mediaUrl ?? null,
        mediaType: b.mediaType ?? null,
      })),
      isActive: Boolean(p.isActive),
    });
    setDialogOpen(true);
  }

  function toggleCategory(cat: string) {
    const current = form.getValues("kbCategories");
    const next = current.includes(cat) ? current.filter((c) => c !== cat) : [...current, cat];
    form.setValue("kbCategories", next, { shouldDirty: true });
  }

  function toggleEntry(id: string) {
    const current = form.getValues("kbEntryIds");
    const next = current.includes(id) ? current.filter((x) => x !== id) : [...current, id];
    form.setValue("kbEntryIds", next, { shouldDirty: true });
  }

  async function uploadMedia(file: File, target: "greeting" | number) {
    if (!canManage) return;
    setUploadingTarget(String(target));
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch("/api/inbox/attachments", { method: "POST", body: fd });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        data?: { url: string; type: string };
      };
      if (!res.ok || !json.ok || !json.data) {
        throw new Error(json.error ?? "Gagal mengunggah media");
      }
      const mType: FallbackMediaType =
        json.data.type === "video"
          ? "video"
          : json.data.type === "image"
            ? "image"
            : "document";
      if (target === "greeting") {
        form.setValue("fallbackMenuMediaUrl", json.data.url, { shouldDirty: true });
        form.setValue("fallbackMenuMediaType", mType, { shouldDirty: true });
      } else {
        const current = form.getValues("fallbackButtons");
        const next = current.map((btn, i) =>
          i === target ? { ...btn, mediaUrl: json.data!.url, mediaType: mType } : btn,
        );
        form.setValue("fallbackButtons", next, { shouldDirty: true });
      }
      notify.success("Media berhasil diunggah.");
    } catch (e) {
      notify.error(e instanceof Error ? e.message : "Gagal mengunggah media");
    } finally {
      setUploadingTarget(null);
    }
  }

  function updateButtonAt(
    idx: number,
    patch: Partial<PersonaFormValues["fallbackButtons"][number]>,
  ) {
    const current = form.getValues("fallbackButtons");
    const next = current.map((btn, i) => (i === idx ? { ...btn, ...patch } : btn));
    form.setValue("fallbackButtons", next, { shouldDirty: true });
  }

  async function save(values: PersonaFormValues) {
    try {
      const body = {
        name: values.name.trim(),
        systemPrompt: values.systemPrompt.trim(),
        triggerKeywords: splitCsv(values.triggerKeywordsText),
        kbCategories: values.kbCategories,
        kbEntryIds: values.kbEntryIds,
        escalationMessage: values.escalationMessage.trim(),
        escalationKeywords: splitCsv(values.escalationKeywordsText),
        fallbackMenuEnabled: values.fallbackMenuEnabled,
        fallbackMenuGreeting: values.fallbackMenuGreeting.trim(),
        fallbackWhatsappMode: values.fallbackWhatsappMode,
        fallbackMenuMediaUrl: values.fallbackMenuMediaUrl || null,
        fallbackMenuMediaType: values.fallbackMenuMediaUrl ? values.fallbackMenuMediaType : null,
        fallbackButtons: values.fallbackButtons.map((b) => ({
          id: b.id,
          label: b.label.trim(),
          action: b.action,
          ...(b.replyText.trim() ? { replyText: b.replyText.trim() } : {}),
          ...(b.action === "open_url" && b.url.trim() ? { url: b.url.trim() } : {}),
          ...(b.mediaUrl
            ? { mediaUrl: b.mediaUrl, mediaType: b.mediaType ?? "image" }
            : { mediaUrl: null, mediaType: null }),
        })),
        isActive: values.isActive,
      };
      const url = editingId ? `/api/bot/personas/${editingId}` : "/api/bot/personas";
      const method = editingId ? "PATCH" : "POST";
      const res = await fetch(url, {
        method,
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) {
        throw new Error(json.error ?? "Gagal menyimpan persona");
      }
      notify.success(editingId ? "Persona diperbarui." : "Persona berhasil dibuat.");
      setDialogOpen(false);
      setEditingId(null);
      form.reset(EMPTY_FORM);
      await load();
    } catch (e) {
      notify.error(e instanceof Error ? e.message : "Gagal menyimpan persona");
    }
  }

  async function toggleActive(p: PersonaItem) {
    if (!canManage) return;
    setTogglingId(p.id);
    try {
      const res = await fetch(`/api/bot/personas/${p.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ isActive: !p.isActive }),
      });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) throw new Error(json.error ?? "Gagal mengubah status persona");
      notify.success(p.isActive ? "Persona dinonaktifkan." : "Persona diaktifkan.");
      await load();
    } catch (e) {
      notify.error(e instanceof Error ? e.message : "Gagal mengubah status persona");
    } finally {
      setTogglingId(null);
    }
  }

  async function confirmRemove() {
    if (!deletingPersona) return;
    const res = await fetch(`/api/bot/personas/${deletingPersona.id}`, { method: "DELETE" });
    const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
    if (!res.ok || !json.ok) throw new Error(json.error ?? "Gagal menghapus persona");
    setDeletingPersona(null);
    notify.success("Persona berhasil dihapus.");
    await load();
  }

  const buttonErrors = form.formState.errors.fallbackButtons;

  return (
    <section className="space-y-4 rounded-2xl border border-line bg-surface p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-accent/25 bg-accent/10 text-accent-bright">
            <Robot size={18} weight="fill" aria-hidden="true" />
          </span>
          <div>
            <h2 className="font-display text-lg font-semibold text-fg">Persona AI</h2>
            <p className="text-xs text-fg-muted">
              Persona tambahan dengan prompt dan Knowledge Base berbeda. Maksimal {maxPersonas}{" "}
              persona.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <RefreshButton size="sm" loading={loading} lastUpdated={lastUpdated} onRefresh={load} />
          {canManage ? (
            <Button
              variant="primary"
              size="sm"
              onClick={startNew}
              disabled={personas.length >= maxPersonas}
            >
              <Plus size={14} weight="bold" aria-hidden="true" />
              Persona Baru
            </Button>
          ) : null}
        </div>
      </div>

      {error ? <ErrorBanner message={error} onRetry={() => void load()} /> : null}

      {loading ? (
        <div className="flex items-center gap-2 py-4 text-sm text-fg-muted">
          <SpinnerGap size={16} className="animate-spin text-accent-bright" aria-hidden="true" />
          <span>Memuat persona…</span>
        </div>
      ) : personas.length === 0 ? (
        <p className="rounded-xl border border-dashed border-line bg-ink-2/50 px-4 py-6 text-center text-sm text-fg-muted">
          Belum ada persona tambahan. Persona global memakai semua Knowledge Base aktif.
        </p>
      ) : (
        <ul className="space-y-2.5">
          {personas.map((p) => (
            <li
              key={p.id}
              className="flex flex-col gap-3 rounded-xl border border-line bg-ink-2/40 p-3.5 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-fg">{p.name}</span>
                  <Badge tone={p.isActive ? "success" : "neutral"}>
                    {p.isActive ? "Aktif" : "Nonaktif"}
                  </Badge>
                  {p.fallbackMenuEnabled ? (
                    <Badge tone="info">Menu Fallback ({p.fallbackButtons?.length ?? 0})</Badge>
                  ) : null}
                </div>
                <p className="truncate text-xs text-fg-muted">
                  Kata kunci: {p.triggerKeywords.length ? p.triggerKeywords.join(", ") : "—"}
                </p>
              </div>
              {canManage ? (
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={togglingId === p.id}
                    onClick={() => void toggleActive(p)}
                  >
                    {p.isActive ? "Nonaktifkan" : "Aktifkan"}
                  </Button>
                  <Button variant="outline" size="sm" onClick={() => startEdit(p)}>
                    <PencilSimple size={13} aria-hidden="true" />
                    Ubah
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => setDeletingPersona(p)}>
                    <Trash size={13} className="text-rose-600" aria-hidden="true" />
                    <span className="text-rose-600">Hapus</span>
                  </Button>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}

      <FormDialog
        open={dialogOpen}
        onOpenChange={(open) => {
          setDialogOpen(open);
          if (!open) setEditingId(null);
        }}
        form={form}
        title={editingId ? "Ubah Persona AI" : "Persona AI Baru"}
        description="Atur identitas, cakupan Knowledge Base, eskalasi, serta menu fallback tombol & multimedia."
        size="lg"
        submitLabel={editingId ? "Simpan Perubahan" : "Buat Persona"}
        onSubmit={save}
      >
        <FormField name="name" label="Nama persona" required htmlFor="persona-name">
          <FormInput id="persona-name" name="name" placeholder="Asisten Klinik" disabled={!canManage} />
        </FormField>

        <FormField name="systemPrompt" label="System prompt" required htmlFor="persona-prompt">
          <FormTextarea
            id="persona-prompt"
            name="systemPrompt"
            rows={4}
            placeholder="Anda adalah asisten klinik yang ramah..."
            disabled={!canManage}
          />
        </FormField>

        <FormField
          name="triggerKeywordsText"
          label="Kata kunci pemicu (pisahkan dengan koma)"
          htmlFor="persona-trigger-keywords"
        >
          <FormInput
            id="persona-trigger-keywords"
            name="triggerKeywordsText"
            placeholder="klinik, promo klinik"
            disabled={!canManage}
          />
        </FormField>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <span className="mb-1.5 block text-xs font-medium text-fg-muted">
              Kategori Knowledge Base
            </span>
            <div className="max-h-32 space-y-1.5 overflow-y-auto rounded-xl border border-line bg-ink-2 p-2.5">
              {kb.categories.length === 0 ? (
                <p className="text-xs text-fg-muted">Belum ada kategori.</p>
              ) : (
                kb.categories.map((cat) => (
                  <label key={cat} className="flex cursor-pointer items-center gap-2 text-xs text-fg">
                    <Checkbox
                      checked={kbCategories.includes(cat)}
                      onChange={() => toggleCategory(cat)}
                      disabled={!canManage}
                    />
                    <span className="truncate">{cat}</span>
                  </label>
                ))
              )}
            </div>
          </div>

          <div>
            <span className="mb-1.5 block text-xs font-medium text-fg-muted">
              Entri Knowledge Base tertentu
            </span>
            <div className="max-h-32 space-y-1.5 overflow-y-auto rounded-xl border border-line bg-ink-2 p-2.5">
              {kb.entries.length === 0 ? (
                <p className="text-xs text-fg-muted">Belum ada entri.</p>
              ) : (
                kb.entries.map((entry) => (
                  <label
                    key={entry.id}
                    className="flex cursor-pointer items-center gap-2 text-xs text-fg"
                  >
                    <Checkbox
                      checked={kbEntryIds.includes(entry.id)}
                      onChange={() => toggleEntry(entry.id)}
                      disabled={!canManage}
                    />
                    <span className="truncate">
                      {entry.title} ({entry.category})
                    </span>
                  </label>
                ))
              )}
            </div>
          </div>
        </div>
        <p className="text-xs text-fg-faint">
          Jika kategori dan entri kosong, persona memakai semua Knowledge Base aktif.
        </p>

        <div className="grid gap-4 sm:grid-cols-2">
          <FormField name="escalationMessage" label="Pesan eskalasi" htmlFor="persona-escalation-msg">
            <FormTextarea
              id="persona-escalation-msg"
              name="escalationMessage"
              rows={2}
              disabled={!canManage}
            />
          </FormField>

          <FormField
            name="escalationKeywordsText"
            label="Kata kunci eskalasi (pisahkan dengan koma)"
            htmlFor="persona-escalation-keywords"
          >
            <FormInput
              id="persona-escalation-keywords"
              name="escalationKeywordsText"
              disabled={!canManage}
            />
          </FormField>
        </div>

        <div className="space-y-4 rounded-xl border border-line bg-ink-2/50 p-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-sm font-semibold text-fg">Menu Fallback &amp; Multimedia</p>
              <p className="text-xs text-fg-muted">
                Opsional: tombol interaktif &amp; media pembuka khusus persona ini.
              </p>
            </div>
            <FormSwitch
              name="fallbackMenuEnabled"
              label="Aktifkan menu fallback"
              disabled={!canManage}
              size="sm"
            />
          </div>

          {fallbackMenuEnabled ? (
            <div className="space-y-4 border-t border-line-soft pt-4">
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="sm:col-span-2">
                  <FormField
                    name="fallbackMenuGreeting"
                    label="Sapaan menu fallback"
                    htmlFor="persona-fallback-greeting"
                  >
                    <FormInput
                      id="persona-fallback-greeting"
                      name="fallbackMenuGreeting"
                      placeholder="Halo! Silakan pilih layanan:"
                      disabled={!canManage}
                    />
                  </FormField>
                </div>
                <FormField
                  name="fallbackWhatsappMode"
                  label="Mode WhatsApp"
                  htmlFor="persona-fallback-mode"
                >
                  <FormSelect
                    id="persona-fallback-mode"
                    name="fallbackWhatsappMode"
                    disabled={!canManage}
                    options={[
                      { value: "text_menu", label: "Menu Angka Teks" },
                      { value: "poll", label: "WhatsApp Poll" },
                    ]}
                  />
                </FormField>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-surface p-3">
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-surface-2 text-accent-bright">
                    <ImageIcon size={16} aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-fg">Media Pembuka (Opsional)</p>
                    <p className="text-[11px] text-fg-muted">Gambar, video, atau PDF.</p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <label
                    className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-line bg-surface px-3 py-1.5 text-[11px] font-semibold text-fg transition-colors hover:border-accent/50 hover:text-accent-bright ${
                      !canManage || uploadingTarget !== null
                        ? "cursor-not-allowed opacity-60"
                        : ""
                    }`}
                  >
                    {uploadingTarget === "greeting" ? (
                      <SpinnerGap size={12} className="animate-spin" aria-hidden="true" />
                    ) : (
                      <UploadSimple size={12} aria-hidden="true" />
                    )}
                    Upload Media
                    <input
                      type="file"
                      className="hidden"
                      disabled={!canManage || uploadingTarget !== null}
                      accept="image/*,video/*,application/pdf"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) void uploadMedia(file, "greeting");
                        e.target.value = "";
                      }}
                    />
                  </label>
                  {fallbackMenuMediaUrl ? (
                    <button
                      type="button"
                      onClick={() => {
                        form.setValue("fallbackMenuMediaUrl", null, { shouldDirty: true });
                        form.setValue("fallbackMenuMediaType", null, { shouldDirty: true });
                      }}
                      className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-rose-700 transition-colors hover:border-rose-300"
                    >
                      <X size={11} aria-hidden="true" /> Hapus
                    </button>
                  ) : null}
                </div>
              </div>
              {fallbackMenuMediaUrl ? (
                <p className="-mt-2 truncate font-mono text-[11px] text-fg-muted">
                  [{fallbackMenuMediaType ?? "image"}] {fallbackMenuMediaUrl}
                </p>
              ) : null}

              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold text-fg">Daftar Tombol Fallback</p>
                    <p className="text-[11px] text-fg-muted">
                      {fallbackButtons.length} dari 5 tombol
                    </p>
                  </div>
                  {fallbackButtons.length < 5 && canManage ? (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        const current = form.getValues("fallbackButtons");
                        form.setValue(
                          "fallbackButtons",
                          [
                            ...current,
                            {
                              id: `btn_${Date.now().toString(36)}`,
                              label: `Pilihan ${current.length + 1}`,
                              action: "reply",
                              replyText: "",
                              url: "",
                              mediaUrl: null,
                              mediaType: null,
                            },
                          ],
                          { shouldDirty: true },
                        );
                      }}
                    >
                      <Plus size={12} weight="bold" aria-hidden="true" />
                      Tambah Tombol
                    </Button>
                  ) : null}
                </div>

                {fallbackButtons.map((btn, idx) => {
                  const labelError = getButtonFieldError(form.formState.errors, idx, "label");
                  const urlError = getButtonFieldError(form.formState.errors, idx, "url");
                  const replyTextError = getButtonFieldError(
                    form.formState.errors,
                    idx,
                    "replyText",
                  );
                  return (
                  <div
                    key={btn.id}
                    className="space-y-2 rounded-xl border border-line bg-surface p-3"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-surface-2 font-mono text-[10px] font-semibold text-fg-faint">
                        {idx + 1}
                      </span>
                      <input
                        type="text"
                        aria-label={`Label tombol persona ${idx + 1}`}
                        aria-invalid={Boolean(labelError)}
                        disabled={!canManage}
                        value={btn.label}
                        onChange={(e) => {
                          updateButtonAt(idx, { label: e.target.value });
                          if (labelError) {
                            form.clearErrors([
                              `fallbackButtons.${idx}.label`,
                              "fallbackButtons",
                            ]);
                          }
                        }}
                        placeholder="Label tombol"
                        className={`${compactInputClass} min-w-[140px] flex-1 ${
                          labelError ? "border-rose-400 focus:border-rose-500" : ""
                        }`}
                      />
                      <select
                        aria-label={`Aksi tombol persona ${idx + 1}`}
                        disabled={!canManage}
                        value={btn.action}
                        onChange={(e) =>
                          updateButtonAt(idx, {
                            action: e.target.value as FallbackButtonAction,
                          })
                        }
                        className={compactInputClass}
                      >
                        <option value="reply">Balas Teks / Media</option>
                        <option value="escalate_operator">Hubungkan Operator</option>
                        <option value="open_url">Kirim Tautan URL</option>
                      </select>
                      <button
                        type="button"
                        onClick={() => {
                          const current = form.getValues("fallbackButtons");
                          form.setValue(
                            "fallbackButtons",
                            current.filter((_, i) => i !== idx),
                            { shouldDirty: true },
                          );
                        }}
                        aria-label={`Hapus tombol ${idx + 1}`}
                        className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-rose-600 transition-colors hover:bg-rose-50"
                      >
                        <Trash size={14} aria-hidden="true" />
                      </button>
                    </div>
                    {labelError ? (
                      <p role="alert" className="text-xs font-medium text-rose-600">
                        {labelError}
                      </p>
                    ) : null}
                    {btn.action === "open_url" ? (
                      <>
                        <input
                          type="url"
                          aria-label={`URL tombol persona ${idx + 1}`}
                          aria-invalid={Boolean(urlError)}
                          disabled={!canManage}
                          value={btn.url}
                          onChange={(e) => {
                            updateButtonAt(idx, { url: e.target.value });
                            if (urlError) {
                              form.clearErrors(`fallbackButtons.${idx}.url`);
                            }
                          }}
                          placeholder="https://..."
                          className={`${compactInputClass} w-full ${
                            urlError ? "border-rose-400 focus:border-rose-500" : ""
                          }`}
                        />
                        {urlError ? (
                          <p role="alert" className="text-xs font-medium text-rose-600">
                            {urlError}
                          </p>
                        ) : null}
                      </>
                    ) : null}
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        aria-label={`Isi balasan tombol persona ${idx + 1}`}
                        aria-invalid={Boolean(replyTextError)}
                        disabled={!canManage}
                        value={btn.replyText}
                        onChange={(e) => {
                          updateButtonAt(idx, { replyText: e.target.value });
                          if (replyTextError) {
                            form.clearErrors(`fallbackButtons.${idx}.replyText`);
                          }
                        }}
                        placeholder={
                          btn.action === "escalate_operator"
                            ? "Pesan konfirmasi antrean (opsional)"
                            : "Isi balasan saat tombol dipilih..."
                        }
                        className={`${compactInputClass} min-w-[180px] flex-1 ${
                          replyTextError ? "border-rose-400 focus:border-rose-500" : ""
                        }`}
                      />
                      {btn.action !== "escalate_operator" ? (
                        <label
                          className={`inline-flex cursor-pointer items-center gap-1 rounded-full border border-line bg-surface px-3 py-1.5 text-[11px] font-semibold text-fg transition-colors hover:border-accent/50 hover:text-accent-bright ${
                            !canManage || uploadingTarget !== null
                              ? "cursor-not-allowed opacity-60"
                              : ""
                          }`}
                        >
                          {uploadingTarget === String(idx) ? (
                            <SpinnerGap size={12} className="animate-spin" aria-hidden="true" />
                          ) : (
                            <UploadSimple size={12} aria-hidden="true" />
                          )}
                          {btn.mediaUrl ? "Ganti Media" : "+ Media"}
                          <input
                            type="file"
                            className="hidden"
                            disabled={!canManage || uploadingTarget !== null}
                            accept="image/*,video/*,application/pdf"
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              if (file) void uploadMedia(file, idx);
                              e.target.value = "";
                            }}
                          />
                        </label>
                      ) : null}
                    </div>
                    {replyTextError ? (
                      <p role="alert" className="text-xs font-medium text-rose-600">
                        {replyTextError}
                      </p>
                    ) : null}
                    {btn.mediaUrl ? (
                      <div className="flex items-center justify-between gap-2 rounded-lg bg-surface-2 px-2.5 py-1 font-mono text-[10px] text-fg-muted">
                        <span className="truncate">
                          [{btn.mediaType ?? "image"}] {btn.mediaUrl}
                        </span>
                        <button
                          type="button"
                          onClick={() => updateButtonAt(idx, { mediaUrl: null, mediaType: null })}
                          className="shrink-0 font-sans text-[11px] font-semibold text-rose-600 hover:underline"
                        >
                          Hapus
                        </button>
                      </div>
                    ) : null}
                  </div>
                  );
                })}

                {buttonErrors?.root?.message || buttonErrors?.message ? (
                  <p role="alert" className="text-xs font-medium text-rose-600">
                    {buttonErrors?.root?.message ?? buttonErrors?.message}
                  </p>
                ) : null}
              </div>
            </div>
          ) : null}
        </div>

        <div className="flex items-center gap-3 pt-1">
          <FormSwitch name="isActive" label="Persona aktif" disabled={!canManage} size="sm" />
          <span className="text-sm font-medium text-fg">
            {isActiveValue ? "Persona aktif" : "Persona nonaktif"}
          </span>
        </div>
      </FormDialog>

      <ConfirmDialog
        open={Boolean(deletingPersona)}
        onOpenChange={(open) => {
          if (!open) setDeletingPersona(null);
        }}
        title="Hapus persona AI?"
        description={
          deletingPersona
            ? `Hapus persona "${deletingPersona.name}"? Percakapan lama akan kembali ke persona global.`
            : ""
        }
        confirmLabel="Hapus Persona"
        tone="danger"
        onConfirm={confirmRemove}
      />
    </section>
  );
}
