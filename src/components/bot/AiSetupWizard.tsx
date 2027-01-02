"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle,
  Lightning,
  Plus,
  SpinnerGap,
  Sparkle,
  Trash,
  UploadSimple,
  WarningCircle,
} from "@phosphor-icons/react";
import { HoldToDeleteButton } from "@/components/ui/HoldToDeleteButton";
import {
  KnowledgeImportModal,
  type KnowledgeImportQuota,
} from "./KnowledgeImportModal";

export interface WizardConfig {
  isActive: boolean;
  personaName: string;
  systemPrompt: string;
  escalationMessage: string;
  escalationKeywords: string[];
  channels: string[];
}

export interface WizardEntry {
  id: string;
  title: string;
  category: string;
  keywords: string;
  content: string;
  isActive: boolean;
}

export interface WizardProgress {
  currentStep: number;
  completedAt: string | null;
  dismissedAt: string | null;
}

interface AiSetupWizardProps {
  initialConfig: WizardConfig;
  initialEntries: WizardEntry[];
  initialProgress: WizardProgress;
  tenantName: string;
  deviceReady: boolean;
  canManage: boolean;
}

const STEPS = [
  { id: 1, label: "Profil Usaha" },
  { id: 2, label: "Periksa & Aktifkan" },
  { id: 3, label: "Knowledge Base" },
  { id: 4, label: "Uji Simulasi" },
  { id: 5, label: "Selesai" },
] as const;

const CHANNELS = [
  { id: "whatsapp_baileys", label: "WhatsApp" },
  { id: "livechat", label: "Livechat Widget" },
] as const;

const inputClass =
  "w-full rounded-xl border border-line bg-ink-2 px-3.5 py-2.5 text-sm text-fg focus:border-accent focus:outline-none disabled:opacity-50";
const labelClass = "mb-1.5 block text-xs font-medium text-fg-muted";

export function AiSetupWizard({
  initialConfig,
  initialEntries,
  initialProgress,
  tenantName,
  deviceReady,
  canManage,
}: AiSetupWizardProps) {
  const router = useRouter();
  const [step, setStep] = useState<number>(initialProgress.currentStep);
  const [entries, setEntries] = useState<WizardEntry[]>(initialEntries);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");

  // Konfigurasi AI (langkah 2)
  const [personaName, setPersonaName] = useState(initialConfig.personaName || "Asisten AI");
  const [systemPrompt, setSystemPrompt] = useState(initialConfig.systemPrompt || "");
  const [isActive, setIsActive] = useState(
    initialProgress.completedAt ? initialConfig.isActive : true,
  );
  const [channels, setChannels] = useState<string[]>(
    initialConfig.channels?.length ? initialConfig.channels : ["whatsapp_baileys", "livechat"],
  );
  const [keywordsText, setKeywordsText] = useState(
    (initialConfig.escalationKeywords ?? []).join(", "),
  );
  const [escalationMessage, setEscalationMessage] = useState(initialConfig.escalationMessage ?? "");

  // Generator AI (langkah 1)
  const [genBusinessName, setGenBusinessName] = useState(tenantName);
  const [genBusinessType, setGenBusinessType] = useState("");
  const [genTone, setGenTone] = useState<"ramah" | "profesional" | "singkat">("ramah");
  const [genBusinessHours, setGenBusinessHours] = useState("");
  const [generating, setGenerating] = useState(false);
  const [genError, setGenError] = useState("");

  // Knowledge Base (langkah 3)
  const [kbTitle, setKbTitle] = useState("");
  const [kbCategory, setKbCategory] = useState("Umum");
  const [kbKeywords, setKbKeywords] = useState("");
  const [kbContent, setKbContent] = useState("");
  const [addingKb, setAddingKb] = useState(false);
  const [kbError, setKbError] = useState("");
  const [kbQuota, setKbQuota] = useState<KnowledgeImportQuota | null>(null);
  const [showImportModal, setShowImportModal] = useState(false);

  // Simulasi (langkah 4)
  const [testQuestion, setTestQuestion] = useState("");
  const [testing, setTesting] = useState(false);
  const [testError, setTestError] = useState("");
  const [testResult, setTestResult] = useState<{
    reply: string;
    shouldEscalate: boolean;
    usedEntries: Array<{ id: string; title: string }>;
  } | null>(null);
  const [simulated, setSimulated] = useState(false);

  if (!canManage) {
    return (
      <div className="rounded-2xl border border-amber-200 bg-amber-50 p-6 text-sm text-amber-800">
        Anda tidak punya izin untuk menyiapkan AI Bot. Hanya Supervisor, Admin Tenant, atau Owner
        yang dapat membuka Setup Wizard ini.
      </div>
    );
  }

  async function persistProgress(payload: {
    currentStep?: number;
    completed?: boolean;
    dismissed?: boolean;
  }): Promise<boolean> {
    const res = await fetch("/api/bot/ai-setup", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json.ok) {
      throw new Error(json.error ?? "Gagal menyimpan progres wizard");
    }
    return true;
  }

  async function goToStep(next: number) {
    if (saving || next < 1 || next > STEPS.length) return;
    setSaving(true);
    setErr("");
    setMsg("");
    try {
      await persistProgress({ currentStep: next });
      setStep(next);
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : "Gagal menyimpan progres wizard");
    } finally {
      setSaving(false);
    }
  }

  async function skipWizard() {
    if (saving) return;
    setSaving(true);
    setErr("");
    try {
      await persistProgress({ dismissed: true });
      router.push("/bot");
      router.refresh();
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : "Gagal melewati wizard");
      setSaving(false);
    }
  }

  async function generatePrompt(e: React.FormEvent) {
    e.preventDefault();
    if (generating || saving) return;
    setGenError("");
    setErr("");
    if (!genBusinessType.trim()) {
      setGenError("Isi jenis usaha / layanan / produk dulu.");
      return;
    }
    setGenerating(true);
    try {
      const res = await fetch("/api/bot/ai-config/generate-prompt", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          businessName: genBusinessName.trim(),
          businessType: genBusinessType.trim(),
          tone: genTone,
          businessHours: genBusinessHours.trim(),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.ok) {
        throw new Error(json.error ?? "Gagal membuat System Prompt dengan AI");
      }
      if (typeof json.data?.personaName === "string" && json.data.personaName.trim()) {
        setPersonaName(json.data.personaName.trim());
      }
      if (typeof json.data?.systemPrompt === "string" && json.data.systemPrompt.trim()) {
        setSystemPrompt(json.data.systemPrompt.trim());
      }
      setGenerating(false);
      await goToStep(2);
    } catch (e: unknown) {
      setGenError(e instanceof Error ? e.message : "Gagal membuat System Prompt dengan AI");
      setGenerating(false);
    }
  }

  async function saveConfigAndNext(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    setErr("");
    setMsg("");
    if (!systemPrompt.trim()) {
      setErr("System Prompt wajib diisi. Buat dengan AI di langkah sebelumnya atau tulis manual.");
      return;
    }
    setSaving(true);
    try {
      const keywords = keywordsText
        .split(",")
        .map((k) => k.trim())
        .filter(Boolean);
      const res = await fetch("/api/bot/ai-config", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          isActive,
          personaName: personaName.trim() || "Asisten AI",
          systemPrompt: systemPrompt.trim(),
          channels,
          escalationKeywords: keywords,
          escalationMessage: escalationMessage.trim(),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.ok) {
        throw new Error(json.error ?? "Gagal menyimpan konfigurasi AI");
      }
      await persistProgress({ currentStep: 3 });
      setStep(3);
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : "Gagal menyimpan konfigurasi AI");
    } finally {
      setSaving(false);
    }
  }

  async function addKnowledge(e: React.FormEvent) {
    e.preventDefault();
    if (addingKb) return;
    setKbError("");
    if (!kbTitle.trim() || !kbContent.trim()) {
      setKbError("Judul dan konten wajib diisi.");
      return;
    }
    setAddingKb(true);
    try {
      const res = await fetch("/api/bot/knowledge", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: kbTitle.trim(),
          category: kbCategory.trim() || "Umum",
          keywords: kbKeywords.trim(),
          content: kbContent.trim(),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.ok) {
        throw new Error(json.error ?? "Gagal menambah Knowledge Base");
      }
      setEntries((prev) => [json.data as WizardEntry, ...prev]);
      setKbTitle("");
      setKbCategory("Umum");
      setKbKeywords("");
      setKbContent("");
      setMsg("Pengetahuan berhasil ditambahkan ke Knowledge Base.");
    } catch (e: unknown) {
      setKbError(e instanceof Error ? e.message : "Gagal menambah Knowledge Base");
    } finally {
      setAddingKb(false);
    }
  }

  async function removeKnowledge(id: string) {
    const res = await fetch(`/api/bot/knowledge?id=${encodeURIComponent(id)}`, { method: "DELETE" });
    if (!res.ok) {
      throw new Error("Gagal menghapus entri Knowledge Base");
    }
    setEntries((prev) => prev.filter((item) => item.id !== id));
  }

  async function runTest(e: React.FormEvent) {
    e.preventDefault();
    if (testing || !testQuestion.trim()) return;
    setTestError("");
    setTesting(true);
    setTestResult(null);
    try {
      const res = await fetch("/api/bot/ai-test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: testQuestion.trim() }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.ok) {
        throw new Error(json.error ?? "Gagal menjalankan simulasi AI");
      }
      setTestResult(json.data);
      setSimulated(true);
    } catch (e: unknown) {
      setTestError(e instanceof Error ? e.message : "Gagal menjalankan simulasi AI");
    } finally {
      setTesting(false);
    }
  }

  async function finishWizard() {
    if (saving) return;
    setSaving(true);
    setErr("");
    try {
      await persistProgress({ currentStep: 5, completed: true });
      router.push("/bot");
      router.refresh();
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : "Gagal menyelesaikan wizard");
      setSaving(false);
    }
  }

  function toggleChannel(id: string) {
    setChannels((prev) => (prev.includes(id) ? prev.filter((c) => c !== id) : [...prev, id]));
  }

  const activeKbCount = entries.filter((e) => e.isActive).length;

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border border-line bg-surface p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-accent-bright">
              Setup Wizard AI Bot
            </p>
            <h2 className="mt-1 font-display text-xl font-semibold text-fg">
              Langkah {step} dari {STEPS.length}: {STEPS[step - 1]?.label}
            </h2>
          </div>
          <div className="flex items-center gap-2">
            <Link
              href="/bot"
              className="rounded-xl border border-line bg-ink-2 px-3.5 py-2 text-xs font-medium text-fg-muted hover:text-fg"
            >
              Buka Pengaturan Manual
            </Link>
            {!initialProgress.completedAt && (
              <button
                type="button"
                disabled={saving}
                onClick={() => void skipWizard()}
                className="rounded-xl border border-line bg-ink-2 px-3.5 py-2 text-xs font-medium text-fg-muted hover:text-fg disabled:opacity-50"
              >
                Lewati dulu
              </button>
            )}
          </div>
        </div>

        {/* Stepper */}
        <ol className="mt-5 grid grid-cols-1 gap-2 sm:grid-cols-5">
          {STEPS.map((s) => {
            const isDone = s.id < step;
            const isCurrent = s.id === step;
            const clickable = s.id < step && !saving;
            return (
              <li key={s.id}>
                <button
                  type="button"
                  disabled={!clickable}
                  onClick={() => void goToStep(s.id)}
                  className={`flex w-full items-center gap-2 rounded-xl border px-3 py-2 text-left text-xs font-semibold transition ${
                    isCurrent
                      ? "border-accent bg-accent/10 text-fg"
                      : isDone
                        ? "border-emerald-200 bg-emerald-50 text-emerald-700 hover:border-emerald-400"
                        : "border-line bg-ink-2 text-fg-faint"
                  } ${clickable ? "cursor-pointer" : "cursor-default"}`}
                >
                  <span
                    className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full font-mono text-[11px] ${
                      isCurrent
                        ? "bg-accent text-accent-ink"
                        : isDone
                          ? "bg-emerald-500 text-white"
                          : "bg-surface-2 text-fg-faint"
                    }`}
                  >
                    {isDone ? <Check size={12} weight="bold" /> : s.id}
                  </span>
                  <span className="truncate">{s.label}</span>
                </button>
              </li>
            );
          })}
        </ol>
      </div>

      {err && (
        <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          <WarningCircle size={18} className="mt-0.5 shrink-0" />
          <span>{err}</span>
        </div>
      )}
      {msg && (
        <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">
          <CheckCircle size={18} className="mt-0.5 shrink-0" />
          <span>{msg}</span>
        </div>
      )}

      {/* Langkah 1 — Profil Usaha */}
      {step === 1 && (
        <form onSubmit={(e) => void generatePrompt(e)} className="space-y-4 rounded-2xl border border-line bg-surface p-6">
          <div>
            <h3 className="font-display text-lg font-semibold text-fg">Ceritakan usaha Anda</h3>
            <p className="mt-1 text-xs text-fg-muted">
              Isi profil singkat. AI akan membaca Knowledge Base yang aktif dan menyusun Nama Persona
              + System Prompt. Hasilnya bisa Anda periksa di langkah berikutnya.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div>
              <label className={labelClass} htmlFor="wizard-business-name">
                Nama Usaha
              </label>
              <input
                id="wizard-business-name"
                type="text"
                disabled={generating}
                value={genBusinessName}
                onChange={(e) => setGenBusinessName(e.target.value)}
                placeholder="Contoh: Toko Kopi Nusantara"
                className={inputClass}
              />
            </div>
            <div>
              <label className={labelClass} htmlFor="wizard-tone">
                Gaya Bahasa
              </label>
              <select
                id="wizard-tone"
                disabled={generating}
                value={genTone}
                onChange={(e) =>
                  setGenTone(e.target.value as "ramah" | "profesional" | "singkat")
                }
                className={inputClass}
              >
                <option value="ramah">Ramah &amp; hangat</option>
                <option value="profesional">Profesional &amp; formal</option>
                <option value="singkat">Singkat &amp; langsung</option>
              </select>
            </div>
          </div>

          <div>
            <label className={labelClass} htmlFor="wizard-business-type">
              Jenis Usaha / Layanan / Produk <span className="text-rose-500">*</span>
            </label>
            <textarea
              id="wizard-business-type"
              rows={3}
              disabled={generating}
              value={genBusinessType}
              onChange={(e) => setGenBusinessType(e.target.value)}
              placeholder="Contoh: Kedai kopi & pastry, melayani dine-in, take away, dan pesanan katering kantor."
              className={inputClass}
            />
          </div>

          <div>
            <label className={labelClass} htmlFor="wizard-hours">
              Jam Operasional (opsional)
            </label>
            <input
              id="wizard-hours"
              type="text"
              disabled={generating}
              value={genBusinessHours}
              onChange={(e) => setGenBusinessHours(e.target.value)}
              placeholder="Contoh: Senin–Sabtu 08.00–20.00 WIB"
              className={inputClass}
            />
          </div>

          {genError && (
            <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {genError}
            </p>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <button
              type="button"
              disabled={generating || saving}
              onClick={() => void goToStep(2)}
              className="rounded-xl border border-line bg-ink-2 px-4 py-2.5 text-xs font-medium text-fg-muted hover:text-fg disabled:opacity-50"
            >
              Isi manual saja
            </button>
            <button
              type="submit"
              disabled={generating || saving}
              className="inline-flex items-center gap-2 rounded-xl bg-accent px-5 py-2.5 text-sm font-semibold text-accent-ink transition hover:bg-accent-bright disabled:opacity-50"
            >
              {generating ? (
                <SpinnerGap size={15} className="animate-spin" />
              ) : (
                <Sparkle size={15} weight="fill" />
              )}
              {generating ? "Menyusun System Prompt..." : "Buat System Prompt dengan AI"}
            </button>
          </div>
        </form>
      )}

      {/* Langkah 2 — Periksa & Aktifkan AI */}
      {step === 2 && (
        <form onSubmit={(e) => void saveConfigAndNext(e)} className="space-y-4 rounded-2xl border border-line bg-surface p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="font-display text-lg font-semibold text-fg">
                Periksa System Prompt &amp; Aktifkan AI
              </h3>
              <p className="mt-1 text-xs text-fg-muted">
                Hasil dari AI sudah terisi di bawah. Edit bila perlu, lalu simpan dan aktifkan.
              </p>
            </div>
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-line bg-ink-2 px-3.5 py-2 text-xs font-semibold text-fg">
              <input
                type="checkbox"
                checked={isActive}
                onChange={(e) => setIsActive(e.target.checked)}
                className="h-4 w-4 accent-emerald-500"
              />
              {isActive ? "AI Aktif" : "AI Nonaktif"}
            </label>
          </div>

          <div>
            <label className={labelClass} htmlFor="wizard-persona">
              Nama Persona AI
            </label>
            <input
              id="wizard-persona"
              type="text"
              disabled={saving}
              value={personaName}
              onChange={(e) => setPersonaName(e.target.value)}
              className={inputClass}
            />
          </div>

          <div>
            <label className={labelClass} htmlFor="wizard-system-prompt">
              System Prompt / SOP Gaya Bahasa <span className="text-rose-500">*</span>
            </label>
            <textarea
              id="wizard-system-prompt"
              rows={9}
              disabled={saving}
              value={systemPrompt}
              onChange={(e) => setSystemPrompt(e.target.value)}
              placeholder="Belum ada System Prompt. Kembali ke langkah 1 untuk membuat dengan AI, atau tulis manual di sini."
              className={inputClass}
            />
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div>
              <span className={labelClass}>Channel yang Ditangani AI</span>
              <div className="flex flex-wrap gap-2 pt-1">
                {CHANNELS.map((ch) => (
                  <label
                    key={ch.id}
                    className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-line bg-ink-2 px-3 py-2 text-xs font-medium text-fg"
                  >
                    <input
                      type="checkbox"
                      disabled={saving}
                      checked={channels.includes(ch.id)}
                      onChange={() => toggleChannel(ch.id)}
                      className="accent-emerald-500"
                    />
                    {ch.label}
                  </label>
                ))}
              </div>
            </div>
            <div>
              <label className={labelClass} htmlFor="wizard-keywords">
                Kata Kunci Eskalasi ke Operator (pisahkan koma)
              </label>
              <input
                id="wizard-keywords"
                type="text"
                disabled={saving}
                value={keywordsText}
                onChange={(e) => setKeywordsText(e.target.value)}
                className={inputClass}
              />
            </div>
          </div>

          <div>
            <label className={labelClass} htmlFor="wizard-escalation">
              Pesan Saat Diteruskan ke Operator
            </label>
            <input
              id="wizard-escalation"
              type="text"
              disabled={saving}
              value={escalationMessage}
              onChange={(e) => setEscalationMessage(e.target.value)}
              className={inputClass}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <button
              type="button"
              disabled={saving}
              onClick={() => void goToStep(1)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-ink-2 px-4 py-2.5 text-xs font-medium text-fg-muted hover:text-fg disabled:opacity-50"
            >
              <ArrowLeft size={14} /> Kembali
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 rounded-xl bg-accent px-5 py-2.5 text-sm font-semibold text-accent-ink transition hover:bg-accent-bright disabled:opacity-50"
            >
              {saving ? <SpinnerGap size={15} className="animate-spin" /> : <Check size={15} weight="bold" />}
              Simpan &amp; Lanjut
            </button>
          </div>
        </form>
      )}

      {/* Langkah 3 — Knowledge Base */}
      {step === 3 && (
        <div className="space-y-4 rounded-2xl border border-line bg-surface p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-2">
              <BookOpen size={18} weight="fill" className="mt-0.5 text-accent-bright" />
              <div>
                <h3 className="font-display text-lg font-semibold text-fg">
                  Tambah Pengetahuan Singkat
                </h3>
                <p className="mt-1 text-xs text-fg-muted">
                  AI menjawab berdasarkan Knowledge Base. Tambahkan info penting seperti harga, paket,
                  jam buka, atau SOP. Anda bisa menambah lagi nanti.
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={addingKb || saving}
              onClick={() => setShowImportModal(true)}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-line bg-ink-2 px-3.5 py-2 text-xs font-semibold text-fg transition hover:border-accent/50 hover:text-accent-bright disabled:opacity-50"
            >
              <UploadSimple size={14} weight="bold" />
              Import Excel / CSV
            </button>
          </div>

          <form onSubmit={(e) => void addKnowledge(e)} className="space-y-3 rounded-xl border border-line bg-ink-2 p-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <input
                type="text"
                required
                disabled={addingKb}
                value={kbTitle}
                onChange={(e) => setKbTitle(e.target.value)}
                placeholder="Judul (mis. Harga Paket)"
                className="rounded-xl border border-line bg-surface px-3 py-2 text-xs text-fg focus:border-accent focus:outline-none sm:col-span-2"
              />
              <input
                type="text"
                disabled={addingKb}
                value={kbCategory}
                onChange={(e) => setKbCategory(e.target.value)}
                placeholder="Kategori"
                className="rounded-xl border border-line bg-surface px-3 py-2 text-xs text-fg focus:border-accent focus:outline-none"
              />
            </div>
            <input
              type="text"
              disabled={addingKb}
              value={kbKeywords}
              onChange={(e) => setKbKeywords(e.target.value)}
              placeholder="Kata kunci opsional (mis. harga, biaya, langganan)"
              className="w-full rounded-xl border border-line bg-surface px-3 py-2 text-xs text-fg focus:border-accent focus:outline-none"
            />
            <textarea
              rows={4}
              required
              disabled={addingKb}
              value={kbContent}
              onChange={(e) => setKbContent(e.target.value)}
              placeholder="Tulis informasi FAQ, SOP, atau detail produk..."
              className="w-full rounded-xl border border-line bg-surface p-3 text-xs leading-relaxed text-fg focus:border-accent focus:outline-none"
            />
            {kbError && <p className="text-xs text-rose-600">{kbError}</p>}
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={addingKb}
                className="inline-flex items-center gap-1.5 rounded-xl bg-accent px-4 py-2 text-xs font-semibold text-accent-ink hover:opacity-90 disabled:opacity-50"
              >
                {addingKb ? (
                  <SpinnerGap size={14} className="animate-spin" />
                ) : (
                  <Plus size={14} weight="bold" />
                )}
                Tambah ke Knowledge Base
              </button>
            </div>
          </form>

          <div className="rounded-xl border border-line">
            <div className="border-b border-line bg-ink-2 px-4 py-2.5 text-xs font-semibold text-fg">
              Knowledge Base Aktif ({activeKbCount})
            </div>
            {entries.length === 0 ? (
              <p className="p-4 text-xs text-fg-muted">
                Belum ada entri. Anda bisa lanjut sekarang dan menambahkannya nanti.
              </p>
            ) : (
              <ul className="divide-y divide-line-soft">
                {entries.map((item) => (
                  <li key={item.id} className="flex items-start justify-between gap-3 px-4 py-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="rounded-full bg-surface-2 px-2 py-0.5 font-mono text-[10px] font-medium text-fg-muted">
                          {item.category}
                        </span>
                        <span className="truncate text-xs font-semibold text-fg">{item.title}</span>
                      </div>
                      <p className="mt-1 line-clamp-2 whitespace-pre-wrap text-[11px] text-fg-muted">
                        {item.content}
                      </p>
                    </div>
                    <HoldToDeleteButton
                      label={`Hapus ${item.title}`}
                      onDelete={() => removeKnowledge(item.id)}
                      className="shrink-0 rounded-lg p-1.5 text-fg-faint hover:bg-rose-50 hover:text-rose-600"
                    >
                      <Trash size={14} />
                    </HoldToDeleteButton>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <button
              type="button"
              disabled={saving}
              onClick={() => void goToStep(2)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-ink-2 px-4 py-2.5 text-xs font-medium text-fg-muted hover:text-fg disabled:opacity-50"
            >
              <ArrowLeft size={14} /> Kembali
            </button>
            <button
              type="button"
              disabled={saving || addingKb}
              onClick={() => void goToStep(4)}
              className="inline-flex items-center gap-2 rounded-xl bg-accent px-5 py-2.5 text-sm font-semibold text-accent-ink transition hover:bg-accent-bright disabled:opacity-50"
            >
              {saving ? <SpinnerGap size={15} className="animate-spin" /> : <ArrowRight size={15} weight="bold" />}
              Lanjut ke Uji Simulasi
            </button>
          </div>
        </div>
      )}

      {/* Langkah 4 — Uji Simulasi */}
      {step === 4 && (
        <div className="space-y-4 rounded-2xl border border-line bg-surface p-6">
          <div className="flex items-start gap-2">
            <Lightning size={18} weight="fill" className="mt-0.5 text-accent-bright" />
            <div>
              <h3 className="font-display text-lg font-semibold text-fg">Uji Simulasi AI</h3>
              <p className="mt-1 text-xs text-fg-muted">
                Coba tanyakan sesuatu seperti pelanggan. Lihat apakah jawaban AI sudah sesuai sebelum
                wizard selesai. Langkah ini opsional.
              </p>
            </div>
          </div>

          <form onSubmit={(e) => void runTest(e)} className="flex flex-wrap gap-2">
            <input
              type="text"
              value={testQuestion}
              onChange={(e) => setTestQuestion(e.target.value)}
              placeholder="Contoh: Berapa harga paket langganan?"
              className="min-w-[200px] flex-1 rounded-xl border border-line bg-ink-2 px-3.5 py-2.5 text-sm text-fg focus:border-accent focus:outline-none"
            />
            <button
              type="submit"
              disabled={!testQuestion.trim() || testing}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-accent px-4 py-2.5 text-sm font-semibold text-accent-ink hover:opacity-90 disabled:opacity-50"
            >
              {testing ? <SpinnerGap size={15} className="animate-spin" /> : <Sparkle size={15} weight="fill" />}
              Uji
            </button>
          </form>

          {testError && (
            <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {testError}
            </p>
          )}

          {testResult && (
            <div className="space-y-2 rounded-xl border border-line bg-ink-2 p-4 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-mono text-[10px] uppercase tracking-wider text-fg-faint">
                  Hasil Jawaban AI
                </span>
                {testResult.shouldEscalate && (
                  <span className="rounded-full bg-amber-500/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-amber-800">
                    Eskalasi ke Operator
                  </span>
                )}
              </div>
              <p className="whitespace-pre-wrap leading-relaxed text-fg">{testResult.reply}</p>
              {testResult.usedEntries.length > 0 && (
                <p className="font-mono text-[10px] text-fg-faint">
                  Referensi KB: {testResult.usedEntries.map((u) => u.title).join(", ")}
                </p>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <button
              type="button"
              disabled={saving}
              onClick={() => void goToStep(3)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-ink-2 px-4 py-2.5 text-xs font-medium text-fg-muted hover:text-fg disabled:opacity-50"
            >
              <ArrowLeft size={14} /> Kembali
            </button>
            <button
              type="button"
              disabled={saving || testing}
              onClick={() => void goToStep(5)}
              className="inline-flex items-center gap-2 rounded-xl bg-accent px-5 py-2.5 text-sm font-semibold text-accent-ink transition hover:bg-accent-bright disabled:opacity-50"
            >
              {saving ? <SpinnerGap size={15} className="animate-spin" /> : <ArrowRight size={15} weight="bold" />}
              {simulated ? "Lanjut ke Selesai" : "Lewati & Lanjut"}
            </button>
          </div>
        </div>
      )}

      {/* Langkah 5 — Selesai */}
      {step === 5 && (
        <div className="space-y-4 rounded-2xl border border-line bg-surface p-6">
          <div className="flex items-start gap-2">
            <CheckCircle size={20} weight="fill" className="mt-0.5 text-emerald-500" />
            <div>
              <h3 className="font-display text-lg font-semibold text-fg">
                {initialProgress.completedAt ? "Setup AI sudah selesai" : "Terakhir, cek ringkasan"}
              </h3>
              <p className="mt-1 text-xs text-fg-muted">
                Pastikan semua sudah siap. Setelah selesai, Anda bisa mengubah pengaturan kapan saja di
                halaman Auto-Reply Bot.
              </p>
            </div>
          </div>

          <ul className="divide-y divide-line-soft rounded-xl border border-line">
            <SummaryRow ok={isActive} label="AI Auto-Responder aktif" />
            <SummaryRow
              ok={systemPrompt.trim().length > 0}
              label={`System Prompt terisi (${systemPrompt.trim().length} karakter)`}
            />
            <SummaryRow
              ok={activeKbCount > 0}
              label={
                activeKbCount > 0
                  ? `${activeKbCount} Knowledge Base aktif`
                  : "Knowledge Base masih kosong (opsional)"
              }
              optional
            />
            <SummaryRow
              ok={simulated}
              label={simulated ? "Simulasi AI sudah dicoba" : "Simulasi AI belum dicoba (opsional)"}
              optional
            />
            <li className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
              <span className="flex items-center gap-2">
                {deviceReady ? (
                  <CheckCircle size={16} weight="fill" className="text-emerald-500" />
                ) : (
                  <WarningCircle size={16} weight="fill" className="text-amber-500" />
                )}
                <span className="text-fg">
                  {deviceReady
                    ? "Perangkat WhatsApp terhubung"
                    : "Belum ada perangkat WhatsApp terhubung"}
                </span>
              </span>
              {!deviceReady && (
                <Link
                  href="/devices"
                  className="rounded-lg border border-line bg-ink-2 px-3 py-1.5 text-xs font-semibold text-fg hover:border-accent"
                >
                  Hubungkan WhatsApp →
                </Link>
              )}
            </li>
          </ul>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <button
              type="button"
              disabled={saving}
              onClick={() => void goToStep(4)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-ink-2 px-4 py-2.5 text-xs font-medium text-fg-muted hover:text-fg disabled:opacity-50"
            >
              <ArrowLeft size={14} /> Kembali
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void finishWizard()}
              className="inline-flex items-center gap-2 rounded-xl bg-accent px-5 py-2.5 text-sm font-semibold text-accent-ink transition hover:bg-accent-bright disabled:opacity-50"
            >
              {saving ? <SpinnerGap size={15} className="animate-spin" /> : <Check size={15} weight="bold" />}
              Selesai &amp; Buka Auto-Reply Bot
            </button>
          </div>
        </div>
      )}

      <KnowledgeImportModal
        open={showImportModal}
        onClose={() => setShowImportModal(false)}
        existingTitles={entries.map((e) => e.title)}
        quota={kbQuota}
        onImported={(inserted, nextQuota) => {
          if (inserted.length > 0) {
            setEntries((prev) => [
              ...inserted.map((item) => ({
                id: item.id,
                title: item.title,
                category: item.category,
                keywords: item.keywords,
                content: item.content,
                isActive: item.isActive,
              })),
              ...prev,
            ]);
            setMsg(`${inserted.length} entri Knowledge Base berhasil diimpor.`);
          }
          if (nextQuota) setKbQuota(nextQuota);
        }}
      />
    </div>
  );
}

function SummaryRow({
  ok,
  label,
  optional = false,
}: {
  ok: boolean;
  label: string;
  optional?: boolean;
}) {
  const tone = ok ? "text-emerald-500" : optional ? "text-amber-500" : "text-rose-500";
  const Icon = ok ? CheckCircle : WarningCircle;
  return (
    <li className="flex items-center gap-2 px-4 py-3 text-sm text-fg">
      <Icon size={16} weight="fill" className={tone} />
      <span>{label}</span>
    </li>
  );
}
