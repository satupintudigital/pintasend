"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowUpRight,
  BookOpen,
  ChatCircleDots,
  Check,
  CheckCircle,
  DownloadSimple,
  Image as ImageIcon,
  Lightning,
  PaperPlaneTilt,
  Plus,
  Robot,
  SlidersHorizontal,
  Sparkle,
  SpinnerGap,
  Trash,
  UploadSimple,
  UsersFour,
  WarningCircle,
  X,
} from "@phosphor-icons/react";
import { BotRulePanel } from "@/components/dashboard/BotRulePanel";
import { RefreshButton } from "@/components/ui/RefreshButton";
import {
  KnowledgeImportModal,
  type KnowledgeImportQuota,
} from "./KnowledgeImportModal";
import type {
  FallbackButtonAction,
  FallbackButtonItem,
  FallbackMediaType,
  FallbackWhatsappMode,
} from "@/lib/ai/buttonFallback";
import type { BotRule } from "@/lib/botRules";

interface AiConfigState {
  isActive: boolean;
  personaName: string;
  systemPrompt: string;
  escalationMessage: string;
  escalationKeywords: string[];
  channels: string[];
  fallbackMenuEnabled: boolean;
  fallbackMenuGreeting: string;
  fallbackMenuMediaUrl: string | null;
  fallbackMenuMediaType: FallbackMediaType | null;
  fallbackButtons: FallbackButtonItem[];
  fallbackWhatsappMode: FallbackWhatsappMode;
  primaryModelId: string | null;
  fallbackModelId: string | null;
}

interface KnowledgeEntry {
  id: string;
  title: string;
  category: string;
  content: string;
  keywords: string;
  isActive: boolean;
}

interface MarketingLeadItem {
  id: string;
  channelType: string;
  externalThreadId: string;
  name: string | null;
  phone: string | null;
  email: string | null;
  company: string | null;
  need: string | null;
  status: string;
  updatedAt: string;
}

const inputClass =
  "w-full rounded-xl border border-line bg-ink-2 px-3.5 py-2.5 text-sm text-fg transition-colors placeholder:text-fg-faint focus:border-accent focus:bg-surface focus:outline-none focus:ring-4 focus:ring-accent/10 disabled:cursor-not-allowed disabled:opacity-60";

const compactInputClass =
  "rounded-xl border border-line bg-ink-2 px-3 py-2 text-xs text-fg transition-colors placeholder:text-fg-faint focus:border-accent focus:bg-surface focus:outline-none focus:ring-4 focus:ring-accent/10 disabled:cursor-not-allowed disabled:opacity-60";

const labelClass = "mb-1.5 block text-xs font-semibold text-fg-muted";
const sectionClass = "rounded-2xl border border-line bg-surface p-5 sm:p-6";

const btnPrimary =
  "inline-flex items-center justify-center gap-2 rounded-full bg-accent px-5 py-2.5 text-sm font-semibold text-accent-ink shadow-[0_10px_24px_-14px_rgba(16,185,129,0.9)] transition-all hover:bg-accent-bright active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50";

const btnSecondary =
  "inline-flex items-center justify-center gap-1.5 rounded-full border border-line bg-surface px-4 py-2 text-xs font-semibold text-fg transition-colors hover:border-accent/50 hover:text-accent-bright disabled:cursor-not-allowed disabled:opacity-50";

// Label kanal internal -> nama yang dikenal pelanggan.
function channelLabel(type: string): string {
  if (type === "whatsapp_baileys") return "WhatsApp";
  if (type === "livechat") return "Livechat";
  return type;
}

const LEAD_STATUS_LABEL: Record<string, string> = {
  new: "Baru",
  contacted: "Dihubungi",
  qualified: "Potensial",
  closed: "Selesai",
};

// Jangan tampilkan nama vendor/model AI ke tenant (whitelabel).
const VENDOR_TERM_RE = /\b(gemini|google|openai|chatgpt|gpt|llm|api[_\s-]?key)\b/i;

function friendlyAiError(raw: unknown, fallback: string): string {
  const message = typeof raw === "string" ? raw.trim() : "";
  if (!message) return fallback;
  if (VENDOR_TERM_RE.test(message)) {
    return "Layanan AI belum dapat dihubungi. Coba lagi beberapa saat lagi.";
  }
  return message;
}

function ToggleSwitch({
  checked,
  onChange,
  disabled,
  label,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  label: string;
}) {
  return (
    <label
      className={`inline-flex shrink-0 cursor-pointer items-center gap-2.5 rounded-full border border-line bg-ink-2 py-1.5 pl-3.5 pr-2 text-xs font-semibold text-fg transition-colors hover:border-accent/40 ${
        disabled ? "cursor-not-allowed opacity-60" : ""
      }`}
    >
      <span>{label}</span>
      <input
        type="checkbox"
        disabled={disabled}
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="peer sr-only"
      />
      <span
        aria-hidden
        className={`relative h-5 w-9 rounded-full transition-colors duration-200 ${
          checked ? "bg-accent" : "bg-fg-faint/35"
        } peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent`}
      >
        <span
          className={`absolute left-0.5 top-0.5 h-4 w-4 rounded-full bg-white shadow-sm transition-transform duration-200 ${
            checked ? "translate-x-4" : "translate-x-0"
          }`}
        />
      </span>
    </label>
  );
}

export function AiKnowledgePanel({ initialRules }: { initialRules: BotRule[] }) {
  const [tab, setTab] = useState<"ai" | "kb" | "leads" | "rules">("ai");
  const [leads, setLeads] = useState<MarketingLeadItem[]>([]);
  const [canManage, setCanManage] = useState(true);
  const [loading, setLoading] = useState(true);
  const [savingConfig, setSavingConfig] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [tenantName, setTenantName] = useState("");
  const [showGenerator, setShowGenerator] = useState(false);
  const [genBusinessName, setGenBusinessName] = useState("");
  const [genBusinessType, setGenBusinessType] = useState("");
  const [genTone, setGenTone] = useState<"ramah" | "profesional" | "singkat">("ramah");
  const [genBusinessHours, setGenBusinessHours] = useState("");
  const [generatingPrompt, setGeneratingPrompt] = useState(false);
  const [genError, setGenError] = useState("");

  const [config, setConfig] = useState<AiConfigState>({
    isActive: false,
    personaName: "Asisten AI",
    systemPrompt: "",
    escalationMessage: "",
    escalationKeywords: ["cs", "admin", "operator", "manusia", "komplain"],
    channels: ["whatsapp_baileys", "livechat"],
    fallbackMenuEnabled: false,
    fallbackMenuGreeting: "Halo! Silakan pilih menu layanan di bawah ini:",
    fallbackMenuMediaUrl: null,
    fallbackMenuMediaType: null,
    fallbackButtons: [],
    fallbackWhatsappMode: "text_menu",
    primaryModelId: null,
    fallbackModelId: null,
  });
  const [aiModels, setAiModels] = useState<
    Array<{ id: string; displayName: string; isDefault: boolean }>
  >([]);
  const [uploadingMediaTarget, setUploadingMediaTarget] = useState<string | null>(null);
  const [keywordsText, setKeywordsText] = useState("cs, admin, operator, manusia, komplain");

  const [entries, setEntries] = useState<KnowledgeEntry[]>([]);
  const [newTitle, setNewTitle] = useState("");
  const [newCategory, setNewCategory] = useState("Umum");
  const [newKeywords, setNewKeywords] = useState("");
  const [newContent, setNewContent] = useState("");
  const [addingEntry, setAddingEntry] = useState(false);
  const [kbQuota, setKbQuota] = useState<KnowledgeImportQuota | null>(null);
  const [showImportModal, setShowImportModal] = useState(false);

  // Playground
  const [testQuestion, setTestQuestion] = useState("");
  const [lastTestQuestion, setLastTestQuestion] = useState("");
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{
    reply: string;
    shouldEscalate: boolean;
    usedEntries: Array<{ id: string; title: string }>;
  } | null>(null);

  useEffect(() => {
    Promise.all([
      fetch("/api/bot/ai-config").then((r) => r.json()),
      fetch("/api/bot/knowledge").then((r) => r.json()),
      fetch("/api/inbox/leads").then((r) => r.json()),
      fetch("/api/bot/ai-models")
        .then((r) => r.json())
        .catch(() => null),
    ])
      .then(([cfgRes, kbRes, leadsRes, modelsRes]) => {
        if (cfgRes?.ok && cfgRes.data) {
          setConfig({
            ...cfgRes.data,
            primaryModelId: cfgRes.data.primaryModelId ?? null,
            fallbackModelId: cfgRes.data.fallbackModelId ?? null,
          });
          setKeywordsText((cfgRes.data.escalationKeywords ?? []).join(", "));
          if (typeof cfgRes.canManage === "boolean") setCanManage(cfgRes.canManage);
          if (typeof cfgRes.tenantName === "string" && cfgRes.tenantName) {
            setTenantName(cfgRes.tenantName);
            setGenBusinessName((prev) => prev || cfgRes.tenantName);
          }
        }
        if (modelsRes?.ok && Array.isArray(modelsRes.models)) {
          setAiModels(modelsRes.models);
        }
        if (kbRes?.ok && Array.isArray(kbRes.data)) {
          setEntries(kbRes.data);
          if (
            kbRes.quota &&
            typeof kbRes.quota.used === "number" &&
            (kbRes.quota.max === null || typeof kbRes.quota.max === "number")
          ) {
            setKbQuota({
              used: kbRes.quota.used,
              max: kbRes.quota.max,
            });
          }
        }
        if (leadsRes?.ok && Array.isArray(leadsRes.data)) {
          setLeads(leadsRes.data);
        }
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  async function refreshKb() {
    try {
      const kbRes = await fetch("/api/bot/knowledge").then((r) => r.json());
      if (kbRes?.ok && Array.isArray(kbRes.data)) {
        setEntries(kbRes.data);
        if (
          kbRes.quota &&
          typeof kbRes.quota.used === "number" &&
          (kbRes.quota.max === null || typeof kbRes.quota.max === "number")
        ) {
          setKbQuota({
            used: kbRes.quota.used,
            max: kbRes.quota.max,
          });
        }
      }
    } catch {}
  }

  async function refreshLeads() {
    try {
      const leadsRes = await fetch("/api/inbox/leads").then((r) => r.json());
      if (leadsRes?.ok && Array.isArray(leadsRes.data)) {
        setLeads(leadsRes.data);
      }
    } catch {}
  }

  async function saveConfig(e: React.FormEvent) {
    e.preventDefault();
    if (!canManage || savingConfig) return;
    setSavingConfig(true);
    setMsg("");
    setErr("");
    try {
      const res = await fetch("/api/bot/ai-config", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...config,
          escalationKeywords: keywordsText
            .split(",")
            .map((k) => k.trim())
            .filter(Boolean),
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error(json.error ?? "Gagal menyimpan pengaturan AI");
      setMsg("Pengaturan AI & Auto-Reply Tombol berhasil disimpan.");
    } catch (e: unknown) {
      setErr(friendlyAiError(e instanceof Error ? e.message : "", "Gagal menyimpan pengaturan AI"));
    } finally {
      setSavingConfig(false);
    }
  }

  async function uploadFallbackMedia(file: File, target: "greeting" | number) {
    if (!canManage) return;
    const key = String(target);
    setUploadingMediaTarget(key);
    setErr("");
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
        setConfig((p) => ({
          ...p,
          fallbackMenuMediaUrl: json.data!.url,
          fallbackMenuMediaType: mType,
        }));
      } else {
        setConfig((p) => ({
          ...p,
          fallbackButtons: p.fallbackButtons.map((b, i) =>
            i === target ? { ...b, mediaUrl: json.data!.url, mediaType: mType } : b,
          ),
        }));
      }
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : "Gagal mengunggah media");
    } finally {
      setUploadingMediaTarget(null);
    }
  }

  async function generateSystemPrompt() {
    if (!canManage || generatingPrompt) return;
    if (!genBusinessType.trim()) {
      setGenError("Isi jenis usaha / layanan / produk dulu.");
      return;
    }
    setGeneratingPrompt(true);
    setGenError("");
    setMsg("");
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
      const json = await res.json();
      if (!res.ok || !json.ok) {
        throw new Error(json.error ?? "Gagal membuat System Prompt dengan AI");
      }
      setConfig((p) => ({
        ...p,
        personaName: typeof json.data?.personaName === "string" ? json.data.personaName : p.personaName,
        systemPrompt: typeof json.data?.systemPrompt === "string" ? json.data.systemPrompt : p.systemPrompt,
      }));
      setShowGenerator(false);
      setMsg(
        "System Prompt berhasil dibuat AI. Periksa dan edit dulu bila perlu, lalu klik Simpan Pengaturan.",
      );
    } catch (e: unknown) {
      setGenError(friendlyAiError(e instanceof Error ? e.message : "", "Gagal membuat System Prompt dengan AI"));
    } finally {
      setGeneratingPrompt(false);
    }
  }

  async function addKnowledge(e: React.FormEvent) {
    e.preventDefault();
    if (!canManage || addingEntry) return;
    setAddingEntry(true);
    setErr("");
    try {
      const res = await fetch("/api/bot/knowledge", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: newTitle,
          category: newCategory,
          keywords: newKeywords,
          content: newContent,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error(json.error ?? "Gagal menambah Knowledge Base");
      setEntries((prev) => [json.data, ...prev]);
      setNewTitle("");
      setNewKeywords("");
      setNewContent("");
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : "Gagal menambah Knowledge Base");
    } finally {
      setAddingEntry(false);
    }
  }

  async function removeKnowledge(id: string) {
    if (!canManage) return;
    const res = await fetch(`/api/bot/knowledge?id=${encodeURIComponent(id)}`, { method: "DELETE" });
    if (res.ok) {
      setEntries((prev) => prev.filter((item) => item.id !== id));
    }
  }

  async function runPlayground(e: React.FormEvent) {
    e.preventDefault();
    if (!testQuestion.trim() || testing) return;
    const question = testQuestion.trim();
    setTesting(true);
    setErr("");
    setTestResult(null);
    setLastTestQuestion(question);
    try {
      const res = await fetch("/api/bot/ai-test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error(json.error ?? "Gagal menjalankan simulasi AI");
      setTestResult(json.data);
    } catch (e: unknown) {
      setErr(friendlyAiError(e instanceof Error ? e.message : "", "Gagal menjalankan simulasi AI"));
    } finally {
      setTesting(false);
    }
  }

  function toggleChannel(ch: string) {
    setConfig((prev) => {
      const exists = prev.channels.includes(ch);
      return {
        ...prev,
        channels: exists ? prev.channels.filter((c) => c !== ch) : [...prev.channels, ch],
      };
    });
  }

  const activeKbCount = entries.filter((e) => e.isActive).length;
  const tabs: Array<{
    id: "ai" | "kb" | "leads" | "rules";
    label: string;
    icon: typeof Sparkle;
    count: number | null;
  }> = [
    { id: "ai", label: "Pengaturan AI", icon: Sparkle, count: null },
    { id: "kb", label: "Knowledge Base", icon: BookOpen, count: entries.length },
    { id: "leads", label: "Leads Marketing", icon: UsersFour, count: leads.length },
    { id: "rules", label: "Rule Keyword", icon: Robot, count: initialRules.length },
  ];

  return (
    <div className="space-y-5" aria-busy={loading}>
      {/* Ringkasan metrik */}
      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-line bg-line lg:grid-cols-4">
        <div className="bg-surface p-4 sm:p-5">
          <div className="flex items-center gap-2 text-fg-faint">
            <BookOpen size={15} className="text-accent-bright" />
            <span className="text-[11px] font-semibold uppercase tracking-wide">
              Knowledge Base Aktif
            </span>
          </div>
          <p className="bk-tabular mt-3 font-display text-2xl font-semibold tracking-tight text-fg">
            {loading ? "—" : activeKbCount}
          </p>
        </div>
        <div className="bg-surface p-4 sm:p-5">
          <div className="flex items-center gap-2 text-fg-faint">
            <UsersFour size={15} className="text-accent-bright" />
            <span className="text-[11px] font-semibold uppercase tracking-wide">
              Leads Marketing
            </span>
          </div>
          <p className="bk-tabular mt-3 font-display text-2xl font-semibold tracking-tight text-fg">
            {loading ? "—" : leads.length}
          </p>
        </div>
        <div className="bg-surface p-4 sm:p-5">
          <div className="flex items-center gap-2 text-fg-faint">
            <SlidersHorizontal size={15} className="text-accent-bright" />
            <span className="text-[11px] font-semibold uppercase tracking-wide">
              Rule Keyword
            </span>
          </div>
          <p className="bk-tabular mt-3 font-display text-2xl font-semibold tracking-tight text-fg">
            {initialRules.length}
          </p>
        </div>
        <Link
          href="/ai-usage"
          className="group flex flex-col justify-between bg-accent/5 p-4 transition-colors hover:bg-accent/10 sm:p-5"
        >
          <div className="flex items-center justify-between gap-2 text-accent-bright">
            <span className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wide">
              <Lightning size={15} />
              Pemakaian AI
            </span>
            <ArrowUpRight
              size={15}
              weight="bold"
              className="transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5"
            />
          </div>
          <p className="mt-3 text-xs font-semibold text-fg">Histori &amp; biaya AI</p>
        </Link>
      </div>

      {/* Tabs */}
      <div
        role="tablist"
        aria-label="Bagian Auto-Reply Bot"
        className="flex gap-1 overflow-x-auto rounded-2xl border border-line bg-surface p-1.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {tabs.map((t) => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setTab(t.id)}
              className={`inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-xl px-4 py-2.5 text-xs font-semibold transition-all ${
                active
                  ? "bg-accent text-accent-ink shadow-[0_10px_22px_-14px_rgba(16,185,129,0.95)]"
                  : "text-fg-muted hover:bg-surface-2 hover:text-fg"
              }`}
            >
              <Icon size={15} weight={active ? "fill" : "regular"} />
              {t.label}
              {t.count !== null && (
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold leading-none ${
                    active ? "bg-white/20 text-accent-ink" : "bg-surface-2 text-fg-faint"
                  }`}
                >
                  {t.count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {err && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700"
        >
          <WarningCircle size={18} weight="fill" className="mt-0.5 shrink-0" />
          <span>{err}</span>
        </div>
      )}
      {msg && (
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-2xl border border-accent/30 bg-accent/5 px-4 py-3 text-sm text-fg"
        >
          <CheckCircle size={18} weight="fill" className="mt-0.5 shrink-0 text-accent-bright" />
          <span>{msg}</span>
        </div>
      )}

      <div key={tab} role="tabpanel" className="bk-panel-in">
        {tab === "ai" && (
          <form onSubmit={(e) => void saveConfig(e)} className="space-y-5">
            {/* Status, persona, channel, eskalasi */}
            <section className={sectionClass}>
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="font-display text-lg font-semibold tracking-tight text-fg">
                      Asisten AI Otomatis
                    </h2>
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${
                        config.isActive
                          ? "bg-accent/10 text-accent-bright"
                          : "bg-surface-2 text-fg-faint"
                      }`}
                    >
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${
                          config.isActive ? "bg-accent-bright" : "bg-fg-faint"
                        }`}
                      />
                      {config.isActive ? "Aktif" : "Nonaktif"}
                    </span>
                  </div>
                  <p className="mt-1 max-w-2xl text-xs leading-relaxed text-fg-muted">
                    Membalas chat otomatis saat belum di-assign ke operator, dilepas
                    (unassigned), atau setelah percakapan selesai.
                  </p>
                </div>
                <ToggleSwitch
                  checked={config.isActive}
                  disabled={!canManage || loading}
                  onChange={(next) => setConfig((p) => ({ ...p, isActive: next }))}
                  label={config.isActive ? "AI Aktif" : "AI Nonaktif"}
                />
              </div>

              <div className="mt-5 grid gap-4 border-t border-line-soft pt-5 md:grid-cols-2">
                <div>
                  <label htmlFor="ai-persona-name" className={labelClass}>
                    Nama Persona AI
                  </label>
                  <input
                    id="ai-persona-name"
                    type="text"
                    disabled={!canManage}
                    value={config.personaName}
                    onChange={(e) => setConfig((p) => ({ ...p, personaName: e.target.value }))}
                    className={inputClass}
                    placeholder="Contoh: Asisten Toko"
                  />
                </div>

                <div>
                  <span className={labelClass}>Channel yang Ditangani AI</span>
                  <div className="flex flex-wrap gap-2 pt-0.5">
                    {[
                      { id: "whatsapp_baileys", label: "WhatsApp" },
                      { id: "livechat", label: "Livechat Widget" },
                    ].map((ch) => {
                      const checked = config.channels.includes(ch.id);
                      return (
                        <label
                          key={ch.id}
                          className={`inline-flex cursor-pointer items-center gap-2 rounded-full border px-3.5 py-2 text-xs font-semibold transition-colors focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-accent ${
                            checked
                              ? "border-accent/50 bg-accent/10 text-accent-bright"
                              : "border-line bg-ink-2 text-fg-muted hover:border-accent/40 hover:text-fg"
                          } ${!canManage ? "cursor-not-allowed opacity-60" : ""}`}
                        >
                          <input
                            type="checkbox"
                            disabled={!canManage}
                            checked={checked}
                            onChange={() => toggleChannel(ch.id)}
                            className="sr-only"
                          />
                          <ChatCircleDots size={15} weight={checked ? "fill" : "regular"} />
                          {ch.label}
                        </label>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="mt-5 grid gap-4 border-t border-line-soft pt-5 md:grid-cols-2">
                <div>
                  <label htmlFor="ai-escalation-keywords" className={labelClass}>
                    Kata Kunci Eskalasi ke Operator (pisahkan koma)
                  </label>
                  <input
                    id="ai-escalation-keywords"
                    type="text"
                    disabled={!canManage}
                    value={keywordsText}
                    onChange={(e) => setKeywordsText(e.target.value)}
                    className={inputClass}
                    placeholder="cs, admin, operator, manusia, komplain"
                  />
                </div>
                <div>
                  <label htmlFor="ai-escalation-message" className={labelClass}>
                    Pesan Saat Diteruskan ke Operator
                  </label>
                  <input
                    id="ai-escalation-message"
                    type="text"
                    disabled={!canManage}
                    value={config.escalationMessage}
                    onChange={(e) =>
                      setConfig((p) => ({ ...p, escalationMessage: e.target.value }))
                    }
                    className={inputClass}
                    placeholder="Baik, permintaan Anda akan diteruskan ke tim kami."
                  />
                </div>
              </div>
            </section>

            {/* Model Asisten AI */}
            {aiModels.length > 0 && (() => {
              const defaultModel = aiModels.find((m) => m.isDefault) ?? aiModels[0];
              const effectivePrimaryId = config.primaryModelId || defaultModel?.id || "";
              const fallbackCandidates = aiModels.filter((m) => m.id !== effectivePrimaryId);
              return (
                <section className={sectionClass}>
                  <div>
                    <h2 className="font-display text-lg font-semibold tracking-tight text-fg">
                      Model Asisten AI
                    </h2>
                    <p className="mt-1 max-w-2xl text-xs leading-relaxed text-fg-muted">
                      Pilih model utama dan model cadangan (fallback) untuk asisten chat dan
                      seluruh generator AI.
                    </p>
                  </div>
                  <div className="mt-5 grid gap-4 border-t border-line-soft pt-5 md:grid-cols-2">
                    <div>
                      <label htmlFor="ai-primary-model" className={labelClass}>
                        Model Utama
                      </label>
                      <select
                        id="ai-primary-model"
                        disabled={!canManage}
                        value={config.primaryModelId ?? ""}
                        onChange={(e) => {
                          const nextPrimary = e.target.value || null;
                          const nextEffective = nextPrimary || defaultModel?.id || "";
                          setConfig((p) => ({
                            ...p,
                            primaryModelId: nextPrimary,
                            fallbackModelId:
                              p.fallbackModelId === nextEffective ? null : p.fallbackModelId,
                          }));
                        }}
                        className={inputClass}
                      >
                        <option value="">
                          Ikuti Default Platform
                          {defaultModel ? ` (${defaultModel.displayName})` : ""}
                        </option>
                        {aiModels.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.displayName}
                            {m.isDefault ? " (Default)" : ""}
                          </option>
                        ))}
                      </select>
                    </div>
                    {aiModels.length >= 2 && (
                      <div>
                        <label htmlFor="ai-fallback-model" className={labelClass}>
                          Model Fallback (Cadangan)
                        </label>
                        <select
                          id="ai-fallback-model"
                          disabled={!canManage}
                          value={config.fallbackModelId ?? ""}
                          onChange={(e) =>
                            setConfig((p) => ({
                              ...p,
                              fallbackModelId: e.target.value || null,
                            }))
                          }
                          className={inputClass}
                        >
                          <option value="">Ikuti Default / Tanpa Fallback Khusus</option>
                          {fallbackCandidates.map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.displayName}
                            </option>
                          ))}
                        </select>
                        <p className="mt-1.5 text-[11px] leading-relaxed text-fg-faint">
                          Otomatis beralih ke model cadangan bila model utama mengalami gangguan,
                          timeout, atau limit.
                        </p>
                      </div>
                    )}
                  </div>
                </section>
              );
            })()}

            {/* System Prompt & Generator */}
            <section className={sectionClass}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="font-display text-lg font-semibold tracking-tight text-fg">
                    System Prompt &amp; Gaya Bahasa
                  </h2>
                  <p className="mt-1 max-w-2xl text-xs leading-relaxed text-fg-muted">
                    Atur identitas, gaya bicara, dan batasan jawaban asisten AI untuk pelanggan
                    Anda.
                  </p>
                </div>
                {canManage && (
                  <button
                    type="button"
                    onClick={() => {
                      setGenError("");
                      if (!genBusinessName.trim()) setGenBusinessName(tenantName);
                      setShowGenerator((v) => !v);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-full border border-accent/40 bg-accent/10 px-3.5 py-1.5 text-[11px] font-semibold text-accent-bright transition hover:border-accent hover:bg-accent/15"
                  >
                    <Sparkle size={12} weight="fill" />
                    {showGenerator ? "Tutup Form AI" : "Buat dengan AI"}
                  </button>
                )}
              </div>

              {showGenerator && (
                <div className="mt-4 space-y-3 rounded-xl border border-accent/30 bg-accent/[0.04] p-4">
                  <p className="text-xs leading-relaxed text-fg-muted">
                    Isi profil singkat usaha. AI akan membaca Knowledge Base yang aktif dan
                    menyusun Nama Persona + System Prompt. Hasilnya masuk ke kolom di bawah untuk
                    Anda periksa dulu sebelum disimpan.
                  </p>
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    <div>
                      <label htmlFor="gen-business-name" className="mb-1 block text-[11px] font-semibold text-fg-muted">
                        Nama Usaha
                      </label>
                      <input
                        id="gen-business-name"
                        type="text"
                        disabled={!canManage || generatingPrompt}
                        value={genBusinessName}
                        onChange={(e) => setGenBusinessName(e.target.value)}
                        placeholder="Contoh: Toko Kopi Nusantara"
                        className={`${compactInputClass} w-full`}
                      />
                    </div>
                    <div>
                      <label htmlFor="gen-tone" className="mb-1 block text-[11px] font-semibold text-fg-muted">
                        Gaya Bahasa
                      </label>
                      <select
                        id="gen-tone"
                        disabled={!canManage || generatingPrompt}
                        value={genTone}
                        onChange={(e) =>
                          setGenTone(e.target.value as "ramah" | "profesional" | "singkat")
                        }
                        className={`${compactInputClass} w-full`}
                      >
                        <option value="ramah">Ramah &amp; hangat</option>
                        <option value="profesional">Profesional &amp; formal</option>
                        <option value="singkat">Singkat &amp; langsung</option>
                      </select>
                    </div>
                  </div>
                  <div>
                    <label htmlFor="gen-business-type" className="mb-1 block text-[11px] font-semibold text-fg-muted">
                      Jenis Usaha / Layanan / Produk
                    </label>
                    <textarea
                      id="gen-business-type"
                      rows={2}
                      disabled={!canManage || generatingPrompt}
                      value={genBusinessType}
                      onChange={(e) => setGenBusinessType(e.target.value)}
                      placeholder="Contoh: Kedai kopi & pastry, melayani dine-in, take away, dan pesanan katering kantor."
                      className={`${compactInputClass} w-full`}
                    />
                  </div>
                  <div>
                    <label htmlFor="gen-business-hours" className="mb-1 block text-[11px] font-semibold text-fg-muted">
                      Jam Operasional (opsional)
                    </label>
                    <input
                      id="gen-business-hours"
                      type="text"
                      disabled={!canManage || generatingPrompt}
                      value={genBusinessHours}
                      onChange={(e) => setGenBusinessHours(e.target.value)}
                      placeholder="Contoh: Senin–Sabtu 08.00–20.00 WIB"
                      className={`${compactInputClass} w-full`}
                    />
                  </div>
                  {genError && (
                    <p role="alert" className="text-xs text-rose-600">
                      {genError}
                    </p>
                  )}
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={!canManage || generatingPrompt}
                      onClick={() => void generateSystemPrompt()}
                      className="inline-flex items-center gap-1.5 rounded-full bg-accent px-4 py-2 text-xs font-semibold text-accent-ink transition hover:bg-accent-bright disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {generatingPrompt ? (
                        <SpinnerGap size={13} className="animate-spin" />
                      ) : (
                        <Sparkle size={13} weight="fill" />
                      )}
                      {generatingPrompt ? "Menyusun System Prompt..." : "Generate System Prompt"}
                    </button>
                    <button
                      type="button"
                      disabled={generatingPrompt}
                      onClick={() => setShowGenerator(false)}
                      className="rounded-full border border-line bg-surface px-4 py-2 text-xs font-semibold text-fg-muted transition-colors hover:border-accent/40 hover:text-fg disabled:opacity-50"
                    >
                      Batal
                    </button>
                  </div>
                </div>
              )}

              <textarea
                aria-label="System Prompt atau SOP gaya bahasa"
                rows={9}
                disabled={!canManage}
                value={config.systemPrompt}
                onChange={(e) => setConfig((p) => ({ ...p, systemPrompt: e.target.value }))}
                placeholder="Tulis instruksi untuk asisten AI: identitas, gaya bicara, layanan, jam operasional, dan hal yang tidak boleh dijanjikan."
                className={`${inputClass} mt-4 min-h-[220px] resize-y leading-relaxed`}
              />
              <p className="mt-2 text-[11px] text-fg-faint">
                Tips: sebutkan nama usaha, layanan utama, jam operasional, dan batasan yang jelas
                agar jawaban AI tetap konsisten.
              </p>
            </section>

            {/* Fallback Multimedia & Button Menu */}
            <section className={sectionClass}>
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="min-w-0">
                  <h2 className="font-display text-lg font-semibold tracking-tight text-fg">
                    Auto-Reply Tombol &amp; Multimedia
                  </h2>
                  <p className="mt-1 max-w-2xl text-xs leading-relaxed text-fg-muted">
                    Tetap membalas pelanggan saat AI nonaktif, tanpa memakai kuota AI. Mendukung
                    tombol di Livechat serta menu angka atau Poll di WhatsApp.
                  </p>
                </div>
                <ToggleSwitch
                  checked={config.fallbackMenuEnabled}
                  disabled={!canManage}
                  onChange={(next) => setConfig((p) => ({ ...p, fallbackMenuEnabled: next }))}
                  label="Aktifkan Menu Tombol"
                />
              </div>

              {config.fallbackMenuEnabled && (
                <div className="mt-5 space-y-5 border-t border-line-soft pt-5">
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                    <div className="md:col-span-2">
                      <label htmlFor="fallback-greeting" className={labelClass}>
                        Pesan Pembuka Menu
                      </label>
                      <textarea
                        id="fallback-greeting"
                        rows={2}
                        disabled={!canManage}
                        value={config.fallbackMenuGreeting}
                        onChange={(e) =>
                          setConfig((p) => ({ ...p, fallbackMenuGreeting: e.target.value }))
                        }
                        placeholder="Halo! Saat ini asisten AI sedang nonaktif. Silakan pilih menu di bawah:"
                        className={inputClass}
                      />
                    </div>
                    <div>
                      <label htmlFor="fallback-wa-mode" className={labelClass}>
                        Mode Tombol WhatsApp
                      </label>
                      <select
                        id="fallback-wa-mode"
                        disabled={!canManage}
                        value={config.fallbackWhatsappMode}
                        onChange={(e) =>
                          setConfig((p) => ({
                            ...p,
                            fallbackWhatsappMode:
                              e.target.value === "poll" ? "poll" : "text_menu",
                          }))
                        }
                        className={inputClass}
                      >
                        <option value="text_menu">Menu Angka Teks (Universal)</option>
                        <option value="poll">WhatsApp Poll Interaktif</option>
                      </select>
                    </div>
                  </div>

                  {/* Multimedia Pembuka */}
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-ink-2 p-3.5">
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-surface text-accent-bright">
                        <ImageIcon size={17} />
                      </span>
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-fg">
                          Multimedia Pembuka (Opsional)
                        </p>
                        <p className="mt-0.5 text-[11px] text-fg-muted">
                          Gambar, video, atau PDF yang dikirim sebelum menu.
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <label
                        className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-line bg-surface px-3 py-1.5 text-[11px] font-semibold text-fg transition-colors hover:border-accent/50 hover:text-accent-bright ${
                          !canManage || uploadingMediaTarget !== null
                            ? "cursor-not-allowed opacity-60"
                            : ""
                        }`}
                      >
                        {uploadingMediaTarget === "greeting" ? (
                          <SpinnerGap size={13} className="animate-spin" />
                        ) : (
                          <UploadSimple size={13} />
                        )}
                        Upload Media
                        <input
                          type="file"
                          className="hidden"
                          disabled={!canManage || uploadingMediaTarget !== null}
                          accept="image/*,video/*,application/pdf"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) void uploadFallbackMedia(f, "greeting");
                            e.target.value = "";
                          }}
                        />
                      </label>
                      {config.fallbackMenuMediaUrl && (
                        <button
                          type="button"
                          onClick={() =>
                            setConfig((p) => ({
                              ...p,
                              fallbackMenuMediaUrl: null,
                              fallbackMenuMediaType: null,
                            }))
                          }
                          className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-3 py-1.5 text-[11px] font-semibold text-rose-700 transition-colors hover:border-rose-300"
                        >
                          <X size={11} /> Hapus
                        </button>
                      )}
                    </div>
                  </div>
                  {config.fallbackMenuMediaUrl && (
                    <p className="-mt-3 truncate font-mono text-[11px] text-fg-muted">
                      [{config.fallbackMenuMediaType ?? "image"}] {config.fallbackMenuMediaUrl}
                    </p>
                  )}

                  {/* Daftar Tombol */}
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-semibold text-fg">Daftar Tombol</h3>
                        <p className="text-[11px] text-fg-muted">
                          {config.fallbackButtons.length} dari 5 tombol
                        </p>
                      </div>
                      {config.fallbackButtons.length < 5 && canManage && (
                        <button
                          type="button"
                          onClick={() =>
                            setConfig((p) => ({
                              ...p,
                              fallbackButtons: [
                                ...p.fallbackButtons,
                                {
                                  id: `btn_${Date.now().toString(36)}`,
                                  label: `Pilihan ${p.fallbackButtons.length + 1}`,
                                  action: "reply",
                                  replyText: "",
                                },
                              ],
                            }))
                          }
                          className="inline-flex items-center gap-1 rounded-full border border-line bg-surface px-3 py-1.5 text-xs font-semibold text-fg transition-colors hover:border-accent/50 hover:text-accent-bright"
                        >
                          <Plus size={12} weight="bold" /> Tambah Tombol
                        </button>
                      )}
                    </div>

                    {config.fallbackButtons.length === 0 ? (
                      <p className="rounded-xl border border-dashed border-line px-4 py-6 text-center text-xs text-fg-muted">
                        Belum ada tombol menu. Tambahkan hingga 5 pilihan agar pelanggan mudah
                        memilih layanan saat AI nonaktif.
                      </p>
                    ) : (
                      <div className="space-y-4">
                        {config.fallbackButtons.map((btn, idx) => (
                          <div
                            key={btn.id}
                            className="space-y-2.5 border-t border-line-soft pt-4 first:border-t-0 first:pt-0"
                          >
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-surface-2 font-mono text-[10px] font-semibold text-fg-faint">
                                {idx + 1}
                              </span>
                              <input
                                type="text"
                                aria-label={`Label tombol ${idx + 1}`}
                                disabled={!canManage}
                                value={btn.label}
                                onChange={(e) =>
                                  setConfig((p) => ({
                                    ...p,
                                    fallbackButtons: p.fallbackButtons.map((x, i) =>
                                      i === idx ? { ...x, label: e.target.value } : x,
                                    ),
                                  }))
                                }
                                placeholder="Label Tombol (mis. Info Harga)"
                                className={`${compactInputClass} min-w-[160px] flex-1`}
                              />
                              <select
                                aria-label={`Aksi tombol ${idx + 1}`}
                                disabled={!canManage}
                                value={btn.action}
                                onChange={(e) =>
                                  setConfig((p) => ({
                                    ...p,
                                    fallbackButtons: p.fallbackButtons.map((x, i) =>
                                      i === idx
                                        ? { ...x, action: e.target.value as FallbackButtonAction }
                                        : x,
                                    ),
                                  }))
                                }
                                className={compactInputClass}
                              >
                                <option value="reply">Balas Teks / Media</option>
                                <option value="escalate_operator">Hubungkan ke Operator</option>
                                <option value="open_url">Kirim Tautan URL</option>
                              </select>
                              {canManage && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setConfig((p) => ({
                                      ...p,
                                      fallbackButtons: p.fallbackButtons.filter(
                                        (_, i) => i !== idx,
                                      ),
                                    }))
                                  }
                                  aria-label="Hapus tombol"
                                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-rose-600 transition-colors hover:bg-rose-50"
                                >
                                  <Trash size={14} />
                                </button>
                              )}
                            </div>

                            {btn.action === "open_url" && (
                              <input
                                type="url"
                                aria-label={`URL tombol ${idx + 1}`}
                                disabled={!canManage}
                                value={btn.url ?? ""}
                                onChange={(e) =>
                                  setConfig((p) => ({
                                    ...p,
                                    fallbackButtons: p.fallbackButtons.map((x, i) =>
                                      i === idx ? { ...x, url: e.target.value } : x,
                                    ),
                                  }))
                                }
                                placeholder="https://..."
                                className={`${compactInputClass} w-full`}
                              />
                            )}

                            <div className="flex flex-wrap items-center gap-2">
                              <input
                                type="text"
                                aria-label={`Isi balasan tombol ${idx + 1}`}
                                disabled={!canManage}
                                value={btn.replyText ?? ""}
                                onChange={(e) =>
                                  setConfig((p) => ({
                                    ...p,
                                    fallbackButtons: p.fallbackButtons.map((x, i) =>
                                      i === idx ? { ...x, replyText: e.target.value } : x,
                                    ),
                                  }))
                                }
                                placeholder={
                                  btn.action === "escalate_operator"
                                    ? "Pesan konfirmasi antrean operator (opsional)"
                                    : "Isi balasan saat tombol dipilih..."
                                }
                                className={`${compactInputClass} min-w-[200px] flex-1`}
                              />
                              {btn.action !== "escalate_operator" && (
                                <label
                                  className={`inline-flex cursor-pointer items-center gap-1 rounded-full border border-line bg-surface px-3 py-2 text-[11px] font-semibold text-fg transition-colors hover:border-accent/50 hover:text-accent-bright ${
                                    !canManage || uploadingMediaTarget !== null
                                      ? "cursor-not-allowed opacity-60"
                                      : ""
                                  }`}
                                >
                                  {uploadingMediaTarget === String(idx) ? (
                                    <SpinnerGap size={12} className="animate-spin" />
                                  ) : (
                                    <UploadSimple size={12} />
                                  )}
                                  {btn.mediaUrl ? "Ganti Media" : "+ Media"}
                                  <input
                                    type="file"
                                    className="hidden"
                                    disabled={!canManage || uploadingMediaTarget !== null}
                                    accept="image/*,video/*,application/pdf"
                                    onChange={(e) => {
                                      const f = e.target.files?.[0];
                                      if (f) void uploadFallbackMedia(f, idx);
                                      e.target.value = "";
                                    }}
                                  />
                                </label>
                              )}
                            </div>
                            {btn.mediaUrl && (
                              <div className="flex items-center justify-between gap-2 rounded-xl bg-surface-2 px-3 py-1.5 font-mono text-[10px] text-fg-muted">
                                <span className="truncate">
                                  [{btn.mediaType ?? "image"}] {btn.mediaUrl}
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setConfig((p) => ({
                                      ...p,
                                      fallbackButtons: p.fallbackButtons.map((x, i) =>
                                        i === idx
                                          ? { ...x, mediaUrl: null, mediaType: null }
                                          : x,
                                      ),
                                    }))
                                  }
                                  className="shrink-0 font-sans text-[11px] font-semibold text-rose-600 hover:underline"
                                >
                                  Hapus
                                </button>
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </section>

            <div className="flex flex-col-reverse items-stretch gap-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-xs text-fg-faint">
                Perubahan berlaku setelah Anda menyimpan pengaturan.
              </p>
              <button
                type="submit"
                disabled={!canManage || savingConfig}
                className={btnPrimary}
              >
                {savingConfig ? (
                  <SpinnerGap size={16} className="animate-spin" />
                ) : (
                  <Check size={16} weight="bold" />
                )}
                Simpan Pengaturan AI
              </button>
            </div>
          </form>
        )}

        {tab === "kb" && (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-start">
            <div className="space-y-5 lg:col-span-7">
              {canManage && (
                <form onSubmit={(e) => void addKnowledge(e)} className={`${sectionClass} space-y-3`}>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h2 className="font-display text-base font-semibold tracking-tight text-fg">
                        Tambah Pengetahuan Baru
                      </h2>
                      <p className="mt-1 text-xs text-fg-muted">
                        Simpan FAQ, SOP, atau detail produk agar asisten AI menjawab lebih akurat.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowImportModal(true)}
                      className={`${btnSecondary} shrink-0`}
                    >
                      <UploadSimple size={14} weight="bold" />
                      Import Excel / CSV
                    </button>
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <input
                      type="text"
                      aria-label="Judul pengetahuan"
                      required
                      value={newTitle}
                      onChange={(e) => setNewTitle(e.target.value)}
                      placeholder="Judul (mis. Harga Paket)"
                      className={`${compactInputClass} w-full sm:col-span-2`}
                    />
                    <input
                      type="text"
                      aria-label="Kategori"
                      value={newCategory}
                      onChange={(e) => setNewCategory(e.target.value)}
                      placeholder="Kategori"
                      className={`${compactInputClass} w-full`}
                    />
                  </div>
                  <input
                    type="text"
                    aria-label="Kata kunci"
                    value={newKeywords}
                    onChange={(e) => setNewKeywords(e.target.value)}
                    placeholder="Kata kunci opsional (mis. harga, biaya, langganan)"
                    className={`${compactInputClass} w-full`}
                  />
                  <textarea
                    rows={4}
                    aria-label="Isi pengetahuan"
                    required
                    value={newContent}
                    onChange={(e) => setNewContent(e.target.value)}
                    placeholder="Tulis informasi FAQ, SOP, atau detail produk..."
                    className={`${compactInputClass} w-full resize-y leading-relaxed`}
                  />
                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={addingEntry}
                      className="inline-flex items-center gap-1.5 rounded-full bg-accent px-4 py-2 text-xs font-semibold text-accent-ink transition hover:bg-accent-bright disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {addingEntry ? (
                        <SpinnerGap size={14} className="animate-spin" />
                      ) : (
                        <Plus size={14} weight="bold" />
                      )}
                      Tambah ke Knowledge Base
                    </button>
                  </div>
                </form>
              )}

              <div className="overflow-hidden rounded-2xl border border-line bg-surface">
                <div className="flex items-center justify-between gap-3 border-b border-line-soft px-5 py-3.5">
                  <div>
                    <h2 className="font-display text-base font-semibold tracking-tight text-fg">
                      Daftar Pengetahuan
                    </h2>
                    <p className="mt-0.5 text-xs text-fg-muted">
                      {activeKbCount} aktif dari {entries.length} entri
                      {kbQuota?.max !== null && kbQuota?.max !== undefined
                        ? ` · ${kbQuota.used}/${kbQuota.max} kuota`
                        : ""}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <RefreshButton size="sm" loading={loading} onRefresh={refreshKb} />
                    <BookOpen size={18} className="shrink-0 text-accent-bright" />
                  </div>
                </div>
                {entries.length === 0 ? (
                  <div className="flex flex-col items-center gap-2 px-6 py-10 text-center">
                    <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-surface-2 text-fg-faint">
                      <BookOpen size={20} />
                    </span>
                    <p className="text-sm font-semibold text-fg">Belum ada Knowledge Base</p>
                    <p className="max-w-[36ch] text-xs text-fg-muted">
                      Tambahkan FAQ atau SOP bisnis agar asisten AI bisa menjawab dengan akurat.
                    </p>
                  </div>
                ) : (
                  <div className="divide-y divide-line-soft">
                    {entries.map((item) => (
                      <div
                        key={item.id}
                        className="group flex items-start justify-between gap-3 px-5 py-4 transition-colors hover:bg-surface-2/40"
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="rounded-full border border-line bg-surface-2 px-2.5 py-0.5 text-[10px] font-semibold text-fg-muted">
                              {item.category}
                            </span>
                            <h3 className="text-sm font-semibold text-fg">{item.title}</h3>
                            {!item.isActive && (
                              <span className="rounded-full bg-surface-2 px-2 py-0.5 text-[10px] font-semibold text-fg-faint">
                                Nonaktif
                              </span>
                            )}
                          </div>
                          <p className="mt-1.5 line-clamp-3 whitespace-pre-wrap text-xs leading-relaxed text-fg-muted">
                            {item.content}
                          </p>
                          {item.keywords && (
                            <p className="mt-2 font-mono text-[10px] text-fg-faint">
                              Kata kunci: {item.keywords}
                            </p>
                          )}
                        </div>
                        {canManage && (
                          <button
                            type="button"
                            onClick={() => void removeKnowledge(item.id)}
                            className="shrink-0 rounded-lg p-1.5 text-fg-faint transition-colors hover:bg-rose-50 hover:text-rose-600"
                            aria-label={`Hapus ${item.title}`}
                          >
                            <Trash size={15} />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Playground */}
            <div className="lg:sticky lg:top-6 lg:col-span-5">
              <div className={`${sectionClass} space-y-4`}>
                <div className="flex items-start gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-accent/25 bg-accent/10 text-accent-bright">
                    <Lightning size={18} weight="fill" />
                  </span>
                  <div>
                    <h2 className="font-display text-base font-semibold tracking-tight text-fg">
                      Simulasi AI
                    </h2>
                    <p className="mt-0.5 text-xs leading-relaxed text-fg-muted">
                      Uji bagaimana asisten AI menjawab pertanyaan pelanggan berdasarkan Knowledge
                      Base Anda.
                    </p>
                  </div>
                </div>

                <form onSubmit={(e) => void runPlayground(e)} className="flex gap-2">
                  <input
                    type="text"
                    aria-label="Pertanyaan simulasi"
                    value={testQuestion}
                    onChange={(e) => setTestQuestion(e.target.value)}
                    placeholder="Tanya sesuatu seperti pelanggan..."
                    className={`${compactInputClass} min-w-0 flex-1`}
                  />
                  <button
                    type="submit"
                    disabled={!testQuestion.trim() || testing}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-accent px-4 py-2 text-xs font-semibold text-accent-ink transition hover:bg-accent-bright disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {testing ? (
                      <SpinnerGap size={14} className="animate-spin" />
                    ) : (
                      <PaperPlaneTilt size={14} weight="fill" />
                    )}
                    Uji
                  </button>
                </form>

                {testing && (
                  <div className="flex items-center gap-2.5 rounded-2xl border border-line bg-ink-2 px-4 py-3 text-xs text-fg-muted">
                    <SpinnerGap size={15} className="animate-spin text-accent-bright" />
                    Asisten AI sedang menyusun jawaban...
                  </div>
                )}

                {testResult && (
                  <div className="space-y-3 rounded-2xl border border-line bg-ink-2 p-4">
                    {lastTestQuestion && (
                      <p className="ml-auto w-fit max-w-[88%] rounded-2xl rounded-br-md bg-accent px-3.5 py-2 text-xs font-medium leading-relaxed text-accent-ink">
                        {lastTestQuestion}
                      </p>
                    )}
                    <div className="flex gap-2.5">
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-surface text-accent-bright">
                        <Robot size={15} weight="fill" />
                      </span>
                      <div className="min-w-0 flex-1 space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-[11px] font-semibold text-fg-muted">
                            {config.personaName || "Asisten AI"}
                          </span>
                          {testResult.shouldEscalate && (
                            <span className="rounded-full border border-amber-300/60 bg-amber-50 px-2.5 py-0.5 text-[10px] font-semibold text-amber-700">
                              Eskalasi ke operator
                            </span>
                          )}
                        </div>
                        <p className="whitespace-pre-wrap rounded-2xl rounded-tl-md border border-line bg-surface px-3.5 py-2.5 text-sm leading-relaxed text-fg">
                          {testResult.reply}
                        </p>
                        {testResult.usedEntries.length > 0 && (
                          <div className="border-t border-line-soft pt-2.5">
                            <p className="text-[10px] font-semibold uppercase tracking-wide text-fg-faint">
                              Referensi Knowledge Base
                            </p>
                            <div className="mt-1.5 flex flex-wrap gap-1.5">
                              {testResult.usedEntries.map((u) => (
                                <span
                                  key={u.id}
                                  className="rounded-full border border-line bg-surface px-2.5 py-0.5 text-[10px] font-medium text-fg-muted"
                                >
                                  {u.title}
                                </span>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                {!testResult && !testing && (
                  <div className="rounded-2xl border border-dashed border-line px-4 py-8 text-center">
                    <ChatCircleDots size={22} className="mx-auto text-fg-faint" />
                    <p className="mt-2 text-xs leading-relaxed text-fg-muted">
                      Tulis pertanyaan seperti yang dikirim pelanggan. Hasilnya meniru balasan
                      asisten AI dengan Knowledge Base saat ini.
                    </p>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {tab === "leads" && (
          <div className="overflow-hidden rounded-2xl border border-line bg-surface">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line-soft px-5 py-4">
              <div>
                <h2 className="font-display text-base font-semibold tracking-tight text-fg">
                  Calon Pelanggan
                </h2>
                <p className="mt-1 text-xs text-fg-muted">
                  Data calon pelanggan yang otomatis tersimpan saat pelanggan mengisi format
                  penawaran marketing.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <RefreshButton size="sm" loading={loading} onRefresh={refreshLeads} />
                <a href="/api/inbox/export?type=leads" className={btnSecondary}>
                  <DownloadSimple size={14} /> Export CSV
                </a>
              </div>
            </div>
            {leads.length === 0 ? (
              <div className="flex flex-col items-center gap-2 px-6 py-10 text-center">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-surface-2 text-fg-faint">
                  <UsersFour size={20} />
                </span>
                <p className="text-sm font-semibold text-fg">Belum ada leads masuk</p>
                <p className="max-w-[42ch] text-xs text-fg-muted">
                  Saat pelanggan tertarik dengan harga atau paket, AI akan mengirimkan form dan
                  menyimpannya di sini.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-line bg-ink-2 text-[10px] font-semibold uppercase tracking-wide text-fg-faint">
                    <tr>
                      <th className="px-4 py-3">Nama</th>
                      <th className="px-4 py-3">No. HP / Email</th>
                      <th className="px-4 py-3">Usaha / Kebutuhan</th>
                      <th className="px-4 py-3">Kanal</th>
                      <th className="px-4 py-3">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line-soft">
                    {leads.map((l) => (
                      <tr key={l.id} className="transition-colors hover:bg-surface-2/50">
                        <td className="px-4 py-3 font-semibold text-fg">{l.name || "—"}</td>
                        <td className="px-4 py-3 text-fg-muted">
                          <div>{l.phone || "—"}</div>
                          {l.email && (
                            <div className="font-mono text-[11px]">{l.email}</div>
                          )}
                        </td>
                        <td className="px-4 py-3 text-fg-muted">
                          <div className="font-medium text-fg">{l.company || "—"}</div>
                          {l.need && <div className="text-[11px]">{l.need}</div>}
                        </td>
                        <td className="px-4 py-3">
                          <span className="rounded-full border border-line bg-surface-2 px-2.5 py-0.5 text-[10px] font-semibold text-fg-muted">
                            {channelLabel(l.channelType)}
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          <select
                            aria-label="Status lead"
                            value={l.status}
                            onChange={async (e) => {
                              const next = e.target.value;
                              setLeads((prev) =>
                                prev.map((x) => (x.id === l.id ? { ...x, status: next } : x)),
                              );
                              await fetch("/api/inbox/leads", {
                                method: "PATCH",
                                headers: { "Content-Type": "application/json" },
                                body: JSON.stringify({ id: l.id, status: next }),
                              });
                            }}
                            className="rounded-xl border border-line bg-ink-2 px-2.5 py-1.5 text-xs font-medium text-fg transition-colors focus:border-accent focus:outline-none focus:ring-4 focus:ring-accent/10"
                          >
                            {Object.entries(LEAD_STATUS_LABEL).map(([value, label]) => (
                              <option key={value} value={value}>
                                {label}
                              </option>
                            ))}
                          </select>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {tab === "rules" && <BotRulePanel initialRules={initialRules} />}
      </div>

      <KnowledgeImportModal
        open={showImportModal}
        onClose={() => setShowImportModal(false)}
        existingTitles={entries.map((e) => e.title)}
        quota={kbQuota}
        onImported={(inserted, nextQuota) => {
          if (inserted.length > 0) {
            setEntries((prev) => [...inserted, ...prev]);
            setErr("");
            setMsg(`${inserted.length} entri Knowledge Base berhasil diimpor.`);
          }
          if (nextQuota) setKbQuota(nextQuota);
        }}
      />
    </div>
  );
}
