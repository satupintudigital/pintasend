"use client";

import { useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle,
  FloppyDisk,
  Plus,
  Sparkle,
  SpinnerGap,
  Trash,
  UploadSimple,
  WarningCircle,
} from "@phosphor-icons/react";
import { Badge } from "@/components/ui/Badge";
import type { OcrTier } from "@/lib/addonKeys";
import type {
  OcrBusinessPreset,
  OcrEscalationRules,
  OcrFieldDef,
  OcrFieldType,
  OcrPresetDefinition,
  OcrReplyMode,
  OcrReplyTemplates,
} from "@/lib/ocr/presets";

export interface OcrClientConfig {
  tenantId?: string;
  isActive: boolean;
  businessPreset: OcrBusinessPreset;
  businessName: string;
  purpose: string;
  systemPrompt: string;
  fields: OcrFieldDef[];
  escalationRules: OcrEscalationRules;
  replyTemplates: OcrReplyTemplates;
  replyMode: OcrReplyMode;
  referenceFieldKey: string | null;
  minDocSimilarity: number;
  dupEmbeddingThreshold: number;
  wizardStep: number;
  wizardCompletedAt: string | null;
  wizardDismissedAt: string | null;
  updatedAt: string | null;
}

interface OcrDryRunResponse {
  ok: boolean;
  dryRun: boolean;
  tier?: OcrTier;
  status: "valid" | "needs_review" | "non_document" | "unsupported_media" | "failed";
  modelUsed: string;
  confidence: number | null;
  isTargetDocument: boolean;
  referenceKey: string | null;
  extracted: Record<string, unknown> | null;
  note: string | null;
  anomalies: string[];
  shouldEscalate: boolean;
  latencyMs?: number;
  error?: string;
}

interface OcrSetupWizardProps {
  initialConfig: OcrClientConfig;
  presets: OcrPresetDefinition[];
  tier: OcrTier | null;
  canManage?: boolean;
  onActivated: (updated: OcrClientConfig) => void;
}

const STEPS = [
  { id: 1, label: "Lini Bisnis & Preset" },
  { id: 2, label: "Tujuan & Field" },
  { id: 3, label: "Prompt & Balasan" },
  { id: 4, label: "Uji Sample" },
  { id: 5, label: "Aktivasi" },
] as const;

const FIELD_TYPES: Array<{ value: OcrFieldType; label: string }> = [
  { value: "string", label: "Teks" },
  { value: "number", label: "Angka" },
  { value: "date", label: "Tanggal" },
  { value: "boolean", label: "Ya/Tidak" },
  { value: "enum", label: "Pilihan" },
];

const REPLY_MODE_OPTIONS: Array<{
  value: OcrReplyMode;
  title: string;
  description: string;
}> = [
  {
    value: "hybrid",
    title: "Hybrid (Direkomendasikan)",
    description:
      "Teruskan ringkasan OCR ke AI Chat Assistant bila aktif; fallback ke template balasan bila AI tidak aktif.",
  },
  {
    value: "template",
    title: "Template Deterministik",
    description:
      "Selalu kirim balasan otomatis dari template di bawah sesuai status analisa OCR.",
  },
  {
    value: "silent_internal",
    title: "Silent (Catatan Internal Saja)",
    description:
      "Tidak membalas pelanggan otomatis. Hasil OCR hanya ditulis sebagai catatan internal untuk operator.",
  },
];

const TEMPLATE_META: Array<{
  key: keyof OcrReplyTemplates;
  label: string;
  hint: string;
}> = [
  {
    key: "valid",
    label: "Valid",
    hint: "Gambar terbaca jelas dan lolos semua aturan.",
  },
  {
    key: "needsReview",
    label: "Perlu Ditinjau",
    hint: "Ada field wajib kurang, confidence rendah, atau keyword anomali.",
  },
  {
    key: "duplicate",
    label: "Duplikat",
    hint: "Gambar atau nomor referensi terdeteksi pernah dikirim sebelumnya.",
  },
  {
    key: "nonDocument",
    label: "Bukan Dokumen",
    hint: "Gambar bukan dokumen target sesuai konfigurasi.",
  },
  {
    key: "failed",
    label: "Gagal Analisa",
    hint: "Sistem gagal membaca gambar setelah percobaan ulang.",
  },
];

const inputClass =
  "w-full rounded-xl border border-line bg-ink-2 px-3.5 py-2.5 text-sm text-fg focus:border-accent focus:outline-none disabled:opacity-50";
const labelClass = "mb-1.5 block text-xs font-medium text-fg-muted";

function clampStep(step: number | undefined): number {
  if (!step || !Number.isFinite(step)) return 1;
  return Math.min(5, Math.max(1, Math.trunc(step)));
}

function slugifyKey(raw: string): string {
  const cleaned = raw
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, "_")
    .replace(/^_+/, "")
    .replace(/_+/g, "_");
  if (!cleaned) return "";
  const startsWithLetter = /^[a-z]/.test(cleaned) ? cleaned : `f_${cleaned}`;
  return startsWithLetter.slice(0, 40);
}

function tierLabel(tier: OcrTier | null): string {
  if (tier === "smart") return "OCR Smart";
  if (tier === "standard") return "OCR Standard";
  if (tier === "basic") return "OCR Basic";
  return "Belum Aktif";
}

function dryRunStatusBadge(status: OcrDryRunResponse["status"]): {
  label: string;
  tone: "success" | "warning" | "info" | "danger" | "neutral";
} {
  switch (status) {
    case "valid":
      return { label: "Valid", tone: "success" };
    case "needs_review":
      return { label: "Perlu Ditinjau", tone: "warning" };
    case "non_document":
      return { label: "Bukan Dokumen", tone: "neutral" };
    case "unsupported_media":
      return { label: "Media Tidak Didukung", tone: "danger" };
    default:
      return { label: "Gagal", tone: "danger" };
  }
}

export function OcrSetupWizard({
  initialConfig,
  presets,
  tier,
  canManage = true,
  onActivated,
}: OcrSetupWizardProps) {
  const [step, setStep] = useState<number>(clampStep(initialConfig.wizardStep));
  const [draft, setDraft] = useState<OcrClientConfig>({
    ...initialConfig,
    fields: initialConfig.fields.map((f) => ({ ...f })),
    escalationRules: {
      ...initialConfig.escalationRules,
      escalateOnNoteKeywords: [...(initialConfig.escalationRules.escalateOnNoteKeywords ?? [])],
    },
    replyTemplates: { ...initialConfig.replyTemplates },
  });
  const [keywordsText, setKeywordsText] = useState<string>(
    (initialConfig.escalationRules.escalateOnNoteKeywords ?? []).join(", "),
  );

  const [saving, setSaving] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");

  // Step 4 dry-run state
  const [sampleFile, setSampleFile] = useState<File | null>(null);
  const [sampleCaption, setSampleCaption] = useState("");
  const [testing, setTesting] = useState(false);
  const [testError, setTestError] = useState("");
  const [testResult, setTestResult] = useState<OcrDryRunResponse | null>(null);

  function parseKeywords(raw: string): string[] {
    return raw
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 20);
  }

  function buildPayload(overrides?: Partial<OcrClientConfig> & { wizardCompleted?: boolean }) {
    const escalationKeywords = parseKeywords(keywordsText);
    const cleanedFields = draft.fields
      .map((f) => ({
        key: slugifyKey(f.key || f.label),
        label: f.label.trim(),
        type: f.type,
        required: Boolean(f.required),
        description: f.description.trim(),
        ...(f.type === "enum" && f.options?.length
          ? { options: f.options.map((o) => o.trim()).filter(Boolean).slice(0, 12) }
          : {}),
      }))
      .filter((f) => f.key && f.label);

    const refKey =
      draft.referenceFieldKey && cleanedFields.some((f) => f.key === draft.referenceFieldKey)
        ? draft.referenceFieldKey
        : null;

    return {
      isActive: overrides?.isActive ?? draft.isActive,
      businessPreset: draft.businessPreset,
      businessName: draft.businessName.trim(),
      purpose: draft.purpose.trim(),
      systemPrompt: draft.systemPrompt.trim(),
      fields: cleanedFields,
      escalationRules: {
        escalateOnMissingRequired: draft.escalationRules.escalateOnMissingRequired,
        escalateOnLowConfidence: draft.escalationRules.escalateOnLowConfidence,
        minConfidence: Number(draft.escalationRules.minConfidence) || 0.8,
        escalateOnNoteKeywords: escalationKeywords,
        numericCheck: draft.escalationRules.numericCheck ?? null,
      },
      replyTemplates: {
        valid: draft.replyTemplates.valid.trim(),
        needsReview: draft.replyTemplates.needsReview.trim(),
        duplicate: draft.replyTemplates.duplicate.trim(),
        nonDocument: draft.replyTemplates.nonDocument.trim(),
        failed: draft.replyTemplates.failed.trim(),
      },
      replyMode: draft.replyMode,
      referenceFieldKey: refKey,
      minDocSimilarity: draft.minDocSimilarity,
      dupEmbeddingThreshold: draft.dupEmbeddingThreshold,
      wizardStep: overrides?.wizardStep ?? step,
      ...(overrides?.wizardCompleted ? { wizardCompleted: true } : {}),
    };
  }

  function applyPreset(presetKey: OcrBusinessPreset) {
    setErr("");
    setMsg("");
    if (presetKey === "custom") {
      setDraft((prev) => ({ ...prev, businessPreset: "custom" }));
      return;
    }
    const found = presets.find((p) => p.key === presetKey);
    if (!found) {
      setDraft((prev) => ({ ...prev, businessPreset: presetKey }));
      return;
    }
    setDraft((prev) => ({
      ...prev,
      businessPreset: found.key,
      purpose: found.purpose,
      systemPrompt: found.systemPrompt,
      fields: found.fields.map((f) => ({
        ...f,
        ...(f.options ? { options: [...f.options] } : {}),
      })),
      referenceFieldKey: found.referenceFieldKey,
      escalationRules: {
        ...found.escalationRules,
        escalateOnNoteKeywords: [...found.escalationRules.escalateOnNoteKeywords],
      },
      replyTemplates: { ...found.replyTemplates },
    }));
    setKeywordsText(found.escalationRules.escalateOnNoteKeywords.join(", "));
  }

  function addField() {
    if (draft.fields.length >= 15) return;
    setDraft((prev) => ({
      ...prev,
      fields: [
        ...prev.fields,
        {
          key: `field_${prev.fields.length + 1}`,
          label: "",
          type: "string",
          required: false,
          description: "",
        },
      ],
    }));
  }

  function updateField(index: number, patch: Partial<OcrFieldDef>) {
    setDraft((prev) => {
      const next = prev.fields.map((f, idx) => (idx === index ? { ...f, ...patch } : f));
      return { ...prev, fields: next };
    });
  }

  function removeField(index: number) {
    setDraft((prev) => {
      const removed = prev.fields[index];
      const nextFields = prev.fields.filter((_, idx) => idx !== index);
      const nextRef =
        removed && prev.referenceFieldKey === removed.key ? null : prev.referenceFieldKey;
      return { ...prev, fields: nextFields, referenceFieldKey: nextRef };
    });
  }

  async function saveDraft(targetStep = step) {
    if (!canManage || saving) return;
    setSaving(true);
    setErr("");
    setMsg("");
    try {
      const payload = buildPayload({ wizardStep: targetStep });
      const res = await fetch("/api/ocr/config", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.ok) {
        throw new Error(json.error ?? "Gagal menyimpan konfigurasi OCR.");
      }
      if (json.config) {
        setDraft(json.config as OcrClientConfig);
      }
      setMsg("Draf konfigurasi tersimpan.");
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : "Gagal menyimpan konfigurasi OCR.");
    } finally {
      setSaving(false);
    }
  }

  async function handleGeneratePrompt() {
    if (!canManage || generating) return;
    setErr("");
    setMsg("");
    if (!draft.purpose.trim()) {
      setErr("Isi Tujuan OCR terlebih dahulu pada Langkah 2 sebelum membuat prompt otomatis.");
      return;
    }
    setGenerating(true);
    try {
      const res = await fetch("/api/ocr/config/generate-prompt", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          businessPreset: draft.businessPreset,
          businessName: draft.businessName.trim(),
          purpose: draft.purpose.trim(),
          fields: draft.fields.filter((f) => f.key.trim() && f.label.trim()),
          escalationKeywords: parseKeywords(keywordsText),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.ok) {
        throw new Error(json.error ?? "Gagal membuat prompt otomatis.");
      }
      setDraft((prev) => ({
        ...prev,
        systemPrompt: json.systemPrompt ?? prev.systemPrompt,
        replyTemplates: json.replyTemplates ?? prev.replyTemplates,
      }));
      setMsg("System prompt dan 5 template balasan berhasil dibuat oleh AI.");
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : "Gagal membuat prompt otomatis.");
    } finally {
      setGenerating(false);
    }
  }

  async function handleDryRun() {
    if (!canManage || !sampleFile || testing) return;
    setTestError("");
    setTestResult(null);
    if (sampleFile.size > 5 * 1024 * 1024) {
      setTestError("Ukuran file melebihi batas 5 MB.");
      return;
    }
    setTesting(true);
    try {
      const fd = new FormData();
      fd.append("file", sampleFile);
      fd.append("config", JSON.stringify(buildPayload()));
      if (sampleCaption.trim()) {
        fd.append("caption", sampleCaption.trim());
      }
      const res = await fetch("/api/ocr/config/test", {
        method: "POST",
        body: fd,
      });
      const json = (await res.json().catch(() => ({}))) as Partial<OcrDryRunResponse>;
      if (!res.ok || !json.ok) {
        throw new Error(json.error ?? "Gagal menganalisa gambar sample.");
      }
      setTestResult(json as OcrDryRunResponse);
    } catch (e: unknown) {
      setTestError(e instanceof Error ? e.message : "Gagal menganalisa gambar sample.");
    } finally {
      setTesting(false);
    }
  }

  async function handleActivate() {
    if (!canManage || saving) return;
    setSaving(true);
    setErr("");
    setMsg("");
    try {
      const payload = buildPayload({
        isActive: true,
        wizardCompleted: true,
        wizardStep: 5,
      });
      const res = await fetch("/api/ocr/config", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.ok) {
        throw new Error(json.error ?? "Gagal mengaktifkan OCR.");
      }
      const saved = (json.config ?? {
        ...draft,
        isActive: true,
        wizardStep: 5,
        wizardCompletedAt: new Date().toISOString(),
      }) as OcrClientConfig;
      setDraft(saved);
      setMsg("OCR berhasil diaktifkan dan siap memproses gambar masuk.");
      onActivated(saved);
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : "Gagal mengaktifkan OCR.");
    } finally {
      setSaving(false);
    }
  }

  function goTo(next: number) {
    if (next < 1 || next > STEPS.length) return;
    setErr("");
    setMsg("");
    setStep(next);
  }

  const activePresetLabel =
    draft.businessPreset === "custom"
      ? "Kustom"
      : (presets.find((p) => p.key === draft.businessPreset)?.name ?? draft.businessPreset);

  return (
    <div className="space-y-6">
      {!canManage && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
          Mode baca saja. Hanya Owner, Admin Tenant, atau Admin Platform yang dapat mengubah
          konfigurasi OCR.
        </div>
      )}

      {/* Stepper */}
      <ol className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        {STEPS.map((item) => {
          const isCurrent = item.id === step;
          const isDone = item.id < step || Boolean(draft.wizardCompletedAt && item.id <= 5);
          return (
            <li key={item.id}>
              <button
                type="button"
                onClick={() => goTo(item.id)}
                className={`flex w-full items-center gap-2 rounded-xl border px-3 py-2.5 text-left text-xs font-medium transition-colors ${
                  isCurrent
                    ? "border-accent bg-accent/10 text-fg"
                    : isDone
                      ? "border-emerald-200 bg-emerald-50 text-fg-muted hover:text-fg"
                      : "border-line bg-surface text-fg-faint hover:text-fg-muted"
                }`}
              >
                <span
                  className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold ${
                    isCurrent
                      ? "bg-accent text-white"
                      : isDone
                        ? "bg-emerald-100 text-emerald-700"
                        : "bg-surface-2 text-fg-faint"
                  }`}
                >
                  {isDone && !isCurrent ? <Check size={12} weight="bold" /> : item.id}
                </span>
                <span className="truncate">{item.label}</span>
              </button>
            </li>
          );
        })}
      </ol>

      {err && (
        <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          <WarningCircle size={18} className="mt-0.5 shrink-0" />
          <span>{err}</span>
        </div>
      )}
      {msg && (
        <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          <CheckCircle size={18} className="mt-0.5 shrink-0" />
          <span>{msg}</span>
        </div>
      )}

      {/* Step Content */}
      <div className="rounded-2xl border border-line bg-surface p-5 sm:p-6">
        {step === 1 && (
          <div className="space-y-4">
            <div>
              <h2 className="text-base font-semibold text-fg">1. Pilih Lini Bisnis & Preset</h2>
              <p className="mt-1 text-sm text-fg-muted">
                Pilih template paling sesuai agar daftar field, aturan anomali, dan template
                balasan langsung terisi otomatis.
              </p>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              {presets.map((preset) => {
                const selected = draft.businessPreset === preset.key;
                return (
                  <button
                    key={preset.key}
                    type="button"
                    disabled={!canManage}
                    onClick={() => applyPreset(preset.key)}
                    className={`rounded-xl border p-4 text-left transition-colors ${
                      selected
                        ? "border-accent bg-accent/10"
                        : "border-line bg-ink-2 hover:border-accent/40"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-fg">{preset.name}</span>
                      {selected && <Badge tone="info">Dipilih</Badge>}
                    </div>
                    <p className="mt-1.5 text-xs leading-relaxed text-fg-muted">
                      {preset.description}
                    </p>
                    <p className="mt-2 font-mono text-[11px] text-fg-faint">
                      {preset.fields.length} field default
                      {preset.referenceFieldKey ? ` · Ref: ${preset.referenceFieldKey}` : ""}
                    </p>
                  </button>
                );
              })}

              <button
                type="button"
                disabled={!canManage}
                onClick={() => applyPreset("custom")}
                className={`rounded-xl border p-4 text-left transition-colors ${
                  draft.businessPreset === "custom"
                    ? "border-accent bg-accent/10"
                    : "border-line bg-ink-2 hover:border-accent/40"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-fg">Kustom</span>
                  {draft.businessPreset === "custom" && <Badge tone="info">Dipilih</Badge>}
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-fg-muted">
                  Atur sendiri seluruh field, prompt, dan aturan verifikasi sesuai kebutuhan unik
                  bisnis Anda.
                </p>
              </button>
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="space-y-5">
            <div>
              <h2 className="text-base font-semibold text-fg">2. Tujuan & Daftar Field</h2>
              <p className="mt-1 text-sm text-fg-muted">
                Tentukan field yang harus diekstrak dari gambar (maksimal 15 field) serta aturan
                deteksi duplikat dan anomali.
              </p>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className={labelClass} htmlFor="ocr-business-name">
                  Nama Usaha / Instansi
                </label>
                <input
                  id="ocr-business-name"
                  type="text"
                  disabled={!canManage}
                  value={draft.businessName}
                  onChange={(e) => setDraft((prev) => ({ ...prev, businessName: e.target.value }))}
                  placeholder="Contoh: Universitas Nusantara / Toko Maju"
                  className={inputClass}
                />
              </div>
              <div>
                <label className={labelClass} htmlFor="ocr-ref-field">
                  Field Kunci Anti-Duplikat (opsional)
                </label>
                <select
                  id="ocr-ref-field"
                  disabled={!canManage}
                  value={draft.referenceFieldKey ?? ""}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      referenceFieldKey: e.target.value || null,
                    }))
                  }
                  className={inputClass}
                >
                  <option value="">Tidak ada (hanya SHA-256)</option>
                  {draft.fields.map((f, idx) => (
                    <option key={`${f.key}-${idx}`} value={f.key}>
                      {f.label || f.key} ({f.key})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className={labelClass} htmlFor="ocr-purpose">
                Tujuan Analisa OCR
              </label>
              <textarea
                id="ocr-purpose"
                rows={2}
                disabled={!canManage}
                value={draft.purpose}
                onChange={(e) => setDraft((prev) => ({ ...prev, purpose: e.target.value }))}
                placeholder="Contoh: Memverifikasi bukti transfer pembayaran pesanan (bank, nominal, tanggal, no. referensi)."
                className={inputClass}
              />
            </div>

            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold uppercase tracking-wider text-fg-muted">
                  Daftar Field ({draft.fields.length}/15)
                </p>
                <button
                  type="button"
                  disabled={!canManage || draft.fields.length >= 15}
                  onClick={addField}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface-2 px-3 py-1.5 text-xs font-medium text-fg hover:border-accent disabled:opacity-50"
                >
                  <Plus size={14} /> Tambah Field
                </button>
              </div>

              <div className="space-y-3">
                {draft.fields.map((field, idx) => (
                  <div
                    key={idx}
                    className="rounded-xl border border-line bg-ink-2 p-3.5 space-y-2.5"
                  >
                    <div className="grid gap-2.5 sm:grid-cols-12">
                      <div className="sm:col-span-4">
                        <label className={labelClass}>Label</label>
                        <input
                          type="text"
                          disabled={!canManage}
                          value={field.label}
                          onChange={(e) => {
                            const label = e.target.value;
                            updateField(idx, {
                              label,
                              ...(field.key.startsWith("field_") ? { key: slugifyKey(label) || field.key } : {}),
                            });
                          }}
                          placeholder="Nominal (Rp)"
                          className={inputClass}
                        />
                      </div>
                      <div className="sm:col-span-3">
                        <label className={labelClass}>Key (snake_case)</label>
                        <input
                          type="text"
                          disabled={!canManage}
                          value={field.key}
                          onChange={(e) => updateField(idx, { key: slugifyKey(e.target.value) })}
                          placeholder="nominal"
                          className={`${inputClass} font-mono text-xs`}
                        />
                      </div>
                      <div className="sm:col-span-3">
                        <label className={labelClass}>Tipe</label>
                        <select
                          disabled={!canManage}
                          value={field.type}
                          onChange={(e) =>
                            updateField(idx, { type: e.target.value as OcrFieldType })
                          }
                          className={inputClass}
                        >
                          {FIELD_TYPES.map((t) => (
                            <option key={t.value} value={t.value}>
                              {t.label}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="flex items-end justify-between gap-2 sm:col-span-2">
                        <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-fg-muted">
                          <input
                            type="checkbox"
                            disabled={!canManage}
                            checked={field.required}
                            onChange={(e) => updateField(idx, { required: e.target.checked })}
                            className="h-4 w-4 rounded border-line"
                          />
                          Wajib
                        </label>
                        <button
                          type="button"
                          disabled={!canManage}
                          onClick={() => removeField(idx)}
                          aria-label={`Hapus field ${field.label || field.key}`}
                          className="rounded-lg p-2 text-fg-faint hover:bg-rose-50 hover:text-rose-700 disabled:opacity-40"
                        >
                          <Trash size={15} />
                        </button>
                      </div>
                    </div>

                    <div className="grid gap-2.5 sm:grid-cols-2">
                      <input
                        type="text"
                        disabled={!canManage}
                        value={field.description}
                        onChange={(e) => updateField(idx, { description: e.target.value })}
                        placeholder="Deskripsi singkat field untuk AI"
                        className={inputClass}
                      />
                      {field.type === "enum" && (
                        <input
                          type="text"
                          disabled={!canManage}
                          value={(field.options ?? []).join(", ")}
                          onChange={(e) =>
                            updateField(idx, {
                              options: e.target.value
                                .split(",")
                                .map((s) => s.trim())
                                .filter(Boolean),
                            })
                          }
                          placeholder="Opsi pilihan (pisahkan koma): berhasil, pending, gagal"
                          className={inputClass}
                        />
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="grid gap-4 rounded-xl border border-line bg-ink-2/60 p-4 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label className={labelClass} htmlFor="ocr-keywords">
                  Keyword Anomali (pisahkan koma)
                </label>
                <input
                  id="ocr-keywords"
                  type="text"
                  disabled={!canManage}
                  value={keywordsText}
                  onChange={(e) => setKeywordsText(e.target.value)}
                  placeholder="cicilan, kurang, pending, gagal, batal, edit"
                  className={inputClass}
                />
                <p className="mt-1 text-[11px] text-fg-faint">
                  Jika salah satu kata ini muncul di catatan atau hasil ekstraksi, status otomatis
                  menjadi &ldquo;Perlu Ditinjau&rdquo;.
                </p>
              </div>
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-fg-muted">
                <input
                  type="checkbox"
                  disabled={!canManage}
                  checked={draft.escalationRules.escalateOnMissingRequired}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      escalationRules: {
                        ...prev.escalationRules,
                        escalateOnMissingRequired: e.target.checked,
                      },
                    }))
                  }
                  className="h-4 w-4 rounded border-line"
                />
                Tinjau bila field wajib kosong
              </label>
              <div className="flex items-center gap-3">
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-fg-muted">
                  <input
                    type="checkbox"
                    disabled={!canManage}
                    checked={draft.escalationRules.escalateOnLowConfidence}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        escalationRules: {
                          ...prev.escalationRules,
                          escalateOnLowConfidence: e.target.checked,
                        },
                      }))
                    }
                    className="h-4 w-4 rounded border-line"
                  />
                  Min. Confidence:
                </label>
                <input
                  type="number"
                  min={0.1}
                  max={0.99}
                  step={0.05}
                  disabled={!canManage}
                  value={draft.escalationRules.minConfidence}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      escalationRules: {
                        ...prev.escalationRules,
                        minConfidence: Math.min(0.99, Math.max(0.1, Number(e.target.value) || 0.8)),
                      },
                    }))
                  }
                  className="w-24 rounded-lg border border-line bg-ink-2 px-2.5 py-1.5 text-xs text-fg"
                />
              </div>
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-fg">
                  3. System Prompt & Template Balasan
                </h2>
                <p className="mt-1 text-sm text-fg-muted">
                  Sesuaikan instruksi untuk AI serta pesan balasan otomatis berdasarkan status
                  analisa. Gunakan placeholder <code className="font-mono">{"{{reference}}"}</code>{" "}
                  atau <code className="font-mono">{"{{note}}"}</code>.
                </p>
              </div>
              <button
                type="button"
                disabled={!canManage || generating}
                onClick={handleGeneratePrompt}
                className="inline-flex items-center gap-2 rounded-xl bg-accent px-4 py-2 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-50"
              >
                {generating ? (
                  <SpinnerGap size={15} className="animate-spin" />
                ) : (
                  <Sparkle size={15} weight="fill" />
                )}
                {generating ? "Membuat..." : "Buat Otomatis dengan AI"}
              </button>
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <label className="text-xs font-medium text-fg-muted" htmlFor="ocr-system-prompt">
                  System Prompt
                </label>
                <span className="font-mono text-[11px] text-fg-faint">
                  {draft.systemPrompt.length}/2500
                </span>
              </div>
              <textarea
                id="ocr-system-prompt"
                rows={4}
                maxLength={2500}
                disabled={!canManage}
                value={draft.systemPrompt}
                onChange={(e) => setDraft((prev) => ({ ...prev, systemPrompt: e.target.value }))}
                className={inputClass}
              />
            </div>

            <div>
              <p className={labelClass}>Mode Balasan Pelanggan</p>
              <div className="grid gap-2.5 sm:grid-cols-3">
                {REPLY_MODE_OPTIONS.map((opt) => {
                  const selected = draft.replyMode === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      disabled={!canManage}
                      onClick={() => setDraft((prev) => ({ ...prev, replyMode: opt.value }))}
                      className={`rounded-xl border p-3.5 text-left transition-colors ${
                        selected
                          ? "border-accent bg-accent/10"
                          : "border-line bg-ink-2 hover:border-accent/40"
                      }`}
                    >
                      <p className="text-xs font-semibold text-fg">{opt.title}</p>
                      <p className="mt-1 text-[11px] leading-relaxed text-fg-muted">
                        {opt.description}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              {TEMPLATE_META.map((tpl) => (
                <div key={tpl.key} className={tpl.key === "failed" ? "sm:col-span-2" : undefined}>
                  <label className={labelClass} htmlFor={`ocr-tpl-${tpl.key}`}>
                    {tpl.label} — <span className="font-normal text-fg-faint">{tpl.hint}</span>
                  </label>
                  <textarea
                    id={`ocr-tpl-${tpl.key}`}
                    rows={2}
                    maxLength={1500}
                    disabled={!canManage}
                    value={draft.replyTemplates[tpl.key]}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        replyTemplates: { ...prev.replyTemplates, [tpl.key]: e.target.value },
                      }))
                    }
                    className={inputClass}
                  />
                </div>
              ))}
            </div>
          </div>
        )}

        {step === 4 && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-fg">4. Uji Gambar Sample (Dry-Run)</h2>
                <p className="mt-1 text-sm text-fg-muted">
                  Unggah 1 gambar contoh (JPEG/PNG/WebP/HEIC, maks 5 MB) untuk memastikan hasil
                  ekstraksi sesuai. Uji coba tidak memotong kuota utama dan tidak menyimpan file ke
                  storage permanen.
                </p>
              </div>
              <Badge tone="info">Dry-Run · Kuota tidak dipotong</Badge>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className={labelClass} htmlFor="ocr-sample-file">
                  Pilih Gambar Sample
                </label>
                <label
                  htmlFor="ocr-sample-file"
                  className={`flex items-center justify-center gap-2 rounded-xl border border-dashed border-line bg-ink-2 px-4 py-6 text-sm text-fg-muted ${
                    canManage
                      ? "cursor-pointer hover:border-accent hover:text-fg"
                      : "cursor-not-allowed opacity-50"
                  }`}
                >
                  <UploadSimple size={18} />
                  <span className="truncate">
                    {sampleFile
                      ? `${sampleFile.name} (${(sampleFile.size / 1024).toFixed(0)} KB)`
                      : "Klik untuk unggah gambar (maks 5 MB)"}
                  </span>
                </label>
                <input
                  id="ocr-sample-file"
                  type="file"
                  disabled={!canManage}
                  accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
                  onChange={(e) => {
                    const file = e.target.files?.[0] ?? null;
                    setSampleFile(file);
                    setTestError("");
                    setTestResult(null);
                  }}
                  className="sr-only"
                />
              </div>

              <div className="flex flex-col justify-between gap-3">
                <div>
                  <label className={labelClass} htmlFor="ocr-sample-caption">
                    Caption Pelanggan (opsional)
                  </label>
                  <input
                    id="ocr-sample-caption"
                    type="text"
                    disabled={!canManage}
                    value={sampleCaption}
                    onChange={(e) => setSampleCaption(e.target.value)}
                    placeholder="Contoh: Ini bukti transfer UKT semester genap"
                    className={inputClass}
                  />
                </div>
                <button
                  type="button"
                  disabled={!canManage || !sampleFile || testing}
                  onClick={handleDryRun}
                  className="inline-flex items-center justify-center gap-2 rounded-xl bg-accent px-4 py-2.5 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-50"
                >
                  {testing && <SpinnerGap size={16} className="animate-spin" />}
                  {testing ? "Menganalisa..." : "Jalankan Uji Dry-Run"}
                </button>
              </div>
            </div>

            {testError && (
              <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
                <WarningCircle size={18} className="mt-0.5 shrink-0" />
                <span>{testError}</span>
              </div>
            )}

            {testResult && (
              <div className="space-y-3 rounded-xl border border-line bg-ink-2 p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={dryRunStatusBadge(testResult.status).tone}>
                    {dryRunStatusBadge(testResult.status).label}
                  </Badge>
                  <Badge tone="neutral">Dry-Run</Badge>
                  <span className="font-mono text-xs text-fg-muted">
                    Model: {testResult.modelUsed}
                  </span>
                  <span className="font-mono text-xs text-fg-muted">
                    Confidence:{" "}
                    {testResult.confidence !== null
                      ? `${Math.round(testResult.confidence * 100)}%`
                      : "—"}
                  </span>
                  {testResult.latencyMs !== undefined && (
                    <span className="font-mono text-xs text-fg-faint">
                      {testResult.latencyMs} ms
                    </span>
                  )}
                </div>

                {testResult.referenceKey && (
                  <p className="text-xs text-fg-muted">
                    Kunci Referensi:{" "}
                    <code className="rounded bg-surface-2 px-1.5 py-0.5 font-mono text-fg">
                      {testResult.referenceKey}
                    </code>
                  </p>
                )}

                {testResult.note && (
                  <p className="text-xs text-fg-muted">
                    <span className="font-medium text-fg">Catatan:</span> {testResult.note}
                  </p>
                )}

                {testResult.anomalies.length > 0 && (
                  <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                    Anomali: {testResult.anomalies.join(", ")}
                  </div>
                )}

                <div>
                  <p className="mb-1 text-[11px] font-medium uppercase tracking-wider text-fg-faint">
                    JSON Hasil Ekstraksi
                  </p>
                  <pre className="max-h-72 overflow-auto rounded-lg border border-line bg-surface p-3 font-mono text-xs text-fg">
                    {JSON.stringify(testResult.extracted ?? {}, null, 2)}
                  </pre>
                </div>
              </div>
            )}
          </div>
        )}

        {step === 5 && (
          <div className="space-y-5">
            <div>
              <h2 className="text-base font-semibold text-fg">5. Ringkasan & Aktivasi</h2>
              <p className="mt-1 text-sm text-fg-muted">
                Periksa kembali pengaturan Anda sebelum mengaktifkan analisa gambar otomatis di
                WhatsApp dan Livechat.
              </p>
            </div>

            <dl className="grid gap-3 rounded-xl border border-line bg-ink-2 p-4 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-xs text-fg-faint">Tier Aktif</dt>
                <dd className="mt-0.5 font-medium text-fg">{tierLabel(tier)}</dd>
              </div>
              <div>
                <dt className="text-xs text-fg-faint">Lini Bisnis / Preset</dt>
                <dd className="mt-0.5 font-medium text-fg">{activePresetLabel}</dd>
              </div>
              <div>
                <dt className="text-xs text-fg-faint">Nama Usaha</dt>
                <dd className="mt-0.5 font-medium text-fg">{draft.businessName || "—"}</dd>
              </div>
              <div>
                <dt className="text-xs text-fg-faint">Jumlah Field</dt>
                <dd className="mt-0.5 font-medium text-fg">
                  {draft.fields.length} field
                  {draft.referenceFieldKey ? ` · Ref: ${draft.referenceFieldKey}` : ""}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-fg-faint">Mode Balasan</dt>
                <dd className="mt-0.5 font-medium text-fg">
                  {REPLY_MODE_OPTIONS.find((m) => m.value === draft.replyMode)?.title ??
                    draft.replyMode}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-fg-faint">Keyword Anomali</dt>
                <dd className="mt-0.5 font-medium text-fg">
                  {parseKeywords(keywordsText).join(", ") || "—"}
                </dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="text-xs text-fg-faint">Tujuan OCR</dt>
                <dd className="mt-0.5 text-fg-muted">{draft.purpose || "—"}</dd>
              </div>
            </dl>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                disabled={!canManage || saving}
                onClick={handleActivate}
                className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
              >
                {saving ? (
                  <SpinnerGap size={16} className="animate-spin" />
                ) : (
                  <CheckCircle size={16} weight="fill" />
                )}
                {draft.isActive ? "Simpan & Tetap Aktif" : "Aktifkan OCR"}
              </button>
              <span className="text-xs text-fg-faint">
                Perubahan otomatis memperbarui anchor embedding dan langsung berlaku di kanal masuk.
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Navigation Footer */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => goTo(step - 1)}
          disabled={step === 1 || saving}
          className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-surface px-4 py-2 text-sm font-medium text-fg-muted hover:text-fg disabled:opacity-40"
        >
          <ArrowLeft size={15} /> Kembali
        </button>

        <div className="flex items-center gap-2.5">
          {canManage && (
            <button
              type="button"
              onClick={() => saveDraft(step)}
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-surface px-4 py-2 text-sm font-medium text-fg-muted hover:text-fg disabled:opacity-40"
            >
              <FloppyDisk size={15} /> Simpan Draf
            </button>
          )}
          {step < STEPS.length && (
            <button
              type="button"
              onClick={() => goTo(step + 1)}
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-xl bg-accent px-4 py-2 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-50"
            >
              Lanjut <ArrowRight size={15} />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
