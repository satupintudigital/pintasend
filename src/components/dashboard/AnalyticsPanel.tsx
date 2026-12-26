"use client";

import { useCallback, useEffect, useState } from "react";
import { ArrowClockwise, DownloadSimple, SpinnerGap } from "@phosphor-icons/react";
import { RefreshButton } from "@/components/ui/RefreshButton";
import { formatSlaRemaining } from "@/lib/inbox/slaMath";
import { attributionSourceLabel } from "@/lib/inbox/attribution";
import { ChatAuditPanel } from "./ChatAuditPanel";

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
  agents: Array<{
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
  }>;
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

function channelLabel(type: string): string {
  if (type === "whatsapp_baileys" || type === "whatsapp_cloud" || type === "whatsapp") return "WhatsApp";
  if (type === "livechat") return "Livechat";
  return type;
}

function slaBadge(state: string | undefined): string {
  if (state === "breached") return "bg-rose-500/10 text-rose-600 border-rose-200";
  if (state === "warning") return "bg-amber-500/10 text-amber-700 border-amber-200";
  if (state === "on_track") return "bg-emerald-500/10 text-emerald-700 border-emerald-200";
  return "bg-surface-2 text-fg-muted border-line";
}

export function AnalyticsPanel({ canAuditChat = false }: { canAuditChat?: boolean }) {
  const [tab, setTab] = useState<"overview" | "monitor" | "audit">("overview");
  const [days, setDays] = useState(30);
  const [data, setData] = useState<AnalyticsData | null>(null);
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
      if (!res.ok || !json.ok || !json.data) throw new Error(json.error ?? "Gagal memuat analitik");
      setData(json.data);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal memuat analitik");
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
      if (!res.ok || !json.ok || !json.data) throw new Error(json.error ?? "Gagal memuat live monitor");
      setMonitor(json.data);
    } catch (e) {
      setMonitorError(e instanceof Error ? e.message : "Gagal memuat live monitor");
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

  const kpis = data
    ? [
        { label: "Total Percakapan", value: String(data.totalConversations), sub: `${data.resolvedCount} selesai` },
        { label: "Respons AI", value: fmtDuration(data.avgFrtSec), sub: `${data.respondedCount} dijawab · target ${data.policy.firstResponseTargetMin} menit` },
        { label: "Penanganan Operator", value: fmtDuration(data.avgOperatorSec), sub: `${data.operatorHandledCount} ditangani · target ${data.policy.resolutionTargetMin} menit` },
        { label: "Total Sampai Selesai", value: fmtDuration(data.avgResolutionSec), sub: "Dari chat pertama hingga selesai" },
        {
          label: "SLA Compliance",
          value: data.slaCompliancePct === null ? "—" : `${data.slaCompliancePct}%`,
          sub: "Respons AI & operator sesuai target",
        },
        {
          label: "Skor CSAT",
          value: data.csatAvg === null ? "—" : `${data.csatAvg.toFixed(2)} / 5`,
          sub: `${data.csatCount} penilaian`,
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
        ) : (
          <div className="flex items-center gap-2">
            <span className="text-[11px] text-fg-muted">
              {monitor ? `Diperbarui ${new Date(monitor.generatedAt).toLocaleTimeString("id-ID")} · auto 10 dtk` : ""}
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
        )}
      </div>

      {tab === "overview" && (
        <>
          {error && <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">{error}</p>}

          {data && (
            <>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
                {kpis.map((k) => (
                  <div key={k.label} className="rounded-2xl border border-line bg-surface p-4">
                    <p className="font-mono text-[10px] uppercase tracking-[0.15em] text-fg-faint">{k.label}</p>
                    <p className="mt-2 font-display text-2xl font-semibold text-fg">{k.value}</p>
                    <p className="mt-1 text-[11px] text-fg-muted">{k.sub}</p>
                  </div>
                ))}
              </div>

              <div className="grid gap-4 lg:grid-cols-[1fr_2fr]">
                <div className="rounded-2xl border border-line bg-surface p-4">
                  <p className="text-sm font-semibold text-fg">Volume per Channel</p>
                  {data.channels.length === 0 ? (
                    <p className="mt-3 text-xs text-fg-muted">Belum ada percakapan pada periode ini.</p>
                  ) : (
                    <div className="mt-3 space-y-2">
                      {data.channels.map((c) => {
                        const pct = data.totalConversations > 0 ? Math.round((c.count / data.totalConversations) * 100) : 0;
                        return (
                          <div key={c.type}>
                            <div className="flex items-center justify-between text-xs text-fg-muted">
                              <span>{channelLabel(c.type)}</span>
                              <span className="font-mono">{c.count} ({pct}%)</span>
                            </div>
                            <div className="mt-1 h-2 overflow-hidden rounded-full bg-surface-2">
                              <div className="h-full rounded-full bg-accent" style={{ width: `${pct}%` }} />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                  {(data.attribution ?? []).length > 0 && (
                    <div className="mt-4 border-t border-line-soft pt-3">
                      <p className="text-sm font-semibold text-fg">Sumber Percakapan</p>
                      <div className="mt-2 space-y-2">
                        {(data.attribution ?? []).map((a) => {
                          const pct = data.totalConversations > 0 ? Math.round((a.count / data.totalConversations) * 100) : 0;
                          return (
                            <div key={a.source}>
                              <div className="flex items-center justify-between text-xs text-fg-muted">
                                <span>{attributionSourceLabel(a.source)}</span>
                                <span className="font-mono">{a.count} ({pct}%)</span>
                              </div>
                              <div className="mt-1 h-2 overflow-hidden rounded-full bg-surface-2">
                                <div className="h-full rounded-full bg-indigo-500" style={{ width: `${pct}%` }} />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>

                <div className="overflow-x-auto rounded-2xl border border-line bg-surface p-4">
                  <p className="text-sm font-semibold text-fg">Leaderboard Performa Agen</p>
                  {data.agents.length === 0 ? (
                    <p className="mt-3 text-xs text-fg-muted">Belum ada data agen pada periode ini.</p>
                  ) : (
                    <table className="mt-3 w-full min-w-[560px] text-left text-xs">
                      <thead>
                        <tr className="border-b border-line text-[10px] uppercase tracking-wider text-fg-faint">
                          <th className="py-2 pr-2">Agen</th>
                          <th className="py-2 pr-2">Percakapan</th>
                          <th className="py-2 pr-2">Selesai</th>
                          <th className="py-2 pr-2">Resp AI</th>
                          <th className="py-2 pr-2">Operator</th>
                          <th className="py-2 pr-2">Total Selesai</th>
                          <th className="py-2 pr-2">SLA %</th>
                          <th className="py-2">CSAT</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.agents.map((a) => (
                          <tr key={a.agentId} className="border-b border-line-soft last:border-0">
                            <td className="py-2 pr-2 font-medium text-fg">{a.name}</td>
                            <td className="py-2 pr-2 font-mono text-fg-muted">{a.conversations}</td>
                            <td className="py-2 pr-2 font-mono text-fg-muted">{a.resolved}</td>
                            <td className="py-2 pr-2 font-mono text-fg-muted">{fmtDuration(a.avgFrtSec)}</td>
                            <td className="py-2 pr-2 font-mono text-fg-muted">{fmtDuration(a.avgOperatorSec)}</td>
                            <td className="py-2 pr-2 font-mono text-fg-muted">{fmtDuration(a.avgResolutionSec)}</td>
                            <td className="py-2 pr-2 font-mono text-fg-muted">
                              {a.slaCompliancePct === null ? "—" : `${a.slaCompliancePct}%`}
                            </td>
                            <td className="py-2 font-mono text-fg-muted">
                              {a.csatAvg === null ? "—" : `${a.csatAvg.toFixed(2)} (${a.csatCount})`}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              </div>
              <p className="text-[11px] text-fg-faint">
                Data berasal dari database analitik (Neon) yang disinkronkan dari kanal chat setiap 2 jam. Aktivitas
                sangat baru bisa belum tampil.
              </p>
            </>
          )}
        </>
      )}

      {tab === "audit" && canAuditChat && <ChatAuditPanel />}

      {tab === "monitor" && (
        <>
          {monitorError && (
            <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">{monitorError}</p>
          )}
          {!monitor && monitorLoading && (
            <div className="flex items-center justify-center gap-2 py-12 text-xs text-fg-muted">
              <SpinnerGap size={16} className="animate-spin text-accent" /> Memuat live monitor...
            </div>
          )}
          {monitor && (
            <>
              <div className="grid gap-3 grid-cols-2 lg:grid-cols-6">
                {[
                  { label: "Percakapan Aktif", value: monitor.counts.active },
                  { label: "Menunggu Agen", value: monitor.counts.waiting },
                  { label: "Berisiko SLA", value: monitor.counts.slaRisk },
                  { label: "Agen Online", value: monitor.counts.agentsOnline },
                  { label: "Agen Sibuk", value: monitor.counts.agentsBusy },
                  { label: "Agen Offline", value: monitor.counts.agentsOffline },
                ].map((k) => (
                  <div key={k.label} className="rounded-2xl border border-line bg-surface p-4">
                    <p className="font-mono text-[10px] uppercase tracking-[0.15em] text-fg-faint">{k.label}</p>
                    <p className="mt-2 font-display text-2xl font-semibold text-fg">{k.value}</p>
                  </div>
                ))}
              </div>

              <div className="grid gap-4 lg:grid-cols-2">
                <div className="rounded-2xl border border-line bg-surface p-4">
                  <p className="text-sm font-semibold text-fg">Status Agen</p>
                  {monitor.agents.length === 0 ? (
                    <p className="mt-3 text-xs text-fg-muted">Belum ada agen.</p>
                  ) : (
                    <div className="mt-3 space-y-2">
                      {monitor.agents.map((a) => (
                        <div
                          key={a.userId}
                          className="flex items-center justify-between gap-2 rounded-xl border border-line-soft px-3 py-2"
                        >
                          <div className="min-w-0">
                            <p className="truncate text-xs font-medium text-fg">{a.name || a.email}</p>
                            <p className="text-[11px] text-fg-muted">
                              {a.role} · {a.availability}
                            </p>
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-[11px] text-fg-muted">
                              {a.activeCount}/{a.maxConcurrentChats} chat
                            </span>
                            <span
                              className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold capitalize ${
                                a.status === "online"
                                  ? "border-emerald-200 bg-emerald-500/10 text-emerald-700"
                                  : a.status === "busy"
                                    ? "border-amber-200 bg-amber-500/10 text-amber-700"
                                    : "border-line bg-surface-2 text-fg-muted"
                              }`}
                            >
                              {a.status}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="rounded-2xl border border-line bg-surface p-4">
                  <p className="text-sm font-semibold text-fg">
                    Berisiko SLA ({monitor.slaRisk.length})
                  </p>
                  {monitor.slaRisk.length === 0 ? (
                    <p className="mt-3 text-xs text-fg-muted">
                      Tidak ada percakapan aktif yang mendekati atau melewati target SLA.
                    </p>
                  ) : (
                    <div className="mt-3 space-y-2">
                      {monitor.slaRisk.map((q) => (
                        <div
                          key={q.id}
                          className="flex items-center justify-between gap-2 rounded-xl border border-line-soft px-3 py-2"
                        >
                          <div className="min-w-0">
                            <p className="truncate text-xs font-medium text-fg">
                              {q.contactName || q.contactChatId || q.id.slice(0, 8)}
                            </p>
                            <p className="text-[11px] text-fg-muted">
                              {channelLabel(q.channelType)} · {q.assignedAgentName || "Belum di-assign"}
                            </p>
                          </div>
                          <span
                            className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${slaBadge(q.sla?.state)}`}
                          >
                            {q.sla?.label ?? "SLA"} · {q.sla?.state === "breached" ? "BREACH" : `${q.sla?.percent ?? 0}%`}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              <div className="overflow-x-auto rounded-2xl border border-line bg-surface p-4">
                <p className="text-sm font-semibold text-fg">
                  Antrean Aktif ({monitor.queue.length})
                </p>
                {monitor.queue.length === 0 ? (
                  <p className="mt-3 text-xs text-fg-muted">Tidak ada percakapan aktif.</p>
                ) : (
                  <table className="mt-3 w-full min-w-[760px] text-left text-xs">
                    <thead>
                      <tr className="border-b border-line text-[10px] uppercase tracking-wider text-fg-faint">
                        <th className="py-2 pr-2">Kontak</th>
                        <th className="py-2 pr-2">Kanal</th>
                        <th className="py-2 pr-2">Status</th>
                        <th className="py-2 pr-2">Agen</th>
                        <th className="py-2 pr-2">Menunggu</th>
                        <th className="py-2 pr-2">SLA Aktif</th>
                        <th className="py-2">Pesan Terakhir</th>
                      </tr>
                    </thead>
                    <tbody>
                      {monitor.queue.map((q) => (
                        <tr key={q.id} className="border-b border-line-soft last:border-0">
                          <td className="py-2 pr-2 font-medium text-fg">
                            {q.contactName || q.contactChatId || q.id.slice(0, 8)}
                          </td>
                          <td className="py-2 pr-2 text-fg-muted">{channelLabel(q.channelType)}</td>
                          <td className="py-2 pr-2">
                            <span className="rounded-full bg-surface-2 px-2 py-0.5 font-mono text-[10px] text-fg-muted">
                              {q.status}
                            </span>
                          </td>
                          <td className="py-2 pr-2 text-fg-muted">{q.assignedAgentName || "—"}</td>
                          <td className="py-2 pr-2">
                            {q.waiting ? (
                              <span className="rounded-full border border-amber-200 bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold text-amber-700">
                                Antre
                              </span>
                            ) : (
                              <span className="text-fg-faint">—</span>
                            )}
                          </td>
                          <td className="py-2 pr-2">
                            {q.sla ? (
                              <span
                                className={`inline-block rounded-full border px-2 py-0.5 text-[10px] font-semibold ${slaBadge(q.sla.state)}`}
                              >
                                {q.sla.label} · {q.sla.state === "breached" ? "BREACH" : `sisa ${formatSlaRemaining(q.sla.remainingSec)}`}
                              </span>
                            ) : (
                              <span className="text-fg-faint">—</span>
                            )}
                          </td>
                          <td className="max-w-[280px] truncate py-2 text-fg-muted" title={q.lastMessagePreview}>
                            {q.lastMessagePreview || "—"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>

              <p className="text-[11px] text-fg-faint">
                Live Monitor membaca data dari Neon yang disinkronkan dari D1 setiap 2 jam; status agen (availability)
                dan antrean dapat tertinggal hingga siklus sinkronisasi berikutnya.
              </p>
            </>
          )}
        </>
      )}
    </div>
  );
}
