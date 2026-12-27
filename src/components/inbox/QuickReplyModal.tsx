"use client";

import { useMemo, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { z } from "zod";
import {
  Check,
  Lightning,
  PaperPlaneTilt,
  PencilSimple,
  Plus,
  Sparkle,
  Trash,
} from "@phosphor-icons/react";
import {
  FormDialog,
  FormField,
  FormInput,
  FormTextarea,
  zodResolver,
} from "@/components/form";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Dialog } from "@/components/ui/Dialog";
import { ErrorBanner } from "@/components/ui/ErrorBanner";
import { Checkbox } from "@/components/ui/controls";
import { notify } from "@/lib/notify";
import {
  extractTemplateVariables,
  renderTemplatePreview,
} from "./inboxHelpers";
import type { CannedResponseItem, CannedResponsePermissions } from "./types";

interface QuickReplyModalProps {
  open: boolean;
  onClose: () => void;
  templates: CannedResponseItem[];
  initialTemplate?: CannedResponseItem | null;
  currentUserId: string;
  permissions: CannedResponsePermissions;
  contextDefaults: {
    nama: string;
    agen: string;
    kanal: string;
    tanggal: string;
  };
  senderFootnote?: string | null;
  onInsertToComposer: (renderedText: string) => void;
  onSendNow: (renderedText: string) => Promise<void>;
  onTemplatesChanged: (next: CannedResponseItem[]) => void;
}

const VARIABLE_SUGGESTIONS = ["nama", "agen", "kanal", "tanggal", "no_order", "nominal"];

const CHANNEL_OPTIONS = [
  { value: "whatsapp_baileys", label: "WhatsApp" },
  { value: "livechat", label: "Livechat" },
] as const;

const editTemplateSchema = z.object({
  shortcut: z
    .string()
    .transform((v) => v.trim().replace(/^\/+/, ""))
    .pipe(z.string().min(1, "Shortcut wajib diisi").max(60, "Shortcut maksimal 60 karakter")),
  title: z
    .string()
    .trim()
    .min(1, "Judul wajib diisi")
    .max(120, "Judul maksimal 120 karakter"),
  body: z
    .string()
    .trim()
    .min(1, "Isi template wajib diisi")
    .max(4000, "Isi template maksimal 4.000 karakter"),
  channelTypes: z.array(z.string().trim().min(1)).max(20),
});

type EditTemplateValues = z.infer<typeof editTemplateSchema>;

async function readJson<T>(res: Response): Promise<T> {
  const text = await res.text();
  if (!text) return {} as T;
  try {
    return JSON.parse(text) as T;
  } catch {
    return {} as T;
  }
}

function parseChannelTypesJson(raw?: string): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is string => typeof item === "string" && item.trim().length > 0);
  } catch {
    return [];
  }
}

export function QuickReplyModal({
  open,
  onClose,
  templates,
  initialTemplate = null,
  currentUserId,
  permissions,
  contextDefaults,
  senderFootnote,
  onInsertToComposer,
  onSendNow,
  onTemplatesChanged,
}: QuickReplyModalProps) {
  const [selected, setSelected] = useState<CannedResponseItem | null>(
    initialTemplate ?? templates[0] ?? null,
  );
  const [search, setSearch] = useState("");
  const [creating, setCreating] = useState(templates.length === 0 && !initialTemplate);
  const [varValues, setVarValues] = useState<Record<string, string>>(() => ({
    nama: contextDefaults.nama,
    agen: contextDefaults.agen,
    kanal: contextDefaults.kanal,
    tanggal: contextDefaults.tanggal,
  }));
  const [customPreviewText, setCustomPreviewText] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  // New template form state
  const [newShortcut, setNewShortcut] = useState("");
  const [newTitle, setNewTitle] = useState("");
  const [newScope, setNewScope] = useState<"personal" | "shared">(
    permissions.canPublishShared ? "shared" : "personal",
  );
  const [newBody, setNewBody] = useState(
    "Halo {{nama}},\n\nTerima kasih sudah menghubungi kami melalui {{kanal}}. Pesanan Anda sedang kami proses.\n\nSalam,\n{{agen}}",
  );
  const [savingTemplate, setSavingTemplate] = useState(false);
  const [aiPrompt, setAiPrompt] = useState("");
  const [aiTone, setAiTone] = useState<"ramah" | "profesional" | "singkat">("ramah");
  const [generatingAi, setGeneratingAi] = useState(false);
  const [formError, setFormError] = useState("");

  // Edit & Delete dialog states
  const [editingTemplate, setEditingTemplate] = useState<CannedResponseItem | null>(null);
  const [editError, setEditError] = useState<string | null>(null);
  const [deletingTemplate, setDeletingTemplate] = useState<CannedResponseItem | null>(null);

  const editForm = useForm<EditTemplateValues>({
    resolver: zodResolver(editTemplateSchema),
    defaultValues: {
      shortcut: "",
      title: "",
      body: "",
      channelTypes: [],
    },
  });

  const watchedEditChannels = useWatch({
    control: editForm.control,
    name: "channelTypes",
  });

  const filteredTemplates = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return templates;
    return templates.filter(
      (t) =>
        t.shortcut.toLowerCase().includes(q) ||
        t.title.toLowerCase().includes(q) ||
        t.body.toLowerCase().includes(q),
    );
  }, [templates, search]);

  const activeVariables = useMemo(
    () => (selected ? extractTemplateVariables(selected.body) : []),
    [selected],
  );

  const computedPreview = useMemo(() => {
    if (!selected) return "";
    return renderTemplatePreview(selected.body, varValues);
  }, [selected, varValues]);

  const finalText = customPreviewText ?? computedPreview;

  function canManageTemplate(item: CannedResponseItem): boolean {
    return (
      permissions.canManageAny ||
      (item.scope === "personal" && item.createdBy === currentUserId)
    );
  }

  function selectTemplate(item: CannedResponseItem) {
    setSelected(item);
    setCreating(false);
    setCustomPreviewText(null);
    setFormError("");
  }

  function openEditDialog(item: CannedResponseItem) {
    setEditError(null);
    editForm.reset({
      shortcut: item.shortcut,
      title: item.title,
      body: item.body,
      channelTypes: parseChannelTypesJson(item.channelTypesJson),
    });
    setEditingTemplate(item);
  }

  function toggleEditChannel(channelValue: string, checked: boolean) {
    const current = editForm.getValues("channelTypes");
    const next = checked
      ? Array.from(new Set([...current, channelValue]))
      : current.filter((v) => v !== channelValue);
    editForm.setValue("channelTypes", next, { shouldDirty: true, shouldValidate: true });
  }

  async function handleEditSubmit(values: EditTemplateValues) {
    if (!editingTemplate) return;
    setEditError(null);
    try {
      const res = await fetch(
        `/api/inbox/canned-responses/${encodeURIComponent(editingTemplate.id)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            shortcut: values.shortcut,
            title: values.title,
            body: values.body,
            channelTypes: values.channelTypes,
          }),
        },
      );
      const json = await readJson<{
        ok?: boolean;
        error?: string;
        data?: CannedResponseItem;
      }>(res);
      if (!res.ok || !json.ok || !json.data) {
        const message = json.error ?? "Gagal memperbarui template";
        setEditError(message);
        if (res.status === 409) {
          editForm.setError("shortcut", { message });
        }
        notify.error(message);
        return;
      }

      // Preserve authorName because PATCH response does not join the User table.
      const updated: CannedResponseItem = {
        ...editingTemplate,
        ...json.data,
        authorName: editingTemplate.authorName,
      };
      const nextList = templates.map((t) => (t.id === updated.id ? updated : t));
      onTemplatesChanged(nextList);
      if (selected?.id === updated.id) {
        setSelected(updated);
        setCustomPreviewText(null);
      }
      editForm.reset({
        shortcut: updated.shortcut,
        title: updated.title,
        body: updated.body,
        channelTypes: parseChannelTypesJson(updated.channelTypesJson),
      });
      setEditingTemplate(null);
      notify.success("Template berhasil diperbarui");
    } catch (err) {
      const message = err instanceof Error ? err.message : "Gagal memperbarui template";
      setEditError(message);
      notify.error(message);
    }
  }

  async function handleSaveTemplate(e: React.FormEvent) {
    e.preventDefault();
    if (savingTemplate) return;
    setFormError("");
    setSavingTemplate(true);
    try {
      const res = await fetch("/api/inbox/canned-responses", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          shortcut: newShortcut,
          title: newTitle,
          body: newBody,
          scope: permissions.canPublishShared ? newScope : "personal",
        }),
      });
      const json = await readJson<{
        ok?: boolean;
        error?: string;
        data?: CannedResponseItem;
      }>(res);
      if (!res.ok || !json.ok || !json.data) {
        throw new Error(json.error ?? "Gagal menyimpan template");
      }
      const saved = json.data;
      const nextList = [
        saved,
        ...templates.filter((t) => t.id !== saved.id && t.shortcut !== saved.shortcut),
      ];
      onTemplatesChanged(nextList);
      setSelected(saved);
      setCreating(false);
      setCustomPreviewText(null);
      setNewShortcut("");
      setNewTitle("");
      notify.success("Template berhasil disimpan");
    } catch (err) {
      const message = err instanceof Error ? err.message : "Gagal menyimpan template";
      setFormError(message);
      notify.error(message);
    } finally {
      setSavingTemplate(false);
    }
  }

  async function handleGenerateAi() {
    const p = aiPrompt.trim();
    if (!p || generatingAi) return;
    setFormError("");
    setGeneratingAi(true);
    try {
      const res = await fetch("/api/inbox/canned-responses/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: p,
          tone: aiTone,
          channel: contextDefaults.kanal,
        }),
      });
      const json = await readJson<{
        ok?: boolean;
        error?: string;
        data?: { shortcut: string; title: string; body: string };
      }>(res);
      if (!res.ok || !json.ok || !json.data) {
        throw new Error(json.error ?? "Gagal generate template AI");
      }
      setNewShortcut(json.data.shortcut);
      setNewTitle(json.data.title);
      setNewBody(json.data.body);
      notify.success("Draft template AI siap ditinjau");
    } catch (err) {
      const message = err instanceof Error ? err.message : "Gagal generate template AI";
      setFormError(message);
      notify.error(message);
    } finally {
      setGeneratingAi(false);
    }
  }

  async function handleConfirmDelete() {
    if (!deletingTemplate) return;
    const targetId = deletingTemplate.id;
    const targetTitle = deletingTemplate.title;
    const res = await fetch(`/api/inbox/canned-responses?id=${encodeURIComponent(targetId)}`, {
      method: "DELETE",
    });
    const json = await readJson<{ ok?: boolean; error?: string }>(res);
    if (!res.ok || !json.ok) {
      throw new Error(json.error ?? "Gagal menghapus template");
    }
    const next = templates.filter((t) => t.id !== targetId);
    onTemplatesChanged(next);
    if (selected?.id === targetId) {
      setSelected(next[0] ?? null);
      setCustomPreviewText(null);
    }
    notify.success(`Template "${targetTitle}" berhasil dihapus`);
    setDeletingTemplate(null);
  }

  const extraEditChannels = useMemo(() => {
    const presetSet = new Set<string>(CHANNEL_OPTIONS.map((c) => c.value));
    return (watchedEditChannels ?? []).filter((ch) => !presetSet.has(ch));
  }, [watchedEditChannels]);

  return (
    <>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (!next) onClose();
        }}
        title={
          <span className="flex items-center gap-2">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-accent/10 text-accent-bright">
              <Lightning size={17} weight="fill" aria-hidden="true" />
            </span>
            <span>Pesan Cepat (Template & Preview)</span>
          </span>
        }
        description="Pilih format, isi variabel, lalu tinjau & sesuaikan sebelum dikirim."
        size="xl"
        preventClose={
          sending || savingTemplate || Boolean(editingTemplate) || Boolean(deletingTemplate)
        }
      >
        <div className="grid min-h-[420px] grid-cols-1 overflow-hidden rounded-xl border border-line bg-surface md:max-h-[65dvh] md:grid-cols-[290px_1fr]">
          {/* Left: Template List */}
          <div className="flex min-h-0 flex-col border-b border-line bg-ink-2 md:border-b-0 md:border-r">
            <div className="flex items-center gap-2 border-b border-line p-3">
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari template..."
                className="min-w-0 flex-1 rounded-xl border border-line bg-surface px-3 py-1.5 text-xs text-fg focus:border-accent focus:outline-none"
              />
              <Button
                size="sm"
                onClick={() => {
                  setCreating(true);
                  setFormError("");
                }}
                title="Buat template baru"
                className="shrink-0 rounded-xl px-2.5"
              >
                <Plus size={13} weight="bold" aria-hidden="true" />
                Baru
              </Button>
            </div>

            <div className="min-h-0 flex-1 divide-y divide-line-soft overflow-y-auto">
              {filteredTemplates.length === 0 ? (
                <div className="p-6 text-center text-xs text-fg-muted">
                  Belum ada template pesan cepat. Klik <strong>Baru</strong> untuk membuat.
                </div>
              ) : (
                filteredTemplates.map((item) => {
                  const isSel = !creating && selected?.id === item.id;
                  const isShared = item.scope !== "personal";
                  const canManage = canManageTemplate(item);
                  return (
                    <div
                      key={item.id}
                      className={`group flex items-start justify-between gap-2 px-3 py-2.5 transition-colors ${
                        isSel ? "bg-accent/10" : "hover:bg-surface-2/70"
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => selectTemplate(item)}
                        className="min-w-0 flex-1 text-left"
                      >
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono text-[11px] font-semibold text-accent-bright">
                            /{item.shortcut}
                          </span>
                          <Badge tone={isShared ? "success" : "neutral"} className="px-1.5 py-0 text-[9px] uppercase">
                            {isShared ? "Shared" : "Pribadi"}
                          </Badge>
                        </div>
                        <p className="mt-0.5 truncate text-xs font-semibold text-fg">
                          {item.title}
                        </p>
                        <p className="mt-0.5 truncate text-[11px] text-fg-muted">
                          {item.body}
                        </p>
                        {permissions.canViewAll && item.authorName && (
                          <p className="mt-0.5 truncate font-mono text-[10px] text-fg-faint">
                            Oleh: {item.authorName}
                          </p>
                        )}
                      </button>
                      {canManage && (
                        <div className="flex shrink-0 items-center gap-0.5 opacity-80 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
                          <button
                            type="button"
                            onClick={() => openEditDialog(item)}
                            title="Edit template"
                            aria-label={`Edit ${item.title}`}
                            className="rounded-md p-1 text-fg-faint hover:bg-surface-2 hover:text-fg"
                          >
                            <PencilSimple size={13} aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeletingTemplate(item)}
                            title="Hapus template"
                            aria-label={`Hapus ${item.title}`}
                            className="rounded-md p-1 text-fg-faint hover:bg-rose-50 hover:text-rose-600"
                          >
                            <Trash size={13} aria-hidden="true" />
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Right: Create OR Preview & Customize */}
          <div className="min-h-0 overflow-y-auto p-5">
            {creating ? (
              <form onSubmit={(e) => void handleSaveTemplate(e)} className="space-y-4">
                <div className="flex items-center justify-between">
                  <h4 className="font-display text-sm font-semibold text-fg">
                    Buat Format Pesan Cepat Baru
                  </h4>
                  {selected && (
                    <button
                      type="button"
                      onClick={() => setCreating(false)}
                      className="text-xs font-medium text-fg-muted hover:text-fg"
                    >
                      Batal
                    </button>
                  )}
                </div>

                {formError && <ErrorBanner message={formError} />}

                {/* AI Auto-Generate Bar */}
                <div className="space-y-2 rounded-xl border border-accent/25 bg-accent/5 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-accent-bright">
                      <Sparkle size={14} weight="fill" aria-hidden="true" />
                      Auto-Generate dengan AI
                    </span>
                    <select
                      aria-label="Nada bahasa AI"
                      value={aiTone}
                      onChange={(e) =>
                        setAiTone(e.target.value as "ramah" | "profesional" | "singkat")
                      }
                      className="rounded-lg border border-line bg-surface px-2 py-1 text-[11px] font-medium text-fg focus:border-accent focus:outline-none"
                    >
                      <option value="ramah">Nada: Ramah</option>
                      <option value="profesional">Nada: Profesional</option>
                      <option value="singkat">Nada: Singkat</option>
                    </select>
                  </div>
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <input
                      type="text"
                      value={aiPrompt}
                      onChange={(e) => setAiPrompt(e.target.value)}
                      placeholder="Contoh: konfirmasi pembayaran & minta alamat kirim..."
                      className="min-w-0 flex-1 rounded-lg border border-line bg-surface px-3 py-1.5 text-xs text-fg focus:border-accent focus:outline-none"
                    />
                    <Button
                      size="sm"
                      disabled={!aiPrompt.trim() || generatingAi}
                      loading={generatingAi}
                      onClick={() => void handleGenerateAi()}
                      className="shrink-0 rounded-lg"
                    >
                      {!generatingAi && <Sparkle size={13} weight="fill" aria-hidden="true" />}
                      {generatingAi ? "Membuat..." : "Generate AI"}
                    </Button>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="new-canned-shortcut"
                      className="mb-1 block text-xs font-medium text-fg-muted"
                    >
                      Shortcut (tanpa /)
                    </label>
                    <input
                      id="new-canned-shortcut"
                      type="text"
                      required
                      value={newShortcut}
                      onChange={(e) => setNewShortcut(e.target.value)}
                      placeholder="mis. konfirmasi"
                      className="w-full rounded-xl border border-line bg-ink-2 px-3 py-2 font-mono text-xs text-fg focus:border-accent focus:outline-none"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="new-canned-title"
                      className="mb-1 block text-xs font-medium text-fg-muted"
                    >
                      Judul Template
                    </label>
                    <input
                      id="new-canned-title"
                      type="text"
                      required
                      value={newTitle}
                      onChange={(e) => setNewTitle(e.target.value)}
                      placeholder="mis. Konfirmasi Pembayaran"
                      className="w-full rounded-xl border border-line bg-ink-2 px-3 py-2 text-xs text-fg focus:border-accent focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                    <label
                      htmlFor="new-canned-body"
                      className="text-xs font-medium text-fg-muted"
                    >
                      Isi Format Pesan
                    </label>
                    <div className="flex flex-wrap gap-1">
                      {VARIABLE_SUGGESTIONS.map((v) => (
                        <button
                          key={v}
                          type="button"
                          onClick={() => setNewBody((prev) => `${prev} {{${v}}}`)}
                          className="rounded-md border border-line bg-ink-2 px-1.5 py-0.5 font-mono text-[10px] text-fg-muted hover:border-accent hover:text-accent-bright"
                        >
                          +{`{{${v}}}`}
                        </button>
                      ))}
                    </div>
                  </div>
                  <textarea
                    id="new-canned-body"
                    rows={6}
                    required
                    value={newBody}
                    onChange={(e) => setNewBody(e.target.value)}
                    className="w-full rounded-xl border border-line bg-ink-2 p-3 text-xs leading-relaxed text-fg focus:border-accent focus:outline-none"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-ink-2 px-3 py-2 text-xs">
                  <span className="font-medium text-fg-muted">Visibilitas Template</span>
                  {permissions.canPublishShared ? (
                    <div className="inline-flex rounded-lg bg-surface-2 p-0.5">
                      <button
                        type="button"
                        onClick={() => setNewScope("shared")}
                        className={`rounded-md px-2.5 py-1 text-[11px] font-semibold ${
                          newScope === "shared" ? "bg-surface text-fg shadow-2xs" : "text-fg-muted"
                        }`}
                      >
                        Shared (Semua Tim)
                      </button>
                      <button
                        type="button"
                        onClick={() => setNewScope("personal")}
                        className={`rounded-md px-2.5 py-1 text-[11px] font-semibold ${
                          newScope === "personal" ? "bg-surface text-fg shadow-2xs" : "text-fg-muted"
                        }`}
                      >
                        Pribadi (Saya)
                      </button>
                    </div>
                  ) : (
                    <span className="rounded-md bg-surface-2 px-2 py-0.5 font-mono text-[11px] text-fg-muted">
                      Pribadi (hanya Anda & Supervisor)
                    </span>
                  )}
                </div>

                <div className="flex justify-end">
                  <Button type="submit" size="sm" loading={savingTemplate} className="rounded-xl px-4">
                    {!savingTemplate && <Check size={14} weight="bold" aria-hidden="true" />}
                    Simpan & Preview
                  </Button>
                </div>
              </form>
            ) : selected ? (
              <div className="space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <span className="font-mono text-xs font-semibold text-accent-bright">
                      /{selected.shortcut}
                    </span>
                    <h4 className="font-display text-sm font-semibold text-fg">
                      {selected.title}
                    </h4>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {canManageTemplate(selected) && (
                      <>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => openEditDialog(selected)}
                        >
                          <PencilSimple size={13} weight="bold" aria-hidden="true" />
                          Edit
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setDeletingTemplate(selected)}
                          className="border-rose-200 text-rose-700 hover:border-rose-300 hover:bg-rose-50 hover:text-rose-800"
                        >
                          <Trash size={13} weight="bold" aria-hidden="true" />
                          Hapus
                        </Button>
                      </>
                    )}
                    {customPreviewText !== null && (
                      <button
                        type="button"
                        onClick={() => setCustomPreviewText(null)}
                        className="text-xs font-medium text-accent-bright hover:underline"
                      >
                        Reset ke format asli
                      </button>
                    )}
                  </div>
                </div>

                {/* Dynamic Variable Inputs */}
                {activeVariables.length > 0 && (
                  <div className="rounded-xl border border-line bg-ink-2 p-3.5">
                    <p className="mb-2.5 font-mono text-[10px] uppercase tracking-wider text-fg-faint">
                      Isi Variabel Format ({activeVariables.length})
                    </p>
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      {activeVariables.map((vKey) => (
                        <div key={vKey}>
                          <label
                            htmlFor={`quick-reply-var-${vKey}`}
                            className="mb-1 block font-mono text-[11px] font-medium text-fg-muted"
                          >
                            {`{{${vKey}}}`}
                          </label>
                          <input
                            id={`quick-reply-var-${vKey}`}
                            type="text"
                            value={varValues[vKey] ?? ""}
                            onChange={(e) => {
                              const val = e.target.value;
                              setVarValues((prev) => ({ ...prev, [vKey]: val }));
                              setCustomPreviewText(null);
                            }}
                            placeholder={`Masukkan ${vKey}...`}
                            className="w-full rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs text-fg focus:border-accent focus:outline-none"
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Editable Live Preview */}
                <div>
                  <div className="mb-1.5 flex items-center justify-between gap-2">
                    <label
                      htmlFor="quick-reply-preview"
                      className="text-xs font-semibold text-fg"
                    >
                      Preview & Sesuaikan Pesan
                    </label>
                    <span className="font-mono text-[10px] text-fg-faint">
                      Anda dapat mengedit teks di bawah sebelum mengirim
                    </span>
                  </div>
                  <textarea
                    id="quick-reply-preview"
                    rows={7}
                    value={finalText}
                    onChange={(e) => setCustomPreviewText(e.target.value)}
                    className="w-full rounded-xl border border-line bg-ink-2 p-3.5 text-sm leading-relaxed text-fg focus:border-accent focus:outline-none"
                  />
                  {senderFootnote && (
                    <p className="mt-1.5 font-mono text-[11px] text-fg-faint">
                      Footnote terkirim ke pelanggan:{" "}
                      <span className="italic text-fg-muted">— {senderFootnote}</span>
                    </p>
                  )}
                </div>

                {/* Actions */}
                <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line-soft pt-3">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      onInsertToComposer(finalText);
                      onClose();
                    }}
                    disabled={!finalText.trim()}
                    className="rounded-xl px-4"
                  >
                    Masukkan ke Editor
                  </Button>
                  <Button
                    size="sm"
                    disabled={!finalText.trim() || sending}
                    loading={sending}
                    onClick={async () => {
                      setSending(true);
                      try {
                        await onSendNow(finalText);
                        onClose();
                      } catch (err) {
                        notify.error(
                          err instanceof Error ? err.message : "Gagal mengirim pesan cepat",
                        );
                      } finally {
                        setSending(false);
                      }
                    }}
                    className="rounded-xl px-4"
                  >
                    {!sending && (
                      <PaperPlaneTilt size={14} weight="fill" aria-hidden="true" />
                    )}
                    Kirim Sekarang
                  </Button>
                </div>
              </div>
            ) : (
              <div className="flex h-full items-center justify-center text-xs text-fg-muted">
                Pilih template di sebelah kiri atau buat baru.
              </div>
            )}
          </div>
        </div>
      </Dialog>

      <FormDialog<EditTemplateValues>
        open={Boolean(editingTemplate)}
        onOpenChange={(next) => {
          if (!next) {
            setEditingTemplate(null);
            setEditError(null);
          }
        }}
        form={editForm}
        title="Edit Template Pesan Cepat"
        description={
          editingTemplate
            ? `Perbarui shortcut, judul, isi pesan, dan kanal untuk /${editingTemplate.shortcut}.`
            : undefined
        }
        size="lg"
        submitLabel="Simpan Perubahan"
        onSubmit={handleEditSubmit}
      >
        {editError ? <ErrorBanner message={editError} /> : null}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <FormField name="shortcut" label="Shortcut (tanpa /)" htmlFor="edit-canned-shortcut" required>
            <FormInput
              id="edit-canned-shortcut"
              name="shortcut"
              placeholder="mis. konfirmasi"
              className="font-mono"
            />
          </FormField>
          <FormField name="title" label="Judul Template" htmlFor="edit-canned-title" required>
            <FormInput
              id="edit-canned-title"
              name="title"
              placeholder="mis. Konfirmasi Pembayaran"
            />
          </FormField>
        </div>

        <FormField name="body" label="Isi Format Pesan" htmlFor="edit-canned-body" required>
          <div className="mb-1.5 flex flex-wrap gap-1">
            {VARIABLE_SUGGESTIONS.map((v) => (
              <button
                key={v}
                type="button"
                onClick={() => {
                  const current = editForm.getValues("body");
                  editForm.setValue("body", `${current} {{${v}}}`, {
                    shouldDirty: true,
                    shouldValidate: true,
                  });
                }}
                className="rounded-md border border-line bg-ink-2 px-1.5 py-0.5 font-mono text-[10px] text-fg-muted hover:border-accent hover:text-accent-bright"
              >
                +{`{{${v}}}`}
              </button>
            ))}
          </div>
          <FormTextarea id="edit-canned-body" name="body" rows={6} />
        </FormField>

        <div className="space-y-1.5">
          <p className="text-xs font-medium text-fg-muted">
            Kanal berlaku (kosongkan untuk semua kanal)
          </p>
          <div className="flex flex-wrap gap-2">
            {CHANNEL_OPTIONS.map((opt) => {
              const checked = (watchedEditChannels ?? []).includes(opt.value);
              return (
                <label
                  key={opt.value}
                  className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs transition-colors ${
                    checked
                      ? "border-accent/40 bg-accent/10 text-fg"
                      : "border-line bg-ink-2 text-fg-muted hover:border-fg-faint/40"
                  }`}
                >
                  <Checkbox
                    checked={checked}
                    onChange={(e) => toggleEditChannel(opt.value, e.target.checked)}
                    className="h-3.5 w-3.5"
                  />
                  {opt.label}
                </label>
              );
            })}
            {extraEditChannels.map((ch) => (
              <label
                key={ch}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-accent/40 bg-accent/10 px-3 py-1.5 text-xs text-fg"
              >
                <Checkbox
                  checked
                  onChange={(e) => toggleEditChannel(ch, e.target.checked)}
                  className="h-3.5 w-3.5"
                />
                {ch}
              </label>
            ))}
          </div>
        </div>
      </FormDialog>

      <ConfirmDialog
        open={Boolean(deletingTemplate)}
        onOpenChange={(next) => {
          if (!next) setDeletingTemplate(null);
        }}
        title="Hapus template pesan cepat?"
        description={
          deletingTemplate
            ? `Template "/${deletingTemplate.shortcut} — ${deletingTemplate.title}" akan dihapus permanen.`
            : ""
        }
        confirmLabel="Hapus Template"
        cancelLabel="Batal"
        tone="danger"
        onConfirm={handleConfirmDelete}
      />
    </>
  );
}
