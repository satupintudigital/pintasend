"use client";

import { useCallback, useEffect, useState } from "react";
import { ArrowsClockwise, ChartLineUp, WarningCircle } from "@phosphor-icons/react";
import { iconBtn, sectionDescCls, sectionTitleCls } from "./ui";

type Period = "daily" | "monthly" | "custom";

interface ProfitSummary {
  totalCalls: number;
  promptTokens: number;
  completionTokens: number;
  realCostIdr: number;
  sellCostIdr: number;
  profitIdr: number;
  marginPercent: number;
  modelMarginIdr: number;
  markupMarginIdr: number;
  fxBufferProfitIdr: number;
  legacyRowsWithoutRealCost: number;
}

interface ProfitByModelRow {
  provider: string;
  model: string;
  displayName?: string;
  calls: number;
  realCostIdr: number;
  sellCostIdr: number;
  profitIdr: number;
  marginPercent: number;
}

interface ProfitByTenantRow {
  tenantId: string;
  tenantName: string;
  calls: number;
  realCostIdr: number;
  sellCostIdr: number;
  profitIdr: number;
  marginPercent: number;
}

interface ProfitResponse {
  summary: ProfitSummary;
  byModel: ProfitByModelRow[];
  byTenant: ProfitByTenantRow[];
}

const fmtRp = (n: number) => `Rp ${Math.round(n || 0).toLocaleString("id-ID")}`;

export function LlmProfitReportCard() {
  const [period, setPeriod] = useState<Period>("monthly");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState("");
  const [data, setData] = useState<ProfitResponse | null>(null);

  const load = useCallback(async () => {
    if (period === "custom" && (!startDate || !endDate)) return;
    setLoading(true);
    setErr("");
    try {
      const qs = new URLSearchParams({ period });
      if (period === "custom") {
        qs.set("start", startDate);
        qs.set("end", endDate);
      }
      const res = await fetch(`/api/platform/llm-profit?${qs.toString()}`);
      const json = (await res.json()) as Partial<ProfitResponse> & { error?: string };
      if (!res.ok) {
        setErr(json.error ?? "Gagal memuat laporan profit LLM");
        return;
      }
      if (json.summary) {
        setData({
          summary: json.summary,
          byModel: json.byModel ?? [],
          byTenant: json.byTenant ?? [],
        });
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

  const s = data?.summary;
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
              Ringkasan modal asli, omzet tagihan tenant, dan estimasi net profit berdasarkan kurs
              dan markup.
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
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setPeriod(tab.id)}
                aria-pressed={period === tab.id}
                className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition ${
                  period === tab.id
                    ? "bg-accent text-accent-ink"
                    : "text-fg-muted hover:text-fg"
                }`}
              >
                {tab.label}
              </button>
            ))}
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
        {err && (
          <div
            role="alert"
            className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs text-rose-700"
          >
            {err}
          </div>
        )}

        {/* KPI strip */}
        <dl className="grid gap-5 border-b border-line-soft pb-6 sm:grid-cols-3 sm:gap-0 sm:divide-x sm:divide-line-soft">
          <div className="sm:pr-6">
            <dt className="text-xs font-medium text-fg-muted">Cost Modal</dt>
            <dd
              className={`bk-tabular mt-1 font-mono text-xl font-semibold text-fg sm:text-2xl ${
                initialLoading ? "animate-pulse text-fg-faint" : ""
              }`}
            >
              {initialLoading ? "…" : fmtRp(s?.realCostIdr ?? 0)}
            </dd>
            <dd className="mt-1 text-[11px] text-fg-muted">Biaya model asli (Rp)</dd>
          </div>
          <div className="sm:px-6">
            <dt className="text-xs font-medium text-fg-muted">Omzet / Tagihan Tenant</dt>
            <dd
              className={`bk-tabular mt-1 font-mono text-xl font-semibold text-fg sm:text-2xl ${
                initialLoading ? "animate-pulse text-fg-faint" : ""
              }`}
            >
              {initialLoading ? "…" : fmtRp(s?.sellCostIdr ?? 0)}
            </dd>
            <dd className="mt-1 text-[11px] text-fg-muted">Nilai yang ditagihkan (Rp)</dd>
          </div>
          <div className="sm:pl-6">
            <dt className="text-xs font-medium text-emerald-800">Net Profit</dt>
            <dd
              className={`bk-tabular mt-1 flex flex-wrap items-baseline gap-2 font-mono text-xl font-semibold text-emerald-700 sm:text-2xl ${
                initialLoading ? "animate-pulse text-emerald-700/50" : ""
              }`}
            >
              <span>{initialLoading ? "…" : fmtRp(s?.profitIdr ?? 0)}</span>
              {!initialLoading && (
                <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                  {(s?.marginPercent ?? 0).toFixed(1)}%
                </span>
              )}
            </dd>
            <dd className="mt-1 text-[11px] text-fg-muted">Omzet dikurangi modal asli</dd>
          </div>
        </dl>

        {/* Breakdown pills */}
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="rounded-full border border-line bg-ink-2 px-3 py-1 font-mono text-[11px] text-fg-muted">
            Margin Model:{" "}
            <strong className="bk-tabular font-semibold text-fg">
              {fmtRp(s?.modelMarginIdr ?? 0)}
            </strong>
          </span>
          <span className="rounded-full border border-line bg-ink-2 px-3 py-1 font-mono text-[11px] text-fg-muted">
            Markup:{" "}
            <strong className="bk-tabular font-semibold text-fg">
              {fmtRp(s?.markupMarginIdr ?? 0)}
            </strong>
          </span>
          <span className="rounded-full border border-line bg-ink-2 px-3 py-1 font-mono text-[11px] text-fg-muted">
            Profit Buffer Kurs:{" "}
            <strong className="bk-tabular font-semibold text-fg">
              {fmtRp(s?.fxBufferProfitIdr ?? 0)}
            </strong>
          </span>
          <span className="bk-tabular ml-auto font-mono text-[11px] text-fg-muted">
            {(s?.totalCalls ?? 0).toLocaleString("id-ID")} request
          </span>
        </div>

        {s && s.legacyRowsWithoutRealCost > 0 && (
          <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50/70 px-3.5 py-2.5 text-xs leading-relaxed text-amber-800">
            <WarningCircle size={15} className="mt-0.5 shrink-0" />
            <span>
              Terdapat <strong>{s.legacyRowsWithoutRealCost}</strong> log penggunaan lama tanpa data
              cost modal asli; nilai modal dihitung dengan estimasi historis.
            </span>
          </div>
        )}

        {/* Per-model & per-tenant breakdown */}
        <div className="grid gap-8 lg:grid-cols-2">
          <div className="min-w-0">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-fg-muted">
              Profit per Model
            </h3>
            <div className="mt-2 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-line text-[10px] font-mono uppercase tracking-wider text-fg-muted">
                  <tr>
                    <th scope="col" className="py-2 pr-3">
                      Model
                    </th>
                    <th scope="col" className="px-3 py-2 text-right">
                      Modal
                    </th>
                    <th scope="col" className="px-3 py-2 text-right">
                      Omzet
                    </th>
                    <th scope="col" className="py-2 pl-3 text-right">
                      Profit
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line-soft">
                  {initialLoading ? (
                    <tr>
                      <td colSpan={4} className="py-5 text-center text-fg-muted">
                        Memuat data…
                      </td>
                    </tr>
                  ) : (data?.byModel ?? []).length === 0 ? (
                    <tr>
                      <td colSpan={4} className="py-5 text-center text-fg-muted">
                        Belum ada pemakaian pada periode ini.
                      </td>
                    </tr>
                  ) : (
                    (data?.byModel ?? []).map((row) => (
                      <tr key={`${row.provider}:${row.model}`}>
                        <td className="py-2.5 pr-3">
                          <div className="font-medium text-fg">{row.displayName || row.model}</div>
                          <div className="mt-0.5 font-mono text-[10px] text-fg-faint">
                            {row.provider} · {row.calls}x
                          </div>
                        </td>
                        <td className="bk-tabular whitespace-nowrap px-3 py-2.5 text-right font-mono text-fg-muted">
                          {fmtRp(row.realCostIdr)}
                        </td>
                        <td className="bk-tabular whitespace-nowrap px-3 py-2.5 text-right font-mono text-fg">
                          {fmtRp(row.sellCostIdr)}
                        </td>
                        <td className="bk-tabular whitespace-nowrap py-2.5 pl-3 text-right font-mono font-semibold text-emerald-700">
                          {fmtRp(row.profitIdr)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div className="min-w-0">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-fg-muted">
              Profit per Tenant
            </h3>
            <div className="mt-2 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-line text-[10px] font-mono uppercase tracking-wider text-fg-muted">
                  <tr>
                    <th scope="col" className="py-2 pr-3">
                      Tenant
                    </th>
                    <th scope="col" className="px-3 py-2 text-right">
                      Modal
                    </th>
                    <th scope="col" className="px-3 py-2 text-right">
                      Omzet
                    </th>
                    <th scope="col" className="py-2 pl-3 text-right">
                      Profit
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line-soft">
                  {initialLoading ? (
                    <tr>
                      <td colSpan={4} className="py-5 text-center text-fg-muted">
                        Memuat data…
                      </td>
                    </tr>
                  ) : (data?.byTenant ?? []).length === 0 ? (
                    <tr>
                      <td colSpan={4} className="py-5 text-center text-fg-muted">
                        Belum ada pemakaian pada periode ini.
                      </td>
                    </tr>
                  ) : (
                    (data?.byTenant ?? []).map((row) => (
                      <tr key={row.tenantId}>
                        <td className="py-2.5 pr-3">
                          <div className="font-medium text-fg">{row.tenantName}</div>
                          <div className="mt-0.5 font-mono text-[10px] text-fg-faint">
                            {row.calls}x
                          </div>
                        </td>
                        <td className="bk-tabular whitespace-nowrap px-3 py-2.5 text-right font-mono text-fg-muted">
                          {fmtRp(row.realCostIdr)}
                        </td>
                        <td className="bk-tabular whitespace-nowrap px-3 py-2.5 text-right font-mono text-fg">
                          {fmtRp(row.sellCostIdr)}
                        </td>
                        <td className="bk-tabular whitespace-nowrap py-2.5 pl-3 text-right font-mono font-semibold text-emerald-700">
                          {fmtRp(row.profitIdr)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
