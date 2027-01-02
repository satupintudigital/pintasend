"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowSquareOut,
  BookOpenText,
  ChartLineUp,
  ChatCircleDots,
  CheckCircle,
  Clock,
  DownloadSimple,
  EnvelopeSimpleOpen,
  Fire,
  HandPalm,
  LockSimple,
  Plus,
  Printer,
  Sparkle,
  Star,
  Trash,
  WarningCircle,
} from "@phosphor-icons/react";
import { AddGapToKbDialog } from "@/components/insights/AddGapToKbDialog";
import { HourlyHeatmap } from "@/components/insights/HourlyHeatmap";
import {
  buildInsightsCsv,
  formatFirstResponse,
  formatInsightBillingBadge,
  formatSnapshotBillingTag,
  formatWibHourLabel,
  groupChannelBreakdownForDisplay,
} from "@/components/insights/insightsHelpers";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorBanner } from "@/components/ui/ErrorBanner";
import { FilterChips, type FilterChipOption } from "@/components/ui/FilterChips";
import { HoldToDeleteButton } from "@/components/ui/HoldToDeleteButton";
import type { SparklinePoint } from "@/components/ui/InteractiveSparkline";
import { KpiCard } from "@/components/ui/KpiCard";
import type {
  AiInsightSnapshotMeta,
  AiInsightSnapshotRecord,
  InsightBillingInfo,
  InsightMode,
  InsightScope,
  SuggestedKbDraft,
} from "@/lib/ai/insightsEngine";
import { formatDate, formatDateTime, formatNumber } from "@/lib/format";
import { notify } from "@/lib/notify";
import type { BadgeTone } from "@/lib/statusMeta";

export interface InsightsQuotaInfo {
  used: number;
  max: number | null;
  remaining: number | null;
}

export interface InsightsDashboardProps {
  initialSnapshots: AiInsightSnapshotMeta[];
  initialLatest: AiInsightSnapshotRecord | null;
  initialCreditCost: number;
  initialScope?: InsightScope;
  canSwitchScope?: boolean;
  canGenerate: boolean;
  canDelete?: boolean;
  canManageBot: boolean;
  isImpersonating: boolean;
  initialQuota: InsightsQuotaInfo | null;
  initialInsightBilling?: InsightBillingInfo | null;
}

type PeriodValue = "7" | "30" | "90";
type SentimentFilter = "all" | "positive" | "neutral" | "negative";

const SCOPE_OPTIONS: ReadonlyArray<FilterChipOption<InsightScope>> = [
  { value: "sandbox", label: "Sandbox Saya" },
  { value: "tenant", label: "Milik Tenant" },
];

const PERIOD_OPTIONS: ReadonlyArray<FilterChipOption<PeriodValue>> = [
  { value: "7", label: "7 Hari" },
  { value: "30", label: "30 Hari" },
  { value: "90", label: "90 Hari" },
];

const MODE_OPTIONS: ReadonlyArray<FilterChipOption<InsightMode>> = [
  {
    value: "standard",
    label: (
      <span className="inline-flex items-center gap-1.5">
        <span>Standar</span>
        <span className="font-mono text-[10px] font-normal opacity-75">~5 dtk</span>
      </span>
    ),
  },
  {
    value: "deep",
    label: (
      <span className="inline-flex items-center gap-1.5">
        <span>Mendalam</span>
        <span className="font-mono text-[10px] font-normal opacity-75">~40 dtk</span>
      </span>
    ),
  },
];

const SENTIMENT_META: Record<
  "positive" | "neutral" | "negative",
  { label: string; tone: BadgeTone; barClass: string }
> = {
  positive: { label: "Positif", tone: "success", barClass: "bg-emerald-500" },
  neutral: { label: "Netral", tone: "neutral", barClass: "bg-slate-400" },
  negative: { label: "Negatif", tone: "danger", barClass: "bg-rose-500" },
};

const QUALITY_META: Record<
  "good" | "mixed" | "gap",
  { label: string; tone: BadgeTone }
> = {
  good: { label: "Terjawab Baik", tone: "success" },
  mixed: { label: "Bervariasi", tone: "warning" },
  gap: { label: "Perlu KB", tone: "danger" },
};

function formatCreditCostBadge(cost: number): string {
  if (!Number.isFinite(cost) || cost <= 0) return "Gratis";
  const formatted = Number.isInteger(cost)
    ? cost.toLocaleString("id-ID")
    : cost.toLocaleString("id-ID", { maximumFractionDigits: 2 });
  return `${formatted} AI Kredit / Generate`;
}

function formatCreditValue(cost: number): string {
  if (!Number.isFinite(cost) || cost <= 0) return "Gratis (0 kredit)";
  const formatted = Number.isInteger(cost)
    ? cost.toLocaleString("id-ID")
    : cost.toLocaleString("id-ID", { maximumFractionDigits: 2 });
  return `${formatted} AI kredit`;
}

function sanitizeFilenameSegment(value: string): string {
  const cleaned = value.trim().replace(/[^0-9A-Za-z_-]+/g, "-").replace(/^-+|-+$/g, "");
  return cleaned || "latest";
}

function getSafeConversationIds(ids: string[] | undefined): string[] {
  if (!Array.isArray(ids)) return [];
  return Array.from(
    new Set(
      ids
        .map((id) => (typeof id === "string" ? id.trim() : ""))
        .filter((id) => id.length > 0),
    ),
  );
}

function getGenerateErrorMessage(
  status: number,
  payload: { code?: string; error?: string; creditCost?: number },
): string {
  if (status === 409 || payload.code === "already_running") {
    return (
      payload.error ??
      "Analisis AI sedang berjalan untuk tenant ini. Silakan tunggu beberapa saat lalu coba lagi."
    );
  }
  if (status === 422) {
    return (
      payload.error ??
      "Data percakapan belum mencukupi untuk dianalisis (minimal 5 pesan masuk pada rentang tanggal yang dipilih)."
    );
  }
  if (status === 402 || payload.code === "quota_exceeded") {
    if (payload.code === "spend_cap_exceeded") {
      return payload.error ?? "Batas pengeluaran AI bulanan telah tercapai.";
    }
    return (
      payload.error ??
      "Saldo kredit AI tidak mencukupi untuk membuat analisis baru."
    );
  }
  if (status === 502 || payload.code === "llm_failed") {
    return (
      payload.error ??
      "Layanan AI gagal menyusun insight. Kredit tidak dipotong, silakan coba beberapa saat lagi."
    );
  }
  return payload.error ?? "Gagal membuat analisis AI. Silakan coba lagi.";
}

function snapshotToMeta(snapshot: AiInsightSnapshotRecord): AiInsightSnapshotMeta {
  return {
    id: snapshot.id,
    tenantId: snapshot.tenantId,
    scope: snapshot.scope,
    periodStart: snapshot.periodStart,
    periodEnd: snapshot.periodEnd,
    rangeDays: snapshot.rangeDays,
    sampleCount: snapshot.sampleCount,
    totalConversations: snapshot.totalConversations,
    totalMessages: snapshot.totalMessages,
    creditCost: snapshot.creditCost,
    model: snapshot.model,
    createdByUserId: snapshot.createdByUserId,
    mode: snapshot.mode,
    billingSource: snapshot.billingSource,
    walletChargedIdr: snapshot.walletChargedIdr,
    monthKey: snapshot.monthKey,
    createdAt: snapshot.createdAt,
  };
}

function ChatLinksRow({ ids }: { ids: string[] }) {
  if (ids.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5 print:hidden">
      {ids.map((convId, index) => (
        <Link
          key={convId}
          href={`/inbox?conv=${encodeURIComponent(convId)}`}
          className="inline-flex items-center gap-1 rounded-full border border-line bg-surface px-2.5 py-1 text-[11px] font-medium text-fg-muted transition-colors hover:border-accent/40 hover:bg-accent/5 hover:text-emerald-800"
        >
          <span>Lihat Chat {ids.length > 1 ? index + 1 : ""}</span>
          <ArrowSquareOut size={11} weight="bold" aria-hidden="true" />
        </Link>
      ))}
    </div>
  );
}

export function InsightsDashboard({
  initialSnapshots,
  initialLatest,
  initialCreditCost,
  initialScope = "tenant",
  canSwitchScope = false,
  canGenerate,
  canDelete,
  canManageBot,
  isImpersonating,
  initialQuota,
  initialInsightBilling,
}: InsightsDashboardProps) {
  const [activeScope, setActiveScope] = useState<InsightScope>(initialScope);
  const [canGenerateState, setCanGenerateState] = useState<boolean>(canGenerate);
  const [canDeleteState, setCanDeleteState] = useState<boolean>(canDelete ?? canGenerate);
  const [switchingScope, setSwitchingScope] = useState(false);
  const [snapshots, setSnapshots] = useState<AiInsightSnapshotMeta[]>(initialSnapshots);
  const [activeSnapshot, setActiveSnapshot] = useState<AiInsightSnapshotRecord | null>(
    initialLatest,
  );
  const [selectedSnapshotId, setSelectedSnapshotId] = useState<string>(
    initialLatest?.id ?? initialSnapshots[0]?.id ?? "",
  );
  const [creditCost, setCreditCost] = useState<number>(initialCreditCost);
  const [quota, setQuota] = useState<InsightsQuotaInfo | null>(initialQuota);
  const [insightBilling, setInsightBilling] = useState<InsightBillingInfo | null>(
    initialInsightBilling ?? null,
  );
  const [selectedMode, setSelectedMode] = useState<InsightMode>("standard");
  const [period, setPeriod] = useState<PeriodValue>(() => {
    const initialRange = initialLatest?.rangeDays;
    if (initialRange === 7 || initialRange === 30 || initialRange === 90) {
      return String(initialRange) as PeriodValue;
    }
    return "30";
  });
  const [sentimentFilter, setSentimentFilter] = useState<SentimentFilter>("all");
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [loadingSnapshot, setLoadingSnapshot] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retrySnapshotId, setRetrySnapshotId] = useState<string | null>(null);
  const [kbDialogState, setKbDialogState] = useState<{
    open: boolean;
    gapKey: string | null;
    draft: SuggestedKbDraft | null;
  }>({ open: false, gapKey: null, draft: null });
  const [addedGapKeys, setAddedGapKeys] = useState<Record<string, true>>({});

  const abortRef = useRef<AbortController | null>(null);
  const requestSeqRef = useRef(0);
  const overviewAbortRef = useRef<AbortController | null>(null);
  const overviewSeqRef = useRef(0);
  const activeScopeRef = useRef<InsightScope>(initialScope);

  useEffect(() => {
    activeScopeRef.current = activeScope;
  }, [activeScope]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      requestSeqRef.current += 1;
      overviewAbortRef.current?.abort();
      overviewSeqRef.current += 1;
    };
  }, []);

  const canAddToKb = canManageBot && !isImpersonating;
  const isSandboxScope = activeScope === "sandbox";

  const refreshOverview = useCallback(async (targetScope?: InsightScope) => {
    const scope = targetScope ?? activeScopeRef.current;
    overviewAbortRef.current?.abort();
    const controller = new AbortController();
    overviewAbortRef.current = controller;
    const seq = ++overviewSeqRef.current;
    try {
      const res = await fetch(`/api/insights?scope=${encodeURIComponent(scope)}`, {
        signal: controller.signal,
        cache: "no-store",
      });
      if (!res.ok) return;
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        data?: {
          snapshots?: AiInsightSnapshotMeta[];
          creditCost?: number;
          quota?: InsightsQuotaInfo | null;
          insightBilling?: InsightBillingInfo | null;
          canGenerate?: boolean;
          canDelete?: boolean;
        };
      };
      if (controller.signal.aborted || seq !== overviewSeqRef.current) return;
      if (!json.ok || !json.data) return;
      if (Array.isArray(json.data.snapshots)) {
        setSnapshots(json.data.snapshots);
      }
      if (typeof json.data.creditCost === "number" && Number.isFinite(json.data.creditCost)) {
        setCreditCost(json.data.creditCost);
      }
      if (json.data.quota !== undefined) {
        setQuota(json.data.quota);
      }
      if (json.data.insightBilling !== undefined) {
        setInsightBilling(json.data.insightBilling);
      }
      if (typeof json.data.canGenerate === "boolean") {
        setCanGenerateState(json.data.canGenerate);
      }
      if (typeof json.data.canDelete === "boolean") {
        setCanDeleteState(json.data.canDelete);
      }
    } catch {
      // Abaikan kegagalan sinkronisasi metadata non-kritis.
    }
  }, []);

  useEffect(() => {
    if (initialInsightBilling !== undefined) return;
    if (!canGenerate || initialScope !== "tenant") return;
    void refreshOverview("tenant");
  }, [canGenerate, initialInsightBilling, initialScope, refreshOverview]);

  const handleScopeChange = useCallback(
    async (nextScope: InsightScope) => {
      if (!canSwitchScope || nextScope === activeScopeRef.current) return;
      abortRef.current?.abort();
      requestSeqRef.current += 1;
      setLoadingSnapshot(false);

      overviewAbortRef.current?.abort();
      const controller = new AbortController();
      overviewAbortRef.current = controller;
      const seq = ++overviewSeqRef.current;

      activeScopeRef.current = nextScope;
      setActiveScope(nextScope);
      setSwitchingScope(true);
      setError(null);
      setRetrySnapshotId(null);

      try {
        const res = await fetch(`/api/insights?scope=${encodeURIComponent(nextScope)}`, {
          signal: controller.signal,
          cache: "no-store",
        });
        const json = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          error?: string;
          data?: {
            scope?: InsightScope;
            snapshots?: AiInsightSnapshotMeta[];
            latest?: AiInsightSnapshotRecord | null;
            creditCost?: number;
            canGenerate?: boolean;
            canDelete?: boolean;
            quota?: InsightsQuotaInfo | null;
            insightBilling?: InsightBillingInfo | null;
          };
        };
        if (controller.signal.aborted || seq !== overviewSeqRef.current) return;
        if (!res.ok || !json.ok || !json.data) {
          const message = json.error ?? "Gagal memuat ruang AI Insights.";
          setError(message);
          notify.error(message);
          return;
        }
        const nextSnapshots = Array.isArray(json.data.snapshots) ? json.data.snapshots : [];
        const nextLatest = json.data.latest ?? null;
        setSnapshots(nextSnapshots);
        setActiveSnapshot(nextLatest);
        setSelectedSnapshotId(nextLatest?.id ?? nextSnapshots[0]?.id ?? "");
        setSentimentFilter("all");
        if (typeof json.data.creditCost === "number" && Number.isFinite(json.data.creditCost)) {
          setCreditCost(json.data.creditCost);
        }
        if (typeof json.data.canGenerate === "boolean") {
          setCanGenerateState(json.data.canGenerate);
        }
        if (typeof json.data.canDelete === "boolean") {
          setCanDeleteState(json.data.canDelete);
        }
        if (json.data.quota !== undefined) {
          setQuota(json.data.quota);
        }
        if (json.data.insightBilling !== undefined) {
          setInsightBilling(json.data.insightBilling);
        }
      } catch (err) {
        if (controller.signal.aborted || seq !== overviewSeqRef.current) return;
        const message =
          err instanceof Error && err.message.trim()
            ? err.message
            : "Gagal memuat ruang AI Insights.";
        setError(message);
        notify.error(message);
      } finally {
        if (seq === overviewSeqRef.current) {
          setSwitchingScope(false);
        }
      }
    },
    [canSwitchScope],
  );

  const loadSnapshotById = useCallback(async (id: string, targetScope?: InsightScope) => {
    if (!id) {
      abortRef.current?.abort();
      requestSeqRef.current += 1;
      setActiveSnapshot(null);
      setSelectedSnapshotId("");
      setLoadingSnapshot(false);
      setError(null);
      setRetrySnapshotId(null);
      return;
    }

    const scope = targetScope ?? activeScopeRef.current;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const seq = ++requestSeqRef.current;

    setLoadingSnapshot(true);
    setError(null);
    setRetrySnapshotId(null);

    try {
      const res = await fetch(
        `/api/insights/${encodeURIComponent(id)}?scope=${encodeURIComponent(scope)}`,
        {
          signal: controller.signal,
          cache: "no-store",
        },
      );
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        data?: AiInsightSnapshotRecord;
        error?: string;
      };
      if (controller.signal.aborted || seq !== requestSeqRef.current) return;
      if (!res.ok || !json.ok || !json.data) {
        const message = json.error ?? "Gagal memuat snapshot insight.";
        setError(message);
        setRetrySnapshotId(id);
        notify.error(message);
        return;
      }
      setActiveSnapshot(json.data);
      setSelectedSnapshotId(json.data.id);
      setSentimentFilter("all");
    } catch (err) {
      if (controller.signal.aborted || seq !== requestSeqRef.current) return;
      const message =
        err instanceof Error && err.message.trim()
          ? err.message
          : "Gagal memuat snapshot insight.";
      setError(message);
      setRetrySnapshotId(id);
      notify.error(message);
    } finally {
      if (seq === requestSeqRef.current) {
        setLoadingSnapshot(false);
      }
    }
  }, []);

  const handleGenerateConfirm = useCallback(async () => {
    if (!canGenerateState || generating) return;
    const reqScope = activeScopeRef.current;
    setGenerating(true);
    setError(null);
    setRetrySnapshotId(null);

    try {
      const rangeDays = Number(period);
      const res = await fetch("/api/insights/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scope: reqScope, rangeDays, mode: selectedMode }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        code?: string;
        error?: string;
        creditCost?: number;
        mode?: InsightMode;
        billingSource?: string;
        walletChargedIdr?: number;
        data?: AiInsightSnapshotRecord;
      };

      if (!res.ok || !json.ok || !json.data) {
        const message = getGenerateErrorMessage(res.status, json);
        setError(message);
        setRetrySnapshotId(null);
        notify.error(message);
        setConfirmOpen(false);
        return;
      }

      const created = json.data;
      setConfirmOpen(false);
      notify.success(
        reqScope === "sandbox"
          ? "Snapshot AI Insights (Sandbox) berhasil dibuat."
          : "Snapshot AI Insights berhasil dibuat.",
      );
      if (activeScopeRef.current !== reqScope) return;
      abortRef.current?.abort();
      requestSeqRef.current += 1;
      setLoadingSnapshot(false);
      setActiveSnapshot(created);
      setSelectedSnapshotId(created.id);
      setSentimentFilter("all");
      setSnapshots((prev) => [
        snapshotToMeta(created),
        ...prev.filter((item) => item.id !== created.id),
      ]);
      void refreshOverview(reqScope);
    } catch (err) {
      const message =
        err instanceof Error && err.message.trim()
          ? err.message
          : "Gagal menghubungi server untuk membuat analisis AI.";
      setError(message);
      setRetrySnapshotId(null);
      notify.error(message);
      setConfirmOpen(false);
    } finally {
      setGenerating(false);
    }
  }, [canGenerateState, generating, period, refreshOverview, selectedMode]);

  const handleDeleteActive = useCallback(async () => {
    if (!canDeleteState || !activeSnapshot) return;
    const reqScope = activeScopeRef.current;
    const targetId = activeSnapshot.id;
    setError(null);
    setRetrySnapshotId(null);

    const res = await fetch(
      `/api/insights/${encodeURIComponent(targetId)}?scope=${encodeURIComponent(reqScope)}`,
      {
        method: "DELETE",
      },
    );
    const json = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      error?: string;
    };
    if (!res.ok || !json.ok) {
      const message = json.error ?? "Gagal menghapus snapshot insight.";
      setError(message);
      setRetrySnapshotId(null);
      throw new Error(message);
    }

    notify.success("Snapshot insight berhasil dihapus.");
    if (activeScopeRef.current !== reqScope) return;

    const remaining = snapshots.filter((item) => item.id !== targetId);
    setSnapshots(remaining);

    if (remaining[0]?.id) {
      await loadSnapshotById(remaining[0].id, reqScope);
    } else {
      abortRef.current?.abort();
      requestSeqRef.current += 1;
      setLoadingSnapshot(false);
      setActiveSnapshot(null);
      setSelectedSnapshotId("");
    }
  }, [activeSnapshot, canDeleteState, loadSnapshotById, snapshots]);

  const handleExportCsv = useCallback(() => {
    if (!activeSnapshot) return;
    const csv = buildInsightsCsv(activeSnapshot);
    const blob = new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `ai-insights-${sanitizeFilenameSegment(activeSnapshot.periodEnd)}.csv`;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    notify.success("CSV berhasil diunduh.");
  }, [activeSnapshot]);

  const handlePrint = useCallback(() => {
    window.print();
  }, []);

  const openKbDialogForGap = useCallback(
    (gapKey: string, draft: SuggestedKbDraft) => {
      if (!canAddToKb) return;
      setKbDialogState({ open: true, gapKey, draft });
    },
    [canAddToKb],
  );

  const metrics = activeSnapshot?.metrics ?? null;
  const insights = activeSnapshot?.insights ?? null;

  const conversationSparkline = useMemo<SparklinePoint[]>(() => {
    if (!metrics?.dailyTrend?.length) return [];
    return metrics.dailyTrend.map((point) => ({
      label: formatDate(point.date),
      value: point.conversations,
      secondaryValue: point.handoffs,
      secondaryLabel: "Handoff",
    }));
  }, [metrics]);

  const incomingSparkline = useMemo<SparklinePoint[]>(() => {
    if (!metrics?.dailyTrend?.length) return [];
    return metrics.dailyTrend.map((point) => ({
      label: formatDate(point.date),
      value: point.incomingMessages,
    }));
  }, [metrics]);

  const handoffSparkline = useMemo<SparklinePoint[]>(() => {
    if (!metrics?.dailyTrend?.length) return [];
    return metrics.dailyTrend.map((point) => ({
      label: formatDate(point.date),
      value: point.handoffs,
    }));
  }, [metrics]);

  const topIntents = useMemo(() => insights?.topIntents ?? [], [insights]);

  const sentimentCounts = useMemo(() => {
    let positive = 0;
    let neutral = 0;
    let negative = 0;
    for (const intent of topIntents) {
      if (intent.sentiment === "positive") positive += 1;
      else if (intent.sentiment === "negative") negative += 1;
      else neutral += 1;
    }
    return { all: topIntents.length, positive, neutral, negative };
  }, [topIntents]);

  const sentimentChipOptions = useMemo<ReadonlyArray<FilterChipOption<SentimentFilter>>>(
    () => [
      { value: "all", label: "Semua", count: sentimentCounts.all },
      { value: "positive", label: "Positif", count: sentimentCounts.positive },
      { value: "neutral", label: "Netral", count: sentimentCounts.neutral },
      { value: "negative", label: "Negatif", count: sentimentCounts.negative },
    ],
    [sentimentCounts],
  );

  const filteredIntents = useMemo(() => {
    if (sentimentFilter === "all") return topIntents;
    return topIntents.filter((intent) => intent.sentiment === sentimentFilter);
  }, [sentimentFilter, topIntents]);

  const peakSlot = metrics?.peakHours?.[0] ?? null;
  const activeBillingSummary = insightBilling?.[selectedMode] ?? null;
  const dynamicBillingBadge = formatInsightBillingBadge(
    activeBillingSummary,
    isSandboxScope,
  );
  const headerBillingBadgeLabel =
    dynamicBillingBadge || formatCreditCostBadge(creditCost);
  const headerBillingBadgeTone: BadgeTone = isSandboxScope
    ? "success"
    : activeBillingSummary?.nextBillingSource === "included_free"
      ? "success"
      : activeBillingSummary?.nextBillingSource === "ai_wallet" ||
          activeBillingSummary?.nextBillingSource === "pay_per_use"
        ? "info"
        : creditCost > 0 || activeBillingSummary?.nextBillingSource === "plan_credit"
          ? "accent"
          : "success";
  const activeSnapshotTag = activeSnapshot
    ? formatSnapshotBillingTag(activeSnapshot.mode, activeSnapshot.billingSource)
    : null;
  const quotaText =
    quota === null
      ? null
      : quota.remaining === null
        ? "Unlimited (tanpa batas)"
        : `${quota.remaining.toLocaleString("id-ID", { maximumFractionDigits: 2 })} kredit tersisa`;

  return (
    <div className="space-y-6 print:space-y-4">
      {/* Header & Controls */}
      <div className="flex flex-col gap-4 rounded-2xl border border-line bg-surface p-5 print:rounded-none print:border-0 print:border-b print:border-slate-300 print:bg-white print:p-0 print:pb-3">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="font-mono text-xs uppercase tracking-[0.2em] text-accent-bright print:text-slate-600">
              Operasional · AI
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-2.5">
              <h1 className="font-display text-3xl font-semibold leading-tight tracking-tight text-fg print:text-2xl print:text-slate-900">
                AI Insights
              </h1>
              {isSandboxScope ? (
                <>
                  <Badge tone="info" className="gap-1 print:hidden">
                    <LockSimple size={11} weight="bold" aria-hidden="true" />
                    Sandbox Pribadi
                  </Badge>
                  <Badge tone="success" className="print:hidden">
                    {headerBillingBadgeLabel}
                  </Badge>
                </>
              ) : (
                <Badge tone={headerBillingBadgeTone} className="print:hidden">
                  {headerBillingBadgeLabel}
                </Badge>
              )}
              {!canGenerateState ? (
                <Badge tone="warning" className="gap-1">
                  <LockSimple size={11} weight="bold" aria-hidden="true" />
                  Mode Read-Only
                </Badge>
              ) : null}
            </div>
            <p className="mt-1.5 max-w-[64ch] text-sm text-fg-muted print:text-slate-700">
              {isSandboxScope
                ? "Mode Sandbox Pribadi — hasil analisis hanya terlihat oleh akun superadmin Anda dan tidak memotong kredit tenant."
                : "Analisis intent pelanggan, jam sibuk WIB, kualitas respons AI, dan rekomendasi Knowledge Base berdasarkan percakapan historis."}
            </p>
            {activeSnapshot ? (
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <p className="font-mono text-[11px] text-fg-faint print:text-slate-600">
                  Periode {formatDate(activeSnapshot.periodStart)} –{" "}
                  {formatDate(activeSnapshot.periodEnd)} ({activeSnapshot.rangeDays} hari) ·{" "}
                  {formatNumber(activeSnapshot.sampleCount)} sampel chat · Dibuat{" "}
                  {formatDateTime(activeSnapshot.createdAt)}
                </p>
                {activeSnapshotTag ? (
                  <span className="inline-flex flex-wrap items-center gap-1.5 print:hidden">
                    <Badge tone={activeSnapshot.mode === "deep" ? "info" : "neutral"}>
                      {activeSnapshotTag.modeLabel}
                    </Badge>
                    <Badge
                      tone={
                        activeSnapshot.billingSource === "included_free" ||
                        activeSnapshot.billingSource === "sandbox"
                          ? "success"
                          : activeSnapshot.billingSource === "ai_wallet" ||
                              activeSnapshot.billingSource === "pay_per_use"
                            ? "info"
                            : "accent"
                      }
                    >
                      {activeSnapshotTag.sourceLabel}
                    </Badge>
                  </span>
                ) : null}
              </div>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-2 print:hidden">
            {activeSnapshot ? (
              <>
                <Button variant="outline" size="sm" onClick={handleExportCsv}>
                  <DownloadSimple size={14} weight="bold" aria-hidden="true" />
                  Export CSV
                </Button>
                <Button variant="outline" size="sm" onClick={handlePrint}>
                  <Printer size={14} weight="bold" aria-hidden="true" />
                  Cetak / PDF
                </Button>
              </>
            ) : null}
            {canGenerateState ? (
              <Button
                variant="primary"
                size="sm"
                loading={generating}
                disabled={switchingScope}
                onClick={() => setConfirmOpen(true)}
              >
                <Sparkle size={14} weight="fill" aria-hidden="true" />
                Generate Insight
              </Button>
            ) : null}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4 print:hidden">
          <div className="flex flex-wrap items-center gap-3">
            {canSwitchScope ? (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-medium text-fg-muted">Ruang:</span>
                <FilterChips
                  options={SCOPE_OPTIONS}
                  value={activeScope}
                  onChange={(next) => {
                    void handleScopeChange(next);
                  }}
                  ariaLabel="Pilih ruang AI Insights"
                  size="sm"
                />
              </div>
            ) : null}
            {canGenerateState ? (
              <div className="flex flex-wrap items-center gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-medium text-fg-muted">Periode analisis:</span>
                  <FilterChips
                    options={PERIOD_OPTIONS}
                    value={period}
                    onChange={setPeriod}
                    ariaLabel="Pilih periode analisis"
                    size="sm"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-medium text-fg-muted">Mode:</span>
                  <FilterChips
                    options={MODE_OPTIONS}
                    value={selectedMode}
                    onChange={setSelectedMode}
                    ariaLabel="Pilih mode analisis"
                    size="sm"
                  />
                </div>
              </div>
            ) : (
              <p className="text-xs text-fg-muted">
                {canSwitchScope && activeScope === "tenant"
                  ? "Menampilkan snapshot asli milik tenant (read-only)."
                  : isImpersonating
                    ? "Mode impersonasi aktif — pembuatan dan penghapusan snapshot dinonaktifkan."
                    : "Anda dapat meninjau riwayat snapshot, mengekspor CSV, dan mencetak laporan."}
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {snapshots.length > 0 ? (
              <label className="flex items-center gap-2 text-xs text-fg-muted">
                <span className="shrink-0 font-medium">Riwayat Snapshot</span>
                <select
                  aria-label="Pilih riwayat snapshot"
                  value={selectedSnapshotId}
                  disabled={loadingSnapshot || switchingScope}
                  onChange={(event) => {
                    const nextId = event.target.value;
                    if (nextId && nextId !== selectedSnapshotId) {
                      void loadSnapshotById(nextId);
                    }
                  }}
                  className="h-9 max-w-[260px] rounded-xl border border-line bg-surface px-3 text-xs font-medium text-fg outline-none transition focus:border-accent focus:ring-2 focus:ring-accent/20 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {snapshots.map((item) => {
                    const tag = formatSnapshotBillingTag(item.mode, item.billingSource);
                    return (
                      <option key={item.id} value={item.id}>
                        {formatDate(item.periodStart)} – {formatDate(item.periodEnd)} ({item.rangeDays}h ·{" "}
                        {formatNumber(item.totalConversations)} chat · {tag.modeLabel} ·{" "}
                        {tag.sourceLabel})
                      </option>
                    );
                  })}
                </select>
              </label>
            ) : null}

            {canDeleteState && activeSnapshot ? (
              <HoldToDeleteButton
                label="Hapus snapshot insight ini"
                variant="outline"
                size="sm"
                onDelete={handleDeleteActive}
                className="border-rose-200 text-rose-700 hover:bg-rose-50 hover:text-rose-800"
              >
                <Trash size={14} weight="bold" aria-hidden="true" />
                <span>Hapus Snapshot</span>
              </HoldToDeleteButton>
            ) : null}
          </div>
        </div>
      </div>

      {error ? (
        <ErrorBanner
          message={error}
          onRetry={
            retrySnapshotId ? () => void loadSnapshotById(retrySnapshotId) : undefined
          }
          className="print:hidden"
        />
      ) : null}

      {/* Empty State */}
      {!activeSnapshot ? (
        <div className="space-y-6">
          <EmptyState
            icon={<ChartLineUp size={26} weight="duotone" aria-hidden="true" />}
            title={
              isSandboxScope
                ? "Belum ada snapshot Sandbox Pribadi"
                : "Belum ada snapshot AI Insights"
            }
            description={
              canGenerateState
                ? isSandboxScope
                  ? "Jalankan analisis uji coba pertama dari data percakapan asli tenant. Hasil hanya terlihat oleh akun Anda dan tidak memotong kredit tenant."
                  : "Jalankan analisis pertama untuk memetakan intent pelanggan, jam sibuk WIB, dan celah Knowledge Base dari percakapan Anda."
                : "Owner atau admin tenant belum membuat snapshot AI Insights untuk tenant ini."
            }
            action={
              canGenerateState ? (
                <Button
                  variant="primary"
                  size="md"
                  loading={generating}
                  disabled={switchingScope}
                  onClick={() => setConfirmOpen(true)}
                >
                  <Sparkle size={16} weight="fill" aria-hidden="true" />
                  {isSandboxScope ? "Generate Insight Sandbox" : "Generate Insight Pertama"}
                </Button>
              ) : undefined
            }
          />

          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <div className="rounded-2xl border border-line bg-surface p-5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-700">
                <ChatCircleDots size={18} weight="duotone" aria-hidden="true" />
              </div>
              <h2 className="mt-3 font-display text-base font-semibold text-fg">
                Intent Pelanggan
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-fg-muted">
                Ketahui topik yang paling sering ditanyakan, sentimen pelanggan, dan kualitas
                jawaban AI beserta tautan langsung ke percakapan terkait.
              </p>
            </div>

            <div className="rounded-2xl border border-line bg-surface p-5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-amber-200 bg-amber-50 text-amber-700">
                <Fire size={18} weight="duotone" aria-hidden="true" />
              </div>
              <h2 className="mt-3 font-display text-base font-semibold text-fg">
                Jam Sibuk WIB
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-fg-muted">
                Visualisasi heatmap 7×24 jam untuk volume chat dan antrean handoff operator agar
                penjadwalan tim lebih tepat sasaran.
              </p>
            </div>

            <div className="rounded-2xl border border-line bg-surface p-5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-sky-200 bg-sky-50 text-sky-700">
                <BookOpenText size={18} weight="duotone" aria-hidden="true" />
              </div>
              <h2 className="mt-3 font-display text-base font-semibold text-fg">
                Gap Knowledge Base
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-fg-muted">
                Temukan pertanyaan yang belum terjawab tuntas dan tambahkan draf jawabannya ke
                Knowledge Base hanya dengan satu klik.
              </p>
            </div>
          </div>
        </div>
      ) : (
        <div
          className={`space-y-6 transition-opacity print:space-y-5 ${
            loadingSnapshot ? "pointer-events-none opacity-60" : "opacity-100"
          }`}
          aria-busy={loadingSnapshot || undefined}
        >
          {/* KPI Row */}
          {metrics ? (
            <section aria-label="Ringkasan metrik utama" className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
              <KpiCard
                label="Total Percakapan"
                value={metrics.totalConversations}
                format={formatNumber}
                icon={<ChatCircleDots size={16} weight="duotone" aria-hidden="true" />}
                sparklineData={conversationSparkline}
                sparklineLabel="Percakapan"
                footer={`${formatNumber(metrics.uniqueContacts)} kontak unik · ${formatNumber(metrics.returningContacts)} kembali`}
                className="break-inside-avoid print:border-slate-300 print:bg-white"
              />
              <KpiCard
                label="Pesan Masuk"
                value={metrics.totalIncomingMessages}
                format={formatNumber}
                icon={<EnvelopeSimpleOpen size={16} weight="duotone" aria-hidden="true" />}
                iconClassName="bg-sky-50 text-sky-700 border-sky-200"
                sparklineData={incomingSparkline}
                sparklineLabel="Pesan Masuk"
                footer={`${formatNumber(metrics.totalOutgoingMessages)} pesan keluar terkirim`}
                className="break-inside-avoid print:border-slate-300 print:bg-white"
              />
              <KpiCard
                label="Jam Tersibuk (WIB)"
                displayValue={
                  peakSlot ? formatWibHourLabel(peakSlot.dayIndex, peakSlot.hour) : "—"
                }
                icon={<Fire size={16} weight="duotone" aria-hidden="true" />}
                iconClassName="bg-amber-50 text-amber-700 border-amber-200"
                footer={
                  peakSlot
                    ? `${formatNumber(peakSlot.count)} percakapan pada slot puncak`
                    : "Belum ada puncak jam signifikan"
                }
                className="break-inside-avoid print:border-slate-300 print:bg-white"
              />
              <KpiCard
                label="Rasio Handoff AI → Operator"
                value={metrics.handoffRatePct}
                decimals={1}
                suffix="%"
                inlineNote={`(${formatNumber(metrics.handoffCount)} chat)`}
                icon={<HandPalm size={16} weight="duotone" aria-hidden="true" />}
                iconClassName="bg-rose-50 text-rose-700 border-rose-200"
                sparklineData={handoffSparkline}
                sparklineLabel="Handoff"
                footer="Proporsi percakapan yang dialihkan ke operator"
                className="break-inside-avoid print:border-slate-300 print:bg-white"
              />
              <KpiCard
                label="Avg First Response"
                displayValue={formatFirstResponse(metrics.avgFirstResponseSec)}
                icon={<Clock size={16} weight="duotone" aria-hidden="true" />}
                iconClassName="bg-indigo-50 text-indigo-700 border-indigo-200"
                footer="Rata-rata waktu balasan pertama pada periode ini"
                className="break-inside-avoid print:border-slate-300 print:bg-white"
              />
              <KpiCard
                label="CSAT / Leads"
                displayValue={
                  metrics.csatAvg !== null
                    ? `${metrics.csatAvg.toFixed(1)} / 5`
                    : `${formatNumber(metrics.leadCount)} Lead`
                }
                inlineNote={
                  metrics.csatAvg !== null ? `(${formatNumber(metrics.csatCount)} rating)` : undefined
                }
                icon={<Star size={16} weight="duotone" aria-hidden="true" />}
                iconClassName="bg-emerald-50 text-emerald-700 border-emerald-200"
                footer={
                  metrics.csatAvg !== null
                    ? `${formatNumber(metrics.leadCount)} lead tercatat pada periode ini`
                    : "Belum ada rating CSAT masuk pada periode ini"
                }
                className="break-inside-avoid print:border-slate-300 print:bg-white"
              />
            </section>
          ) : null}

          {/* Executive Summary & Priority Action Recommendations */}
          {insights ? (
            <section className="grid grid-cols-1 gap-4 lg:grid-cols-5">
              <div className="break-inside-avoid rounded-2xl border border-line bg-surface p-5 lg:col-span-2 print:border-slate-300 print:bg-white">
                <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-accent-bright print:text-slate-600">
                  Ringkasan Eksekutif
                </p>
                <p className="mt-3 text-sm leading-relaxed text-fg print:text-slate-900">
                  {insights.executiveSummary || "Tidak ada ringkasan eksekutif pada snapshot ini."}
                </p>
                {activeSnapshotTag ? (
                  <p className="mt-4 border-t border-line pt-3 font-mono text-[10px] text-fg-faint print:border-slate-200 print:text-slate-600">
                    Mode: {activeSnapshotTag.modeLabel} · {activeSnapshotTag.sourceLabel}
                  </p>
                ) : null}
              </div>

              <div className="break-inside-avoid rounded-2xl border border-line bg-surface p-5 lg:col-span-3 print:border-slate-300 print:bg-white">
                <div className="flex items-center justify-between gap-2">
                  <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-accent-bright print:text-slate-600">
                    Rekomendasi Aksi Prioritas
                  </p>
                  <Badge tone="neutral">
                    {insights.actionRecommendations?.length ?? 0} aksi
                  </Badge>
                </div>

                {insights.actionRecommendations?.length ? (
                  <ul className="mt-3 space-y-3">
                    {insights.actionRecommendations.map((rec, idx) => (
                      <li
                        key={`${rec.title}-${idx}`}
                        className="rounded-xl border border-line bg-ink-2/60 p-3.5 print:border-slate-300 print:bg-slate-50"
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge tone={rec.priority === "high" ? "danger" : "info"}>
                            {rec.priority === "high" ? "Prioritas Tinggi" : "Prioritas Sedang"}
                          </Badge>
                          <h3 className="text-sm font-semibold text-fg print:text-slate-900">
                            {rec.title}
                          </h3>
                        </div>
                        <p className="mt-1.5 text-xs leading-relaxed text-fg-muted print:text-slate-700">
                          {rec.detail}
                        </p>
                        {rec.expectedImpact ? (
                          <p className="mt-2 text-[11px] font-medium text-emerald-800 print:text-slate-900">
                            Dampak diharapkan: {rec.expectedImpact}
                          </p>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-3 text-xs text-fg-faint">
                    Belum ada rekomendasi aksi pada snapshot ini.
                  </p>
                )}
              </div>
            </section>
          ) : null}

          {/* Hourly Heatmap */}
          {metrics ? (
            <section className="break-inside-avoid rounded-2xl border border-line bg-surface p-5 print:border-slate-300 print:bg-white">
              <div className="mb-4">
                <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-accent-bright print:text-slate-600">
                  Pola Beban Operasional
                </p>
                <h2 className="mt-1 font-display text-lg font-semibold text-fg print:text-slate-900">
                  Heatmap Jam Sibuk (7×24 WIB)
                </h2>
              </div>
              <HourlyHeatmap
                volumeMatrix={metrics.heatmap7x24}
                handoffMatrix={metrics.handoffHeatmap7x24}
                peakHourInsight={insights?.peakHourInsight}
              />
            </section>
          ) : null}

          {/* Top User Intents */}
          {insights ? (
            <section className="rounded-2xl border border-line bg-surface p-5 print:border-slate-300 print:bg-white">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-accent-bright print:text-slate-600">
                    Analisis Topik
                  </p>
                  <h2 className="mt-1 font-display text-lg font-semibold text-fg print:text-slate-900">
                    Top User Intents
                  </h2>
                </div>
                <FilterChips
                  options={sentimentChipOptions}
                  value={sentimentFilter}
                  onChange={setSentimentFilter}
                  ariaLabel="Filter intent berdasarkan sentimen"
                  size="sm"
                  className="print:hidden"
                />
              </div>

              {filteredIntents.length === 0 ? (
                <div className="mt-4">
                  <EmptyState
                    variant={sentimentFilter === "all" ? "empty" : "filtered"}
                    title={
                      sentimentFilter === "all"
                        ? "Belum ada data intent"
                        : "Tidak ada intent pada filter sentimen ini"
                    }
                    description="Ubah filter sentimen untuk melihat kategori intent lainnya."
                    onReset={
                      sentimentFilter !== "all" ? () => setSentimentFilter("all") : undefined
                    }
                  />
                </div>
              ) : (
                <div className="mt-4 space-y-3">
                  {filteredIntents.map((intent, idx) => {
                    const sMeta = SENTIMENT_META[intent.sentiment] ?? SENTIMENT_META.neutral;
                    const qMeta = QUALITY_META[intent.resolutionQuality] ?? QUALITY_META.mixed;
                    const clampedShare = Math.max(0, Math.min(100, intent.sharePct || 0));
                    const convIds = getSafeConversationIds(intent.sampleConversationIds);

                    return (
                      <article
                        key={`${intent.name}-${idx}`}
                        className="break-inside-avoid rounded-xl border border-line bg-ink-2/50 p-4 print:border-slate-300 print:bg-white"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <h3 className="text-sm font-semibold text-fg print:text-slate-900">
                                {intent.name}
                              </h3>
                              <Badge tone={sMeta.tone}>{sMeta.label}</Badge>
                              <Badge tone={qMeta.tone}>{qMeta.label}</Badge>
                            </div>
                          </div>
                          <div className="bk-tabular shrink-0 text-right">
                            <p className="font-mono text-sm font-semibold text-fg print:text-slate-900">
                              {clampedShare.toFixed(1)}%
                            </p>
                            <p className="text-[11px] text-fg-faint print:text-slate-600">
                              ~{formatNumber(intent.countEstimate)} chat
                            </p>
                          </div>
                        </div>

                        <div
                          className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-line/70 print:bg-slate-200"
                          role="presentation"
                        >
                          <div
                            className={`h-full rounded-full transition-all ${sMeta.barClass}`}
                            style={{ width: `${clampedShare}%` }}
                          />
                        </div>

                        {intent.impactNote ? (
                          <p className="mt-2.5 text-xs leading-relaxed text-fg-muted print:text-slate-700">
                            {intent.impactNote}
                          </p>
                        ) : null}

                        {intent.sampleQuestions?.length ? (
                          <div className="mt-2.5 flex flex-wrap gap-1.5">
                            {intent.sampleQuestions.map((question, qIdx) => (
                              <span
                                key={`${qIdx}-${question}`}
                                className="rounded-lg border border-line bg-surface px-2.5 py-1 text-[11px] text-fg-muted print:border-slate-300 print:bg-slate-50 print:text-slate-800"
                              >
                                &ldquo;{question}&rdquo;
                              </span>
                            ))}
                          </div>
                        ) : null}

                        {convIds.length > 0 ? (
                          <div className="mt-3">
                            <ChatLinksRow ids={convIds} />
                          </div>
                        ) : null}
                      </article>
                    );
                  })}
                </div>
              )}
            </section>
          ) : null}

          {/* Knowledge Base Gaps */}
          {insights ? (
            <section className="rounded-2xl border border-line bg-surface p-5 print:border-slate-300 print:bg-white">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-accent-bright print:text-slate-600">
                    Perbaikan Asisten AI
                  </p>
                  <h2 className="mt-1 font-display text-lg font-semibold text-fg print:text-slate-900">
                    Knowledge Base Gaps
                  </h2>
                </div>
                <Badge tone="neutral">
                  {insights.knowledgeGaps?.length ?? 0} temuan
                </Badge>
              </div>

              {!insights.knowledgeGaps?.length ? (
                <p className="mt-4 rounded-xl border border-dashed border-line bg-ink-2/50 px-4 py-6 text-center text-xs text-fg-muted">
                  Tidak ditemukan celah Knowledge Base yang menonjol pada periode ini.
                </p>
              ) : (
                <div className="mt-4 grid grid-cols-1 gap-3 lg:grid-cols-2">
                  {insights.knowledgeGaps.map((gap, idx) => {
                    const gapKey = `${activeSnapshot.id}:${idx}:${gap.topic}`;
                    const isAdded = Boolean(addedGapKeys[gapKey]);
                    const convIds = getSafeConversationIds(gap.sampleConversationIds);

                    return (
                      <article
                        key={gapKey}
                        className="flex h-full break-inside-avoid flex-col justify-between rounded-xl border border-line bg-ink-2/50 p-4 print:border-slate-300 print:bg-white"
                      >
                        <div className="space-y-2.5">
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <h3 className="text-sm font-semibold text-fg print:text-slate-900">
                              {gap.topic}
                            </h3>
                            <Badge tone="warning">
                              ~{formatNumber(gap.frequencyEstimate)}× ditanyakan
                            </Badge>
                          </div>

                          <div className="rounded-lg border border-line bg-surface px-3 py-2 text-xs text-fg print:border-slate-300 print:bg-slate-50 print:text-slate-900">
                            &ldquo;{gap.question}&rdquo;
                          </div>

                          {gap.reason ? (
                            <p className="text-xs leading-relaxed text-fg-muted print:text-slate-700">
                              {gap.reason}
                            </p>
                          ) : null}
                        </div>

                        {convIds.length > 0 || canAddToKb ? (
                          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3 print:hidden">
                            <ChatLinksRow ids={convIds} />

                            {canAddToKb ? (
                              isAdded ? (
                                <Badge tone="success" className="gap-1 py-1">
                                  <CheckCircle size={12} weight="fill" aria-hidden="true" />
                                  Ditambahkan
                                </Badge>
                              ) : (
                                <Button
                                  variant="outline"
                                  size="sm"
                                  onClick={() => openKbDialogForGap(gapKey, gap.suggestedKb)}
                                  className="border-accent/35 text-emerald-800 hover:bg-accent/10"
                                >
                                  <Plus size={13} weight="bold" aria-hidden="true" />
                                  Tambah ke Knowledge Base
                                </Button>
                              )
                            ) : null}
                          </div>
                        ) : null}
                      </article>
                    );
                  })}
                </div>
              )}
            </section>
          ) : null}

          {/* Sentiment Summary & Channel Breakdown */}
          {insights && metrics ? (
            <section className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {/* Sentiment & Complaints */}
              <div className="break-inside-avoid rounded-2xl border border-line bg-surface p-5 print:border-slate-300 print:bg-white">
                <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-accent-bright print:text-slate-600">
                  Sentimen Pelanggan
                </p>
                <h2 className="mt-1 font-display text-lg font-semibold text-fg print:text-slate-900">
                  Ringkasan Sentimen &amp; Keluhan Utama
                </h2>

                <div className="mt-4 space-y-3">
                  {(
                    [
                      {
                        key: "positive",
                        label: "Positif",
                        pct: insights.sentimentSummary?.positivePct ?? 0,
                        barClass: "bg-emerald-500",
                      },
                      {
                        key: "neutral",
                        label: "Netral",
                        pct: insights.sentimentSummary?.neutralPct ?? 0,
                        barClass: "bg-slate-400",
                      },
                      {
                        key: "negative",
                        label: "Negatif",
                        pct: insights.sentimentSummary?.negativePct ?? 0,
                        barClass: "bg-rose-500",
                      },
                    ] as const
                  ).map((row) => {
                    const clamped = Math.max(0, Math.min(100, row.pct));
                    return (
                      <div key={row.key}>
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-medium text-fg print:text-slate-900">
                            {row.label}
                          </span>
                          <span className="bk-tabular font-mono font-semibold text-fg print:text-slate-900">
                            {clamped.toFixed(1)}%
                          </span>
                        </div>
                        <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-line/70 print:bg-slate-200">
                          <div
                            className={`h-full rounded-full ${row.barClass}`}
                            style={{ width: `${clamped}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="mt-5 border-t border-line pt-4 print:border-slate-200">
                  <p className="text-xs font-semibold text-fg print:text-slate-900">
                    Keluhan Teratas
                  </p>
                  {insights.sentimentSummary?.topComplaints?.length ? (
                    <ul className="mt-2 space-y-1.5">
                      {insights.sentimentSummary.topComplaints.map((item, idx) => (
                        <li
                          key={`${idx}-${item}`}
                          className="flex items-start gap-2 text-xs text-fg-muted print:text-slate-700"
                        >
                          <WarningCircle
                            size={14}
                            weight="fill"
                            className="mt-0.5 shrink-0 text-rose-500"
                            aria-hidden="true"
                          />
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="mt-2 text-xs text-fg-faint">
                      Tidak ada keluhan berulang yang terdeteksi.
                    </p>
                  )}
                </div>
              </div>

              {/* Channel Breakdown */}
              <div className="break-inside-avoid rounded-2xl border border-line bg-surface p-5 print:border-slate-300 print:bg-white">
                <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-accent-bright print:text-slate-600">
                  Distribusi Kanal
                </p>
                <h2 className="mt-1 font-display text-lg font-semibold text-fg print:text-slate-900">
                  Breakdown per Kanal
                </h2>

                {metrics.channelBreakdown?.length ? (
                  <div className="mt-4 space-y-3.5">
                    {groupChannelBreakdownForDisplay(metrics.channelBreakdown).map((channel) => {
                      const clamped = Math.max(0, Math.min(100, channel.sharePct || 0));
                      return (
                        <div key={channel.label}>
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-medium text-fg print:text-slate-900">
                              {channel.label}
                            </span>
                            <span className="bk-tabular font-mono text-fg-muted print:text-slate-700">
                              <strong className="text-fg print:text-slate-900">
                                {formatNumber(channel.conversations)}
                              </strong>{" "}
                              chat ({clamped.toFixed(1)}%)
                            </span>
                          </div>
                          <div className="mt-1.5 h-2.5 w-full overflow-hidden rounded-full bg-line/70 print:bg-slate-200">
                            <div
                              className="h-full rounded-full bg-accent"
                              style={{ width: `${clamped}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <p className="mt-4 text-xs text-fg-faint">
                    Belum ada data distribusi kanal pada periode ini.
                  </p>
                )}
              </div>
            </section>
          ) : null}
        </div>
      )}

      {/* Generate Confirmation Dialog */}
      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={(next) => {
          if (!generating) setConfirmOpen(next);
        }}
        title={
          isSandboxScope
            ? "Generate Snapshot AI Insights (Sandbox)?"
            : "Generate Snapshot AI Insights?"
        }
        description={
          <div className="space-y-3 text-sm text-fg-muted">
            <p>
              {isSandboxScope ? (
                <>
                  Analisis memakai data percakapan asli tenant dalam periode{" "}
                  <strong className="text-fg">{period} hari terakhir</strong>, namun{" "}
                  <strong className="text-fg">tidak memotong kredit tenant</strong> dan hasilnya
                  hanya terlihat oleh akun superadmin Anda.
                </>
              ) : (
                <>
                  Sistem akan menganalisis percakapan dalam periode{" "}
                  <strong className="text-fg">{period} hari terakhir</strong> dan menyimpan
                  hasilnya sebagai snapshot baru.
                </>
              )}
            </p>
            <div className="space-y-1.5">
              <p className="text-xs font-medium text-fg">Pilih mode analisis</p>
              <div
                aria-disabled={generating || undefined}
                className={generating ? "pointer-events-none opacity-60" : undefined}
              >
                <FilterChips
                  options={MODE_OPTIONS}
                  value={selectedMode}
                  onChange={(next) => {
                    if (!generating) setSelectedMode(next);
                  }}
                  ariaLabel="Pilih mode analisis AI Insights"
                  size="sm"
                />
              </div>
            </div>
            <div className="rounded-xl border border-line bg-ink-2 p-3 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span>Ruang Penyimpanan</span>
                <strong className="text-fg">
                  {isSandboxScope ? "Sandbox Pribadi" : "Milik Tenant"}
                </strong>
              </div>
              <div className="mt-1.5 flex items-center justify-between gap-2">
                <span>Periode Analisis</span>
                <strong className="text-fg">{period} hari</strong>
              </div>
              <div className="mt-1.5 flex items-center justify-between gap-2">
                <span>Mode Analisis</span>
                <strong className="text-fg">
                  {selectedMode === "deep" ? "Mendalam (~40 dtk)" : "Standar (~5 dtk)"}
                </strong>
              </div>
              <div className="mt-1.5 flex items-center justify-between gap-2">
                <span>Biaya Generate</span>
                <strong className="text-fg">
                  {dynamicBillingBadge ||
                    (isSandboxScope
                      ? "Sandbox (Gratis)"
                      : formatCreditValue(creditCost))}
                </strong>
              </div>
              {!isSandboxScope && quotaText ? (
                <div className="mt-1.5 flex items-center justify-between gap-2">
                  <span>Sisa Kuota AI</span>
                  <strong className="text-fg">{quotaText}</strong>
                </div>
              ) : null}
            </div>
            {generating && selectedMode === "deep" ? (
              <div
                role="status"
                aria-live="polite"
                className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-900"
              >
                <Clock size={14} weight="duotone" className="shrink-0" aria-hidden="true" />
                <span>Analisis mendalam membutuhkan ±35–50 detik…</span>
              </div>
            ) : null}
          </div>
        }
        confirmLabel="Mulai Generate"
        cancelLabel="Batal"
        loading={generating}
        onConfirm={handleGenerateConfirm}
      />

      {/* Add Gap to KB Dialog */}
      <AddGapToKbDialog
        open={kbDialogState.open}
        draft={kbDialogState.draft}
        onClose={() => setKbDialogState({ open: false, gapKey: null, draft: null })}
        onSaved={() => {
          if (kbDialogState.gapKey) {
            const key = kbDialogState.gapKey;
            setAddedGapKeys((prev) => ({ ...prev, [key]: true }));
          }
        }}
      />
    </div>
  );
}
