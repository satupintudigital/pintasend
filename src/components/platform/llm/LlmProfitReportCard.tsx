"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { motion } from "motion/react";
import { ArrowsClockwise, ChartLineUp, WarningCircle } from "@phosphor-icons/react";
import {
  DataTable,
  DataTableColumnHeader,
  type DataTableColumnDef,
} from "@/components/data-table";
import { AnimatedCounter } from "@/components/ui/AnimatedCounter";
import { Badge } from "@/components/ui/Badge";
import { ErrorBanner } from "@/components/ui/ErrorBanner";
import { iconBtn, sectionDescCls, sectionTitleCls } from "@/components/ui/controls";
import { formatNumber, formatRupiah } from "@/lib/format";
import type { BadgeTone } from "@/lib/statusMeta";
import { handleSpotlightMove } from "./useSpotlight";

type Period = "daily" | "monthly" | "custom";
type BillingClass = "paid" | "lead" | "internal";

interface ProfitTotals {
  calls: number;
  promptTokens: number;
  candidatesTokens: number;
  totalTokens: number;
  realCostIdr: number;
  sellCostIdr: number;
  profitIdr: number;
  marginPercent: number;
  modelMarginIdr: number;
  markupMarginIdr: number;
  fxBufferProfitIdr: number;
  legacyRowsWithoutRealCost: number;
  estimatedLegacyCount?: number;
  unestimatedLegacyCount?: number;
}

interface NonRevenueBucket {
  calls: number;
  realCostIdr: number;
  estimatedCostIdr: number;
  simulatedBillIdr: number;
  estimatedLegacyCount: number;
}

interface ProfitByModelRow {
  provider: string;
  model: string;
  displayName?: string;
  calls: number;
  realCostIdr: number;
  sellCostIdr: number;
  simulatedBillIdr?: number;
  profitIdr: number;
  estimatedLegacyCount?: number;
}

interface ProfitByTenantRow {
  tenantId: string;
  tenantName: string;
  billingClass: BillingClass;
  calls: number;
  realCostIdr: number;
  sellCostIdr: number;
  simulatedBillIdr?: number;
  profitIdr: number;
  estimatedLegacyCount?: number;
}

interface ProfitResponse {
  estimatedBaseFxRate?: number;
  totals: ProfitTotals;
  costLeads?: NonRevenueBucket;
  costInternal?: NonRevenueBucket;
  byModel: ProfitByModelRow[];
  byTenant: ProfitByTenantRow[];
}

const fmtRp = (n: number) => formatRupiah(n || 0);

const BILLING_BADGE: Record<BillingClass, { label: string; tone: BadgeTone }> = {
  paid: { label: "Berbayar", tone: "success" },
  lead: { label: "Leads (Demo)", tone: "warning" },
  internal: { label: "Internal", tone: "neutral" },
};

export function LlmProfitReportCard() {
  const [period, setPeriod] = useState<Period>("monthly");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState("");
  const [data, setData] = useState<ProfitResponse | null>(null);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);

  const load = useCallback(async () => {
    if (period === "custom" && (!startDate || !endDate)) return;
    setLoading(true);
    setErr("");
    try {
      const qs = new URLSearchParams({ period });
      if (period === "custom") {
        qs.set("startDate", startDate);
        qs.set("endDate", endDate);
      }
      const res = await fetch(`/api/platform/llm-profit?${qs.toString()}`);
      const json = (await res.json()) as Partial<ProfitResponse> & { error?: string };
      if (!res.ok) {
        setErr(json.error ?? "Gagal memuat laporan profit LLM");
        return;
      }
      if (json.totals) {
        setData({
          estimatedBaseFxRate: json.estimatedBaseFxRate,
          totals: json.totals,
          costLeads: json.costLeads,
          costInternal: json.costInternal,
          byModel: json.byModel ?? [],
          byTenant: json.byTenant ?? [],
        });
        setLastUpdated(new Date());
      }
    } catch {
      setErr("Gagal menghubungi server");
    } finally {
      setLoading(false);
    }
  }, [period, startDate, endDate]);

  useEffect(() => {
    // Load data when the period or date range changes; state updates happen in the request.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const modelColumns = useMemo<DataTableColumnDef<ProfitByModelRow>[]>(
    () => [
      {
        id: "model",
        accessorFn: (row) => `${row.displayName || row.model} ${row.provider}`,
        header: ({ column }) => <DataTableColumnHeader column={column} title="Model" />,
        cell: ({ row }) => {
          const r = row.original;
          return (
            <div>
              <div className="font-medium text-fg">{r.displayName || r.model}</div>
              <div className="mt-0.5 font-mono text-[10px] text-fg-faint">
                {r.provider} · {formatNumber(r.calls)}x
                {(r.estimatedLegacyCount ?? 0) > 0 ? ` · ${r.estimatedLegacyCount} est.` : ""}
              </div>
            </div>
          );
        },
        meta: {
          exportHeader: "Model",
          exportValue: (r) => r.displayName || r.model,
        },
      },
      {
        accessorKey: "realCostIdr",
        header: ({ column }) => <DataTableColumnHeader column={column} title="Modal" />,
        cell: ({ row }) => (
          <span className="bk-tabular whitespace-nowrap font-mono text-fg-muted">
            {(row.original.estimatedLegacyCount ?? 0) > 0 ? "~" : ""}
            {fmtRp(row.original.realCostIdr)}
          </span>
        ),
        meta: {
          align: "right",
          numeric: true,
          exportHeader: "Modal (Rp)",
          exportValue: (r) => Math.round(r.realCostIdr || 0),
        },
      },
      {
        accessorKey: "sellCostIdr",
        header: ({ column }) => <DataTableColumnHeader column={column} title="Omzet" />,
        cell: ({ row }) => {
          const r = row.original;
          return (
            <div className="bk-tabular whitespace-nowrap text-right font-mono text-fg">
              <div>{fmtRp(r.sellCostIdr)}</div>
              {(r.simulatedBillIdr ?? 0) > 0 && (
                <div className="text-[10px] text-fg-faint">
                  sim. {fmtRp(r.simulatedBillIdr ?? 0)}
                </div>
              )}
            </div>
          );
        },
        meta: {
          align: "right",
          numeric: true,
          exportHeader: "Omzet (Rp)",
          exportValue: (r) => Math.round(r.sellCostIdr || 0),
        },
      },
      {
        accessorKey: "profitIdr",
        header: ({ column }) => <DataTableColumnHeader column={column} title="Profit" />,
        cell: ({ row }) => (
          <span className="bk-tabular whitespace-nowrap font-mono font-semibold text-emerald-700">
            {fmtRp(row.original.profitIdr)}
          </span>
        ),
        meta: {
          align: "right",
          numeric: true,
          exportHeader: "Profit (Rp)",
          exportValue: (r) => Math.round(r.profitIdr || 0),
        },
      },
    ],
    [],
  );

  const tenantColumns = useMemo<DataTableColumnDef<ProfitByTenantRow>[]>(
    () => [
      {
        id: "tenant",
        accessorFn: (row) => `${row.tenantName} ${row.billingClass}`,
        header: ({ column }) => <DataTableColumnHeader column={column} title="Tenant" />,
        cell: ({ row }) => {
          const r = row.original;
          const badge = BILLING_BADGE[r.billingClass] ?? BILLING_BADGE.paid;
          return (
            <div>
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-medium text-fg">{r.tenantName}</span>
                <Badge tone={badge.tone}>{badge.label}</Badge>
              </div>
              <div className="mt-0.5 font-mono text-[10px] text-fg-faint">
                {formatNumber(r.calls)}x
                {(r.estimatedLegacyCount ?? 0) > 0 ? ` · ${r.estimatedLegacyCount} est.` : ""}
              </div>
            </div>
          );
        },
        meta: {
          exportHeader: "Tenant",
          exportValue: (r) => r.tenantName,
        },
      },
      {
        accessorKey: "realCostIdr",
        header: ({ column }) => <DataTableColumnHeader column={column} title="Modal" />,
        cell: ({ row }) => (
          <span className="bk-tabular whitespace-nowrap font-mono text-fg-muted">
            {(row.original.estimatedLegacyCount ?? 0) > 0 ? "~" : ""}
            {fmtRp(row.original.realCostIdr)}
          </span>
        ),
        meta: {
          align: "right",
          numeric: true,
          exportHeader: "Modal (Rp)",
          exportValue: (r) => Math.round(r.realCostIdr || 0),
        },
      },
      {
        accessorKey: "sellCostIdr",
        header: ({ column }) => <DataTableColumnHeader column={column} title="Omzet" />,
        cell: ({ row }) => {
          const r = row.original;
          const isNonPaid = r.billingClass !== "paid";
          return (
            <div className="bk-tabular whitespace-nowrap text-right font-mono text-fg">
              <div>{fmtRp(r.sellCostIdr)}</div>
              {isNonPaid && (r.simulatedBillIdr ?? 0) > 0 && (
                <div className="text-[10px] text-fg-faint">
                  sim. {fmtRp(r.simulatedBillIdr ?? 0)}
                </div>
              )}
            </div>
          );
        },
        meta: {
          align: "right",
          numeric: true,
          exportHeader: "Omzet (Rp)",
          exportValue: (r) => Math.round(r.sellCostIdr || 0),
        },
      },
      {
        accessorKey: "profitIdr",
        header: ({ column }) => <DataTableColumnHeader column={column} title="Profit" />,
        cell: ({ row }) => {
          const r = row.original;
          const isNonPaid = r.billingClass !== "paid";
          return (
            <span
              className={`bk-tabular whitespace-nowrap font-mono font-semibold ${
                isNonPaid ? "text-fg-faint" : "text-emerald-700"
              }`}
            >
              {fmtRp(r.profitIdr)}
            </span>
          );
        },
        meta: {
          align: "right",
          numeric: true,
          exportHeader: "Profit (Rp)",
          exportValue: (r) => Math.round(r.profitIdr || 0),
        },
      },
    ],
    [],
  );

  const s = data?.totals;
  const leads = data?.costLeads;
  const internal = data?.costInternal;
  const initialLoading = loading && !data;
  const dateInputCls =
    "min-w-0 flex-1 rounded-xl border border-fg-faint/30 bg-ink-2 px-2.5 py-2 text-base text-fg transition-colors focus:border-accent focus:bg-surface focus:outline-none focus:ring-2 focus:ring-accent/20 sm:flex-none sm:text-xs";

  return (
    <section
      aria-labelledby="llm-profit-title"
      aria-busy={loading}
      className="rounded-2xl border border-line bg-surface"
    >
      <div className="flex flex-col gap-4 p-5 sm:p-6 lg:flex-row lg:items-start lg:justify-between">
        <div className="flex items-start gap-3">
          <span className="hidden h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent/10 text-emerald-700 sm:flex">
            <ChartLineUp size={20} weight="duotone" />
          </span>
          <div>
            <h2 id="llm-profit-title" className={sectionTitleCls}>
              Laporan Profit &amp; Margin LLM
            </h2>
            <p className={sectionDescCls}>
              Tenant berbayar dihitung ke Omzet &amp; Net Profit. Tenant Demo 14 Hari / trial
              dipisahkan sebagai Cost Leads, dan tenant seed internal sebagai Cost Internal.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="Periode laporan"
            className="inline-flex rounded-full border border-line bg-ink-2 p-1"
          >
            {(
              [
                { id: "daily", label: "Hari Ini" },
                { id: "monthly", label: "Bulan Ini" },
                { id: "custom", label: "Custom" },
              ] as const
            ).map((tab) => {
              const active = period === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setPeriod(tab.id)}
                  aria-pressed={active}
                  className={`relative rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors ${
                    active ? "text-accent-ink" : "text-fg-muted hover:text-fg"
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="llm-profit-period"
                      transition={{ type: "spring", stiffness: 450, damping: 34 }}
                      className="absolute inset-0 rounded-full bg-accent shadow-xs"
                      aria-hidden="true"
                    />
                  )}
                  <span className="relative z-10">{tab.label}</span>
                </button>
              );
            })}
          </div>
          <button
            type="button"
            onClick={() => void load()}
            disabled={loading || (period === "custom" && (!startDate || !endDate))}
            aria-label="Muat ulang laporan"
            title="Muat ulang laporan"
            className={iconBtn}
          >
            <ArrowsClockwise size={14} className={loading ? "animate-spin" : ""} />
          </button>
          {period === "custom" && (
            <div className="flex w-full items-center gap-2 sm:w-auto">
              <input
                type="date"
                aria-label="Tanggal mulai"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className={dateInputCls}
              />
              <span className="text-xs text-fg-muted">–</span>
              <input
                type="date"
                aria-label="Tanggal selesai"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className={dateInputCls}
              />
            </div>
          )}
        </div>
      </div>

      <div className="space-y-6 border-t border-line-soft p-5 sm:p-6">
        {err && <ErrorBanner message={err} onRetry={() => void load()} />}

        {/* KPI strip: Paid revenue & profit */}
        <dl className="grid gap-4 sm:grid-cols-3">
          <div
            onPointerMove={handleSpotlightMove}
            className="bk-spotlight rounded-2xl border border-line-soft bg-ink-2/35 p-4 transition-colors hover:border-line sm:p-5"
          >
            <dt className="text-xs font-medium text-fg-muted">Cost Modal (Berbayar)</dt>
            <dd
              className={`mt-1.5 font-mono text-xl font-semibold text-fg sm:text-2xl ${
                initialLoading ? "animate-pulse text-fg-faint" : ""
              }`}
            >
              {initialLoading ? "…" : <AnimatedCounter value={s?.realCostIdr ?? 0} formatKind="rupiah" duration={520} />}
            </dd>
            <dd className="mt-1 text-[11px] text-fg-muted">Biaya model tenant berbayar (Rp)</dd>
          </div>
          <div
            onPointerMove={handleSpotlightMove}
            className="bk-spotlight rounded-2xl border border-line-soft bg-ink-2/35 p-4 transition-colors hover:border-line sm:p-5"
          >
            <dt className="text-xs font-medium text-fg-muted">Omzet / Tagihan Tenant</dt>
            <dd
              className={`mt-1.5 font-mono text-xl font-semibold text-fg sm:text-2xl ${
                initialLoading ? "animate-pulse text-fg-faint" : ""
              }`}
            >
              {initialLoading ? "…" : <AnimatedCounter value={s?.sellCostIdr ?? 0} formatKind="rupiah" duration={520} />}
            </dd>
            <dd className="mt-1 text-[11px] text-fg-muted">Hanya dari tenant berbayar (Rp)</dd>
          </div>
          <div
            onPointerMove={handleSpotlightMove}
            className="bk-spotlight rounded-2xl border border-emerald-200/80 bg-emerald-50/45 p-4 transition-colors hover:border-emerald-300/80 sm:p-5"
          >
            <dt className="text-xs font-medium text-emerald-800">Net Profit</dt>
            <dd
              className={`mt-1.5 flex flex-wrap items-baseline gap-2 font-mono text-xl font-semibold text-emerald-700 sm:text-2xl ${
                initialLoading ? "animate-pulse text-emerald-700/50" : ""
              }`}
            >
              <span>
                {initialLoading ? "…" : <AnimatedCounter value={s?.profitIdr ?? 0} formatKind="rupiah" duration={560} />}
              </span>
              {!initialLoading && (
                <Badge tone="success">{`${(s?.marginPercent ?? 0).toFixed(1)}%`}</Badge>
              )}
            </dd>
            <dd className="mt-1 text-[11px] text-emerald-900/80">Omzet dikurangi modal berbayar</dd>
          </div>
        </dl>

        {/* Non-revenue cost buckets: Leads (Demo/Trial) & Internal (Seed) */}
        <dl className="grid gap-4 sm:grid-cols-2">
          <div
            onPointerMove={handleSpotlightMove}
            className="bk-spotlight rounded-xl border border-amber-200/80 bg-amber-50/40 px-4 py-3.5 transition-colors hover:border-amber-300/80"
          >
            <dt className="flex items-center justify-between gap-2 text-xs font-medium text-amber-900">
              <span>Cost Leads (Demo 14 Hari / Trial)</span>
              <span className="bk-tabular font-mono text-[11px] text-amber-800/80">
                {formatNumber(leads?.calls ?? 0)} request
              </span>
            </dt>
            <dd
              className={`mt-1 font-mono text-lg font-semibold text-amber-950 ${
                initialLoading ? "animate-pulse text-amber-800/50" : ""
              }`}
            >
              {initialLoading ? "…" : <AnimatedCounter value={leads?.realCostIdr ?? 0} formatKind="rupiah" duration={480} />}
              {!initialLoading && (leads?.estimatedLegacyCount ?? 0) > 0 && (
                <span className="ml-2 font-sans text-[10px] font-medium text-amber-800">
                  estimasi ({leads?.estimatedLegacyCount} log)
                </span>
              )}
            </dd>
            <dd className="mt-1 text-[11px] text-amber-900/80">
              Biaya akuisisi demo (bukan omzet/profit) · simulasi tagihan:{" "}
              <span className="bk-tabular font-mono font-medium">
                {fmtRp(leads?.simulatedBillIdr ?? 0)}
              </span>
            </dd>
          </div>

          <div
            onPointerMove={handleSpotlightMove}
            className="bk-spotlight rounded-xl border border-line bg-ink-2/60 px-4 py-3.5 transition-colors hover:border-fg-faint/40"
          >
            <dt className="flex items-center justify-between gap-2 text-xs font-medium text-fg-muted">
              <span>Cost Internal (Seed / Demo Platform)</span>
              <span className="bk-tabular font-mono text-[11px] text-fg-faint">
                {formatNumber(internal?.calls ?? 0)} request
              </span>
            </dt>
            <dd
              className={`mt-1 font-mono text-lg font-semibold text-fg ${
                initialLoading ? "animate-pulse text-fg-faint" : ""
              }`}
            >
              {initialLoading ? "…" : <AnimatedCounter value={internal?.realCostIdr ?? 0} formatKind="rupiah" duration={480} />}
              {!initialLoading && (internal?.estimatedLegacyCount ?? 0) > 0 && (
                <span className="ml-2 font-sans text-[10px] font-medium text-fg-muted">
                  estimasi ({internal?.estimatedLegacyCount} log)
                </span>
              )}
            </dd>
            <dd className="mt-1 text-[11px] text-fg-muted">
              Tenant internal (bukan omzet/cost leads) · simulasi tagihan:{" "}
              <span className="bk-tabular font-mono font-medium">
                {fmtRp(internal?.simulatedBillIdr ?? 0)}
              </span>
            </dd>
          </div>
        </dl>

        {/* Breakdown pills */}
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="rounded-full border border-line bg-ink-2 px-3 py-1 font-mono text-[11px] text-fg-muted">
            Margin Model:{" "}
            <strong className="font-semibold text-fg">
              <AnimatedCounter value={s?.modelMarginIdr ?? 0} formatKind="rupiah" duration={440} />
            </strong>
          </span>
          <span className="rounded-full border border-line bg-ink-2 px-3 py-1 font-mono text-[11px] text-fg-muted">
            Markup:{" "}
            <strong className="font-semibold text-fg">
              <AnimatedCounter value={s?.markupMarginIdr ?? 0} formatKind="rupiah" duration={440} />
            </strong>
          </span>
          <span className="rounded-full border border-line bg-ink-2 px-3 py-1 font-mono text-[11px] text-fg-muted">
            Profit Buffer Kurs:{" "}
            <strong className="font-semibold text-fg">
              <AnimatedCounter value={s?.fxBufferProfitIdr ?? 0} formatKind="rupiah" duration={440} />
            </strong>
          </span>
          <span className="bk-tabular ml-auto font-mono text-[11px] text-fg-muted">
            <AnimatedCounter value={s?.calls ?? 0} formatKind="number" suffix=" request berbayar" duration={420} />
          </span>
        </div>

        {s && s.legacyRowsWithoutRealCost > 0 && (
          <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50/70 px-3.5 py-2.5 text-xs leading-relaxed text-amber-800">
            <WarningCircle size={15} className="mt-0.5 shrink-0" />
            <span>
              Terdapat <strong>{s.legacyRowsWithoutRealCost}</strong> log lama tanpa snapshot
              cost modal asli.{" "}
              <strong>{s.estimatedLegacyCount ?? 0}</strong> log diestimasi memakai tarif modal
              model saat ini
              {data?.estimatedBaseFxRate
                ? ` dan kurs modal ${fmtRp(data.estimatedBaseFxRate)}/USD`
                : ""}
              {(s.unestimatedLegacyCount ?? 0) > 0
                ? `; ${s.unestimatedLegacyCount} log tidak punya mapping tarif modal sehingga dihitung Rp 0`
                : ""}
              .
            </span>
          </div>
        )}

        {/* Per-model & per-tenant breakdown */}
        <div className="grid gap-6 2xl:grid-cols-2">
          <div className="min-w-0">
            <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-fg-muted">
              Penggunaan &amp; Profit per Model
            </h3>
            <DataTable
              tableId="platform-llm-profit-models"
              mode="client"
              density="compact"
              data={data?.byModel ?? []}
              columns={modelColumns}
              getRowId={(r) => `${r.provider}:${r.model}:${r.displayName ?? ""}`}
              exportFilename="platform-llm-profit-models"
              exportSheetName="Profit per Model"
              loading={loading}
              onRefresh={load}
              lastUpdated={lastUpdated}
              searchPlaceholder="Cari model atau provider..."
              emptyTitle="Belum ada pemakaian"
              emptyDescription="Belum ada pemakaian model pada periode ini."
              renderMobileCard={(row) => (
                <div className="space-y-2">
                  <div>
                    <div className="font-semibold text-fg">{row.displayName || row.model}</div>
                    <div className="mt-0.5 font-mono text-[10px] text-fg-faint">
                      {row.provider} · {formatNumber(row.calls)}x
                      {(row.estimatedLegacyCount ?? 0) > 0
                        ? ` · ${row.estimatedLegacyCount} est.`
                        : ""}
                    </div>
                  </div>
                  <dl className="grid grid-cols-3 gap-2 border-t border-line-soft pt-2 text-xs">
                    <div>
                      <dt className="text-[10px] text-fg-faint">Modal</dt>
                      <dd className="bk-tabular font-mono text-fg-muted">
                        {(row.estimatedLegacyCount ?? 0) > 0 ? "~" : ""}
                        {fmtRp(row.realCostIdr)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[10px] text-fg-faint">Omzet</dt>
                      <dd className="bk-tabular font-mono text-fg">{fmtRp(row.sellCostIdr)}</dd>
                    </div>
                    <div className="text-right">
                      <dt className="text-[10px] text-emerald-700">Profit</dt>
                      <dd className="bk-tabular font-mono font-semibold text-emerald-700">
                        {fmtRp(row.profitIdr)}
                      </dd>
                    </div>
                  </dl>
                </div>
              )}
            />
          </div>

          <div className="min-w-0">
            <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-fg-muted">
              Biaya &amp; Profit per Tenant
            </h3>
            <DataTable
              tableId="platform-llm-profit"
              mode="client"
              density="compact"
              data={data?.byTenant ?? []}
              columns={tenantColumns}
              getRowId={(r) => r.tenantId}
              exportFilename="platform-llm-profit-tenants"
              exportSheetName="Profit per Tenant"
              loading={loading}
              onRefresh={load}
              lastUpdated={lastUpdated}
              searchPlaceholder="Cari tenant atau kategori..."
              emptyTitle="Belum ada pemakaian"
              emptyDescription="Belum ada pemakaian tenant pada periode ini."
              renderMobileCard={(row) => {
                const badge = BILLING_BADGE[row.billingClass] ?? BILLING_BADGE.paid;
                const isNonPaid = row.billingClass !== "paid";
                return (
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-semibold text-fg">{row.tenantName}</span>
                      <Badge tone={badge.tone}>{badge.label}</Badge>
                    </div>
                    <div className="font-mono text-[10px] text-fg-faint">
                      {formatNumber(row.calls)}x
                      {(row.estimatedLegacyCount ?? 0) > 0
                        ? ` · ${row.estimatedLegacyCount} est.`
                        : ""}
                    </div>
                    <dl className="grid grid-cols-3 gap-2 border-t border-line-soft pt-2 text-xs">
                      <div>
                        <dt className="text-[10px] text-fg-faint">Modal</dt>
                        <dd className="bk-tabular font-mono text-fg-muted">
                          {(row.estimatedLegacyCount ?? 0) > 0 ? "~" : ""}
                          {fmtRp(row.realCostIdr)}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[10px] text-fg-faint">Omzet</dt>
                        <dd className="bk-tabular font-mono text-fg">{fmtRp(row.sellCostIdr)}</dd>
                      </div>
                      <div className="text-right">
                        <dt className="text-[10px] text-emerald-700">Profit</dt>
                        <dd
                          className={`bk-tabular font-mono font-semibold ${
                            isNonPaid ? "text-fg-faint" : "text-emerald-700"
                          }`}
                        >
                          {fmtRp(row.profitIdr)}
                        </dd>
                      </div>
                    </dl>
                  </div>
                );
              }}
            />
          </div>
        </div>
      </div>
    </section>
  );
}
