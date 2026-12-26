"use client";

import { useCallback, useEffect, useState } from "react";
import { ChartLineUp, WarningCircle } from "@phosphor-icons/react";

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
    void load();
  }, [load]);

  const s = data?.summary;

  return (
    <div className="rounded-2xl border border-line bg-surface p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 font-display text-base font-semibold text-fg">
            <ChartLineUp size={18} className="text-fg-muted" />
            Laporan Profit &amp; Margin LLM
          </h2>
          <p className="mt-1 text-sm leading-relaxed text-fg-muted">
            Ringkasan modal asli, omzet tagihan tenant, dan estimasi net profit berdasarkan kurs
            dan markup.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl border border-line bg-ink-2 p-1">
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
                className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                  period === tab.id
                    ? "bg-accent text-accent-ink"
                    : "text-fg-muted hover:text-fg"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
          {period === "custom" && (
            <div className="flex items-center gap-1.5">
              <input
                type="date"
                aria-label="Tanggal mulai"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="rounded-lg border border-fg-faint/30 bg-ink-2 px-2.5 py-1.5 text-xs text-fg"
              />
              <span className="text-xs text-fg-muted">–</span>
              <input
                type="date"
                aria-label="Tanggal selesai"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="rounded-lg border border-fg-faint/30 bg-ink-2 px-2.5 py-1.5 text-xs text-fg"
              />
            </div>
          )}
        </div>
      </div>

      {err && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs text-rose-700">
          {err}
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid gap-3 md:grid-cols-3">
        <div className="rounded-xl border border-line bg-ink-2 p-4">
          <div className="text-xs text-fg-muted">Cost Modal (Rp)</div>
          <div className="mt-1 font-mono text-xl font-semibold text-fg">
            {loading && !s ? "…" : fmtRp(s?.realCostIdr ?? 0)}
          </div>
        </div>
        <div className="rounded-xl border border-line bg-ink-2 p-4">
          <div className="text-xs text-fg-muted">Omzet / Tagihan Tenant (Rp)</div>
          <div className="mt-1 font-mono text-xl font-semibold text-fg">
            {loading && !s ? "…" : fmtRp(s?.sellCostIdr ?? 0)}
          </div>
        </div>
        <div className="rounded-xl border border-emerald-200/70 bg-emerald-50/50 p-4">
          <div className="text-xs text-emerald-800">Net Profit (Rp &amp; %)</div>
          <div className="mt-1 flex items-baseline gap-2 font-mono text-xl font-semibold text-emerald-900">
            <span>{loading && !s ? "…" : fmtRp(s?.profitIdr ?? 0)}</span>
            <span className="text-xs font-medium text-emerald-700">
              ({(s?.marginPercent ?? 0).toFixed(1)}%)
            </span>
          </div>
        </div>
      </div>

      {/* Breakdown Badges */}
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="rounded-full border border-line bg-ink-2 px-3 py-1 font-mono text-fg">
          Margin Model: <strong>{fmtRp(s?.modelMarginIdr ?? 0)}</strong>
        </span>
        <span className="rounded-full border border-line bg-ink-2 px-3 py-1 font-mono text-fg">
          Markup: <strong>{fmtRp(s?.markupMarginIdr ?? 0)}</strong>
        </span>
        <span className="rounded-full border border-line bg-ink-2 px-3 py-1 font-mono text-fg">
          Profit Buffer Kurs: <strong>{fmtRp(s?.fxBufferProfitIdr ?? 0)}</strong>
        </span>
        <span className="ml-auto font-mono text-[11px] text-fg-muted">
          {(s?.totalCalls ?? 0).toLocaleString("id-ID")} request
        </span>
      </div>

      {s && s.legacyRowsWithoutRealCost > 0 && (
        <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50/70 px-3.5 py-2.5 text-xs text-amber-800">
          <WarningCircle size={15} className="mt-0.5 shrink-0" />
          <span>
            Terdapat <strong>{s.legacyRowsWithoutRealCost}</strong> log penggunaan lama tanpa data
            cost modal asli; nilai modal dihitung dengan estimasi historis.
          </span>
        </div>
      )}

      {/* Two compact tables */}
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="overflow-hidden rounded-xl border border-line">
          <div className="border-b border-fg-faint/30 bg-ink-2 px-3.5 py-2 font-mono text-[10px] font-semibold uppercase tracking-wider text-fg-muted">
            Profit per Model
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-line-soft bg-ink-2/50 font-mono text-[10px] uppercase text-fg-muted">
                <tr>
                  <th className="px-3 py-2">Model</th>
                  <th className="px-3 py-2 text-right">Modal</th>
                  <th className="px-3 py-2 text-right">Omzet</th>
                  <th className="px-3 py-2 text-right">Profit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line-soft">
                {(data?.byModel ?? []).length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-3 py-4 text-center text-fg-muted">
                      Belum ada data pada periode ini.
                    </td>
                  </tr>
                ) : (
                  (data?.byModel ?? []).map((row) => (
                    <tr key={`${row.provider}:${row.model}`}>
                      <td className="px-3 py-2">
                        <div className="font-medium text-fg">
                          {row.displayName || row.model}
                        </div>
                        <div className="font-mono text-[10px] text-fg-muted">
                          {row.provider} · {row.calls}x
                        </div>
                      </td>
                      <td className="px-3 py-2 text-right font-mono text-fg-muted">
                        {fmtRp(row.realCostIdr)}
                      </td>
                      <td className="px-3 py-2 text-right font-mono text-fg">
                        {fmtRp(row.sellCostIdr)}
                      </td>
                      <td className="px-3 py-2 text-right font-mono font-semibold text-emerald-700">
                        {fmtRp(row.profitIdr)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="overflow-hidden rounded-xl border border-line">
          <div className="border-b border-fg-faint/30 bg-ink-2 px-3.5 py-2 font-mono text-[10px] font-semibold uppercase tracking-wider text-fg-muted">
            Profit per Tenant
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-line-soft bg-ink-2/50 font-mono text-[10px] uppercase text-fg-muted">
                <tr>
                  <th className="px-3 py-2">Tenant</th>
                  <th className="px-3 py-2 text-right">Modal</th>
                  <th className="px-3 py-2 text-right">Omzet</th>
                  <th className="px-3 py-2 text-right">Profit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line-soft">
                {(data?.byTenant ?? []).length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-3 py-4 text-center text-fg-muted">
                      Belum ada data pada periode ini.
                    </td>
                  </tr>
                ) : (
                  (data?.byTenant ?? []).map((row) => (
                    <tr key={row.tenantId}>
                      <td className="px-3 py-2">
                        <div className="font-medium text-fg">{row.tenantName}</div>
                        <div className="font-mono text-[10px] text-fg-muted">{row.calls}x</div>
                      </td>
                      <td className="px-3 py-2 text-right font-mono text-fg-muted">
                        {fmtRp(row.realCostIdr)}
                      </td>
                      <td className="px-3 py-2 text-right font-mono text-fg">
                        {fmtRp(row.sellCostIdr)}
                      </td>
                      <td className="px-3 py-2 text-right font-mono font-semibold text-emerald-700">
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
  );
}
