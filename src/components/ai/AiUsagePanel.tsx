"use client";

import { useEffect, useState } from "react";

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
  const [usageLoading, setUsageLoading] = useState(false);
  const [ackPricingLoading, setAckPricingLoading] = useState(false);
  const [editingSpendCap, setEditingSpendCap] = useState(false);
  const [spendCapInput, setSpendCapInput] = useState("");
  const [spendCapSaving, setSpendCapSaving] = useState(false);
  const [spendCapError, setSpendCapError] = useState("");
  const [spendCapMsg, setSpendCapMsg] = useState("");

  const effectiveCanViewCost = canViewCost && (usage?.canViewCost ?? canViewCost);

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
      .then((r) => r.json())
      .then((u) => {
        if (!cancelled && u?.ok) {
          setUsage(u.data);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setUsageLoading(false);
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
  ]);

  return (
    <div className="space-y-6">
      {showHeader && (
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-fg-faint">
            Operasional · Monitoring LLM
          </p>
          <h1 className="mt-1 font-display text-2xl font-bold tracking-tight text-fg">
            Penggunaan & Token AI
          </h1>
          <p className="mt-1 text-sm text-fg-muted">
            Pantau konsumsi token, latensi, status pemanggilan AI lintas fitur (Auto-Reply, Chat Audit, Template, Playground), serta rekap harian.
          </p>
        </div>
      )}

      {effectiveCanViewCost && usage?.pricingNotice && (
        <div className="flex flex-col gap-3 rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-display text-sm font-semibold text-amber-200">
                Penyesuaian Tarif Layanan AI
              </span>
              <span className="rounded-full bg-amber-500/20 px-2 py-0.5 font-mono text-[10px] text-amber-200">
                {new Date(usage.pricingNotice.createdAt).toLocaleDateString("id-ID", {
                  day: "2-digit",
                  month: "short",
                  year: "numeric",
                })}
              </span>
            </div>
            <p className="text-xs text-fg">{usage.pricingNotice.summaryText}</p>
            <p className="text-[11px] text-fg-muted">
              Pemakaian dan billing yang sudah tercatat sebelumnya tetap terkunci pada tarif saat itu dan tidak berubah.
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
            className="shrink-0 rounded-xl border border-amber-400/50 bg-amber-500/20 px-3.5 py-2 text-xs font-semibold text-amber-100 transition hover:bg-amber-500/30 disabled:opacity-50"
          >
            {ackPricingLoading ? "Menyimpan..." : "Saya Mengerti"}
          </button>
        </div>
      )}

      {/* Spend Cap Alert / Progress */}
      {usage?.spendCap &&
        (usage.spendCap.exceeded || effectiveCanViewCost) && (
        <div
          className={`rounded-2xl border p-4 ${
            usage.spendCap.exceeded
              ? "border-rose-500/40 bg-rose-500/10"
              : usage.spendCap.percentUsed >= 80
                ? "border-amber-500/40 bg-amber-500/10"
                : "border-line bg-surface"
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="font-display text-sm font-semibold text-fg">
                {usage.spendCap.exceeded
                  ? "Batas Pemakaian AI Bulanan (Spend Cap) Tercapai"
                  : `Spend Cap AI Bulan ${usage.spendCap.month}`}
              </p>
              <p className="mt-0.5 text-xs text-fg-muted">
                {usage.spendCap.exceeded
                  ? "Pemanggilan AI baru dijeda sementara hingga bulan berikutnya atau hingga batas dinaikkan."
                  : effectiveCanViewCost && usage.spendCap.capIdr != null
                    ? `Terpakai Rp ${(usage.spendCap.spentIdr ?? 0).toLocaleString("id-ID")} dari batas Rp ${usage.spendCap.capIdr.toLocaleString("id-ID")} (${usage.spendCap.percentUsed}%). Sisa: Rp ${(usage.spendCap.remainingIdr ?? 0).toLocaleString("id-ID")}.`
                    : effectiveCanViewCost
                      ? `Terpakai Rp ${(usage.spendCap.spentIdr ?? 0).toLocaleString("id-ID")} (tanpa batas platform; Anda dapat menetapkan batas mandiri).`
                      : `Penggunaan bulan ini mencapai ${usage.spendCap.percentUsed}% dari batas bulanan.`}
              </p>
              <p className="mt-1 font-mono text-[10px] text-fg-faint">
                {usage.spendCap.updatedAt
                  ? `Terakhir diperbarui: ${new Date(usage.spendCap.updatedAt).toLocaleString("id-ID")}`
                  : "Menunggu sinkronisasi cron"}
              </p>
            </div>
            <div className="flex items-center gap-2">
              {usage.spendCap.capIdr != null && (
                <span className="font-mono text-xs font-semibold text-fg">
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
                  className="rounded-lg border border-line bg-ink-2 px-3 py-1 text-xs font-semibold text-fg hover:border-accent"
                >
                  {editingSpendCap ? "Tutup" : "Atur Spend Cap"}
                </button>
              )}
            </div>
          </div>
          {usage.spendCap.capIdr != null && (
            <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-ink-2">
              <div
                className={`h-full transition-all ${
                  usage.spendCap.exceeded
                    ? "bg-rose-500"
                    : usage.spendCap.percentUsed >= 80
                      ? "bg-amber-400"
                      : "bg-emerald-400"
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
              className="mt-4 flex flex-wrap items-end gap-2 border-t border-line pt-3"
            >
              <div>
                <label className="mb-1 block text-[11px] font-medium text-fg-muted">
                  Batas Spend Cap Bulanan (Rp)
                  {usage.spendCap.platformCapIdr != null &&
                    ` · Maks. Platform Rp ${usage.spendCap.platformCapIdr.toLocaleString("id-ID")}`}
                </label>
                <input
                  type="number"
                  min={10000}
                  max={usage.spendCap.platformCapIdr ?? undefined}
                  step={10000}
                  value={spendCapInput}
                  onChange={(e) => setSpendCapInput(e.target.value)}
                  placeholder="Contoh: 250000"
                  className="w-56 rounded-xl border border-line bg-ink-2 px-3 py-1.5 font-mono text-xs text-fg focus:border-accent focus:outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={spendCapSaving}
                className="rounded-xl bg-accent px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-accent-bright disabled:opacity-50"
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
                  className="rounded-xl border border-line bg-ink-2 px-3 py-1.5 text-xs text-fg-muted hover:text-fg"
                >
                  Reset ke Default
                </button>
              )}
              {spendCapError && <p className="w-full text-xs text-rose-400">{spendCapError}</p>}
            </form>
          )}
          {spendCapMsg && <p className="mt-2 text-xs text-emerald-400">{spendCapMsg}</p>}
        </div>
      )}

      {/* Ringkasan KPI */}
      <div className={`grid gap-4 ${effectiveCanViewCost ? "sm:grid-cols-4" : "sm:grid-cols-3"}`}>
        <div className="rounded-2xl border border-line bg-surface p-4">
          <p className="font-mono text-[10px] uppercase tracking-wider text-fg-faint">
            Total Panggilan AI
          </p>
          <p className="bk-tabular mt-1.5 font-display text-2xl font-bold text-fg">
            {(usage?.totalCalls ?? 0).toLocaleString("id-ID")}
          </p>
        </div>
        <div className="rounded-2xl border border-line bg-surface p-4">
          <p className="font-mono text-[10px] uppercase tracking-wider text-fg-faint">
            Total Token
          </p>
          <p className="bk-tabular mt-1.5 font-display text-2xl font-bold text-fg">
            {(usage?.totalTokens ?? 0).toLocaleString("id-ID")}
          </p>
        </div>
        <div className="rounded-2xl border border-line bg-surface p-4">
          <p className="font-mono text-[10px] uppercase tracking-wider text-fg-faint">
            Token In / Out
          </p>
          <p className="bk-tabular mt-1.5 font-display text-lg font-bold text-fg">
            {(usage?.totalPromptTokens ?? 0).toLocaleString("id-ID")} /{" "}
            {(usage?.totalCandidatesTokens ?? 0).toLocaleString("id-ID")}
          </p>
        </div>
        {effectiveCanViewCost && (
          <div className="rounded-2xl border border-accent/30 bg-accent/5 p-4">
            <p className="font-mono text-[10px] uppercase tracking-wider text-accent-bright">
              Est. Biaya Periode Ini
            </p>
            <p className="bk-tabular mt-1.5 font-display text-2xl font-bold text-fg">
              Rp {(usage?.estimatedCostIdr ?? 0).toLocaleString("id-ID")}
            </p>
            <p className="mt-0.5 font-mono text-[11px] text-fg-muted">
              ${(usage?.estimatedCostUsd ?? 0).toFixed(4)}
            </p>
          </div>
        )}
      </div>

      {/* Filter Bar */}
      <div className="rounded-2xl border border-line bg-surface p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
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
                onClick={() => {
                  setUsageLoading(true);
                  setUsagePeriod(p.id);
                  setUsagePage(1);
                }}
                className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                  usagePeriod === p.id
                    ? "bg-accent text-white"
                    : "bg-ink-2 text-fg-muted hover:text-fg"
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
                value={usageDate}
                onChange={(e) => {
                  setUsageLoading(true);
                  setUsageDate(e.target.value);
                  setUsagePage(1);
                }}
                className="rounded-xl border border-line bg-ink-2 px-3 py-1.5 text-xs text-fg focus:border-accent focus:outline-none"
              />
            )}
            {usagePeriod === "monthly" && (
              <input
                type="month"
                value={usageMonth}
                onChange={(e) => {
                  setUsageLoading(true);
                  setUsageMonth(e.target.value);
                  setUsagePage(1);
                }}
                className="rounded-xl border border-line bg-ink-2 px-3 py-1.5 text-xs text-fg focus:border-accent focus:outline-none"
              />
            )}
            {usagePeriod === "custom" && (
              <div className="flex items-center gap-1.5">
                <input
                  type="date"
                  value={usageStartDate}
                  onChange={(e) => {
                    setUsageLoading(true);
                    setUsageStartDate(e.target.value);
                    setUsagePage(1);
                  }}
                  className="rounded-xl border border-line bg-ink-2 px-2.5 py-1.5 text-xs text-fg focus:border-accent focus:outline-none"
                />
                <span className="text-xs text-fg-faint">s/d</span>
                <input
                  type="date"
                  value={usageEndDate}
                  onChange={(e) => {
                    setUsageLoading(true);
                    setUsageEndDate(e.target.value);
                    setUsagePage(1);
                  }}
                  className="rounded-xl border border-line bg-ink-2 px-2.5 py-1.5 text-xs text-fg focus:border-accent focus:outline-none"
                />
              </div>
            )}

            <select
              value={usageFeature}
              onChange={(e) => {
                setUsageLoading(true);
                setUsageFeature(e.target.value);
                setUsagePage(1);
              }}
              className="rounded-xl border border-line bg-ink-2 px-3 py-1.5 text-xs text-fg focus:border-accent focus:outline-none"
            >
              <option value="all">Semua Fitur</option>
              <option value="auto_reply">Auto-Reply</option>
              <option value="playground">Playground</option>
              <option value="template_generate">Template Generator</option>
              <option value="system_prompt_generate">System Prompt Generator</option>
              <option value="chat_audit">Chat Audit</option>
            </select>

            <select
              value={usageStatus}
              onChange={(e) => {
                setUsageLoading(true);
                setUsageStatus(e.target.value as "all" | "success" | "error");
                setUsagePage(1);
              }}
              className="rounded-xl border border-line bg-ink-2 px-3 py-1.5 text-xs text-fg focus:border-accent focus:outline-none"
            >
              <option value="all">Semua Status</option>
              <option value="success">Success</option>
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
                value={usageSearchInput}
                onChange={(e) => setUsageSearchInput(e.target.value)}
                placeholder="Cari pesan / kontak..."
                className="w-44 rounded-xl border border-line bg-ink-2 px-3 py-1.5 text-xs text-fg placeholder:text-fg-faint focus:border-accent focus:outline-none"
              />
              <button
                type="submit"
                className="rounded-xl border border-line bg-ink-2 px-3 py-1.5 text-xs font-medium text-fg hover:border-accent"
              >
                Cari
              </button>
            </form>

            {(usagePeriod !== "monthly" ||
              usageFeature !== "all" ||
              usageStatus !== "all" ||
              usageSearch !== "") && (
              <button
                type="button"
                onClick={() => {
                  setUsageLoading(true);
                  setUsagePeriod("monthly");
                  setUsageDate(todayWib);
                  setUsageMonth(todayWib.slice(0, 7));
                  setUsageFeature("all");
                  setUsageStatus("all");
                  setUsageSearchInput("");
                  setUsageSearch("");
                  setUsagePage(1);
                }}
                className="rounded-xl border border-line px-2.5 py-1.5 text-xs text-fg-muted hover:text-fg"
              >
                Reset
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Ringkasan per Fitur */}
      <div className="rounded-2xl border border-line bg-surface p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-base font-semibold text-fg">
              {effectiveCanViewCost
                ? "Ringkasan Token & Estimasi Biaya AI"
                : "Ringkasan Pemakaian Token AI"}
            </h2>
            <p className="text-xs text-fg-muted">
              Akumulasi pemakaian token per fitur dan model alias sesuai filter aktif.
            </p>
          </div>
          {effectiveCanViewCost && (
            <span className="rounded-full bg-accent/10 px-3 py-1 font-mono text-xs font-semibold text-accent-bright">
              Total Est. Rp {(usage?.estimatedCostIdr ?? 0).toLocaleString("id-ID")} ($
              {(usage?.estimatedCostUsd ?? 0).toFixed(4)})
            </span>
          )}
        </div>

        {!usage || usage.byFeature.length === 0 ? (
          <p className="text-xs text-fg-muted">Belum ada pemakaian AI pada periode ini.</p>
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
                  {effectiveCanViewCost && <th className="px-3 py-2.5 text-right">Est. Biaya</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-line-soft">
                {usage.byFeature.map((row) => (
                  <tr key={`${row.feature}-${row.model}`} className="hover:bg-surface-2/50">
                    <td className="px-3 py-2.5 font-mono text-[11px] font-semibold text-fg">
                      {row.feature}
                    </td>
                    <td className="px-3 py-2.5 font-mono text-[11px] text-fg-muted">{row.model}</td>
                    <td className="bk-tabular px-3 py-2.5 text-right font-mono">
                      {row.calls.toLocaleString("id-ID")}
                    </td>
                    <td className="bk-tabular px-3 py-2.5 text-right font-mono">
                      {row.promptTokens.toLocaleString("id-ID")}
                    </td>
                    <td className="bk-tabular px-3 py-2.5 text-right font-mono">
                      {row.candidatesTokens.toLocaleString("id-ID")}
                    </td>
                    <td className="bk-tabular px-3 py-2.5 text-right font-mono font-semibold text-fg">
                      {row.totalTokens.toLocaleString("id-ID")}
                    </td>
                    {effectiveCanViewCost && (
                      <td className="bk-tabular px-3 py-2.5 text-right font-mono text-fg-muted">
                        Rp {(row.estimatedCostIdr ?? 0).toLocaleString("id-ID")}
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
        <div className="rounded-2xl border border-line bg-surface p-6">
          <h2 className="mb-1 font-display text-base font-semibold text-fg">
            Rekap Pemakaian Harian
          </h2>
          <p className="mb-4 text-xs text-fg-muted">
            Rincian pemanggilan LLM per hari pada periode terpilih.
          </p>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-line bg-ink-2 font-mono text-[10px] uppercase tracking-wider text-fg-faint">
                <tr>
                  <th className="px-3 py-2.5">Tanggal</th>
                  <th className="px-3 py-2.5 text-right">Calls</th>
                  <th className="px-3 py-2.5 text-right">Token In</th>
                  <th className="px-3 py-2.5 text-right">Token Out</th>
                  <th className="px-3 py-2.5 text-right">Total Token</th>
                  {effectiveCanViewCost && <th className="px-3 py-2.5 text-right">Est. Biaya</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-line-soft">
                {usage.dailyBreakdown.map((d) => (
                  <tr key={d.date} className="hover:bg-surface-2/50">
                    <td className="px-3 py-2.5 font-mono text-[11px] font-semibold text-fg">
                      {d.date}
                    </td>
                    <td className="bk-tabular px-3 py-2.5 text-right font-mono">
                      {d.calls.toLocaleString("id-ID")}
                    </td>
                    <td className="bk-tabular px-3 py-2.5 text-right font-mono">
                      {d.promptTokens.toLocaleString("id-ID")}
                    </td>
                    <td className="bk-tabular px-3 py-2.5 text-right font-mono">
                      {d.candidatesTokens.toLocaleString("id-ID")}
                    </td>
                    <td className="bk-tabular px-3 py-2.5 text-right font-mono font-semibold text-fg">
                      {d.totalTokens.toLocaleString("id-ID")}
                    </td>
                    {effectiveCanViewCost && (
                      <td className="bk-tabular px-3 py-2.5 text-right font-mono text-fg-muted">
                        Rp {(d.estimatedCostIdr ?? 0).toLocaleString("id-ID")}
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
      <div className="rounded-2xl border border-line bg-surface p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-base font-semibold text-fg">
              Histori Pesan & Pemanggilan AI
            </h2>
            <p className="text-xs text-fg-muted">
              Cuplikan pesan masuk, balasan AI, dan rincian token in/out sesuai filter aktif.
            </p>
          </div>
          {usageLoading && (
            <span className="font-mono text-[11px] text-fg-faint">Memuat...</span>
          )}
        </div>
        {!usage?.recentLogs || usage.recentLogs.length === 0 ? (
          <div className="rounded-xl border border-dashed border-line p-8 text-center text-xs text-fg-muted">
            Belum ada histori pesan AI / LLM yang cocok dengan filter saat ini.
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
                  {effectiveCanViewCost && <th className="px-3 py-2.5 text-right">Est. Biaya</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-line-soft">
                {usage.recentLogs.map((log) => (
                  <tr key={log.id} className="align-top hover:bg-surface-2/50">
                    <td className="whitespace-nowrap px-3 py-2.5 font-mono text-[11px] text-fg-faint">
                      <div>{new Date(log.createdAt).toLocaleString("id-ID")}</div>
                      <div className={log.status === "error" ? "text-rose-400" : "text-emerald-400"}>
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
                          <span className="font-semibold text-accent-bright">Out:</span>{" "}
                          {log.outputPreview}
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
                    {effectiveCanViewCost && (
                      <td className="bk-tabular whitespace-nowrap px-3 py-2.5 text-right font-mono text-fg-muted">
                        <div>Rp {(log.estimatedCostIdr ?? 0).toLocaleString("id-ID")}</div>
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
            <div className="flex items-center gap-2">
              <span>
                Menampilkan{" "}
                <strong className="text-fg">
                  {usage.pagination.total === 0
                    ? 0
                    : (usage.pagination.page - 1) * usage.pagination.pageSize + 1}
                </strong>
                –
                <strong className="text-fg">
                  {Math.min(
                    usage.pagination.page * usage.pagination.pageSize,
                    usage.pagination.total,
                  )}
                </strong>{" "}
                dari <strong className="text-fg">{usage.pagination.total}</strong> log
              </span>
              <select
                value={usagePageSize}
                onChange={(e) => {
                  setUsageLoading(true);
                  setUsagePageSize(Number(e.target.value));
                  setUsagePage(1);
                }}
                className="rounded-lg border border-line bg-ink-2 px-2 py-1 text-xs text-fg"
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
                className="rounded-lg border border-line bg-ink-2 px-3 py-1 text-xs text-fg disabled:opacity-40"
              >
                Sebelumnya
              </button>
              <span className="px-2 font-mono text-[11px]">
                Hal {usage.pagination.page} / {usage.pagination.totalPages}
              </span>
              <button
                type="button"
                disabled={usage.pagination.page >= usage.pagination.totalPages}
                onClick={() => {
                  setUsageLoading(true);
                  setUsagePage((p) => Math.min(usage.pagination!.totalPages, p + 1));
                }}
                className="rounded-lg border border-line bg-ink-2 px-3 py-1 text-xs text-fg disabled:opacity-40"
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
