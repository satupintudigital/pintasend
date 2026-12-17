"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Check,
  Lightning,
  PaperPlaneTilt,
  Plus,
  Sparkle,
  SpinnerGap,
  Trash,
  X,
} from "@phosphor-icons/react";
import { motion } from "motion/react";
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

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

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

  if (!open) return null;

  function selectTemplate(item: CannedResponseItem) {
    setSelected(item);
    setCreating(false);
    setCustomPreviewText(null);
    setFormError("");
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
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        data?: CannedResponseItem;
      };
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
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Gagal menyimpan template");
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
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        data?: { shortcut: string; title: string; body: string };
      };
      if (!res.ok || !json.ok || !json.data) {
        throw new Error(json.error ?? "Gagal generate template AI");
      }
      setNewShortcut(json.data.shortcut);
      setNewTitle(json.data.title);
      setNewBody(json.data.body);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Gagal generate template AI");
    } finally {
      setGeneratingAi(false);
    }
  }

  async function handleDeleteTemplate(id: string) {
    try {
      const res = await fetch(`/api/inbox/canned-responses?id=${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      if (!res.ok) return;
      const next = templates.filter((t) => t.id !== id);
      onTemplatesChanged(next);
      if (selected?.id === id) {
        setSelected(next[0] ?? null);
        setCustomPreviewText(null);
      }
    } catch {}
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Pesan Cepat & Preview"
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.97, y: 8 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.97, y: 8 }}
        transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
        className="flex max-h-[88dvh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-line px-5 py-3.5">
          <div className="flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-accent/10 text-accent-bright">
              <Lightning size={17} weight="fill" />
            </span>
            <div>
              <h3 className="font-display text-sm font-semibold text-fg">
                Pesan Cepat (Template & Preview)
              </h3>
              <p className="text-xs text-fg-muted">
                Pilih format, isi variabel, lalu tinjau & sesuaikan sebelum dikirim.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup modal pesan cepat"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-fg-muted transition-colors hover:bg-surface-2 hover:text-fg"
          >
            <X size={18} />
          </button>
        </div>

        {/* Body */}
        <div className="grid min-h-0 flex-1 grid-cols-1 md:grid-cols-[280px_1fr]">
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
              <button
                type="button"
                onClick={() => {
                  setCreating(true);
                  setFormError("");
                }}
                title="Buat template baru"
                className="inline-flex h-8 shrink-0 items-center gap-1 rounded-xl bg-accent px-2.5 text-xs font-semibold text-accent-ink hover:opacity-90"
              >
                <Plus size={13} weight="bold" />
                Baru
              </button>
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
                  const canDelete =
                    permissions.canManageAny ||
                    (item.scope === "personal" && item.createdBy === currentUserId);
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
                          <span
                            className={`rounded px-1.5 py-0.5 font-mono text-[9px] font-semibold uppercase ${
                              isShared
                                ? "bg-emerald-500/15 text-emerald-700"
                                : "bg-surface-2 text-fg-faint"
                            }`}
                          >
                            {isShared ? "Shared" : "Pribadi"}
                          </span>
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
                      {canDelete && (
                        <button
                          type="button"
                          onClick={() => void handleDeleteTemplate(item.id)}
                          title="Hapus template"
                          aria-label={`Hapus ${item.title}`}
                          className="shrink-0 rounded-md p-1 text-fg-faint opacity-0 transition-opacity hover:bg-rose-50 hover:text-rose-600 group-hover:opacity-100"
                        >
                          <Trash size={13} />
                        </button>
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

                {formError && (
                  <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                    {formError}
                  </p>
                )}

                {/* AI Auto-Generate Bar */}
                <div className="space-y-2 rounded-xl border border-accent/25 bg-accent/5 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-accent-bright">
                      <Sparkle size={14} weight="fill" />
                      Auto-Generate dengan Gemini AI
                    </span>
                    <select
                      aria-label="Nada bahasa AI"
                      value={aiTone}
                      onChange={(e) => setAiTone(e.target.value as "ramah" | "profesional" | "singkat")}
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
                    <button
                      type="button"
                      disabled={!aiPrompt.trim() || generatingAi}
                      onClick={() => void handleGenerateAi()}
                      className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-accent-ink hover:opacity-90 disabled:opacity-50"
                    >
                      {generatingAi ? <SpinnerGap size={13} className="animate-spin" /> : <Sparkle size={13} weight="fill" />}
                      {generatingAi ? "Membuat..." : "Generate AI"}
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-fg-muted">
                      Shortcut (tanpa /)
                    </label>
                    <input
                      type="text"
                      required
                      value={newShortcut}
                      onChange={(e) => setNewShortcut(e.target.value)}
                      placeholder="mis. konfirmasi"
                      className="w-full rounded-xl border border-line bg-ink-2 px-3 py-2 font-mono text-xs text-fg focus:border-accent focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-fg-muted">
                      Judul Template
                    </label>
                    <input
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
                    <label className="text-xs font-medium text-fg-muted">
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
                  <button
                    type="submit"
                    disabled={savingTemplate}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-accent px-4 py-2 text-xs font-semibold text-accent-ink hover:opacity-90 disabled:opacity-50"
                  >
                    {savingTemplate ? <SpinnerGap size={14} className="animate-spin" /> : <Check size={14} weight="bold" />}
                    Simpan & Preview
                  </button>
                </div>
              </form>
            ) : selected ? (
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <span className="font-mono text-xs font-semibold text-accent-bright">
                      /{selected.shortcut}
                    </span>
                    <h4 className="font-display text-sm font-semibold text-fg">
                      {selected.title}
                    </h4>
                  </div>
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

                {/* Dynamic Variable Inputs */}
                {activeVariables.length > 0 && (
                  <div className="rounded-xl border border-line bg-ink-2 p-3.5">
                    <p className="mb-2.5 font-mono text-[10px] uppercase tracking-wider text-fg-faint">
                      Isi Variabel Format ({activeVariables.length})
                    </p>
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      {activeVariables.map((vKey) => (
                        <div key={vKey}>
                          <label className="mb-1 block font-mono text-[11px] font-medium text-fg-muted">
                            {`{{${vKey}}}`}
                          </label>
                          <input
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
                  <div className="mb-1.5 flex items-center justify-between">
                    <label className="text-xs font-semibold text-fg">
                      Preview & Sesuaikan Pesan
                    </label>
                    <span className="font-mono text-[10px] text-fg-faint">
                      Anda dapat mengedit teks di bawah sebelum mengirim
                    </span>
                  </div>
                  <textarea
                    rows={7}
                    value={finalText}
                    onChange={(e) => setCustomPreviewText(e.target.value)}
                    className="w-full rounded-xl border border-line bg-ink-2 p-3.5 text-sm leading-relaxed text-fg focus:border-accent focus:outline-none"
                  />
                  {senderFootnote && (
                    <p className="mt-1.5 font-mono text-[11px] text-fg-faint">
                      Footnote terkirim ke pelanggan: <span className="italic text-fg-muted">— {senderFootnote}</span>
                    </p>
                  )}
                </div>

                {/* Actions */}
                <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line-soft pt-3">
                  <button
                    type="button"
                    onClick={() => {
                      onInsertToComposer(finalText);
                      onClose();
                    }}
                    disabled={!finalText.trim()}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-surface px-4 py-2 text-xs font-semibold text-fg transition-colors hover:bg-surface-2 disabled:opacity-50"
                  >
                    Masukkan ke Editor
                  </button>
                  <button
                    type="button"
                    disabled={!finalText.trim() || sending}
                    onClick={async () => {
                      setSending(true);
                      try {
                        await onSendNow(finalText);
                        onClose();
                      } finally {
                        setSending(false);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-accent px-4 py-2 text-xs font-semibold text-accent-ink transition-opacity hover:opacity-90 disabled:opacity-50"
                  >
                    {sending ? <SpinnerGap size={14} className="animate-spin" /> : <PaperPlaneTilt size={14} weight="fill" />}
                    Kirim Sekarang
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex h-full items-center justify-center text-xs text-fg-muted">
                Pilih template di sebelah kiri atau buat baru.
              </div>
            )}
          </div>
        </div>
      </motion.div>
    </div>
  );
}
