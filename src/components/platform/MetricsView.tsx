"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import type { Icon } from "@phosphor-icons/react";
import {
  ArrowDown,
  ArrowUp,
  ChatCircleDots,
  DeviceMobile,
  Minus,
  Pulse,
  Robot,
  UsersThree,
  WarningCircle,
} from "@phosphor-icons/react";
import { StatusBadge } from "@/components/ui/Badge";
import { RefreshButton } from "@/components/ui/RefreshButton";
import { AnimatedCounter } from "@/components/ui/AnimatedCounter";
import { InteractiveSparkline, type SparklinePoint } from "@/components/ui/InteractiveSparkline";
import { ActivityHeatmap } from "@/components/ui/ActivityHeatmap";
import { StatusPulseDot, type PulseTone } from "@/components/ui/StatusPulseDot";
import { formatDateTime, formatNumber, formatRupiah } from "@/lib/format";
import type { PlatformMetrics, PlatformMetricRange } from "@/lib/platform";

const RANGE_OPTIONS: { days: PlatformMetricRange; label: string }[] = [
  { days: 7, label: "7 hari" },
  { days: 30, label: "30 hari" },
  { days: 90, label: "90 hari" },
];

const dateLabelFormatter = new Intl.DateTimeFormat("id-ID", {
  timeZone: "UTC",
  day: "2-digit",
  month: "short",
  year: "numeric",
});

function fmtNumber(value: number): string {
  return formatNumber(value);
}

function fmtDecimal(value: number, maximumFractionDigits = 1): string {
  return value.toLocaleString("id-ID", { maximumFractionDigits });
}

function fmtRupiah(value: number): string {
  return formatRupiah(value);
}

function fmtDateTimeWib(iso: string): string {
  const formatted = formatDateTime(iso);
  return formatted === "-" ? iso : `${formatted} WIB`;
}

function fmtDayLabel(day: string): string {
  const [, month, date] = day.split("-");
  return month && date ? `${date}/${month}` : day;
}

function fmtPeriodEnd(day: string): string {
  const [year, month, date] = day.split("-").map(Number);
  if (!year || !month || !date) return day;
  return dateLabelFormatter.format(new Date(Date.UTC(year, month - 1, date)));
}

function fmtLatency(ms: number | null): string {
  if (ms === null) return "—";
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${fmtDecimal(ms / 1000)} dtk`;
}

function niceCeil(value: number): number {
  if (value <= 4) return 4;
  const exponent = Math.floor(Math.log10(value));
  const base = 10 ** exponent;
  const fraction = value / base;
  const steps = [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10];
  const nice = steps.find((step) => step >= fraction) ?? 10;
  return nice * base;
}

const DELIVERY_STATUS_LABEL: Record<string, string> = {
  queued: "Antre",
  pending: "Menunggu",
  sent: "Terkirim",
  delivered: "Tersampai",
  read: "Dibaca",
  failed: "Gagal",
  unknown: "Tidak diketahui",
};

const DELIVERY_STATUS_BAR: Record<string, string> = {
  queued: "bg-slate-400",
  pending: "bg-amber-400",
  sent: "bg-emerald-500",
  delivered: "bg-teal-500",
  read: "bg-sky-500",
  failed: "bg-rose-500",
  unknown: "bg-slate-400",
};

const DEVICE_STATUS_LABEL: Record<string, string> = {
  ready: "Siap",
  connected: "Terhubung",
  disconnected: "Terputus",
  connecting: "Menghubungkan",
  qr: "Menunggu QR",
  error: "Error",
  unknown: "Tidak diketahui",
};

const DEVICE_STATUS_BAR: Record<string, string> = {
  ready: "bg-emerald-500",
  connected: "bg-emerald-500",
  disconnected: "bg-slate-400",
  connecting: "bg-amber-400",
  qr: "bg-amber-400",
  error: "bg-rose-500",
  unknown: "bg-slate-400",
};

const AI_FEATURE_LABEL: Record<string, string> = {
  auto_reply: "Balasan otomatis",
  chat_audit: "Audit chat",
  ai_insights: "AI Insights",
  summary: "Ringkasan",
  translate: "Terjemahan",
};

function KpiCard({
  icon: Icon,
  label,
  value,
  numericValue,
  format,
  decimals,
  suffix,
  inlineNote,
  hint,
  sparklineData,
  pulseTone,
  pulseActive = true,
}: {
  icon: Icon;
  label: string;
  value?: string;
  numericValue?: number;
  format?: (value: number) => string;
  decimals?: number;
  suffix?: string;
  inlineNote?: ReactNode;
  hint?: ReactNode;
  sparklineData?: SparklinePoint[];
  pulseTone?: PulseTone;
  pulseActive?: boolean;
}) {
  return (
    <div className="group rounded-2xl border border-line bg-surface p-5 shadow-sm shadow-ink/5 transition-all duration-200 hover:border-accent/30 hover:shadow-md hover:shadow-accent/5">
      <div className="flex items-start justify-between gap-3">
        <p className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-widest text-fg-muted">
          {pulseTone && <StatusPulseDot tone={pulseTone} size="sm" active={pulseActive} />}
          <span>{label}</span>
        </p>
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-accent/15 bg-accent/10 text-emerald-700 transition-transform duration-200 group-hover:scale-105">
          <Icon size={16} weight="duotone" />
        </span>
      </div>
      <div className="mt-2 flex flex-wrap items-baseline gap-x-1.5">
        <p className="bk-tabular font-display text-3xl font-bold tracking-tight text-fg">
          {numericValue !== undefined ? (
            <AnimatedCounter
              value={numericValue}
              format={format}
              decimals={decimals}
              suffix={suffix}
            />
          ) : (
            value
          )}
        </p>
        {inlineNote && <span className="text-base font-medium text-fg-faint">{inlineNote}</span>}
      </div>
      {sparklineData && sparklineData.length > 0 && (
        <div className="mt-3">
          <InteractiveSparkline
            data={sparklineData}
            height={36}
            valueLabel="Total"
            valueFormat={fmtNumber}
            ariaLabel={`Tren ${label}`}
          />
        </div>
      )}
      {hint && <div className="mt-2 text-xs leading-relaxed text-fg-muted">{hint}</div>}
    </div>
  );
}

function EmptyState({ children }: { children: ReactNode }) {
  return (
    <p className="mt-4 rounded-xl border border-dashed border-line bg-surface-2/60 px-4 py-6 text-center text-sm text-fg-muted">
      {children}
    </p>
  );
}

function DeltaHint({ pct, previous }: { pct: number | null; previous: number }) {
  if (pct === null) {
    return (
      <span>
        {previous === 0 ? "Belum ada pembanding" : "Tidak ada perubahan data pembanding"}
        {previous > 0 ? ` (${fmtNumber(previous)} pesan)` : ""}
      </span>
    );
  }
  const positive = pct > 0;
  const negative = pct < 0;
  return (
    <span className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
      <span
        className={`inline-flex items-center gap-0.5 font-semibold ${
          positive ? "text-emerald-700" : negative ? "text-rose-600" : "text-fg-muted"
        }`}
      >
        {positive ? (
          <ArrowUp size={12} weight="bold" />
        ) : negative ? (
          <ArrowDown size={12} weight="bold" />
        ) : (
          <Minus size={12} weight="bold" />
        )}
        {fmtDecimal(Math.abs(pct))}%
      </span>
      <span>vs periode sebelumnya ({fmtNumber(previous)} pesan)</span>
    </span>
  );
}

// Panel metrik lintas tenant — semua angka dihitung dari data produksi
// (Neon), dikelompokkan per hari WIB. Tidak ada nilai dummy: periode tanpa
// data ditampilkan eksplisit sebagai nol/kosong beserta konteksnya.
export function MetricsView({ initial }: { initial: PlatformMetrics }) {
  const {
    rangeDays,
    generatedAt,
    summary,
    dailyBreakdown,
    deliveryBreakdown,
    conversations,
    aiUsage,
    deviceStatus,
    deviceAttention,
    topTenants,
    planDistribution,
    subscriptions,
    financial,
  } = initial;

  const axisMax = niceCeil(Math.max(1, ...dailyBreakdown.map((d) => d.total)));
  const labelStep = rangeDays <= 7 ? 1 : rangeDays <= 30 ? 5 : 15;
  const shouldShowDayLabel = (index: number) =>
    index === 0 ||
    index === dailyBreakdown.length - 1 ||
    (index % labelStep === 0 && index < dailyBreakdown.length - Math.ceil(labelStep * 0.5));

  const peakDay = dailyBreakdown.reduce(
    (best, day) => (day.total > best.total ? day : best),
    dailyBreakdown[0] ?? { day: "", incoming: 0, outgoing: 0, failed: 0, total: 0 },
  );
  const activeDays = dailyBreakdown.filter((d) => d.total > 0).length;
  const avgPerDay = rangeDays > 0 ? summary.totalMessages / rangeDays : 0;

  const maxDelivery = Math.max(1, ...deliveryBreakdown.map((d) => d.count));
  const maxAiFeature = Math.max(1, ...aiUsage.byFeature.map((f) => f.requests));
  const maxTenantMessages = Math.max(1, ...topTenants.map((t) => t.messages));

  const conversationRows = [
    { key: "open", label: "Terbuka", color: "bg-sky-500", value: conversations.open },
    { key: "pending", label: "Tertunda", color: "bg-amber-400", value: conversations.pending },
    { key: "resolved", label: "Selesai", color: "bg-emerald-500", value: conversations.resolved },
    { key: "other", label: "Lainnya", color: "bg-slate-400", value: conversations.other },
  ].filter((row) => row.key !== "other" || row.value > 0);

  return (
    <div className="space-y-6">
      {/* Toolbar: rentang waktu + refresh */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div
          role="group"
          aria-label="Rentang waktu metrik"
          className="inline-flex w-fit items-center gap-1 rounded-full border border-line bg-surface p-1 shadow-sm shadow-ink/5"
        >
          {RANGE_OPTIONS.map((option) => {
            const active = option.days === rangeDays;
            return (
              <Link
                key={option.days}
                href={`/platform/metrics?days=${option.days}`}
                scroll={false}
                aria-current={active ? "true" : undefined}
                className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                  active
                    ? "bg-accent text-accent-ink shadow-sm shadow-accent/20"
                    : "text-fg-muted hover:bg-surface-2 hover:text-fg"
                }`}
              >
                {option.label}
              </Link>
            );
          })}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-xs text-fg-muted">
            Diperbarui {fmtDateTimeWib(generatedAt)}
          </span>
          <RefreshButton size="sm" />
        </div>
      </div>

      {/* KPI utama */}
      <section aria-label="Ringkasan utama" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          icon={Pulse}
          label={`Total pesan (${rangeDays} hari)`}
          numericValue={summary.totalMessages}
          format={fmtNumber}
          sparklineData={dailyBreakdown.map((d) => ({
            label: fmtDayLabel(d.day),
            value: d.total,
            secondaryValue: d.failed,
            secondaryLabel: "Gagal",
          }))}
          hint={
            <>
              <DeltaHint pct={summary.messageDeltaPct} previous={summary.previousTotalMessages} />
              <p className="mt-1">
                {fmtNumber(summary.incomingMessages)} masuk ·{" "}
                {fmtNumber(summary.outgoingMessages)} keluar
              </p>
            </>
          }
        />
        <KpiCard
          icon={Pulse}
          label="Tingkat sukses kirim"
          value={summary.deliverySuccessRate === null ? "—" : undefined}
          numericValue={summary.deliverySuccessRate ?? undefined}
          decimals={1}
          suffix="%"
          pulseTone={
            summary.deliverySuccessRate === null
              ? "neutral"
              : summary.deliverySuccessRate >= 95
                ? "success"
                : summary.deliverySuccessRate >= 80
                  ? "warning"
                  : "danger"
          }
          pulseActive={summary.deliverySuccessRate !== null}
          hint={
            summary.outgoingMessages > 0 ? (
              <p>
                {fmtNumber(summary.outgoingMessages)} pesan keluar ·{" "}
                {fmtNumber(summary.failedMessages)} gagal
              </p>
            ) : (
              <p>Belum ada pesan keluar pada rentang ini.</p>
            )
          }
        />
        <KpiCard
          icon={UsersThree}
          label="Tenant aktif"
          numericValue={summary.activeTenants}
          format={fmtNumber}
          inlineNote={`/ ${fmtNumber(summary.totalTenants)}`}
          hint={
            <p>
              {fmtNumber(summary.payingTenants)} berlangganan berbayar (non-internal) ·{" "}
              {fmtNumber(summary.newTenants)} baru · {fmtNumber(summary.suspendedTenants)} suspended
            </p>
          }
        />
        <KpiCard
          icon={DeviceMobile}
          label="Device online"
          numericValue={summary.onlineDevices}
          format={fmtNumber}
          inlineNote={`/ ${fmtNumber(summary.totalDevices)}`}
          pulseTone={
            summary.totalDevices === 0
              ? "neutral"
              : summary.attentionDevices > 0
                ? "warning"
                : "success"
          }
          pulseActive={summary.onlineDevices > 0}
          hint={
            <p>
              {summary.totalDevices === 0
                ? "Belum ada device terdaftar."
                : summary.attentionDevices > 0
                  ? `${fmtNumber(summary.attentionDevices)} device perlu perhatian.`
                  : "Semua device dalam kondisi siap."}
            </p>
          }
        />
      </section>

      {/* Heatmap aktivitas lintas tenant */}
      <ActivityHeatmap
        data={dailyBreakdown.map((d) => ({
          isoDate: d.day,
          label: fmtPeriodEnd(d.day),
          count: d.total,
          incoming: d.incoming,
          outgoing: d.outgoing,
        }))}
        title={`Heatmap Aktivitas Lintas Tenant (${rangeDays} Hari)`}
        unitLabel="pesan"
      />

      {/* Grafik aktivitas harian */}
      <section className="rounded-2xl border border-line bg-surface p-5 shadow-sm shadow-ink/5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-semibold tracking-tight">
              Aktivitas pesan harian
            </h2>
            <p className="mt-1 text-xs text-fg-muted">
              {rangeDays} hari terakhir menurut WIB, termasuk hari ini. Hari tanpa aktivitas
              ditampilkan sebagai nol.
            </p>
          </div>
          <div className="flex items-center gap-4 text-[11px] text-fg-muted">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-accent" /> Masuk
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-sky-500" /> Keluar
            </span>
          </div>
        </div>

        <div className="mt-6 flex gap-2">
          <div className="relative h-52 w-9 shrink-0 font-mono text-[10px] leading-none text-fg-faint">
            <span className="absolute right-0 top-0">{fmtNumber(axisMax)}</span>
            <span className="absolute right-0 top-1/2 -translate-y-1/2">
              {fmtNumber(Math.round(axisMax / 2))}
            </span>
            <span className="absolute bottom-0 right-0">0</span>
          </div>
          <div className="min-w-0 flex-1">
            <div className="relative h-52" role="img" aria-label={`Grafik pesan masuk dan keluar ${rangeDays} hari terakhir`}>
              <div className="pointer-events-none absolute inset-0 flex flex-col justify-between">
                <div className="h-px w-full bg-line" />
                <div className="h-px w-full bg-line/70" />
                <div className="h-px w-full bg-line" />
              </div>
              <div
                className={`absolute inset-0 flex items-end ${
                  rangeDays > 30 ? "gap-px" : "gap-0.5 sm:gap-1"
                }`}
              >
                {dailyBreakdown.map((d, i) => {
                  const tooltipPos =
                    i === 0
                      ? "left-0"
                      : i === dailyBreakdown.length - 1
                        ? "right-0"
                        : "left-1/2 -translate-x-1/2";
                  return (
                    <div
                      key={d.day}
                      className="group relative flex h-full min-w-0 flex-1 items-end justify-center"
                    >
                      {d.total > 0 ? (
                        <div
                          className="flex w-full max-w-7 flex-col-reverse"
                          style={{
                            height: `${(d.total / axisMax) * 100}%`,
                            minHeight: 2,
                          }}
                        >
                          {d.incoming > 0 && (
                            <div
                              className="w-full bg-accent transition-colors group-hover:bg-accent-bright"
                              style={{ flexGrow: d.incoming, flexBasis: 0 }}
                            />
                          )}
                          {d.outgoing > 0 && (
                            <div
                              className="w-full bg-sky-500 transition-colors group-hover:bg-sky-600"
                              style={{ flexGrow: d.outgoing, flexBasis: 0 }}
                            />
                          )}
                        </div>
                      ) : (
                        <div className="h-[2px] w-full max-w-7 rounded-full bg-line" />
                      )}
                      <div
                        className={`pointer-events-none absolute bottom-full z-10 mb-2 hidden w-max rounded-xl border border-line bg-surface px-2.5 py-2 text-left text-[11px] leading-relaxed shadow-lg group-hover:block ${tooltipPos}`}
                      >
                        <p className="font-mono text-fg">{d.day}</p>
                        <p className="mt-1 text-fg-muted">
                          Masuk: <span className="font-semibold text-fg">{fmtNumber(d.incoming)}</span>
                        </p>
                        <p className="text-fg-muted">
                          Keluar: <span className="font-semibold text-fg">{fmtNumber(d.outgoing)}</span>
                        </p>
                        <p className="text-fg-muted">
                          Gagal: <span className="font-semibold text-fg">{fmtNumber(d.failed)}</span>
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
            <div className="relative mt-1.5 h-4">
              {dailyBreakdown.map((d, i) =>
                shouldShowDayLabel(i) ? (
                  <span
                    key={d.day}
                    className="absolute -translate-x-1/2 font-mono text-[10px] text-fg-faint"
                    style={{ left: `${((i + 0.5) / dailyBreakdown.length) * 100}%` }}
                  >
                    {fmtDayLabel(d.day)}
                  </span>
                ) : null,
              )}
            </div>
          </div>
        </div>

        <div className="mt-4 grid gap-3 border-t border-line-soft pt-4 sm:grid-cols-3">
          <div>
            <p className="text-[11px] uppercase tracking-wider text-fg-faint">Rata-rata / hari</p>
            <p className="bk-tabular mt-0.5 text-sm font-semibold text-fg">
              {fmtDecimal(avgPerDay)} pesan
            </p>
          </div>
          <div>
            <p className="text-[11px] uppercase tracking-wider text-fg-faint">Hari puncak</p>
            <p className="bk-tabular mt-0.5 text-sm font-semibold text-fg">
              {peakDay.total > 0 ? `${fmtNumber(peakDay.total)} pesan · ${peakDay.day}` : "—"}
            </p>
          </div>
          <div>
            <p className="text-[11px] uppercase tracking-wider text-fg-faint">Hari aktif</p>
            <p className="bk-tabular mt-0.5 text-sm font-semibold text-fg">
              {activeDays} dari {rangeDays} hari
            </p>
          </div>
        </div>
      </section>

      {/* Status pengiriman, AI, percakapan */}
      <section className="grid gap-4 lg:grid-cols-3">
        <div className="rounded-2xl border border-line bg-surface p-5 shadow-sm shadow-ink/5 sm:p-6">
          <h2 className="font-display text-lg font-semibold tracking-tight">
            Status pesan keluar
          </h2>
          <p className="mt-1 text-xs text-fg-muted">
            Distribusi status {fmtNumber(summary.outgoingMessages)} pesan keluar pada rentang ini.
          </p>
          {deliveryBreakdown.length === 0 ? (
            <EmptyState>Belum ada pesan keluar pada periode ini.</EmptyState>
          ) : (
            <ul className="mt-4 space-y-3">
              {deliveryBreakdown.map((status) => {
                const label = DELIVERY_STATUS_LABEL[status.status] ?? status.status;
                const color = DELIVERY_STATUS_BAR[status.status] ?? "bg-accent";
                return (
                  <li key={status.status}>
                    <div className="flex items-center justify-between text-sm">
                      <span className="text-fg-muted">{label}</span>
                      <span className="bk-tabular font-semibold text-fg">
                        {fmtNumber(status.count)}
                      </span>
                    </div>
                    <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface-2">
                      <div
                        className={`h-full rounded-full ${color}`}
                        style={{ width: `${Math.max(4, (status.count / maxDelivery) * 100)}%` }}
                      />
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="rounded-2xl border border-line bg-surface p-5 shadow-sm shadow-ink/5 sm:p-6">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="flex items-center gap-2 font-display text-lg font-semibold tracking-tight">
                <Robot size={18} weight="duotone" className="text-emerald-700" />
                Pemakaian AI
              </h2>
              <p className="mt-1 text-xs text-fg-muted">
                Panggilan model AI tercatat pada rentang ini.
              </p>
            </div>
          </div>
          {aiUsage.totalRequests === 0 ? (
            <EmptyState>Belum ada pemanggilan AI pada periode ini.</EmptyState>
          ) : (
            <>
              <div className="mt-4 flex items-baseline gap-2">
                <p className="bk-tabular font-display text-3xl font-bold tracking-tight text-fg">
                  {fmtNumber(aiUsage.totalRequests)}
                </p>
                <span className="text-xs text-fg-muted">panggilan</span>
                {aiUsage.errorRequests > 0 && (
                  <span className="ml-auto rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-semibold text-rose-700">
                    {fmtNumber(aiUsage.errorRequests)} gagal
                  </span>
                )}
              </div>
              <div className="mt-3 grid grid-cols-3 gap-2">
                <div className="rounded-xl border border-line-soft bg-surface-2/50 px-2.5 py-2">
                  <p className="text-[10px] uppercase tracking-wider text-fg-faint">Sukses</p>
                  <p className="bk-tabular mt-0.5 text-sm font-semibold text-fg">
                    {aiUsage.successRate === null ? "—" : `${fmtDecimal(aiUsage.successRate)}%`}
                  </p>
                </div>
                <div className="rounded-xl border border-line-soft bg-surface-2/50 px-2.5 py-2">
                  <p className="text-[10px] uppercase tracking-wider text-fg-faint">Token</p>
                  <p className="bk-tabular mt-0.5 text-sm font-semibold text-fg">
                    {fmtNumber(aiUsage.totalTokens)}
                  </p>
                </div>
                <div className="rounded-xl border border-line-soft bg-surface-2/50 px-2.5 py-2">
                  <p className="text-[10px] uppercase tracking-wider text-fg-faint">Latensi</p>
                  <p className="bk-tabular mt-0.5 text-sm font-semibold text-fg">
                    {fmtLatency(aiUsage.avgLatencyMs)}
                  </p>
                </div>
              </div>
              {aiUsage.byFeature.length > 0 && (
                <ul className="mt-4 space-y-2.5">
                  {aiUsage.byFeature.map((feature) => (
                    <li key={feature.feature}>
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="truncate text-fg-muted">
                          {AI_FEATURE_LABEL[feature.feature] ??
                            feature.feature.replace(/_/g, " ")}
                        </span>
                        <span className="bk-tabular shrink-0 text-fg">
                          {fmtNumber(feature.requests)} · {fmtNumber(feature.tokens)} token
                        </span>
                      </div>
                      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-surface-2">
                        <div
                          className="h-full rounded-full bg-accent"
                          style={{
                            width: `${Math.max(4, (feature.requests / maxAiFeature) * 100)}%`,
                          }}
                        />
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </div>

        <div className="rounded-2xl border border-line bg-surface p-5 shadow-sm shadow-ink/5 sm:p-6">
          <h2 className="flex items-center gap-2 font-display text-lg font-semibold tracking-tight">
            <ChatCircleDots size={18} weight="duotone" className="text-emerald-700" />
            Percakapan baru
          </h2>
          <p className="mt-1 text-xs text-fg-muted">
            Percakapan yang dibuat dalam rentang ini, menurut status.
          </p>
          {conversations.total === 0 ? (
            <EmptyState>Belum ada percakapan baru pada periode ini.</EmptyState>
          ) : (
            <>
              <div className="mt-4 flex items-baseline gap-2">
                <p className="bk-tabular font-display text-3xl font-bold tracking-tight text-fg">
                  {fmtNumber(conversations.total)}
                </p>
                <span className="text-xs text-fg-muted">percakapan</span>
                {conversations.resolutionRate !== null && (
                  <span className="ml-auto rounded-full bg-surface-2 px-2 py-0.5 text-[10px] font-semibold text-fg-muted">
                    {fmtDecimal(conversations.resolutionRate)}% selesai
                  </span>
                )}
              </div>
              <ul className="mt-4 space-y-3">
                {conversationRows.map((row) => (
                  <li key={row.key}>
                    <div className="flex items-center justify-between text-sm">
                      <span className="text-fg-muted">{row.label}</span>
                      <span className="bk-tabular font-semibold text-fg">{fmtNumber(row.value)}</span>
                    </div>
                    <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface-2">
                      <div
                        className={`h-full rounded-full ${row.color}`}
                        style={{
                          width: `${Math.max(4, (row.value / Math.max(1, conversations.total)) * 100)}%`,
                        }}
                      />
                    </div>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      </section>

      {/* Device & top tenant */}
      <section className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-2xl border border-line bg-surface p-5 shadow-sm shadow-ink/5 sm:p-6">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-semibold tracking-tight">Status device</h2>
              <p className="mt-1 text-xs text-fg-muted">
                Snapshot seluruh device tenant saat ini ({fmtNumber(summary.totalDevices)} device).
              </p>
            </div>
            <Link
              href="/platform/devices"
              className="shrink-0 text-xs font-semibold text-emerald-700 hover:text-emerald-800"
            >
              Lihat semua →
            </Link>
          </div>
          {deviceStatus.length === 0 ? (
            <EmptyState>Belum ada device terdaftar.</EmptyState>
          ) : (
            <ul className="mt-4 space-y-3">
              {deviceStatus.map((status) => {
                const label = DEVICE_STATUS_LABEL[status.status] ?? status.status;
                const color = DEVICE_STATUS_BAR[status.status] ?? "bg-slate-400";
                const share =
                  summary.totalDevices > 0 ? (status.count / summary.totalDevices) * 100 : 0;
                return (
                  <li key={status.status}>
                    <div className="flex items-center justify-between text-sm">
                      <span className="text-fg-muted">{label}</span>
                      <span className="bk-tabular font-semibold text-fg">
                        {fmtNumber(status.count)}{" "}
                        <span className="font-normal text-fg-faint">
                          ({fmtDecimal(share)}%)
                        </span>
                      </span>
                    </div>
                    <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface-2">
                      <div
                        className={`h-full rounded-full ${color}`}
                        style={{ width: `${Math.max(4, share)}%` }}
                      />
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          {deviceAttention.length > 0 ? (
            <div className="mt-5 border-t border-line-soft pt-4">
              <p className="text-xs font-semibold uppercase tracking-wider text-fg-muted">
                Perlu perhatian ({fmtNumber(deviceAttention.length)})
              </p>
              <ul className="mt-2.5 space-y-2">
                {deviceAttention.slice(0, 5).map((device) => (
                  <li
                    key={device.id}
                    className="flex items-start justify-between gap-3 rounded-xl border border-amber-500/30 bg-amber-500/5 px-3 py-2.5"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-fg">
                        {device.label || "Tanpa label"}{" "}
                        <span className="font-normal text-fg-muted">· {device.tenantName}</span>
                      </p>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-fg-muted">
                        <StatusBadge
                          domain="device"
                          value={device.status}
                          label={DEVICE_STATUS_LABEL[device.status] ?? device.status}
                        />
                        {device.hasRestriction ? <span>· Dibatasi</span> : null}
                        <span>· {fmtDateTimeWib(device.updatedAt)}</span>
                      </div>
                    </div>
                    <WarningCircle size={16} className="mt-0.5 shrink-0 text-amber-600" />
                  </li>
                ))}
              </ul>
              {deviceAttention.length > 5 && (
                <p className="mt-2 text-[11px] text-fg-muted">
                  +{fmtNumber(deviceAttention.length - 5)} device lain perlu perhatian.
                </p>
              )}
            </div>
          ) : (
            summary.totalDevices > 0 && (
              <p className="mt-4 rounded-xl border border-dashed border-line bg-surface-2/60 px-4 py-3 text-center text-xs text-fg-muted">
                Semua device dalam kondisi siap.
              </p>
            )
          )}
        </div>

        <div className="rounded-2xl border border-line bg-surface p-5 shadow-sm shadow-ink/5 sm:p-6">
          <h2 className="font-display text-lg font-semibold tracking-tight">
            Top 5 tenant (pesan)
          </h2>
          <p className="mt-1 text-xs text-fg-muted">
            Tenant dengan volume pesan terbanyak pada rentang ini. Aktivitas tenant internal/demo
            tetap dihitung dan ditandai.
          </p>
          {topTenants.length === 0 ? (
            <EmptyState>Belum ada pemakaian pesan pada periode ini.</EmptyState>
          ) : (
            <ol className="mt-4 space-y-3.5">
              {topTenants.map((tenant, index) => (
                <li key={tenant.id}>
                  <div className="flex items-center justify-between gap-3 text-sm">
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="w-4 shrink-0 font-mono text-xs text-fg-faint">
                        {index + 1}
                      </span>
                      <Link
                        href={`/platform/tenants/${tenant.id}`}
                        className="truncate font-medium text-fg hover:text-emerald-700"
                      >
                        {tenant.name}
                      </Link>
                      {tenant.isInternal && (
                        <span className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                          Internal/Demo
                        </span>
                      )}
                      {tenant.planName && !tenant.isInternal && (
                        <span className="hidden shrink-0 rounded-full bg-surface-2 px-2 py-0.5 text-[10px] font-semibold text-fg-muted sm:inline">
                          {tenant.planName}
                        </span>
                      )}
                    </div>
                    <span className="bk-tabular shrink-0 font-semibold text-fg">
                      {fmtNumber(tenant.messages)}
                    </span>
                  </div>
                  <div className="ml-6 mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface-2">
                    <div
                      className={`h-full rounded-full ${tenant.isInternal ? "bg-amber-400" : "bg-accent"}`}
                      style={{
                        width: `${Math.max(4, (tenant.messages / maxTenantMessages) * 100)}%`,
                      }}
                    />
                  </div>
                </li>
              ))}
            </ol>
          )}
        </div>
      </section>

      {/* Langganan & keuangan */}
      <section className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-2xl border border-line bg-surface p-5 shadow-sm shadow-ink/5 sm:p-6">
          <h2 className="font-display text-lg font-semibold tracking-tight">
            Langganan & paket
          </h2>
          <p className="mt-1 text-xs text-fg-muted">
            Sebaran paket seluruh tenant (termasuk internal/demo) dan daftar tenant berplan.
          </p>

          {planDistribution.length > 0 && (
            <ul className="mt-4 grid gap-2 sm:grid-cols-3">
              {planDistribution.map((plan) => (
                <li
                  key={plan.planName}
                  className="rounded-xl border border-line-soft bg-surface-2/50 px-3 py-2.5"
                >
                  <p className="truncate text-xs text-fg-muted">{plan.planName}</p>
                  <p className="bk-tabular mt-0.5 font-display text-xl font-semibold tracking-tight text-fg">
                    {fmtNumber(plan.tenants)}{" "}
                    <span className="font-sans text-xs font-normal text-fg-muted">tenant</span>
                  </p>
                  <p className="mt-0.5 text-[11px] text-fg-muted">
                    {plan.priceMonthly !== null
                      ? `${fmtRupiah(plan.priceMonthly)}/bln`
                      : plan.kind === "prepaid"
                        ? "Prabayar"
                        : "Tanpa harga bulanan"}
                  </p>
                </li>
              ))}
            </ul>
          )}

          {subscriptions.length === 0 ? (
            <EmptyState>Belum ada tenant yang memiliki plan.</EmptyState>
          ) : (
            <ul className="mt-4 divide-y divide-line-soft">
              {subscriptions.map((subscription) => (
                <li
                  key={subscription.tenantId}
                  className="flex items-start justify-between gap-3 py-3"
                >
                  <div className="min-w-0">
                    <Link
                      href={`/platform/tenants/${subscription.tenantId}`}
                      className="truncate text-sm font-medium text-fg hover:text-emerald-700"
                    >
                      {subscription.tenantName}
                    </Link>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5">
                      <span className="rounded-full bg-surface-2 px-2 py-0.5 text-[10px] font-semibold text-fg-muted">
                        {subscription.planName}
                      </span>
                      {subscription.isInternal && (
                        <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                          Internal/Demo
                        </span>
                      )}
                      {subscription.suspended && (
                        <StatusBadge domain="tenantStatus" value="suspended" />
                      )}
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="bk-tabular text-sm font-semibold text-fg">
                      {subscription.priceMonthly !== null
                        ? `${fmtRupiah(subscription.priceMonthly)}/bln`
                        : "—"}
                    </p>
                    <p className="text-[11px] text-fg-muted">
                      {subscription.periodEnd
                        ? `s.d. ${fmtPeriodEnd(subscription.periodEnd)}`
                        : "Tanpa batas periode"}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="rounded-2xl border border-line bg-surface p-5 shadow-sm shadow-ink/5 sm:p-6">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-semibold tracking-tight">
                Keuangan & penagihan
              </h2>
              <p className="mt-1 text-xs text-fg-muted">
                MRR dihitung dari plan subscription tenant aktif non-internal. Pendapatan dan order
                mengikuti bulan berjalan (WIB).
              </p>
            </div>
            <Link
              href="/platform/orders"
              className="shrink-0 text-xs font-semibold text-emerald-700 hover:text-emerald-800"
            >
              Lihat order →
            </Link>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-3">
            <div className="rounded-xl border border-accent/30 bg-accent/5 p-4">
              <p className="text-[11px] font-medium uppercase tracking-wider text-emerald-700">
                MRR (non-internal)
              </p>
              <p className="bk-tabular mt-1.5 font-display text-2xl font-bold tracking-tight text-fg">
                {fmtRupiah(financial.mrr)}
              </p>
              <p className="mt-1 text-[11px] text-fg-muted">
                {fmtNumber(summary.payingTenants)} tenant berlangganan berbayar
              </p>
            </div>
            <div className="rounded-xl border border-line-soft bg-surface-2/50 p-4">
              <p className="text-[11px] font-medium uppercase tracking-wider text-fg-muted">
                Pendapatan MTD
              </p>
              <p className="bk-tabular mt-1.5 font-display text-2xl font-bold tracking-tight text-fg">
                {fmtRupiah(financial.totalRevenueMtd)}
              </p>
              <p className="mt-1 text-[11px] text-fg-muted">
                {financial.totalOrdersPaid > 0
                  ? `${fmtNumber(financial.totalOrdersPaid)} order lunas bulan ini`
                  : "Belum ada order lunas bulan ini"}
              </p>
            </div>
            <div className="rounded-xl border border-line-soft bg-surface-2/50 p-4">
              <p className="text-[11px] font-medium uppercase tracking-wider text-fg-muted">
                Order lunas MTD
              </p>
              <p className="bk-tabular mt-1.5 font-display text-2xl font-bold tracking-tight text-fg">
                {fmtNumber(financial.totalOrdersPaid)}
              </p>
              <p className="mt-1 text-[11px] text-fg-muted">Sejak awal bulan berjalan</p>
            </div>
            <div className="rounded-xl border border-line-soft bg-surface-2/50 p-4">
              <p className="text-[11px] font-medium uppercase tracking-wider text-fg-muted">
                Volume prabayar MTD
              </p>
              <p className="bk-tabular mt-1.5 font-display text-2xl font-bold tracking-tight text-fg">
                {fmtNumber(financial.prepaidVolume)}
              </p>
              <p className="mt-1 text-[11px] text-fg-muted">Pesan dari top-up lunas</p>
            </div>
          </div>

          {financial.totalOrdersPaid === 0 && (
            <p className="mt-4 rounded-xl border border-dashed border-line bg-surface-2/60 px-4 py-3 text-xs leading-relaxed text-fg-muted">
              Belum ada order berstatus lunas yang tercatat di database untuk bulan ini, sehingga
              pendapatan, order, dan volume prabayar MTD bernilai nol. Angka MRR di atas berasal
              dari plan aktif tenant, bukan placeholder.
            </p>
          )}
        </div>
      </section>

      <p className="text-[11px] leading-relaxed text-fg-faint">
        Sumber data: agregasi Neon PostgreSQL (MessageLog, Device, Tenant, Plan, Order,
        Conversation, AiUsageLog) per {fmtDateTimeWib(generatedAt)}. Pengelompokan hari dan batas
        bulan menggunakan zona waktu WIB (Asia/Jakarta). Catatan internal tidak dihitung sebagai
        pesan.
      </p>
    </div>
  );
}
