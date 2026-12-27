"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowSquareOut,
  CheckCircle,
  ShieldCheck,
  Sparkle,
  SpinnerGap,
  Warning,
  WarningCircle,
} from "@phosphor-icons/react";
import {
  DataTable,
  DataTableColumnHeader,
  type DataTableColumnDef,
} from "@/components/data-table";
import { Badge, StatusBadge } from "@/components/ui/Badge";
import { Checkbox } from "@/components/ui/controls";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorBanner } from "@/components/ui/ErrorBanner";
import { formatDateTime, formatNumber } from "@/lib/format";
import { notify } from "@/lib/notify";
import type { BadgeTone } from "@/lib/statusMeta";

interface AuditSummary {
  totalAudited: number;
  neglectedLeads: number;
  needsImprovement: number;
  avgScore: number;
}

interface OperatorAuditRow {
  agentUserId: string | null;
  agentName: string;
  total: number;
  neglectedCount: number;
  avgScore: number;
}

interface ChatAuditItem {
  id: string;
  conversationId: string;
  agentName: string | null;
  contactName: string | null;
  channelType: string;
  score: number;
  grade: "good" | "needs_improvement" | "neglected_lead";
  isLeadProspect: boolean;
  neglectedReason: string | null;
  recommendation: string | null;
  auditedAt: string;
}

function gradeBadge(grade: ChatAuditItem["grade"]): {
  label: string;
  tone: BadgeTone;
  icon: typeof CheckCircle;
} {
  if (grade === "neglected_lead") {
    return {
      label: "Prospek Terbengkalai",
      tone: "danger",
      icon: WarningCircle,
    };
  }
  if (grade === "needs_improvement") {
    return {
      label: "Perlu Perbaikan",
      tone: "warning",
      icon: Warning,
    };
  }
  return {
    label: "Baik",
    tone: "success",
    icon: CheckCircle,
  };
}

export function ChatAuditPanel() {
  const [grade, setGrade] = useState<"all" | "neglected_lead" | "needs_improvement" | "good">("all");
  const [summary, setSummary] = useState<AuditSummary | null>(null);
  const [byOperator, setByOperator] = useState<OperatorAuditRow[]>([]);
  const [items, setItems] = useState<ChatAuditItem[]>([]);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async (g: string) => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`/api/inbox/chat-audits?grade=${encodeURIComponent(g)}`);
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        data?: { summary: AuditSummary; byOperator: OperatorAuditRow[]; items: ChatAuditItem[] };
      };
      if (!res.ok || !json.ok || !json.data) {
        throw new Error(json.error ?? "Gagal memuat audit chat AI");
      }
      setSummary(json.data.summary);
      setByOperator(json.data.byOperator);
      setItems(json.data.items);
      setLastUpdated(new Date());
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Gagal memuat audit chat AI";
      setError(msg);
      notify.error("Gagal memuat audit chat AI", msg);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => void load(grade), 0);
    return () => clearTimeout(t);
  }, [grade, load]);

  async function runAuditNow() {
    if (running) return;
    setRunning(true);
    setError("");
    setNotice("");
    try {
      const res = await fetch("/api/inbox/chat-audits", { method: "POST" });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        data?: { audited: number };
      };
      if (!res.ok || !json.ok) throw new Error(json.error ?? "Gagal menjalankan audit");
      const msg = `Audit selesai: ${formatNumber(json.data?.audited ?? 0)} percakapan baru dinilai.`;
      setNotice(msg);
      notify.success("Audit selesai", msg);
      await load(grade);
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Gagal menjalankan audit";
      setError(msg);
      notify.error("Gagal menjalankan audit", msg);
    } finally {
      setRunning(false);
    }
  }

  const operatorColumns = useMemo<DataTableColumnDef<OperatorAuditRow>[]>(
    () => [
      {
        accessorKey: "agentName",
        meta: { exportHeader: "Operator", sticky: true },
        header: ({ column }) => <DataTableColumnHeader column={column} title="Operator" />,
        cell: ({ row }) => (
          <span className="font-medium text-fg">{row.original.agentName}</span>
        ),
      },
      {
        accessorKey: "total",
        meta: { exportHeader: "Chat Diaudit", numeric: true, align: "right" },
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title="Chat Diaudit" align="right" />
        ),
        cell: ({ row }) => (
          <span className="font-mono text-xs text-fg-muted">
            {formatNumber(row.original.total)}
          </span>
        ),
      },
      {
        accessorKey: "neglectedCount",
        meta: { exportHeader: "Prospek Terbengkalai", numeric: true, align: "right" },
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title="Prospek Terbengkalai" align="right" />
        ),
        cell: ({ row }) => (
          <span className="font-mono text-xs font-medium text-rose-700">
            {formatNumber(row.original.neglectedCount)}
          </span>
        ),
      },
      {
        accessorKey: "avgScore",
        meta: {
          exportHeader: "Rata-rata Skor",
          exportValue: (r) => `${r.avgScore} / 100`,
          numeric: true,
          align: "right",
        },
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title="Rata-rata Skor" align="right" />
        ),
        cell: ({ row }) => (
          <span className="font-mono text-xs font-semibold text-fg">
            {formatNumber(row.original.avgScore)} / 100
          </span>
        ),
      },
    ],
    [],
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-surface p-4">
        <div className="flex items-start gap-2.5">
          <ShieldCheck size={20} weight="fill" className="mt-0.5 shrink-0 text-accent-bright" />
          <div>
            <p className="text-sm font-semibold text-fg">
              Audit Kualitas Chat &amp; Prospek Terbengkalai (Khusus Admin/Owner)
            </p>
            <p className="mt-0.5 text-xs text-fg-muted">
              Sistem menilai percakapan operator secara otomatis dengan interval adaptif (1–10 menit
              sesuai intensitas chat). Operator tidak dapat melihat hasil audit ini.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void runAuditNow()}
          disabled={running}
          className="inline-flex items-center gap-1.5 rounded-full bg-accent px-4 py-2 text-xs font-semibold text-accent-ink hover:opacity-90 disabled:opacity-50"
        >
          {running ? (
            <SpinnerGap size={14} className="animate-spin" />
          ) : (
            <Sparkle size={14} weight="fill" />
          )}
          Audit Sekarang
        </button>
      </div>

      {error && <ErrorBanner message={error} onRetry={() => void load(grade)} />}
      {notice && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-800">
          {notice}
        </div>
      )}

      {summary && (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <div className="rounded-2xl border border-line bg-surface p-4">
            <p className="text-xs text-fg-muted">Total Diaudit</p>
            <p className="mt-1 font-mono text-2xl font-bold text-fg bk-tabular">
              {formatNumber(summary.totalAudited)}
            </p>
          </div>
          <div className="rounded-2xl border border-rose-200 bg-rose-50/60 p-4">
            <p className="text-xs text-rose-700">Prospek Terbengkalai</p>
            <p className="mt-1 font-mono text-2xl font-bold text-rose-700 bk-tabular">
              {formatNumber(summary.neglectedLeads)}
            </p>
          </div>
          <div className="rounded-2xl border border-amber-300 bg-amber-50 p-4">
            <p className="text-xs text-amber-900">Perlu Perbaikan</p>
            <p className="mt-1 font-mono text-2xl font-bold text-amber-900 bk-tabular">
              {formatNumber(summary.needsImprovement)}
            </p>
          </div>
          <div className="rounded-2xl border border-line bg-surface p-4">
            <p className="text-xs text-fg-muted">Rata-rata Skor</p>
            <p className="mt-1 font-mono text-2xl font-bold text-emerald-700 bk-tabular">
              {formatNumber(summary.avgScore)} / 100
            </p>
          </div>
        </div>
      )}

      {byOperator.length > 0 && (
        <div className="space-y-3">
          <p className="text-sm font-semibold text-fg">Skor Kualitas per Operator</p>
          <DataTable<OperatorAuditRow>
            tableId="chat-audit-operators"
            mode="client"
            data={byOperator}
            columns={operatorColumns}
            getRowId={(op) => op.agentUserId ?? op.agentName}
            exportFilename="audit-skor-operator"
            exportSheetName="Skor Operator"
            loading={loading}
            error={error || null}
            onRetry={() => void load(grade)}
            onRefresh={() => load(grade)}
            lastUpdated={lastUpdated}
            searchPlaceholder="Cari nama operator..."
            pageSizeOptions={[10, 20, 50, 100]}
            emptyTitle="Belum ada data operator"
            emptyDescription="Belum ada operator yang diaudit pada filter ini."
            renderMobileCard={(op, meta) => (
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <Checkbox
                      checked={meta.selected}
                      onChange={meta.toggle}
                      aria-label={`Pilih operator ${op.agentName}`}
                    />
                    <p className="truncate text-sm font-semibold text-fg">{op.agentName}</p>
                  </div>
                  <span className="font-mono text-xs font-semibold text-fg bk-tabular">
                    {formatNumber(op.avgScore)} / 100
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2 text-[11px] text-fg-muted">
                  <div>
                    <span className="block text-[10px] uppercase text-fg-faint">Chat Diaudit</span>
                    <span className="font-mono text-fg bk-tabular">
                      {formatNumber(op.total)}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[10px] uppercase text-fg-faint">
                      Prospek Terbengkalai
                    </span>
                    <span className="font-mono font-medium text-rose-700 bk-tabular">
                      {formatNumber(op.neglectedCount)}
                    </span>
                  </div>
                </div>
              </div>
            )}
          />
        </div>
      )}

      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm font-semibold text-fg">Temuan Audit Percakapan</p>
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ["all", "Semua"],
                ["neglected_lead", "Prospek Terbengkalai"],
                ["needs_improvement", "Perlu Perbaikan"],
                ["good", "Baik"],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setGrade(k)}
                className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                  grade === k
                    ? "border-accent bg-accent/10 text-accent-bright"
                    : "border-line bg-surface text-fg-muted hover:text-fg"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {loading ? (
          <div className="flex items-center justify-center gap-2 py-12 text-xs text-fg-muted">
            <SpinnerGap size={16} className="animate-spin text-accent" /> Memuat temuan audit...
          </div>
        ) : items.length === 0 ? (
          <EmptyState
            variant={grade === "all" ? "empty" : "filtered"}
            title={
              grade === "all"
                ? "Belum ada hasil audit"
                : "Tidak ada temuan untuk filter ini"
            }
            description={
              grade === "all"
                ? "Klik tombol Audit Sekarang untuk menilai percakapan operator."
                : "Coba pilih kategori lain untuk melihat temuan audit."
            }
            onReset={grade === "all" ? undefined : () => setGrade("all")}
          />
        ) : (
          <div className="space-y-2.5">
            {items.map((item) => {
              const badge = gradeBadge(item.grade);
              const Icon = badge.icon;
              return (
                <div key={item.id} className="rounded-2xl border border-line bg-surface p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-display text-sm font-semibold text-fg">
                          {item.contactName || "Kontak"}
                        </span>
                        <StatusBadge domain="channelType" value={item.channelType} />
                        <Badge tone={badge.tone} className="gap-1">
                          <Icon size={12} weight="fill" aria-hidden="true" />
                          {badge.label}
                        </Badge>
                        <Badge tone="neutral" className="font-mono">
                          Skor {formatNumber(item.score)}/100
                        </Badge>
                        {item.isLeadProspect && <Badge tone="success">Prospek / Lead</Badge>}
                      </div>
                      <p className="text-[11px] text-fg-muted">
                        Operator:{" "}
                        <strong className="text-fg">
                          {item.agentName || "Belum Di-assign"}
                        </strong>{" "}
                        · {item.auditedAt ? formatDateTime(item.auditedAt) : "—"}
                      </p>
                    </div>
                    <Link
                      href={`/inbox?conversationId=${encodeURIComponent(item.conversationId)}`}
                      className="inline-flex items-center gap-1 rounded-lg border border-line bg-ink-2 px-2.5 py-1.5 text-xs font-semibold text-fg hover:border-accent hover:text-accent-bright"
                    >
                      Buka Chat <ArrowSquareOut size={12} />
                    </Link>
                  </div>
                  {item.neglectedReason && (
                    <p className="mt-2 text-xs text-rose-700">
                      <strong>Temuan:</strong> {item.neglectedReason}
                    </p>
                  )}
                  {item.recommendation && (
                    <p className="mt-1 text-xs text-fg-muted">
                      <strong>Saran:</strong> {item.recommendation}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
