"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  ArrowsClockwise,
  CheckCircle,
  Info,
  WarningCircle,
} from "@phosphor-icons/react";
import { RefreshButton } from "@/components/ui/RefreshButton";

interface AiUsageLogItem {
  id: string;
  feature: string;
  model: string;
  promptTokens: number;
  candidatesTokens: number;
  totalTokens: number;
  latencyMs: number;
  status: string;
  errorMessage: string | null;
  inputPreview: string | null;
  outputPreview: string | null;
  conversationId: string | null;
  contactName: string | null;
  userName: string | null;
  createdAt: string;
  estimatedCostUsd?: number;
  estimatedCostIdr?: number;
}

interface AiUsageSummary {
  canViewCost?: boolean;
  accountContext?: {
    isDemo: boolean;
    trialEndsAt: string | null;
    trialExpired: boolean;
  };
  dailyAiQuota?: {
    used: number;
    max: number;
  } | null;
  totalCalls: number;
  totalPromptTokens: number;
  totalCandidatesTokens: number;
  totalTokens: number;
  estimatedCostUsd: number | null;
  estimatedCostIdr: number | null;
  byFeature: Array<{
    feature: string;
    model: string;
    calls: number;
    promptTokens: number;
    candidatesTokens: number;
    totalTokens: number;
    estimatedCostUsd?: number;
    estimatedCostIdr?: number;
  }>;
  dailyBreakdown?: Array<{
    date: string;
    calls: number;
    promptTokens: number;
    candidatesTokens: number;
    totalTokens: number;
    estimatedCostUsd?: number;
    estimatedCostIdr?: number;
  }>;
  pagination?: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
  };
  recentLogs?: AiUsageLogItem[];
  pricingNotice?: {
    changeId: string;
    scope: "global" | "tenant" | "model";
    summaryText: string;
    createdAt: string;
  } | null;
  spendCap?: {
    exceeded: boolean;
    capIdr?: number | null;
    platformCapIdr?: number | null;
    tenantCapIdr?: number | null;
    spentIdr?: number;
    remainingIdr?: number | null;
    percentUsed: number;
    month: string;
    updatedAt?: string | null;
  } | null;
}

const FEATURE_LABELS: Record<string, string> = {
  auto_reply: "Auto-Reply",
  playground: "Playground",
  template_generate: "Template Generator",
  campaign_generate: "Broadcast Generator",
  system_prompt_generate: "System Prompt Generator",
  chat_audit: "Chat Audit",
};

const FEATURE_DESCRIPTIONS: Record<string, string> = {
  auto_reply:
    "Balasan otomatis AI ke chat masuk pelanggan berdasarkan Knowledge Base.",
  playground:
    "Uji coba simulasi jawaban AI dari dashboard (tidak dikirim ke pelanggan).",
  template_generate:
    "Pembuatan draf balasan cepat atau template pesan dengan bantuan AI.",
  campaign_generate:
    "Pembuatan draf teks broadcast atau campaign promosi dengan bantuan AI.",
  system_prompt_generate:
    "Pembuatan instruksi persona atau system prompt asisten AI secara otomatis.",
  chat_audit:
    "Analisis kualitas percakapan dan ringkasan performa agen dengan AI.",
};

function formatFeatureLabel(feature: string): string {
  return FEATURE_LABELS[feature] ?? feature.replaceAll("_", " ");
}

function getFeatureDescription(feature: string): string | null {
  return FEATURE_DESCRIPTIONS[feature] ?? null;
}

function formatRupiah(amount: number): string {
  return `Rp ${Math.round(amount).toLocaleString("id-ID")}`;
}

export function AiUsagePanel({
  canViewCost = false,
  showHeader = false,
}: {
  canViewCost?: boolean;
  showHeader?: boolean;
}) {
  const [usage, setUsage] = useState<AiUsageSummary | null>(null);
  const [todayWib] = useState(() => new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10));
  const [usagePeriod, setUsagePeriod] = useState<"daily" | "monthly" | "custom" | "all">("monthly");
  const [usageDate, setUsageDate] = useState(todayWib);
  const [usageMonth, setUsageMonth] = useState(todayWib.slice(0, 7));
  const [usageStartDate, setUsageStartDate] = useState(todayWib);
  const [usageEndDate, setUsageEndDate] = useState(todayWib);
  const [usageFeature, setUsageFeature] = useState("all");
  const [usageStatus, setUsageStatus] = useState<"all" | "success" | "error">("all");
  const [usageSearchInput, setUsageSearchInput] = useState("");
  const [usageSearch, setUsageSearch] = useState("");
  const [usagePage, setUsagePage] = useState(1);
  const [usagePageSize, setUsagePageSize] = useState(20);
  const [initialLoading, setInitialLoading] = useState(true);
  const [usageLoading, setUsageLoading] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [reloadNonce, setReloadNonce] = useState(0);
  const [ackPricingLoading, setAckPricingLoading] = useState(false);
  const [editingSpendCap, setEditingSpendCap] = useState(false);
  const [spendCapInput, setSpendCapInput] = useState("");
  const [spendCapSaving, setSpendCapSaving] = useState(false);
  const [spendCapError, setSpendCapError] = useState("");
  const [spendCapMsg, setSpendCapMsg] = useState("");

  const effectiveCanViewCost = canViewCost && (usage?.canViewCost ?? canViewCost);
  const isDemo = Boolean(usage?.accountContext?.isDemo);
  const dailyQuota = usage?.dailyAiQuota ?? null;
  const dailyPercent =
    dailyQuota && dailyQuota.max > 0
      ? Math.min(100, Math.round((dailyQuota.used / dailyQuota.max) * 100))
      : 0;
  const dailyExhausted = Boolean(dailyQuota && dailyQuota.used >= dailyQuota.max);
  const dailyRemaining = dailyQuota ? Math.max(0, dailyQuota.max - dailyQuota.used) : 0;

  const trialEndsLabel = usage?.accountContext?.trialEndsAt
    ? new Intl.DateTimeFormat("id-ID", {
        day: "numeric",
        month: "long",
        year: "numeric",
        timeZone: "Asia/Jakarta",
      }).format(new Date(usage.accountContext.trialEndsAt))
    : null;

  const hasActiveFilter =
    usagePeriod !== "monthly" ||
    usageDate !== todayWib ||
    usageMonth !== todayWib.slice(0, 7) ||
    usageFeature !== "all" ||
    usageStatus !== "all" ||
    usageSearch !== "";

  const resetFilters = useCallback(() => {
    setUsageLoading(true);
    setUsagePeriod("monthly");
    setUsageDate(todayWib);
    setUsageMonth(todayWib.slice(0, 7));
    setUsageStartDate(todayWib);
    setUsageEndDate(todayWib);
    setUsageFeature("all");
    setUsageStatus("all");
    setUsageSearchInput("");
    setUsageSearch("");
    setUsagePage(1);
  }, [todayWib]);

  const handleRefresh = useCallback(() => {
    setLoadError("");
    setUsageLoading(true);
    setReloadNonce((n) => n + 1);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const qs = new URLSearchParams({
      period: usagePeriod,
      date: usageDate,
      month: usageMonth,
      startDate: usageStartDate,
      endDate: usageEndDate,
      feature: usageFeature,
      status: usageStatus,
      search: usageSearch,
      page: String(usagePage),
      pageSize: String(usagePageSize),
    });
    fetch(`/api/bot/ai-usage?${qs.toString()}`)
      .then((r) =>
        r.json().then((json) => ({
          ok: r.ok,
          json: json as { ok?: boolean; error?: string; data?: AiUsageSummary },
        })),
      )
      .then(({ ok, json }) => {
        if (cancelled) return;
        if (!ok || !json?.ok || !json.data) {
          setLoadError(json?.error ?? "Gagal memuat data pemakaian AI.");
          return;
        }
        setUsage(json.data);
        setLoadError("");
      })
      .catch(() => {
        if (!cancelled) {
          setLoadError("Tidak dapat menghubungi server. Periksa koneksi lalu coba lagi.");
        }
      })
      .finally(() => {
        if (!cancelled) {
          setInitialLoading(false);
          setUsageLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [
    usagePeriod,
    usageDate,
    usageMonth,
    usageStartDate,
    usageEndDate,
    usageFeature,
    usageStatus,
    usageSearch,
    usagePage,
    usagePageSize,
    reloadNonce,
  ]);

  if (initialLoading) {
    return (
      <div className="space-y-6" aria-busy="true" aria-label="Memuat data pemakaian AI">
        {showHeader && (
          <div className="space-y-2">
            <div className="h-7 w-64 animate-pulse rounded-lg bg-surface-2" />
            <div className="h-4 w-full max-w-xl animate-pulse rounded-lg bg-surface-2" />
          </div>
        )}
        <div className="h-28 animate-pulse rounded-2xl border border-line bg-ink-2" />
        <div className={`grid gap-4 ${canViewCost ? "sm:grid-cols-2 xl:grid-cols-4" : "sm:grid-cols-3"}`}>
          {[0, 1, 2, ...(canViewCost ? [3] : [])].map((idx) => (
            <div key={idx} className="h-24 animate-pulse rounded-2xl border border-line bg-ink-2" />
          ))}
        </div>
        <div className="h-16 animate-pulse rounded-2xl border border-line bg-ink-2" />
        <div className="h-64 animate-pulse rounded-2xl border border-line bg-ink-2" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {showHeader && (
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-2xl">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="font-display text-2xl font-bold tracking-tight text-fg">
                Penggunaan &amp; Token AI
              </h1>
              {isDemo && (
                <span className="inline-flex items-center rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-800">
                  Demo 14 Hari
                </span>
              )}
            </div>
            <p className="mt-1.5 text-sm leading-relaxed text-fg-muted">
              {isDemo
                ? "Pantau kuota harian Auto-Reply AI, konsumsi token, dan histori respons lintas fitur selama masa demo gratis."
                : "Pantau konsumsi token, latensi, status pemanggilan AI lintas fitur (Auto-Reply, Chat Audit, Template, Playground), serta rekap harian."}
            </p>
          </div>
          {isDemo && (
            <Link
              href="/langganan"
              className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-emerald-700 px-4 py-2 text-xs font-semibold text-white transition hover:bg-emerald-800"
            >
              Lihat Paket Berbayar
              <ArrowRight size={13} weight="bold" />
            </Link>
          )}
        </div>
      )}

      {loadError && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-900"
        >
          <div className="flex items-center gap-2">
            <WarningCircle size={18} weight="fill" className="shrink-0 text-rose-600" />
            <span>{loadError}</span>
          </div>
          <button
            type="button"
            onClick={handleRefresh}
            className="inline-flex items-center gap-1.5 rounded-xl border border-rose-300 bg-white px-3 py-1.5 text-xs font-semibold text-rose-800 transition hover:bg-rose-100"
          >
            <ArrowsClockwise size={13} weight="bold" />
            Coba lagi
          </button>
        </div>
      )}

      {/* Notifikasi penyesuaian tarif — hanya untuk tenant berbayar */}
      {effectiveCanViewCost && !isDemo && usage?.pricingNotice && (
        <div className="flex flex-col gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-display text-sm font-semibold text-amber-950">
                Penyesuaian Tarif Layanan AI
              </span>
              <span className="rounded-full border border-amber-200 bg-amber-100 px-2 py-0.5 font-mono text-[10px] font-medium text-amber-900">
                {new Date(usage.pricingNotice.createdAt).toLocaleDateString("id-ID", {
                  day: "2-digit",
                  month: "short",
                  year: "numeric",
                })}
              </span>
            </div>
            <p className="text-xs text-amber-900">{usage.pricingNotice.summaryText}</p>
            <p className="text-[11px] text-amber-800">
              Pemakaian dan tagihan yang sudah tercatat sebelumnya tetap terkunci pada tarif saat itu dan tidak berubah.
            </p>
          </div>
          <button
            type="button"
            disabled={ackPricingLoading}
            onClick={async () => {
              const changeId = usage.pricingNotice?.changeId;
              if (!changeId) return;
              setAckPricingLoading(true);
              try {
                const res = await fetch("/api/bot/ai-usage/ack-pricing", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ changeId }),
                });
                if (res.ok) {
                  setUsage((prev) => (prev ? { ...prev, pricingNotice: null } : prev));
                }
              } finally {
                setAckPricingLoading(false);
              }
            }}
            className="shrink-0 rounded-xl border border-amber-300 bg-white px-3.5 py-2 text-xs font-semibold text-amber-950 transition hover:bg-amber-100 disabled:opacity-50"
          >
            {ackPricingLoading ? "Menyimpan..." : "Saya Mengerti"}
          </button>
        </div>
      )}

      {/* Panel Status Demo 14 Hari — fokus pada kuota harian, bukan tagihan */}
      {isDemo && (
        <section
          aria-label="Status kuota AI akun demo"
          className="rounded-2xl border border-line bg-surface p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
        >
          <div className={`grid gap-6 ${effectiveCanViewCost && usage?.spendCap ? "lg:grid-cols-12" : ""}`}>
            <div className={effectiveCanViewCost && usage?.spendCap ? "lg:col-span-7" : ""}>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="font-display text-base font-semibold text-fg">
                  Kuota Auto-Reply AI Hari Ini
                </h2>
                {dailyQuota && (
                  <p className="bk-tabular font-mono text-sm font-semibold text-fg">
                    {dailyQuota.used.toLocaleString("id-ID")} / {dailyQuota.max.toLocaleString("id-ID")}
                    <span className="ml-2 text-xs font-normal text-fg-faint">
                      ({dailyPercent}%)
                    </span>
                  </p>
                )}
              </div>

              {dailyQuota && (
                <div className="mt-3 h-2.5 w-full overflow-hidden rounded-full bg-surface-2">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      dailyExhausted
                        ? "bg-amber-500"
                        : dailyPercent >= 80
                          ? "bg-amber-500"
                          : "bg-emerald-600"
                    }`}
                    style={{ width: `${dailyPercent}%` }}
                  />
                </div>
              )}

              <p className="mt-2.5 text-xs leading-relaxed text-fg-muted">
                {dailyExhausted ? (
                  <>
                    Kuota harian sudah terpakai penuh. Balasan otomatis sementara beralih ke{" "}
                    <strong className="font-semibold text-fg">bot keyword &amp; menu non-AI</strong>{" "}
                    dan akan aktif kembali pukul <strong className="font-semibold text-fg">00:00 WIB</strong>.
                  </>
                ) : dailyQuota ? (
                  <>
                    Tersisa{" "}
                    <strong className="bk-tabular font-semibold text-fg">
                      {dailyRemaining.toLocaleString("id-ID")} balasan AI
                    </strong>{" "}
                    hari ini (reset otomatis 00:00 WIB). Setelah tercapai, sistem beralih ke bot keyword &amp; menu non-AI tanpa batas chat bulanan.
                  </>
                ) : (
                  "Kuota harian Auto-Reply AI selama masa demo adalah 50 balasan/hari (reset 00:00 WIB). Saat tercapai, sistem beralih ke bot keyword & menu non-AI."
                )}
              </p>
            </div>

            {effectiveCanViewCost && usage?.spendCap && (
              <div className="flex flex-col justify-between gap-3 border-t border-line-soft pt-4 lg:col-span-5 lg:border-l lg:border-t-0 lg:pl-6 lg:pt-0">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-fg">
                      <Info size={14} weight="fill" className="text-fg-faint" />
                      Proteksi Sistem · Tidak Ditagih
                    </span>
                    <span className="bk-tabular rounded-full bg-surface-2 px-2 py-0.5 font-mono text-[11px] font-semibold text-fg-muted">
                      {usage.spendCap.percentUsed}%
                    </span>
                  </div>
                  <p className="bk-tabular mt-1.5 text-xs text-fg-muted">
                    {usage.spendCap.capIdr != null ? (
                      <>
                        Simulasi{" "}
                        <strong className="font-semibold text-fg">
                          {formatRupiah(usage.spendCap.spentIdr ?? 0)}
                        </strong>{" "}
                        dari batas proteksi {formatRupiah(usage.spendCap.capIdr)} bulan{" "}
                        {usage.spendCap.month}.
                      </>
                    ) : (
                      <>
                        Simulasi{" "}
                        <strong className="font-semibold text-fg">
                          {formatRupiah(usage.spendCap.spentIdr ?? 0)}
                        </strong>{" "}
                        pada bulan {usage.spendCap.month}.
                      </>
                    )}
                  </p>
                  {usage.spendCap.capIdr != null && (
                    <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-surface-2">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${
                          usage.spendCap.exceeded
                            ? "bg-rose-500"
                            : usage.spendCap.percentUsed >= 80
                              ? "bg-amber-500"
                              : "bg-slate-400"
                        }`}
                        style={{ width: `${Math.min(100, usage.spendCap.percentUsed)}%` }}
                      />
                    </div>
                  )}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-fg-faint">
                  <span>
                    {trialEndsLabel
                      ? usage.accountContext?.trialExpired
                        ? `Demo berakhir ${trialEndsLabel}`
                        : `Gratis s/d ${trialEndsLabel}`
                      : "Biaya API ditanggung platform"}
                  </span>
                  <span className="font-mono">
                    {usage.spendCap.updatedAt
                      ? `Sync ${new Date(usage.spendCap.updatedAt).toLocaleTimeString("id-ID", {
                          hour: "2-digit",
                          minute: "2-digit",
                        })} WIB`
                      : "Menunggu sync"}
                  </span>
                </div>
              </div>
            )}
          </div>
        </section>
      )}

      {/* Spend Cap Card — khusus tenant berbayar */}
      {!isDemo && usage?.spendCap && (usage.spendCap.exceeded || effectiveCanViewCost) && (
        <div
          className={`rounded-2xl border p-5 ${
            usage.spendCap.exceeded
              ? "border-rose-200 bg-rose-50"
              : usage.spendCap.percentUsed >= 80
                ? "border-amber-200 bg-amber-50"
                : "border-line bg-surface"
          }`}
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="font-display text-sm font-semibold text-fg">
                {usage.spendCap.exceeded
                  ? "Batas Pemakaian AI Bulanan (Spend Cap) Tercapai"
                  : `Spend Cap AI Bulan ${usage.spendCap.month}`}
              </p>
              <p className="mt-1 text-xs text-fg-muted">
                {usage.spendCap.exceeded
                  ? "Pemanggilan AI baru dijeda sementara hingga bulan berikutnya atau hingga batas dinaikkan."
                  : effectiveCanViewCost && usage.spendCap.capIdr != null
                    ? `Terpakai ${formatRupiah(usage.spendCap.spentIdr ?? 0)} dari batas ${formatRupiah(usage.spendCap.capIdr)} (${usage.spendCap.percentUsed}%). Sisa: ${formatRupiah(usage.spendCap.remainingIdr ?? 0)}.`
                    : effectiveCanViewCost
                      ? `Terpakai ${formatRupiah(usage.spendCap.spentIdr ?? 0)} (tanpa batas platform; Anda dapat menetapkan batas mandiri).`
                      : `Penggunaan bulan ini mencapai ${usage.spendCap.percentUsed}% dari batas bulanan.`}
              </p>
              <p className="mt-1.5 font-mono text-[11px] text-fg-faint">
                {usage.spendCap.updatedAt
                  ? `Terakhir diperbarui: ${new Date(usage.spendCap.updatedAt).toLocaleString("id-ID")}`
                  : "Menunggu sinkronisasi cron"}
              </p>
            </div>
            <div className="flex items-center gap-2.5">
              {usage.spendCap.capIdr != null && (
                <span className="bk-tabular font-mono text-sm font-semibold text-fg">
                  {usage.spendCap.percentUsed}%
                </span>
              )}
              {effectiveCanViewCost && (
                <button
                  type="button"
                  onClick={() => {
                    setSpendCapError("");
                    setSpendCapMsg("");
                    setSpendCapInput(
                      usage.spendCap?.tenantCapIdr != null
                        ? String(usage.spendCap.tenantCapIdr)
                        : usage.spendCap?.capIdr != null
                          ? String(usage.spendCap.capIdr)
                          : "500000",
                    );
                    setEditingSpendCap((v) => !v);
                  }}
                  className="rounded-xl border border-line bg-white px-3 py-1.5 text-xs font-semibold text-fg transition hover:border-accent-bright"
                >
                  {editingSpendCap ? "Tutup" : "Atur Spend Cap"}
                </button>
              )}
            </div>
          </div>
          {usage.spendCap.capIdr != null && (
            <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-surface-2">
              <div
                className={`h-full rounded-full transition-all duration-300 ${
                  usage.spendCap.exceeded
                    ? "bg-rose-600"
                    : usage.spendCap.percentUsed >= 80
                      ? "bg-amber-500"
                      : "bg-emerald-600"
                }`}
                style={{ width: `${Math.min(100, usage.spendCap.percentUsed)}%` }}
              />
            </div>
          )}

          {effectiveCanViewCost && editingSpendCap && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setSpendCapError("");
                setSpendCapMsg("");
                setSpendCapSaving(true);
                try {
                  const res = await fetch("/api/bot/ai-usage/spend-cap", {
                    method: "PUT",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      monthlySpendCapIdr: spendCapInput.trim() ? Number(spendCapInput) : null,
                    }),
                  });
                  const json = (await res.json()) as {
                    ok?: boolean;
                    error?: string;
                    data?: AiUsageSummary["spendCap"];
                  };
                  if (!res.ok || !json.ok || !json.data) {
                    setSpendCapError(json.error ?? "Gagal menyimpan Spend Cap");
                    return;
                  }
                  setUsage((prev) => (prev ? { ...prev, spendCap: json.data } : prev));
                  setSpendCapMsg("Spend Cap bulanan berhasil diperbarui.");
                  setEditingSpendCap(false);
                } catch {
                  setSpendCapError("Gagal menghubungi server");
                } finally {
                  setSpendCapSaving(false);
                }
              }}
              className="mt-4 flex flex-wrap items-end gap-2 border-t border-line pt-4"
            >
              <div>
                <label
                  htmlFor="spend-cap-input"
                  className="mb-1 block text-xs font-medium text-fg-muted"
                >
                  Batas Spend Cap Bulanan (Rp)
                  {usage.spendCap.platformCapIdr != null &&
                    ` · Maks. Platform ${formatRupiah(usage.spendCap.platformCapIdr)}`}
                </label>
                <input
                  id="spend-cap-input"
                  type="number"
                  min={10000}
                  max={usage.spendCap.platformCapIdr ?? undefined}
                  step={10000}
                  value={spendCapInput}
                  onChange={(e) => setSpendCapInput(e.target.value)}
                  placeholder="Contoh: 250000"
                  className="w-56 rounded-xl border border-line bg-white px-3 py-2 font-mono text-xs text-fg focus:border-accent-bright focus:outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={spendCapSaving}
                className="rounded-xl bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-emerald-800 disabled:opacity-50"
              >
                {spendCapSaving ? "Menyimpan..." : "Simpan"}
              </button>
              {usage.spendCap.tenantCapIdr != null && (
                <button
                  type="button"
                  disabled={spendCapSaving}
                  onClick={async () => {
                    setSpendCapError("");
                    setSpendCapMsg("");
                    setSpendCapSaving(true);
                    try {
                      const res = await fetch("/api/bot/ai-usage/spend-cap", {
                        method: "PUT",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ monthlySpendCapIdr: null }),
                      });
                      const json = (await res.json()) as {
                        ok?: boolean;
                        data?: AiUsageSummary["spendCap"];
                      };
                      if (res.ok && json.ok && json.data) {
                        setUsage((prev) => (prev ? { ...prev, spendCap: json.data } : prev));
                        setSpendCapMsg("Spend Cap dikembalikan ke default platform.");
                        setEditingSpendCap(false);
                      }
                    } finally {
                      setSpendCapSaving(false);
                    }
                  }}
                  className="rounded-xl border border-line bg-white px-3 py-2 text-xs font-medium text-fg-muted transition hover:text-fg"
                >
                  Reset ke Default
                </button>
              )}
              {spendCapError && <p className="w-full text-xs text-rose-700">{spendCapError}</p>}
            </form>
          )}
          {spendCapMsg && (
            <p className="mt-2 inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700">
              <CheckCircle size={14} weight="fill" />
              {spendCapMsg}
            </p>
          )}
        </div>
      )}

      {/* Ringkasan KPI */}
      <div
        className={`grid gap-4 ${
          effectiveCanViewCost ? "sm:grid-cols-2 xl:grid-cols-4" : "sm:grid-cols-3"
        }`}
      >
        <div className="rounded-2xl border border-line bg-surface p-4">
          <p className="text-xs font-medium text-fg-muted">Total Panggilan AI</p>
          <p className="bk-tabular mt-1.5 font-display text-2xl font-bold tracking-tight text-fg">
            {(usage?.totalCalls ?? 0).toLocaleString("id-ID")}
          </p>
        </div>
        <div className="rounded-2xl border border-line bg-surface p-4">
          <p className="text-xs font-medium text-fg-muted">Total Token</p>
          <p className="bk-tabular mt-1.5 font-display text-2xl font-bold tracking-tight text-fg">
            {(usage?.totalTokens ?? 0).toLocaleString("id-ID")}
          </p>
        </div>
        <div className="rounded-2xl border border-line bg-surface p-4">
          <p className="text-xs font-medium text-fg-muted">Token In / Out</p>
          <p className="bk-tabular mt-2 font-display text-lg font-bold tracking-tight text-fg">
            {(usage?.totalPromptTokens ?? 0).toLocaleString("id-ID")}
            <span className="mx-1.5 font-normal text-fg-faint">/</span>
            {(usage?.totalCandidatesTokens ?? 0).toLocaleString("id-ID")}
          </p>
        </div>
        {effectiveCanViewCost && (
          <div
            className={`rounded-2xl border p-4 ${
              isDemo
                ? "border-line bg-ink-2"
                : "border-emerald-200 bg-emerald-50/60"
            }`}
          >
            <p className="text-xs font-medium text-fg-muted">
              {isDemo ? "Biaya Referensi (Simulasi)" : "Est. Biaya Periode Ini"}
            </p>
            <p className="bk-tabular mt-1.5 font-display text-2xl font-bold tracking-tight text-fg">
              {formatRupiah(usage?.estimatedCostIdr ?? 0)}
            </p>
            <p className="bk-tabular mt-0.5 font-mono text-[11px] text-fg-faint">
              ${(usage?.estimatedCostUsd ?? 0).toFixed(4)}
              {isDemo ? " · Gratis selama demo" : ""}
            </p>
          </div>
        )}
      </div>

      {/* Filter Bar */}
      <div className="rounded-2xl border border-line bg-surface p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div
            className="flex flex-wrap items-center gap-1.5"
            role="group"
            aria-label="Filter periode pemakaian AI"
          >
            {(
              [
                { id: "daily", label: "Harian" },
                { id: "monthly", label: "Bulanan" },
                { id: "custom", label: "Rentang Tanggal" },
                { id: "all", label: "Semua Waktu" },
              ] as const
            ).map((p) => (
              <button
                key={p.id}
                type="button"
                aria-pressed={usagePeriod === p.id}
                onClick={() => {
                  setUsageLoading(true);
                  setUsagePeriod(p.id);
                  setUsagePage(1);
                }}
                className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                  usagePeriod === p.id
                    ? "bg-emerald-700 text-white"
                    : "bg-surface-2 text-fg-muted hover:text-fg"
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {usagePeriod === "daily" && (
              <input
                type="date"
                aria-label="Pilih tanggal"
                value={usageDate}
                onChange={(e) => {
                  setUsageLoading(true);
                  setUsageDate(e.target.value);
                  setUsagePage(1);
                }}
                className="rounded-xl border border-line bg-ink-2 px-3 py-1.5 text-xs text-fg focus:border-accent-bright focus:outline-none"
              />
            )}
            {usagePeriod === "monthly" && (
              <input
                type="month"
                aria-label="Pilih bulan"
                value={usageMonth}
                onChange={(e) => {
                  setUsageLoading(true);
                  setUsageMonth(e.target.value);
                  setUsagePage(1);
                }}
                className="rounded-xl border border-line bg-ink-2 px-3 py-1.5 text-xs text-fg focus:border-accent-bright focus:outline-none"
              />
            )}
            {usagePeriod === "custom" && (
              <div className="flex items-center gap-1.5">
                <input
                  type="date"
                  aria-label="Tanggal mulai"
                  value={usageStartDate}
                  onChange={(e) => {
                    setUsageLoading(true);
                    setUsageStartDate(e.target.value);
                    setUsagePage(1);
                  }}
                  className="rounded-xl border border-line bg-ink-2 px-2.5 py-1.5 text-xs text-fg focus:border-accent-bright focus:outline-none"
                />
                <span className="text-xs text-fg-faint">s/d</span>
                <input
                  type="date"
                  aria-label="Tanggal akhir"
                  value={usageEndDate}
                  onChange={(e) => {
                    setUsageLoading(true);
                    setUsageEndDate(e.target.value);
                    setUsagePage(1);
                  }}
                  className="rounded-xl border border-line bg-ink-2 px-2.5 py-1.5 text-xs text-fg focus:border-accent-bright focus:outline-none"
                />
              </div>
            )}

            <select
              aria-label="Filter fitur AI"
              value={usageFeature}
              onChange={(e) => {
                setUsageLoading(true);
                setUsageFeature(e.target.value);
                setUsagePage(1);
              }}
              className="rounded-xl border border-line bg-ink-2 px-3 py-1.5 text-xs text-fg focus:border-accent-bright focus:outline-none"
            >
              <option value="all">Semua Fitur</option>
              <option value="auto_reply">Auto-Reply</option>
              <option value="playground">Playground</option>
              <option value="template_generate">Template Generator</option>
              <option value="campaign_generate">Broadcast Generator</option>
              <option value="system_prompt_generate">System Prompt Generator</option>
              <option value="chat_audit">Chat Audit</option>
            </select>

            <select
              aria-label="Filter status pemanggilan"
              value={usageStatus}
              onChange={(e) => {
                setUsageLoading(true);
                setUsageStatus(e.target.value as "all" | "success" | "error");
                setUsagePage(1);
              }}
              className="rounded-xl border border-line bg-ink-2 px-3 py-1.5 text-xs text-fg focus:border-accent-bright focus:outline-none"
            >
              <option value="all">Semua Status</option>
              <option value="success">Berhasil</option>
              <option value="error">Error</option>
            </select>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                setUsageLoading(true);
                setUsageSearch(usageSearchInput.trim());
                setUsagePage(1);
              }}
              className="flex items-center gap-1.5"
            >
              <input
                type="text"
                aria-label="Cari pesan atau kontak"
                value={usageSearchInput}
                onChange={(e) => setUsageSearchInput(e.target.value)}
                placeholder="Cari pesan / kontak..."
                className="w-44 rounded-xl border border-line bg-ink-2 px-3 py-1.5 text-xs text-fg placeholder:text-fg-faint focus:border-accent-bright focus:outline-none"
              />
              <button
                type="submit"
                className="rounded-xl border border-line bg-white px-3 py-1.5 text-xs font-semibold text-fg transition hover:border-accent-bright"
              >
                Cari
              </button>
            </form>

            {hasActiveFilter && (
              <button
                type="button"
                onClick={resetFilters}
                className="rounded-xl border border-line px-2.5 py-1.5 text-xs font-medium text-fg-muted transition hover:text-fg"
              >
                Reset
              </button>
            )}

            <RefreshButton size="sm" loading={usageLoading} onRefresh={handleRefresh} />
          </div>
        </div>
      </div>

      {/* Ringkasan per Fitur */}
      <div className="rounded-2xl border border-line bg-surface p-5 sm:p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-base font-semibold text-fg">
              {effectiveCanViewCost
                ? isDemo
                  ? "Ringkasan Token & Simulasi Biaya"
                  : "Ringkasan Token & Estimasi Biaya AI"
                : "Ringkasan Pemakaian Token AI"}
            </h2>
            <p className="mt-0.5 text-xs text-fg-muted">
              Akumulasi pemakaian token per fitur dan model sesuai filter aktif.
            </p>
          </div>
          {effectiveCanViewCost && (
            <span
              className={`bk-tabular rounded-full px-3 py-1 font-mono text-xs font-semibold ${
                isDemo
                  ? "bg-surface-2 text-fg-muted"
                  : "border border-emerald-200 bg-emerald-50 text-emerald-800"
              }`}
            >
              {isDemo ? "Ref. " : "Total Est. "}
              {formatRupiah(usage?.estimatedCostIdr ?? 0)} ($
              {(usage?.estimatedCostUsd ?? 0).toFixed(4)})
            </span>
          )}
        </div>

        {!usage || usage.byFeature.length === 0 ? (
          <div className="rounded-xl border border-dashed border-line bg-ink-2 p-6 text-center text-xs text-fg-muted">
            Belum ada pemakaian AI pada periode ini.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-line bg-ink-2 text-[11px] font-semibold text-fg-muted">
                <tr>
                  <th className="px-3 py-2.5">Fitur</th>
                  <th className="px-3 py-2.5">Model</th>
                  <th className="px-3 py-2.5 text-right">Calls</th>
                  <th className="px-3 py-2.5 text-right">Token In</th>
                  <th className="px-3 py-2.5 text-right">Token Out</th>
                  <th className="px-3 py-2.5 text-right">Total Token</th>
                  {effectiveCanViewCost && (
                    <th className="px-3 py-2.5 text-right">
                      {isDemo ? "Ref. Biaya" : "Est. Biaya"}
                    </th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-line-soft">
                {usage.byFeature.map((row) => (
                  <tr key={`${row.feature}-${row.model}`} className="transition hover:bg-ink-2">
                    <td className="px-3 py-2.5 font-medium text-fg">
                      {(() => {
                        const label = formatFeatureLabel(row.feature);
                        const desc = getFeatureDescription(row.feature);
                        if (!desc) return label;
                        return (
                          <span className="inline-flex items-center gap-1.5">
                            <span>{label}</span>
                            <span
                              tabIndex={0}
                              role="button"
                              aria-label={`Penjelasan ${label}: ${desc}`}
                              title={desc}
                              className="group/tip relative inline-flex cursor-help items-center text-fg-faint outline-none transition hover:text-fg focus-visible:text-fg"
                            >
                              <Info size={13} weight="bold" aria-hidden="true" />
                              <span
                                role="tooltip"
                                className="pointer-events-none absolute left-full top-1/2 z-30 ml-2 w-60 -translate-y-1/2 rounded-lg border border-line bg-surface px-2.5 py-2 text-[11px] font-normal leading-relaxed text-fg-muted opacity-0 shadow-lg transition-opacity duration-150 group-hover/tip:opacity-100 group-focus-visible/tip:opacity-100 sm:w-64"
                              >
                                {desc}
                              </span>
                            </span>
                          </span>
                        );
                      })()}
                    </td>
                    <td className="px-3 py-2.5 font-mono text-[11px] text-fg-muted">{row.model}</td>
                    <td className="bk-tabular px-3 py-2.5 text-right font-mono text-fg-muted">
                      {row.calls.toLocaleString("id-ID")}
                    </td>
                    <td className="bk-tabular px-3 py-2.5 text-right font-mono text-fg-muted">
                      {row.promptTokens.toLocaleString("id-ID")}
                    </td>
                    <td className="bk-tabular px-3 py-2.5 text-right font-mono text-fg-muted">
                      {row.candidatesTokens.toLocaleString("id-ID")}
                    </td>
                    <td className="bk-tabular px-3 py-2.5 text-right font-mono font-semibold text-fg">
                      {row.totalTokens.toLocaleString("id-ID")}
                    </td>
                    {effectiveCanViewCost && (
                      <td className="bk-tabular px-3 py-2.5 text-right font-mono text-fg-muted">
                        {formatRupiah(row.estimatedCostIdr ?? 0)}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Rekap Harian */}
      {usage?.dailyBreakdown && usage.dailyBreakdown.length > 0 && (
        <div className="rounded-2xl border border-line bg-surface p-5 sm:p-6">
          <h2 className="font-display text-base font-semibold text-fg">
            Rekap Pemakaian Harian
          </h2>
          <p className="mb-4 mt-0.5 text-xs text-fg-muted">
            Rincian pemakaian AI per hari pada periode terpilih.
          </p>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-line bg-ink-2 text-[11px] font-semibold text-fg-muted">
                <tr>
                  <th className="px-3 py-2.5">Tanggal</th>
                  <th className="px-3 py-2.5 text-right">Calls</th>
                  <th className="px-3 py-2.5 text-right">Token In</th>
                  <th className="px-3 py-2.5 text-right">Token Out</th>
                  <th className="px-3 py-2.5 text-right">Total Token</th>
                  {effectiveCanViewCost && (
                    <th className="px-3 py-2.5 text-right">
                      {isDemo ? "Ref. Biaya" : "Est. Biaya"}
                    </th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-line-soft">
                {usage.dailyBreakdown.map((d) => (
                  <tr key={d.date} className="transition hover:bg-ink-2">
                    <td className="px-3 py-2.5 font-mono text-[11px] font-medium text-fg">
                      {d.date}
                    </td>
                    <td className="bk-tabular px-3 py-2.5 text-right font-mono text-fg-muted">
                      {d.calls.toLocaleString("id-ID")}
                    </td>
                    <td className="bk-tabular px-3 py-2.5 text-right font-mono text-fg-muted">
                      {d.promptTokens.toLocaleString("id-ID")}
                    </td>
                    <td className="bk-tabular px-3 py-2.5 text-right font-mono text-fg-muted">
                      {d.candidatesTokens.toLocaleString("id-ID")}
                    </td>
                    <td className="bk-tabular px-3 py-2.5 text-right font-mono font-semibold text-fg">
                      {d.totalTokens.toLocaleString("id-ID")}
                    </td>
                    {effectiveCanViewCost && (
                      <td className="bk-tabular px-3 py-2.5 text-right font-mono text-fg-muted">
                        {formatRupiah(d.estimatedCostIdr ?? 0)}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Histori Log & Pagination */}
      <div className="rounded-2xl border border-line bg-surface p-5 sm:p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-base font-semibold text-fg">
              Histori Pesan &amp; Pemanggilan AI
            </h2>
            <p className="mt-0.5 text-xs text-fg-muted">
              Cuplikan pesan masuk, balasan AI, dan rincian token in/out sesuai filter aktif.
            </p>
          </div>
          {usageLoading && (
            <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-fg-faint">
              <ArrowsClockwise size={12} className="animate-spin" />
              Memuat...
            </span>
          )}
        </div>
        {!usage?.recentLogs || usage.recentLogs.length === 0 ? (
          <div className="rounded-xl border border-dashed border-line bg-ink-2 p-8 text-center text-xs text-fg-muted">
            Belum ada histori pesan AI yang cocok dengan filter saat ini.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-line bg-ink-2 text-[11px] font-semibold text-fg-muted">
                <tr>
                  <th className="px-3 py-2.5">Waktu</th>
                  <th className="px-3 py-2.5">Fitur / Subjek</th>
                  <th className="px-3 py-2.5">Pesan Masuk &amp; Balasan AI</th>
                  <th className="px-3 py-2.5 text-right">Token In</th>
                  <th className="px-3 py-2.5 text-right">Token Out</th>
                  {effectiveCanViewCost && (
                    <th className="px-3 py-2.5 text-right">
                      {isDemo ? "Ref. Biaya" : "Est. Biaya"}
                    </th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-line-soft">
                {usage.recentLogs.map((log) => (
                  <tr key={log.id} className="align-top transition hover:bg-ink-2">
                    <td className="whitespace-nowrap px-3 py-3 font-mono text-[11px] text-fg-faint">
                      <div>{new Date(log.createdAt).toLocaleString("id-ID")}</div>
                      <div
                        className={`mt-0.5 font-medium ${
                          log.status === "error" ? "text-rose-700" : "text-emerald-700"
                        }`}
                      >
                        {log.status === "error" ? "Error" : "Berhasil"} · {log.latencyMs}ms
                      </div>
                    </td>
                    <td className="px-3 py-3">
                      <div className="font-medium text-fg">{formatFeatureLabel(log.feature)}</div>
                      <div className="mt-0.5 text-[11px] text-fg-muted">
                        {log.contactName || log.userName || "—"}
                      </div>
                    </td>
                    <td className="max-w-md px-3 py-3">
                      {log.inputPreview && (
                        <p className="line-clamp-2 text-[11px] leading-relaxed text-fg">
                          <span className="font-semibold text-fg-muted">In:</span> {log.inputPreview}
                        </p>
                      )}
                      {log.outputPreview && (
                        <p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-fg-muted">
                          <span className="font-semibold text-emerald-700">Out:</span>{" "}
                          {log.outputPreview}
                        </p>
                      )}
                      {!log.inputPreview && !log.outputPreview && (
                        <span className="text-[11px] text-fg-faint">{log.errorMessage || "—"}</span>
                      )}
                    </td>
                    <td className="bk-tabular whitespace-nowrap px-3 py-3 text-right font-mono text-fg-muted">
                      {log.promptTokens.toLocaleString("id-ID")}
                    </td>
                    <td className="bk-tabular whitespace-nowrap px-3 py-3 text-right font-mono text-fg-muted">
                      {log.candidatesTokens.toLocaleString("id-ID")}
                    </td>
                    {effectiveCanViewCost && (
                      <td className="bk-tabular whitespace-nowrap px-3 py-3 text-right font-mono text-fg-muted">
                        <div className="font-medium text-fg">
                          {formatRupiah(log.estimatedCostIdr ?? 0)}
                        </div>
                        <div className="text-[10px] text-fg-faint">
                          ${(log.estimatedCostUsd ?? 0).toFixed(5)}
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {usage?.pagination && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4 text-xs text-fg-muted">
            <div className="flex flex-wrap items-center gap-2">
              <span>
                Menampilkan{" "}
                <strong className="bk-tabular text-fg">
                  {usage.pagination.total === 0
                    ? 0
                    : (usage.pagination.page - 1) * usage.pagination.pageSize + 1}
                </strong>
                –
                <strong className="bk-tabular text-fg">
                  {Math.min(
                    usage.pagination.page * usage.pagination.pageSize,
                    usage.pagination.total,
                  )}
                </strong>{" "}
                dari <strong className="bk-tabular text-fg">{usage.pagination.total}</strong> log
              </span>
              <select
                aria-label="Jumlah baris per halaman"
                value={usagePageSize}
                onChange={(e) => {
                  setUsageLoading(true);
                  setUsagePageSize(Number(e.target.value));
                  setUsagePage(1);
                }}
                className="rounded-lg border border-line bg-ink-2 px-2 py-1 text-xs text-fg focus:border-accent-bright focus:outline-none"
              >
                <option value={10}>10 / hal</option>
                <option value={20}>20 / hal</option>
                <option value={50}>50 / hal</option>
                <option value={100}>100 / hal</option>
              </select>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={usage.pagination.page <= 1}
                onClick={() => {
                  setUsageLoading(true);
                  setUsagePage((p) => Math.max(1, p - 1));
                }}
                className="rounded-lg border border-line bg-white px-3 py-1.5 text-xs font-medium text-fg transition hover:border-accent-bright disabled:opacity-40"
              >
                Sebelumnya
              </button>
              <span className="bk-tabular px-2 font-mono text-[11px]">
                Hal {usage.pagination.page} / {usage.pagination.totalPages}
              </span>
              <button
                type="button"
                disabled={usage.pagination.page >= usage.pagination.totalPages}
                onClick={() => {
                  setUsageLoading(true);
                  setUsagePage((p) => Math.min(usage.pagination!.totalPages, p + 1));
                }}
                className="rounded-lg border border-line bg-white px-3 py-1.5 text-xs font-medium text-fg transition hover:border-accent-bright disabled:opacity-40"
              >
                Berikutnya
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
