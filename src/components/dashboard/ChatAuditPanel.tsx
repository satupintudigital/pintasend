"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  ArrowSquareOut,
  CheckCircle,
  ShieldCheck,
  Sparkle,
  SpinnerGap,
  Warning,
  WarningCircle,
} from "@phosphor-icons/react";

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

function gradeBadge(grade: ChatAuditItem["grade"]) {
  if (grade === "neglected_lead") {
    return {
      label: "Prospek Terbengkalai",
      cls: "border-rose-200 bg-rose-50 text-rose-700",
      icon: WarningCircle,
    };
  }
  if (grade === "needs_improvement") {
    return {
      label: "Perlu Perbaikan",
      cls: "border-amber-200 bg-amber-50 text-amber-800",
      icon: Warning,
    };
  }
  return {
    label: "Baik",
    cls: "border-emerald-200 bg-emerald-50 text-emerald-700",
    icon: CheckCircle,
  };
}

export function ChatAuditPanel() {
  const [grade, setGrade] = useState<"all" | "neglected_lead" | "needs_improvement" | "good">("all");
  const [summary, setSummary] = useState<AuditSummary | null>(null);
  const [byOperator, setByOperator] = useState<OperatorAuditRow[]>([]);
  const [items, setItems] = useState<ChatAuditItem[]>([]);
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
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal memuat audit chat AI");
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
      setNotice(`Audit selesai: ${json.data?.audited ?? 0} percakapan baru dinilai.`);
      await load(grade);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal menjalankan audit");
    } finally {
      setRunning(false);
    }
  }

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
              Sistem menilai percakapan operator secara otomatis dengan interval adaptif (1–10 menit sesuai intensitas chat). Operator tidak dapat melihat hasil audit ini.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void runAuditNow()}
          disabled={running}
          className="inline-flex items-center gap-1.5 rounded-full bg-accent px-4 py-2 text-xs font-semibold text-accent-ink hover:opacity-90 disabled:opacity-50"
        >
          {running ? <SpinnerGap size={14} className="animate-spin" /> : <Sparkle size={14} weight="fill" />}
          Audit Sekarang
        </button>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs text-rose-700">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-800">
          {notice}
        </div>
      )}

      {summary && (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <div className="rounded-2xl border border-line bg-surface p-4">
            <p className="text-xs text-fg-muted">Total Diaudit</p>
            <p className="mt-1 font-mono text-2xl font-bold text-fg tabular-nums">
              {summary.totalAudited}
            </p>
          </div>
          <div className="rounded-2xl border border-rose-200 bg-rose-50/60 p-4">
            <p className="text-xs text-rose-700">Prospek Terbengkalai</p>
            <p className="mt-1 font-mono text-2xl font-bold text-rose-700 tabular-nums">
              {summary.neglectedLeads}
            </p>
          </div>
          <div className="rounded-2xl border border-amber-200 bg-amber-50/60 p-4">
            <p className="text-xs text-amber-800">Perlu Perbaikan</p>
            <p className="mt-1 font-mono text-2xl font-bold text-amber-800 tabular-nums">
              {summary.needsImprovement}
            </p>
          </div>
          <div className="rounded-2xl border border-line bg-surface p-4">
            <p className="text-xs text-fg-muted">Rata-rata Skor</p>
            <p className="mt-1 font-mono text-2xl font-bold text-emerald-600 tabular-nums">
              {summary.avgScore} / 100
            </p>
          </div>
        </div>
      )}

      {byOperator.length > 0 && (
        <div className="overflow-hidden rounded-2xl border border-line bg-surface">
          <div className="border-b border-line px-4 py-3">
            <p className="text-xs font-semibold text-fg">Skor Kualitas per Operator</p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-line bg-ink-2 font-mono text-[10px] uppercase text-fg-faint">
                <tr>
                  <th className="px-4 py-2">Operator</th>
                  <th className="px-4 py-2 text-right">Chat Diaudit</th>
                  <th className="px-4 py-2 text-right">Prospek Terbengkalai</th>
                  <th className="px-4 py-2 text-right">Rata-rata Skor</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line-soft">
                {byOperator.map((op) => (
                  <tr key={op.agentUserId ?? op.agentName}>
                    <td className="px-4 py-2.5 font-medium text-fg">{op.agentName}</td>
                    <td className="px-4 py-2.5 text-right font-mono text-fg-muted">{op.total}</td>
                    <td className="px-4 py-2.5 text-right font-mono text-rose-600">
                      {op.neglectedCount}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono font-semibold text-fg">
                      {op.avgScore} / 100
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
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
          <div className="rounded-2xl border border-dashed border-line bg-surface p-10 text-center text-xs text-fg-muted">
            Belum ada hasil audit untuk filter ini.
          </div>
        ) : (
          <div className="space-y-2.5">
            {items.map((item) => {
              const badge = gradeBadge(item.grade);
              const Icon = badge.icon;
              return (
                <div
                  key={item.id}
                  className="rounded-2xl border border-line bg-surface p-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-display text-sm font-semibold text-fg">
                          {item.contactName || "Kontak"}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${badge.cls}`}
                        >
                          <Icon size={12} weight="fill" /> {badge.label}
                        </span>
                        <span className="rounded-full border border-line bg-ink-2 px-2 py-0.5 font-mono text-[11px] font-semibold text-fg">
                          Skor {item.score}/100
                        </span>
                        {item.isLeadProspect && (
                          <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                            Prospek / Lead
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-fg-muted">
                        Operator: <strong className="text-fg">{item.agentName || "Belum Di-assign"}</strong> ·{" "}
                        {item.auditedAt ? new Date(item.auditedAt).toLocaleString("id-ID") : "—"}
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
