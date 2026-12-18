"use client";

import { useEffect, useState } from "react";
import {
  BookOpen,
  ChartBar,
  Check,
  DownloadSimple,
  Image as ImageIcon,
  Lightning,
  PaperPlaneTilt,
  Plus,
  Robot,
  Sparkle,
  SpinnerGap,
  Trash,
  UploadSimple,
  UsersFour,
  X,
} from "@phosphor-icons/react";
import { BotRulePanel } from "@/components/dashboard/BotRulePanel";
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
}

interface KnowledgeEntry {
  id: string;
  title: string;
  category: string;
  content: string;
  keywords: string;
  isActive: boolean;
}

interface AiUsageLogItem {
  id: string;
  feature: string;
  model: string;
  promptTokens: number;
  candidatesTokens: number;
  totalTokens: number;
  estimatedCostUsd: number;
  estimatedCostIdr: number;
  latencyMs: number;
  status: string;
  errorMessage: string | null;
  inputPreview: string | null;
  outputPreview: string | null;
  conversationId: string | null;
  contactName: string | null;
  userName: string | null;
  createdAt: string;
}

interface AiUsageSummary {
  totalCalls: number;
  totalPromptTokens: number;
  totalCandidatesTokens: number;
  totalTokens: number;
  estimatedCostUsd: number;
  estimatedCostIdr: number;
  byFeature: Array<{
    feature: string;
    model: string;
    calls: number;
    promptTokens: number;
    candidatesTokens: number;
    totalTokens: number;
    estimatedCostUsd: number;
    estimatedCostIdr: number;
  }>;
  recentLogs?: AiUsageLogItem[];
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

export function AiKnowledgePanel({ initialRules }: { initialRules: BotRule[] }) {
  const [tab, setTab] = useState<"ai" | "kb" | "leads" | "usage" | "rules">("ai");
  const [leads, setLeads] = useState<MarketingLeadItem[]>([]);
  const [canManage, setCanManage] = useState(true);
  const [loading, setLoading] = useState(true);
  const [savingConfig, setSavingConfig] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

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
  });
  const [uploadingMediaTarget, setUploadingMediaTarget] = useState<string | null>(null);
  const [keywordsText, setKeywordsText] = useState("cs, admin, operator, manusia, komplain");

  const [entries, setEntries] = useState<KnowledgeEntry[]>([]);
  const [newTitle, setNewTitle] = useState("");
  const [newCategory, setNewCategory] = useState("Umum");
  const [newKeywords, setNewKeywords] = useState("");
  const [newContent, setNewContent] = useState("");
  const [addingEntry, setAddingEntry] = useState(false);

  const [usage, setUsage] = useState<AiUsageSummary | null>(null);

  // Playground
  const [testQuestion, setTestQuestion] = useState("");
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
      fetch("/api/bot/ai-usage").then((r) => r.json()),
      fetch("/api/inbox/leads").then((r) => r.json()),
    ])
      .then(([cfgRes, kbRes, usageRes, leadsRes]) => {
        if (cfgRes?.ok && cfgRes.data) {
          setConfig(cfgRes.data);
          setKeywordsText((cfgRes.data.escalationKeywords ?? []).join(", "));
          if (typeof cfgRes.canManage === "boolean") setCanManage(cfgRes.canManage);
        }
        if (kbRes?.ok && Array.isArray(kbRes.data)) {
          setEntries(kbRes.data);
        }
        if (usageRes?.ok && usageRes.data) {
          setUsage(usageRes.data);
        }
        if (leadsRes?.ok && Array.isArray(leadsRes.data)) {
          setLeads(leadsRes.data);
        }
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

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
      setErr(e instanceof Error ? e.message : "Gagal menyimpan pengaturan AI");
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
    setTesting(true);
    setErr("");
    setTestResult(null);
    try {
      const res = await fetch("/api/bot/ai-test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: testQuestion }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error(json.error ?? "Gagal menjalankan simulasi AI");
      setTestResult(json.data);
      fetch("/api/bot/ai-usage")
        .then((r) => r.json())
        .then((u) => u?.ok && setUsage(u.data))
        .catch(() => {});
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : "Gagal menjalankan simulasi AI");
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

  return (
    <div className="space-y-6">
      {/* AI Token Usage Summary */}
      {usage && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
          <div className="rounded-2xl border border-line bg-surface p-4">
            <p className="font-mono text-[10px] uppercase tracking-wider text-fg-faint">Total Panggilan AI</p>
            <p className="bk-tabular mt-1 font-display text-2xl font-semibold text-fg">
              {usage.totalCalls.toLocaleString("id-ID")}
            </p>
          </div>
          <div className="rounded-2xl border border-line bg-surface p-4">
            <p className="font-mono text-[10px] uppercase tracking-wider text-fg-faint">Total Token</p>
            <p className="bk-tabular mt-1 font-display text-2xl font-semibold text-accent-bright">
              {usage.totalTokens.toLocaleString("id-ID")}
            </p>
          </div>
          <div className="rounded-2xl border border-line bg-surface p-4">
            <p className="font-mono text-[10px] uppercase tracking-wider text-fg-faint">Token In / Out</p>
            <p className="bk-tabular mt-1 font-mono text-sm font-semibold text-fg">
              {usage.totalPromptTokens.toLocaleString("id-ID")} / {usage.totalCandidatesTokens.toLocaleString("id-ID")}
            </p>
            <p className="bk-tabular mt-0.5 font-mono text-[11px] text-fg-muted">
              Est. Rp {usage.estimatedCostIdr.toLocaleString("id-ID")} (${usage.estimatedCostUsd.toFixed(4)})
            </p>
          </div>
          <div className="rounded-2xl border border-line bg-surface p-4">
            <p className="font-mono text-[10px] uppercase tracking-wider text-fg-faint">Knowledge Base Aktif</p>
            <p className="bk-tabular mt-1 font-display text-2xl font-semibold text-fg">
              {entries.filter((e) => e.isActive).length}
            </p>
          </div>
        </div>
      )}

      {/* Tabs */}
      <div className="inline-flex flex-wrap gap-1 rounded-2xl border border-line bg-surface p-1.5">
        <button
          type="button"
          onClick={() => setTab("ai")}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition-colors ${
            tab === "ai" ? "bg-accent text-accent-ink" : "text-fg-muted hover:text-fg"
          }`}
        >
          <Sparkle size={15} weight="fill" />
          Pengaturan AI & Persona
        </button>
        <button
          type="button"
          onClick={() => setTab("kb")}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition-colors ${
            tab === "kb" ? "bg-accent text-accent-ink" : "text-fg-muted hover:text-fg"
          }`}
        >
          <BookOpen size={15} weight="fill" />
          Knowledge Base & Simulasi ({entries.length})
        </button>
        <button
          type="button"
          onClick={() => setTab("leads")}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition-colors ${
            tab === "leads" ? "bg-accent text-accent-ink" : "text-fg-muted hover:text-fg"
          }`}
        >
          <UsersFour size={15} weight="fill" />
          Leads Marketing ({leads.length})
        </button>
        <button
          type="button"
          onClick={() => setTab("usage")}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition-colors ${
            tab === "usage" ? "bg-accent text-accent-ink" : "text-fg-muted hover:text-fg"
          }`}
        >
          <ChartBar size={15} weight="fill" />
          Histori & Token AI ({usage?.recentLogs?.length ?? 0})
        </button>
        <button
          type="button"
          onClick={() => setTab("rules")}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition-colors ${
            tab === "rules" ? "bg-accent text-accent-ink" : "text-fg-muted hover:text-fg"
          }`}
        >
          <Robot size={15} />
          Rule Keyword ({initialRules.length})
        </button>
      </div>

      {err && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {err}
        </div>
      )}
      {msg && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">
          {msg}
        </div>
      )}

      {tab === "ai" && (
        <form onSubmit={(e) => void saveConfig(e)} className="space-y-5 rounded-2xl border border-line bg-surface p-6">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-line-soft pb-4">
            <div>
              <h2 className="font-display text-lg font-semibold text-fg">
                AI Auto-Responder (Gemini LLM)
              </h2>
              <p className="mt-1 text-xs text-fg-muted">
                Otomatis membalas chat saat belum di-assign ke operator, dilepas (Unassigned), atau setelah Resolved.
              </p>
            </div>
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-line bg-ink-2 px-3.5 py-2 text-xs font-semibold text-fg">
              <input
                type="checkbox"
                disabled={!canManage || loading}
                checked={config.isActive}
                onChange={(e) => setConfig((p) => ({ ...p, isActive: e.target.checked }))}
                className="h-4 w-4 accent-emerald-500"
              />
              {config.isActive ? "AI Aktif" : "AI Nonaktif"}
            </label>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-fg-muted">Nama Persona AI</label>
              <input
                type="text"
                disabled={!canManage}
                value={config.personaName}
                onChange={(e) => setConfig((p) => ({ ...p, personaName: e.target.value }))}
                className="w-full rounded-xl border border-line bg-ink-2 px-3.5 py-2.5 text-sm text-fg focus:border-accent focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-fg-muted">Channel yang Ditangani AI</label>
              <div className="flex flex-wrap gap-2 pt-1">
                {[
                  { id: "whatsapp_baileys", label: "WhatsApp" },
                  { id: "livechat", label: "Livechat Widget" },
                ].map((ch) => (
                  <label
                    key={ch.id}
                    className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-line bg-ink-2 px-3 py-2 text-xs font-medium text-fg"
                  >
                    <input
                      type="checkbox"
                      disabled={!canManage}
                      checked={config.channels.includes(ch.id)}
                      onChange={() => toggleChannel(ch.id)}
                      className="accent-emerald-500"
                    />
                    {ch.label}
                  </label>
                ))}
              </div>
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-fg-muted">
              System Prompt / SOP Gaya Bahasa
            </label>
            <textarea
              rows={3}
              disabled={!canManage}
              value={config.systemPrompt}
              onChange={(e) => setConfig((p) => ({ ...p, systemPrompt: e.target.value }))}
              className="w-full rounded-xl border border-line bg-ink-2 p-3.5 text-sm text-fg focus:border-accent focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-fg-muted">
                Kata Kunci Eskalasi ke Operator (pisahkan koma)
              </label>
              <input
                type="text"
                disabled={!canManage}
                value={keywordsText}
                onChange={(e) => setKeywordsText(e.target.value)}
                className="w-full rounded-xl border border-line bg-ink-2 px-3.5 py-2.5 text-sm text-fg focus:border-accent focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-fg-muted">
                Pesan Saat Diteruskan ke Operator
              </label>
              <input
                type="text"
                disabled={!canManage}
                value={config.escalationMessage}
                onChange={(e) => setConfig((p) => ({ ...p, escalationMessage: e.target.value }))}
                className="w-full rounded-xl border border-line bg-ink-2 px-3.5 py-2.5 text-sm text-fg focus:border-accent focus:outline-none"
              />
            </div>
          </div>

          {/* Fallback Multimedia & Button Menu saat AI Nonaktif */}
          <div className="space-y-4 rounded-2xl border border-line bg-ink-2 p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-sm font-semibold text-fg">
                  Auto-Reply Tombol &amp; Multimedia (Saat AI Nonaktif)
                </h3>
                <p className="mt-0.5 text-xs text-fg-muted">
                  Aktif otomatis dengan 0 token LLM jika AI dimatikan. Mendukung tombol klik di Livechat serta menu angka / Poll di WhatsApp.
                </p>
              </div>
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-line bg-surface px-3 py-1.5 text-xs font-medium text-fg">
                <input
                  type="checkbox"
                  disabled={!canManage}
                  checked={config.fallbackMenuEnabled}
                  onChange={(e) =>
                    setConfig((p) => ({ ...p, fallbackMenuEnabled: e.target.checked }))
                  }
                  className="h-4 w-4 accent-emerald-600"
                />
                Aktifkan Menu Tombol
              </label>
            </div>

            {config.fallbackMenuEnabled && (
              <div className="space-y-4 border-t border-line pt-4">
                <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                  <div className="md:col-span-2">
                    <label className="mb-1.5 block text-xs font-medium text-fg-muted">
                      Pesan Pembuka Menu
                    </label>
                    <textarea
                      rows={2}
                      disabled={!canManage}
                      value={config.fallbackMenuGreeting}
                      onChange={(e) =>
                        setConfig((p) => ({ ...p, fallbackMenuGreeting: e.target.value }))
                      }
                      placeholder="Halo! Saat ini asisten AI sedang nonaktif. Silakan pilih menu di bawah:"
                      className="w-full rounded-xl border border-line bg-surface p-3 text-xs text-fg focus:border-accent focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-fg-muted">
                      Mode Tombol WhatsApp
                    </label>
                    <select
                      disabled={!canManage}
                      value={config.fallbackWhatsappMode}
                      onChange={(e) =>
                        setConfig((p) => ({
                          ...p,
                          fallbackWhatsappMode:
                            e.target.value === "poll" ? "poll" : "text_menu",
                        }))
                      }
                      className="w-full rounded-xl border border-line bg-surface px-3 py-2.5 text-xs text-fg focus:border-accent focus:outline-none"
                    >
                      <option value="text_menu">Menu Angka Teks (Universal)</option>
                      <option value="poll">WhatsApp Poll Interaktif</option>
                    </select>
                  </div>
                </div>

                {/* Multimedia Pembuka (Gambar / Video / Dokumen) */}
                <div className="rounded-xl border border-line bg-surface p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 text-xs font-medium text-fg">
                      <ImageIcon size={14} className="text-accent-bright" />
                      Multimedia Pembuka (Opsional — Gambar / Video / PDF)
                    </span>
                    <div className="flex items-center gap-2">
                      <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-line bg-ink-2 px-3 py-1 text-xs font-medium text-fg hover:border-accent">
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
                          className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-medium text-rose-700"
                        >
                          <X size={11} /> Hapus
                        </button>
                      )}
                    </div>
                  </div>
                  {config.fallbackMenuMediaUrl && (
                    <p className="mt-2 truncate font-mono text-[11px] text-fg-muted">
                      [{config.fallbackMenuMediaType ?? "image"}] {config.fallbackMenuMediaUrl}
                    </p>
                  )}
                </div>

                {/* Daftar Tombol (Maks 5) */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-fg">
                      Daftar Tombol ({config.fallbackButtons.length}/5)
                    </span>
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
                        className="inline-flex items-center gap-1 rounded-full border border-line bg-surface px-3 py-1 text-xs font-semibold text-fg hover:border-accent hover:text-accent-bright"
                      >
                        <Plus size={12} weight="bold" /> Tambah Tombol
                      </button>
                    )}
                  </div>

                  {config.fallbackButtons.map((btn, idx) => (
                    <div
                      key={btn.id}
                      className="space-y-2 rounded-xl border border-line bg-surface p-3"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-[11px] font-semibold text-fg-faint">
                          #{idx + 1}
                        </span>
                        <input
                          type="text"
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
                          className="min-w-[160px] flex-1 rounded-lg border border-line bg-ink-2 px-2.5 py-1.5 text-xs text-fg focus:border-accent focus:outline-none"
                        />
                        <select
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
                          className="rounded-lg border border-line bg-ink-2 px-2.5 py-1.5 text-xs text-fg focus:border-accent focus:outline-none"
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
                                fallbackButtons: p.fallbackButtons.filter((_, i) => i !== idx),
                              }))
                            }
                            aria-label="Hapus tombol"
                            className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-rose-600 hover:bg-rose-50"
                          >
                            <Trash size={14} />
                          </button>
                        )}
                      </div>

                      {btn.action === "open_url" && (
                        <input
                          type="url"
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
                          className="w-full rounded-lg border border-line bg-ink-2 px-2.5 py-1.5 text-xs text-fg focus:border-accent focus:outline-none"
                        />
                      )}

                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="text"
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
                          className="min-w-[200px] flex-1 rounded-lg border border-line bg-ink-2 px-2.5 py-1.5 text-xs text-fg focus:border-accent focus:outline-none"
                        />
                        {btn.action !== "escalate_operator" && (
                          <label className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-line bg-ink-2 px-2.5 py-1.5 text-[11px] font-medium text-fg hover:border-accent">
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
                        <div className="flex items-center justify-between gap-2 rounded-lg bg-ink-2 px-2.5 py-1 font-mono text-[10px] text-fg-muted">
                          <span className="truncate">
                            [{btn.mediaType ?? "image"}] {btn.mediaUrl}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setConfig((p) => ({
                                ...p,
                                fallbackButtons: p.fallbackButtons.map((x, i) =>
                                  i === idx ? { ...x, mediaUrl: null, mediaType: null } : x,
                                ),
                              }))
                            }
                            className="text-rose-600 hover:underline"
                          >
                            Hapus
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={!canManage || savingConfig}
              className="inline-flex items-center gap-2 rounded-full bg-accent px-5 py-2.5 text-sm font-semibold text-accent-ink hover:opacity-90 disabled:opacity-50"
            >
              {savingConfig ? <SpinnerGap size={16} className="animate-spin" /> : <Check size={16} weight="bold" />}
              Simpan Pengaturan AI
            </button>
          </div>
        </form>
      )}

      {tab === "kb" && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="space-y-5 lg:col-span-7">
            {canManage && (
              <form onSubmit={(e) => void addKnowledge(e)} className="space-y-3 rounded-2xl border border-line bg-surface p-5">
                <h3 className="font-display text-base font-semibold text-fg">Tambah Pengetahuan Baru</h3>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <input
                    type="text"
                    required
                    value={newTitle}
                    onChange={(e) => setNewTitle(e.target.value)}
                    placeholder="Judul (mis. Harga Paket)"
                    className="rounded-xl border border-line bg-ink-2 px-3 py-2 text-xs text-fg focus:border-accent focus:outline-none sm:col-span-2"
                  />
                  <input
                    type="text"
                    value={newCategory}
                    onChange={(e) => setNewCategory(e.target.value)}
                    placeholder="Kategori"
                    className="rounded-xl border border-line bg-ink-2 px-3 py-2 text-xs text-fg focus:border-accent focus:outline-none"
                  />
                </div>
                <input
                  type="text"
                  value={newKeywords}
                  onChange={(e) => setNewKeywords(e.target.value)}
                  placeholder="Kata kunci opsional (mis. harga, biaya, langganan)"
                  className="w-full rounded-xl border border-line bg-ink-2 px-3 py-2 text-xs text-fg focus:border-accent focus:outline-none"
                />
                <textarea
                  rows={4}
                  required
                  value={newContent}
                  onChange={(e) => setNewContent(e.target.value)}
                  placeholder="Tulis informasi FAQ, SOP, atau detail produk..."
                  className="w-full rounded-xl border border-line bg-ink-2 p-3 text-xs leading-relaxed text-fg focus:border-accent focus:outline-none"
                />
                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={addingEntry}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-accent px-4 py-2 text-xs font-semibold text-accent-ink hover:opacity-90 disabled:opacity-50"
                  >
                    <Plus size={14} weight="bold" />
                    Tambah ke Knowledge Base
                  </button>
                </div>
              </form>
            )}

            <div className="divide-y divide-line-soft rounded-2xl border border-line bg-surface">
              {entries.length === 0 ? (
                <p className="p-6 text-center text-xs text-fg-muted">
                  Belum ada entri Knowledge Base. Tambahkan FAQ atau SOP bisnis Anda di atas.
                </p>
              ) : (
                entries.map((item) => (
                  <div key={item.id} className="flex items-start justify-between gap-3 p-4">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="rounded-full bg-surface-2 px-2 py-0.5 font-mono text-[10px] font-medium text-fg-muted">
                          {item.category}
                        </span>
                        <h4 className="truncate text-sm font-semibold text-fg">{item.title}</h4>
                      </div>
                      <p className="mt-1 whitespace-pre-wrap text-xs leading-relaxed text-fg-muted">
                        {item.content}
                      </p>
                    </div>
                    {canManage && (
                      <button
                        type="button"
                        onClick={() => void removeKnowledge(item.id)}
                        className="shrink-0 rounded-lg p-1.5 text-fg-faint hover:bg-rose-50 hover:text-rose-600"
                        title="Hapus"
                      >
                        <Trash size={15} />
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Playground */}
          <div className="lg:col-span-5">
            <div className="rounded-2xl border border-line bg-surface p-5">
              <div className="flex items-center gap-2">
                <Lightning size={16} weight="fill" className="text-accent-bright" />
                <h3 className="font-display text-base font-semibold text-fg">
                  Simulasi AI (Test Playground)
                </h3>
              </div>
              <p className="mt-1 text-xs text-fg-muted">
                Uji bagaimana Gemini menjawab pertanyaan pelanggan berdasarkan Knowledge Base Anda.
              </p>

              <form onSubmit={(e) => void runPlayground(e)} className="mt-4 flex gap-2">
                <input
                  type="text"
                  value={testQuestion}
                  onChange={(e) => setTestQuestion(e.target.value)}
                  placeholder="Tanya sesuatu seperti pelanggan..."
                  className="min-w-0 flex-1 rounded-xl border border-line bg-ink-2 px-3 py-2 text-xs text-fg focus:border-accent focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={!testQuestion.trim() || testing}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-accent px-3.5 py-2 text-xs font-semibold text-accent-ink hover:opacity-90 disabled:opacity-50"
                >
                  {testing ? <SpinnerGap size={14} className="animate-spin" /> : <PaperPlaneTilt size={14} weight="fill" />}
                  Uji
                </button>
              </form>

              {testResult && (
                <div className="mt-4 space-y-2.5 rounded-xl border border-line bg-ink-2 p-3.5 text-xs">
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
            </div>
          </div>
        </div>
      )}

      {tab === "leads" && (
        <div className="overflow-hidden rounded-2xl border border-line bg-surface">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line px-5 py-4">
            <div>
              <h2 className="font-display text-base font-semibold text-fg">
                Calon Pelanggan (Marketing Leads dari AI)
              </h2>
              <p className="mt-1 text-xs text-fg-muted">
                Data calon pelanggan yang otomatis tersimpan saat pelanggan mengisi format penawaran marketing.
              </p>
            </div>
            <a
              href="/api/inbox/export?type=leads"
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-1.5 text-xs font-semibold text-fg transition-colors hover:border-accent"
            >
              <DownloadSimple size={14} /> Export CSV
            </a>
          </div>
          {leads.length === 0 ? (
            <p className="p-8 text-center text-xs text-fg-muted">
              Belum ada data leads masuk. Saat pelanggan tertarik dengan harga/paket, AI akan mengirimkan form dan menyimpannya di sini.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-line bg-ink-2 font-mono text-[10px] uppercase tracking-wider text-fg-faint">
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
                    <tr key={l.id} className="hover:bg-surface-2/50">
                      <td className="px-4 py-3 font-semibold text-fg">{l.name || "—"}</td>
                      <td className="px-4 py-3 text-fg-muted">
                        <div>{l.phone || "—"}</div>
                        {l.email && <div className="font-mono text-[11px]">{l.email}</div>}
                      </td>
                      <td className="px-4 py-3 text-fg-muted">
                        <div className="font-medium text-fg">{l.company || "—"}</div>
                        {l.need && <div className="text-[11px]">{l.need}</div>}
                      </td>
                      <td className="px-4 py-3 font-mono text-[11px] text-fg-faint">{l.channelType}</td>
                      <td className="px-4 py-3">
                        <select
                          aria-label="Status lead"
                          value={l.status}
                          onChange={async (e) => {
                            const next = e.target.value;
                            setLeads((prev) => prev.map((x) => (x.id === l.id ? { ...x, status: next } : x)));
                            await fetch("/api/inbox/leads", {
                              method: "PATCH",
                              headers: { "Content-Type": "application/json" },
                              body: JSON.stringify({ id: l.id, status: next }),
                            });
                          }}
                          className="rounded-lg border border-line bg-ink-2 px-2 py-1 text-xs font-medium text-fg focus:border-accent focus:outline-none"
                        >
                          <option value="new">New</option>
                          <option value="contacted">Contacted</option>
                          <option value="qualified">Qualified</option>
                          <option value="closed">Closed</option>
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

      {tab === "usage" && (
        <div className="space-y-6">
          <div className="rounded-2xl border border-line bg-surface p-6">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-base font-semibold text-fg">Ringkasan Token & Estimasi Billing AI</h2>
                <p className="text-xs text-fg-muted">
                  Akumulasi token input/output dan estimasi biaya untuk keperluan billing.
                </p>
              </div>
              <span className="rounded-full bg-accent/10 px-3 py-1 font-mono text-xs font-semibold text-accent-bright">
                Total Est. Rp {(usage?.estimatedCostIdr ?? 0).toLocaleString("id-ID")} (${(usage?.estimatedCostUsd ?? 0).toFixed(4)})
              </span>
            </div>

            {!usage || usage.byFeature.length === 0 ? (
              <p className="text-xs text-fg-muted">Belum ada pemakaian AI yang tercatat.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-line bg-ink-2 font-mono text-[10px] uppercase tracking-wider text-fg-faint">
                    <tr>
                      <th className="px-3 py-2.5">Fitur</th>
                      <th className="px-3 py-2.5">Model</th>
                      <th className="px-3 py-2.5 text-right">Calls</th>
                      <th className="px-3 py-2.5 text-right">Token In</th>
                      <th className="px-3 py-2.5 text-right">Token Out</th>
                      <th className="px-3 py-2.5 text-right">Total Token</th>
                      <th className="px-3 py-2.5 text-right">Est. Biaya</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line-soft">
                    {usage.byFeature.map((row) => (
                      <tr key={`${row.feature}-${row.model}`} className="hover:bg-surface-2/50">
                        <td className="px-3 py-2.5 font-mono text-[11px] font-semibold text-fg">{row.feature}</td>
                        <td className="px-3 py-2.5 font-mono text-[11px] text-fg-muted">{row.model}</td>
                        <td className="bk-tabular px-3 py-2.5 text-right font-mono">{row.calls.toLocaleString("id-ID")}</td>
                        <td className="bk-tabular px-3 py-2.5 text-right font-mono">{row.promptTokens.toLocaleString("id-ID")}</td>
                        <td className="bk-tabular px-3 py-2.5 text-right font-mono">{row.candidatesTokens.toLocaleString("id-ID")}</td>
                        <td className="bk-tabular px-3 py-2.5 text-right font-mono font-semibold text-fg">{row.totalTokens.toLocaleString("id-ID")}</td>
                        <td className="bk-tabular px-3 py-2.5 text-right font-mono text-fg-muted">
                          Rp {row.estimatedCostIdr.toLocaleString("id-ID")}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="rounded-2xl border border-line bg-surface p-6">
            <h2 className="mb-1 font-display text-base font-semibold text-fg">Histori Pesan & Pemanggilan AI Terbaru</h2>
            <p className="mb-4 text-xs text-fg-muted">
              50 pemanggilan LLM terakhir beserta cuplikan pesan masuk, balasan AI, dan rincian token in/out.
            </p>
            {!usage?.recentLogs || usage.recentLogs.length === 0 ? (
              <div className="rounded-xl border border-dashed border-line p-8 text-center text-xs text-fg-muted">
                Belum ada histori pesan AI / LLM yang tercatat.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-line bg-ink-2 font-mono text-[10px] uppercase tracking-wider text-fg-faint">
                    <tr>
                      <th className="px-3 py-2.5">Waktu</th>
                      <th className="px-3 py-2.5">Fitur / Subjek</th>
                      <th className="px-3 py-2.5">Pesan Masuk & Balasan AI</th>
                      <th className="px-3 py-2.5 text-right">Token In</th>
                      <th className="px-3 py-2.5 text-right">Token Out</th>
                      <th className="px-3 py-2.5 text-right">Est. Biaya</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line-soft">
                    {usage.recentLogs.map((log) => (
                      <tr key={log.id} className="align-top hover:bg-surface-2/50">
                        <td className="whitespace-nowrap px-3 py-2.5 font-mono text-[11px] text-fg-faint">
                          <div>{new Date(log.createdAt).toLocaleString("id-ID")}</div>
                          <div className={log.status === "error" ? "text-rose-600" : "text-emerald-700"}>
                            {log.status} · {log.latencyMs}ms
                          </div>
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="font-mono text-[11px] font-semibold text-fg">{log.feature}</div>
                          <div className="text-[11px] text-fg-muted">
                            {log.contactName || log.userName || "—"}
                          </div>
                        </td>
                        <td className="max-w-md px-3 py-2.5">
                          {log.inputPreview && (
                            <p className="line-clamp-2 text-[11px] text-fg">
                              <span className="font-semibold text-fg-muted">In:</span> {log.inputPreview}
                            </p>
                          )}
                          {log.outputPreview && (
                            <p className="mt-1 line-clamp-2 text-[11px] text-fg-muted">
                              <span className="font-semibold text-accent-bright">Out:</span> {log.outputPreview}
                            </p>
                          )}
                          {!log.inputPreview && !log.outputPreview && (
                            <span className="text-[11px] text-fg-faint">{log.errorMessage || "—"}</span>
                          )}
                        </td>
                        <td className="bk-tabular whitespace-nowrap px-3 py-2.5 text-right font-mono">
                          {log.promptTokens.toLocaleString("id-ID")}
                        </td>
                        <td className="bk-tabular whitespace-nowrap px-3 py-2.5 text-right font-mono">
                          {log.candidatesTokens.toLocaleString("id-ID")}
                        </td>
                        <td className="bk-tabular whitespace-nowrap px-3 py-2.5 text-right font-mono text-fg-muted">
                          <div>Rp {log.estimatedCostIdr.toLocaleString("id-ID")}</div>
                          <div className="text-[10px] text-fg-faint">${log.estimatedCostUsd.toFixed(5)}</div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {tab === "rules" && <BotRulePanel initialRules={initialRules} />}
    </div>
  );
}
