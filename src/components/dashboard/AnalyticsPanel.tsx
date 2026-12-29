"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowClockwise, DownloadSimple, SpinnerGap } from "@phosphor-icons/react";
import {
  DataTable,
  DataTableColumnHeader,
  type DataTableColumnDef,
} from "@/components/data-table";
import { Badge, StatusBadge } from "@/components/ui/Badge";
import { Checkbox } from "@/components/ui/controls";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorBanner } from "@/components/ui/ErrorBanner";
import { RefreshButton } from "@/components/ui/RefreshButton";
import { AnimatedCounter } from "@/components/ui/AnimatedCounter";
import { StatusPulseDot } from "@/components/ui/StatusPulseDot";
import { formatNumber, formatTimeWib } from "@/lib/format";
import { attributionSourceLabel } from "@/lib/inbox/attribution";
import { formatSlaRemaining } from "@/lib/inbox/slaMath";
import { notify } from "@/lib/notify";
import { getStatusMeta, type BadgeTone } from "@/lib/statusMeta";
import { ChatAuditPanel } from "./ChatAuditPanel";

interface AgentPerformanceRow {
  agentId: string;
  name: string;
  conversations: number;
  resolved: number;
  avgFrtSec: number | null;
  avgOperatorSec: number | null;
  avgResolutionSec: number | null;
  slaCompliancePct: number | null;
  csatAvg: number | null;
  csatCount: number;
}

interface AnalyticsData {
  rangeDays: number;
  policy: { firstResponseTargetMin: number; resolutionTargetMin: number; isActive: boolean };
  totalConversations: number;
  respondedCount: number;
  operatorHandledCount: number;
  resolvedCount: number;
  avgFrtSec: number | null;
  avgOperatorSec: number | null;
  avgResolutionSec: number | null;
  slaCompliancePct: number | null;
  csatAvg: number | null;
  csatCount: number;
  channels: Array<{ type: string; count: number }>;
  attribution: Array<{ source: string; count: number }>;
  agents: AgentPerformanceRow[];
}

interface MonitorQueueItem {
  id: string;
  status: string;
  priority: string;
  channelType: string;
  contactName: string | null;
  contactChatId: string | null;
  assignedAgentId: string | null;
  assignedAgentName: string | null;
  waiting: boolean;
  lastMessageAt: string | null;
  lastMessagePreview: string;
  createdAt: string;
  sla: {
    state: string;
    key: string;
    label: string;
    targetMin: number;
    remainingSec: number;
    percent: number;
  } | null;
}

interface MonitorData {
  generatedAt: string;
  policy: { firstResponseTargetMin: number; resolutionTargetMin: number; isActive: boolean };
  counts: {
    active: number;
    waiting: number;
    slaRisk: number;
    agentsOnline: number;
    agentsBusy: number;
    agentsOffline: number;
  };
  agents: Array<{
    userId: string;
    name: string;
    email: string;
    role: string;
    availability: string;
    activeCount: number;
    maxConcurrentChats: number;
    status: "online" | "busy" | "offline";
  }>;
  queue: MonitorQueueItem[];
  slaRisk: MonitorQueueItem[];
}

function fmtDuration(sec: number | null | undefined): string {
  if (sec === null || sec === undefined) return "—";
  return formatSlaRemaining(sec);
}

function slaTone(state: string | undefined): BadgeTone {
  if (state === "breached") return "danger";
  if (state === "warning") return "warning";
  if (state === "on_track") return "success";
  return "neutral";
}

function contactDisplayName(q: MonitorQueueItem): string {
  return q.contactName || q.contactChatId || q.id.slice(0, 8);
}

export function AnalyticsPanel({ canAuditChat = false }: { canAuditChat?: boolean }) {
  const [tab, setTab] = useState<"overview" | "monitor" | "audit">("overview");
  const [days, setDays] = useState(30);
  const [data, setData] = useState<AnalyticsData | null>(null);
  const [analyticsUpdatedAt, setAnalyticsUpdatedAt] = useState<Date | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [monitor, setMonitor] = useState<MonitorData | null>(null);
  const [monitorLoading, setMonitorLoading] = useState(false);
  const [monitorError, setMonitorError] = useState("");

  const load = useCallback(async (range: number) => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`/api/inbox/analytics?days=${range}`);
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        data?: AnalyticsData;
      };
      if (!res.ok || !json.ok || !json.data) {
        throw new Error(json.error ?? "Gagal memuat analitik");
      }
      setData(json.data);
      setAnalyticsUpdatedAt(new Date());
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Gagal memuat analitik";
      setError(msg);
      notify.error("Gagal memuat analitik", msg);
    } finally {
      setLoading(false);
    }
  }, []);

  const loadMonitor = useCallback(async (silent = false) => {
    if (!silent) setMonitorLoading(true);
    setMonitorError("");
    try {
      const res = await fetch("/api/inbox/monitor");
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        data?: MonitorData;
      };
      if (!res.ok || !json.ok || !json.data) {
        throw new Error(json.error ?? "Gagal memuat live monitor");
      }
      setMonitor(json.data);
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Gagal memuat live monitor";
      setMonitorError(msg);
      if (!silent) notify.error("Gagal memuat live monitor", msg);
    } finally {
      if (!silent) setMonitorLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => void load(days), 0);
    return () => clearTimeout(t);
  }, [days, load]);

  useEffect(() => {
    if (tab !== "monitor") return;
    const t = setTimeout(() => void loadMonitor(false), 0);
    const timer = setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      void loadMonitor(true);
    }, 10_000);
    return () => {
      clearTimeout(t);
      clearInterval(timer);
    };
  }, [tab, loadMonitor]);

  const agentColumns = useMemo<DataTableColumnDef<AgentPerformanceRow>[]>(
    () => [
      {
        accessorKey: "name",
        meta: { exportHeader: "Agen", sticky: true },
        header: ({ column }) => <DataTableColumnHeader column={column} title="Agen" />,
        cell: ({ row }) => <span className="font-medium text-fg">{row.original.name}</span>,
      },
      {
        accessorKey: "conversations",
        meta: { exportHeader: "Percakapan", numeric: true, align: "right" },
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title="Percakapan" align="right" />
        ),
        cell: ({ row }) => (
          <span className="font-mono text-xs text-fg-muted">
            {formatNumber(row.original.conversations)}
          </span>
        ),
      },
      {
        accessorKey: "resolved",
        meta: { exportHeader: "Selesai", numeric: true, align: "right" },
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title="Selesai" align="right" />
        ),
        cell: ({ row }) => (
          <span className="font-mono text-xs text-fg-muted">
            {formatNumber(row.original.resolved)}
          </span>
        ),
      },
      {
        accessorKey: "avgFrtSec",
        meta: {
          exportHeader: "Resp AI",
          exportValue: (r) => fmtDuration(r.avgFrtSec),
          numeric: true,
          align: "right",
        },
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title="Resp AI" align="right" />
        ),
        cell: ({ row }) => (
          <span className="font-mono text-xs text-fg-muted">
            {fmtDuration(row.original.avgFrtSec)}
          </span>
        ),
      },
      {
        accessorKey: "avgOperatorSec",
        meta: {
          exportHeader: "Operator",
          exportValue: (r) => fmtDuration(r.avgOperatorSec),
          numeric: true,
          align: "right",
        },
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title="Operator" align="right" />
        ),
        cell: ({ row }) => (
          <span className="font-mono text-xs text-fg-muted">
            {fmtDuration(row.original.avgOperatorSec)}
          </span>
        ),
      },
      {
        accessorKey: "avgResolutionSec",
        meta: {
          exportHeader: "Total Selesai",
          exportValue: (r) => fmtDuration(r.avgResolutionSec),
          numeric: true,
          align: "right",
        },
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title="Total Selesai" align="right" />
        ),
        cell: ({ row }) => (
          <span className="font-mono text-xs text-fg-muted">
            {fmtDuration(row.original.avgResolutionSec)}
          </span>
        ),
      },
      {
        accessorKey: "slaCompliancePct",
        meta: {
          exportHeader: "SLA %",
          exportValue: (r) => (r.slaCompliancePct === null ? "—" : `${r.slaCompliancePct}%`),
          numeric: true,
          align: "right",
        },
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title="SLA %" align="right" />
        ),
        cell: ({ row }) => (
          <span className="font-mono text-xs text-fg-muted">
            {row.original.slaCompliancePct === null ? "—" : `${row.original.slaCompliancePct}%`}
          </span>
        ),
      },
      {
        accessorKey: "csatAvg",
        meta: {
          exportHeader: "CSAT",
          exportValue: (r) =>
            r.csatAvg === null ? "—" : `${r.csatAvg.toFixed(2)} (${r.csatCount})`,
          numeric: true,
          align: "right",
        },
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title="CSAT" align="right" />
        ),
        cell: ({ row }) => (
          <span className="font-mono text-xs text-fg-muted">
            {row.original.csatAvg === null
              ? "—"
              : `${row.original.csatAvg.toFixed(2)} (${formatNumber(row.original.csatCount)})`}
          </span>
        ),
      },
    ],
    [],
  );

  const queueColumns = useMemo<DataTableColumnDef<MonitorQueueItem>[]>(
    () => [
      {
        id: "contact",
        accessorFn: (row) => contactDisplayName(row),
        meta: { exportHeader: "Kontak", sticky: true },
        header: ({ column }) => <DataTableColumnHeader column={column} title="Kontak" />,
        cell: ({ row }) => (
          <span className="font-medium text-fg">{contactDisplayName(row.original)}</span>
        ),
      },
      {
        accessorKey: "channelType",
        meta: {
          exportHeader: "Kanal",
          exportValue: (r) => getStatusMeta("channelType", r.channelType).label,
        },
        header: ({ column }) => <DataTableColumnHeader column={column} title="Kanal" />,
        cell: ({ row }) => <StatusBadge domain="channelType" value={row.original.channelType} />,
      },
      {
        accessorKey: "status",
        meta: {
          exportHeader: "Status",
          exportValue: (r) => getStatusMeta("conversation", r.status).label,
        },
        header: ({ column }) => <DataTableColumnHeader column={column} title="Status" />,
        cell: ({ row }) => <StatusBadge domain="conversation" value={row.original.status} />,
      },
      {
        id: "assignedAgentName",
        accessorFn: (row) => row.assignedAgentName ?? "Belum di-assign",
        meta: { exportHeader: "Agen" },
        header: ({ column }) => <DataTableColumnHeader column={column} title="Agen" />,
        cell: ({ row }) => (
          <span className="text-xs text-fg-muted">
            {row.original.assignedAgentName || "—"}
          </span>
        ),
      },
      {
        id: "waiting",
        accessorFn: (row) => (row.waiting ? 1 : 0),
        meta: {
          exportHeader: "Menunggu",
          exportValue: (r) => (r.waiting ? "Antre" : "-"),
        },
        header: ({ column }) => <DataTableColumnHeader column={column} title="Menunggu" />,
        cell: ({ row }) =>
          row.original.waiting ? (
            <StatusBadge domain="waitingQueue" value="waiting" label="Antre" />
          ) : (
            <span className="text-xs text-fg-faint">—</span>
          ),
      },
      {
        id: "sla",
        accessorFn: (row) => row.sla?.percent ?? -1,
        meta: {
          exportHeader: "SLA Aktif",
          exportValue: (r) =>
            r.sla
              ? `${r.sla.label} · ${r.sla.state === "breached" ? "BREACH" : `sisa ${formatSlaRemaining(r.sla.remainingSec)}`}`
              : "-",
        },
        header: ({ column }) => <DataTableColumnHeader column={column} title="SLA Aktif" />,
        cell: ({ row }) => {
          const sla = row.original.sla;
          if (!sla) return <span className="text-xs text-fg-faint">—</span>;
          return (
            <Badge tone={slaTone(sla.state)}>
              {sla.label} ·{" "}
              {sla.state === "breached"
                ? "BREACH"
                : `sisa ${formatSlaRemaining(sla.remainingSec)}`}
            </Badge>
          );
        },
      },
      {
        id: "lastMessagePreview",
        accessorFn: (row) => row.lastMessagePreview || "",
        meta: { exportHeader: "Pesan Terakhir", cellClassName: "max-w-[260px]" },
        header: ({ column }) => <DataTableColumnHeader column={column} title="Pesan Terakhir" />,
        cell: ({ row }) => (
          <p
            className="truncate text-xs text-fg-muted"
            title={row.original.lastMessagePreview}
          >
            {row.original.lastMessagePreview || "—"}
          </p>
        ),
      },
    ],
    [],
  );

  const kpis: Array<{
    label: string;
    value: string;
    numericValue?: number;
    format?: (v: number) => string;
    decimals?: number;
    suffix?: string;
    sub: string;
  }> = data
    ? [
        {
          label: "Total Percakapan",
          value: formatNumber(data.totalConversations),
          numericValue: data.totalConversations,
          format: formatNumber,
          sub: `${formatNumber(data.resolvedCount)} selesai`,
        },
        {
          label: "Respons AI",
          value: fmtDuration(data.avgFrtSec),
          sub: `${formatNumber(data.respondedCount)} dijawab · target ${formatNumber(data.policy.firstResponseTargetMin)} menit`,
        },
        {
          label: "Penanganan Operator",
          value: fmtDuration(data.avgOperatorSec),
          sub: `${formatNumber(data.operatorHandledCount)} ditangani · target ${formatNumber(data.policy.resolutionTargetMin)} menit`,
        },
        {
          label: "Total Sampai Selesai",
          value: fmtDuration(data.avgResolutionSec),
          sub: "Dari chat pertama hingga selesai",
        },
        {
          label: "SLA Compliance",
          value: data.slaCompliancePct === null ? "—" : `${data.slaCompliancePct}%`,
          numericValue: data.slaCompliancePct ?? undefined,
          suffix: "%",
          sub: "Respons AI & operator sesuai target",
        },
        {
          label: "Skor CSAT",
          value: data.csatAvg === null ? "—" : `${data.csatAvg.toFixed(2)} / 5`,
          numericValue: data.csatAvg ?? undefined,
          decimals: 2,
          suffix: " / 5",
          sub: `${formatNumber(data.csatCount)} penilaian`,
        },
      ]
    : [];

  const exportBtnCls =
    "inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-1.5 text-xs font-semibold text-fg transition-colors hover:border-accent";

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-1 rounded-xl bg-surface-2 p-1">
          {(
            [
              ["overview", "Ringkasan"],
              ["monitor", "Live Monitor"],
              ...(canAuditChat ? ([["audit", "Audit Chat AI"]] as const) : []),
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                tab === id ? "bg-surface text-fg shadow-xs" : "text-fg-muted hover:text-fg"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {tab === "overview" ? (
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex gap-1 rounded-xl bg-surface-2 p-1">
              {[7, 30, 90].map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setDays(d)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                    days === d ? "bg-surface text-fg shadow-xs" : "text-fg-muted hover:text-fg"
                  }`}
                >
                  {d} hari
                </button>
              ))}
            </div>
            <a href={`/api/inbox/export?type=conversations&days=${days}`} className={exportBtnCls}>
              <DownloadSimple size={14} /> Export Percakapan (CSV)
            </a>
            <a href={`/api/inbox/export?type=performance&days=${days}`} className={exportBtnCls}>
              <DownloadSimple size={14} /> Export Performa Agen (CSV)
            </a>
            <RefreshButton size="sm" loading={loading} onRefresh={() => load(days)} />
          </div>
        ) : tab === "monitor" ? (
          <div className="flex items-center gap-2">
            <span className="text-[11px] text-fg-muted">
              {monitor ? `Diperbarui ${formatTimeWib(monitor.generatedAt)} WIB · auto 10 dtk` : ""}
            </span>
            <button
              type="button"
              onClick={() => void loadMonitor(false)}
              disabled={monitorLoading}
              className={exportBtnCls}
            >
              {monitorLoading ? (
                <SpinnerGap size={14} className="animate-spin" />
              ) : (
                <ArrowClockwise size={14} />
              )}
              Muat ulang
            </button>
          </div>
        ) : null}
      </div>

      {tab === "overview" && (
        <>
          {error && <ErrorBanner message={error} onRetry={() => void load(days)} />}

          {!data && loading && (
            <div className="flex items-center justify-center gap-2 py-12 text-xs text-fg-muted">
              <SpinnerGap size={16} className="animate-spin text-accent" /> Memuat analitik...
            </div>
          )}

          {data && (
            <>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
                {kpis.map((k) => (
                  <div key={k.label} className="rounded-2xl border border-line bg-surface p-4 transition-all duration-200 hover:border-accent/30 hover:shadow-sm">
                    <p className="font-mono text-[10px] uppercase tracking-[0.15em] text-fg-faint">
                      {k.label}
                    </p>
                    <p className="mt-2 font-display text-2xl font-semibold text-fg bk-tabular">
                      {k.numericValue !== undefined ? (
                        <AnimatedCounter
                          value={k.numericValue}
                          format={k.format}
                          decimals={k.decimals}
                          suffix={k.suffix}
                        />
                      ) : (
                        k.value
                      )}
                    </p>
                    <p className="mt-1 text-[11px] text-fg-muted">{k.sub}</p>
                  </div>
                ))}
              </div>

              <div className="rounded-2xl border border-line bg-surface p-4">
                <p className="text-sm font-semibold text-fg">Volume per Channel</p>
                {data.channels.length === 0 ? (
                  <EmptyState
                    className="mt-3"
                    title="Belum ada volume channel"
                    description="Belum ada percakapan pada periode ini."
                  />
                ) : (
                  <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {data.channels.map((c) => {
                      const pct =
                        data.totalConversations > 0
                          ? Math.round((c.count / data.totalConversations) * 100)
                          : 0;
                      return (
                        <div key={c.type} className="space-y-1.5">
                          <div className="flex items-center justify-between gap-2 text-xs text-fg-muted">
                            <StatusBadge domain="channelType" value={c.type} />
                            <span className="font-mono bk-tabular">
                              {formatNumber(c.count)} ({pct}%)
                            </span>
                          </div>
                          <div className="h-2 overflow-hidden rounded-full bg-surface-2">
                            <div
                              className="h-full rounded-full bg-accent"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
                {(data.attribution ?? []).length > 0 && (
                  <div className="mt-4 border-t border-line-soft pt-3">
                    <p className="text-sm font-semibold text-fg">Sumber Percakapan</p>
                    <div className="mt-2 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                      {(data.attribution ?? []).map((a) => {
                        const pct =
                          data.totalConversations > 0
                            ? Math.round((a.count / data.totalConversations) * 100)
                            : 0;
                        return (
                          <div key={a.source} className="space-y-1">
                            <div className="flex items-center justify-between text-xs text-fg-muted">
                              <span>{attributionSourceLabel(a.source)}</span>
                              <span className="font-mono bk-tabular">
                                {formatNumber(a.count)} ({pct}%)
                              </span>
                            </div>
                            <div className="h-2 overflow-hidden rounded-full bg-surface-2">
                              <div
                                className="h-full rounded-full bg-indigo-500"
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              <div className="space-y-3">
                <p className="text-sm font-semibold text-fg">Leaderboard Performa Agen</p>
                <DataTable<AgentPerformanceRow>
                  tableId="analytics-agents"
                  mode="client"
                  data={data.agents}
                  columns={agentColumns}
                  getRowId={(r) => r.agentId}
                  exportFilename={`performa-agen-${days}h`}
                  exportSheetName="Performa Agen"
                  loading={loading}
                  error={error || null}
                  onRetry={() => void load(days)}
                  onRefresh={() => load(days)}
                  lastUpdated={analyticsUpdatedAt}
                  searchPlaceholder="Cari nama agen..."
                  pageSizeOptions={[10, 20, 50, 100]}
                  emptyTitle="Belum ada data agen"
                  emptyDescription="Belum ada data performa agen pada periode ini."
                  renderMobileCard={(a, meta) => (
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2.5">
                          <Checkbox
                            checked={meta.selected}
                            onChange={meta.toggle}
                            aria-label={`Pilih agen ${a.name}`}
                          />
                          <p className="truncate text-sm font-semibold text-fg">{a.name}</p>
                        </div>
                        <span className="font-mono text-xs text-fg-muted bk-tabular">
                          SLA {a.slaCompliancePct === null ? "—" : `${a.slaCompliancePct}%`}
                        </span>
                      </div>
                      <div className="grid grid-cols-3 gap-2 text-[11px] text-fg-muted">
                        <div>
                          <span className="block text-[10px] uppercase text-fg-faint">Chat</span>
                          <span className="font-mono text-fg bk-tabular">
                            {formatNumber(a.conversations)}
                          </span>
                        </div>
                        <div>
                          <span className="block text-[10px] uppercase text-fg-faint">Selesai</span>
                          <span className="font-mono text-fg bk-tabular">
                            {formatNumber(a.resolved)}
                          </span>
                        </div>
                        <div>
                          <span className="block text-[10px] uppercase text-fg-faint">CSAT</span>
                          <span className="font-mono text-fg bk-tabular">
                            {a.csatAvg === null
                              ? "—"
                              : `${a.csatAvg.toFixed(2)} (${formatNumber(a.csatCount)})`}
                          </span>
                        </div>
                        <div>
                          <span className="block text-[10px] uppercase text-fg-faint">Resp AI</span>
                          <span className="font-mono text-fg">{fmtDuration(a.avgFrtSec)}</span>
                        </div>
                        <div>
                          <span className="block text-[10px] uppercase text-fg-faint">
                            Operator
                          </span>
                          <span className="font-mono text-fg">
                            {fmtDuration(a.avgOperatorSec)}
                          </span>
                        </div>
                        <div>
                          <span className="block text-[10px] uppercase text-fg-faint">Total</span>
                          <span className="font-mono text-fg">
                            {fmtDuration(a.avgResolutionSec)}
                          </span>
                        </div>
                      </div>
                    </div>
                  )}
                />
              </div>

              <p className="text-[11px] text-fg-faint">
                Data berasal dari database analitik (Neon) yang disinkronkan dari kanal chat setiap
                2 jam. Aktivitas sangat baru bisa belum tampil.
              </p>
            </>
          )}
        </>
      )}

      {tab === "audit" && canAuditChat && <ChatAuditPanel />}

      {tab === "monitor" && (
        <>
          {monitorError && (
            <ErrorBanner message={monitorError} onRetry={() => void loadMonitor(false)} />
          )}
          {!monitor && monitorLoading && (
            <div className="flex items-center justify-center gap-2 py-12 text-xs text-fg-muted">
              <SpinnerGap size={16} className="animate-spin text-accent" /> Memuat live monitor...
            </div>
          )}
          {monitor && (
            <>
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">
                {[
                  { label: "Percakapan Aktif", value: monitor.counts.active, pulse: monitor.counts.active > 0 ? ("info" as const) : undefined },
                  { label: "Menunggu Agen", value: monitor.counts.waiting, pulse: monitor.counts.waiting > 0 ? ("warning" as const) : undefined },
                  { label: "Berisiko SLA", value: monitor.counts.slaRisk, pulse: monitor.counts.slaRisk > 0 ? ("danger" as const) : undefined },
                  { label: "Agen Online", value: monitor.counts.agentsOnline, pulse: monitor.counts.agentsOnline > 0 ? ("success" as const) : undefined },
                  { label: "Agen Sibuk", value: monitor.counts.agentsBusy, pulse: undefined },
                  { label: "Agen Offline", value: monitor.counts.agentsOffline, pulse: undefined },
                ].map((k) => (
                  <div key={k.label} className="rounded-2xl border border-line bg-surface p-4 transition-all duration-200 hover:border-accent/30 hover:shadow-sm">
                    <p className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.15em] text-fg-faint">
                      {k.pulse && <StatusPulseDot tone={k.pulse} size="sm" />}
                      <span>{k.label}</span>
                    </p>
                    <p className="mt-2 font-display text-2xl font-semibold text-fg bk-tabular">
                      <AnimatedCounter value={k.value} format={formatNumber} />
                    </p>
                  </div>
                ))}
              </div>

              <div className="grid gap-4 lg:grid-cols-2">
                <div className="rounded-2xl border border-line bg-surface p-4">
                  <p className="text-sm font-semibold text-fg">Status Agen</p>
                  {monitor.agents.length === 0 ? (
                    <EmptyState
                      className="mt-3"
                      title="Belum ada agen"
                      description="Tambahkan agen di menu tim untuk memantau ketersediaan."
                    />
                  ) : (
                    <div className="mt-3 space-y-2">
                      {monitor.agents.map((a) => (
                        <div
                          key={a.userId}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line-soft px-3 py-2"
                        >
                          <div className="min-w-0">
                            <p className="truncate text-xs font-medium text-fg">
                              {a.name || a.email}
                            </p>
                            <div className="mt-1 flex flex-wrap items-center gap-1.5">
                              <StatusBadge domain="agentRole" value={a.role} />
                              <StatusBadge domain="agentAvailability" value={a.availability} />
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-[11px] text-fg-muted bk-tabular">
                              {formatNumber(a.activeCount)}/{formatNumber(a.maxConcurrentChats)}{" "}
                              chat
                            </span>
                            <StatusBadge domain="agentAvailability" value={a.status} />
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="rounded-2xl border border-line bg-surface p-4">
                  <p className="text-sm font-semibold text-fg">
                    Berisiko SLA ({formatNumber(monitor.slaRisk.length)})
                  </p>
                  {monitor.slaRisk.length === 0 ? (
                    <EmptyState
                      className="mt-3"
                      title="Tidak ada risiko SLA"
                      description="Tidak ada percakapan aktif yang mendekati atau melewati target SLA."
                    />
                  ) : (
                    <div className="mt-3 space-y-2">
                      {monitor.slaRisk.map((q) => (
                        <div
                          key={q.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line-soft px-3 py-2"
                        >
                          <div className="min-w-0">
                            <p className="truncate text-xs font-medium text-fg">
                              {contactDisplayName(q)}
                            </p>
                            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-fg-muted">
                              <StatusBadge domain="channelType" value={q.channelType} />
                              <span>{q.assignedAgentName || "Belum di-assign"}</span>
                            </div>
                          </div>
                          <Badge tone={slaTone(q.sla?.state)}>
                            {q.sla?.label ?? "SLA"} ·{" "}
                            {q.sla?.state === "breached"
                              ? "BREACH"
                              : `${q.sla?.percent ?? 0}%`}
                          </Badge>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              <div className="space-y-3">
                <p className="text-sm font-semibold text-fg">
                  Antrean Aktif ({formatNumber(monitor.queue.length)})
                </p>
                <DataTable<MonitorQueueItem>
                  tableId="analytics-queues"
                  mode="client"
                  data={monitor.queue}
                  columns={queueColumns}
                  getRowId={(r) => r.id}
                  exportFilename="antrean-aktif"
                  exportSheetName="Antrean Aktif"
                  loading={monitorLoading && !monitor}
                  error={monitorError || null}
                  onRetry={() => void loadMonitor(false)}
                  onRefresh={() => loadMonitor(false)}
                  lastUpdated={monitor.generatedAt}
                  searchPlaceholder="Cari kontak, agen, atau pesan..."
                  pageSizeOptions={[10, 20, 50, 100]}
                  emptyTitle="Tidak ada percakapan aktif"
                  emptyDescription="Saat ini belum ada percakapan di antrean aktif."
                  renderMobileCard={(q, meta) => (
                    <div className="space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2.5">
                          <Checkbox
                            checked={meta.selected}
                            onChange={meta.toggle}
                            aria-label={`Pilih antrean ${contactDisplayName(q)}`}
                          />
                          <div className="min-w-0">
                            <p className="truncate text-sm font-semibold text-fg">
                              {contactDisplayName(q)}
                            </p>
                            <p className="truncate text-[11px] text-fg-muted">
                              {q.assignedAgentName || "Belum di-assign"}
                            </p>
                          </div>
                        </div>
                        <StatusBadge domain="conversation" value={q.status} />
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <StatusBadge domain="channelType" value={q.channelType} />
                        {q.waiting && (
                          <StatusBadge domain="waitingQueue" value="waiting" label="Antre" />
                        )}
                        {q.sla && (
                          <Badge tone={slaTone(q.sla.state)}>
                            {q.sla.label} ·{" "}
                            {q.sla.state === "breached"
                              ? "BREACH"
                              : `sisa ${formatSlaRemaining(q.sla.remainingSec)}`}
                          </Badge>
                        )}
                      </div>
                      {q.lastMessagePreview && (
                        <p className="line-clamp-2 text-xs text-fg-muted">
                          {q.lastMessagePreview}
                        </p>
                      )}
                    </div>
                  )}
                />
              </div>

              <p className="text-[11px] text-fg-faint">
                Live Monitor membaca data dari Neon yang disinkronkan dari D1 setiap 2 jam; status
                agen (availability) dan antrean dapat tertinggal hingga siklus sinkronisasi
                berikutnya.
              </p>
            </>
          )}
        </>
      )}
    </div>
  );
}
