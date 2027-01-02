"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useForm } from "react-hook-form";
import { z } from "zod";
import {
  ArrowRight,
  ArrowsClockwise,
  Info,
} from "@phosphor-icons/react";
import {
  DataTable,
  DataTableColumnHeader,
  DataTableRowActions,
  type DataTableColumnDef,
} from "@/components/data-table";
import { FormDialog } from "@/components/form/FormDialog";
import { FormField, FormInput } from "@/components/form/FormFields";
import { zodResolver } from "@/components/form/zodResolver";
import { StatusBadge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Drawer } from "@/components/ui/Dialog";
import { MediaLightbox, type LightboxImageItem } from "@/components/inbox/MediaLightbox";
import { ErrorBanner } from "@/components/ui/ErrorBanner";
import { RefreshButton } from "@/components/ui/RefreshButton";
import { Tooltip } from "@/components/ui/Tooltip";
import { AnimatedCounter } from "@/components/ui/AnimatedCounter";
import { FilterChips } from "@/components/ui/FilterChips";
import { InteractiveSparkline } from "@/components/ui/InteractiveSparkline";
import { formatDate, formatDateTime, formatNumber, formatRupiah, formatTimeWib, formatUsd } from "@/lib/format";
import { notify } from "@/lib/notify";
import { getStatusMeta } from "@/lib/statusMeta";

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
  weight?: number;
  mediaCount?: number;
  mediaSurchargeIdr?: number;
  mediaCreditBonus?: number;
  mediaItems?: Array<{ url: string; caption?: string }>;
  estimatedCostUsd?: number;
  estimatedCostIdr?: number;
}

interface AiFeatureBreakdownRow {
  feature: string;
  model: string;
  calls: number;
  promptTokens: number;
  candidatesTokens: number;
  totalTokens: number;
  estimatedCostUsd?: number;
  estimatedCostIdr?: number;
}

interface AiDailyBreakdownRow {
  date: string;
  calls: number;
  promptTokens: number;
  candidatesTokens: number;
  totalTokens: number;
  estimatedCostUsd?: number;
  estimatedCostIdr?: number;
}

interface AiUsageSummary {
  canViewCost?: boolean;
  accountContext?: {
    isDemo: boolean;
    trialEndsAt: string | null;
    trialExpired: boolean;
  };
  dailyAiQuota?: {
    used: number;
    max: number;
  } | null;
  totalCalls: number;
  faqInstantCalls?: number;
  faqInstantPercent?: number;
  totalPromptTokens: number;
  totalCandidatesTokens: number;
  totalTokens: number;
  estimatedCostUsd: number | null;
  estimatedCostIdr: number | null;
  byFeature: AiFeatureBreakdownRow[];
  dailyBreakdown?: AiDailyBreakdownRow[];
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

interface SpendCapFormValues {
  monthlySpendCapIdr: string;
}

const MIN_TENANT_CAP_IDR = 10_000;

const FEATURE_LABELS: Record<string, string> = {
  auto_reply: "Auto-Reply",
  faq_instant: "FAQ Instan (0 Kredit)",
  playground: "Playground",
  template_generate: "Template Generator",
  campaign_generate: "Broadcast Generator",
  system_prompt_generate: "System Prompt Generator",
  chat_audit: "Chat Audit",
  chat_summary: "Ringkasan Percakapan",
  ai_insights: "AI Insights",
};

const FEATURE_DESCRIPTIONS: Record<string, string> = {
  auto_reply:
    "Balasan otomatis AI ke chat masuk pelanggan berdasarkan Knowledge Base.",
  faq_instant:
    "Jawaban instan dari FAQ resmi yang cocok sangat tinggi (0 kredit kuota AI).",
  playground:
    "Uji coba simulasi jawaban AI dari dashboard (tidak dikirim ke pelanggan).",
  template_generate:
    "Pembuatan draf balasan cepat atau template pesan dengan bantuan AI.",
  campaign_generate:
    "Pembuatan draf teks broadcast atau campaign promosi dengan bantuan AI.",
  system_prompt_generate:
    "Pembuatan instruksi persona atau system prompt asisten AI secara otomatis.",
  chat_audit:
    "Analisis kualitas percakapan dan ringkasan performa agen dengan AI.",
  chat_summary:
    "Ringkasan percakapan untuk operator saat pelanggan masuk antrean atau saat operator memperbarui ringkasan.",
  ai_insights:
    "Analisa intent pelanggan, jam sibuk, dan gap Knowledge Base lintas percakapan dengan AI.",
};

const FEATURE_FILTER_KEYS = [
  "auto_reply",
  "chat_summary",
  "ai_insights",
  "chat_audit",
  "template_generate",
  "campaign_generate",
  "system_prompt_generate",
  "playground",
  "faq_instant",
] as const;

function formatFeatureLabel(feature: string): string {
  return FEATURE_LABELS[feature] ?? feature.replaceAll("_", " ");
}

function getFeatureDescription(feature: string): string | null {
  return FEATURE_DESCRIPTIONS[feature] ?? null;
}

interface ChatSummaryPreview {
  intent: string;
  summary: string;
  keyPoints: string[];
  nextAction: string;
}

function extractJsonStringField(raw: string, field: string): string {
  const match = new RegExp(`"${field}"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)"`).exec(raw);
  if (!match) return "";
  try {
    return (JSON.parse(`"${match[1]}"`) as string).trim();
  } catch {
    return match[1].trim();
  }
}

function parseChatSummaryPreview(raw: string | null | undefined): ChatSummaryPreview | null {
  if (!raw) return null;

  let record: Record<string, unknown> | null = null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      record = parsed as Record<string, unknown>;
    }
  } catch {
    record = null;
  }

  if (record) {
    const summary = typeof record.summary === "string" ? record.summary.trim() : "";
    const intent = typeof record.intent === "string" ? record.intent.trim() : "";
    const nextAction = typeof record.nextAction === "string" ? record.nextAction.trim() : "";
    const keyPoints = Array.isArray(record.keyPoints)
      ? record.keyPoints
          .filter((item): item is string => typeof item === "string")
          .map((item) => item.trim())
          .filter(Boolean)
      : [];
    if (!summary && !intent && keyPoints.length === 0 && !nextAction) return null;
    return { intent, summary, keyPoints, nextAction };
  }

  // Log lama bisa tersimpan terpotong (mis. batas 500 karakter). Ambil field yang masih utuh.
  const intent = extractJsonStringField(raw, "intent");
  const summary = extractJsonStringField(raw, "summary");
  const nextAction = extractJsonStringField(raw, "nextAction");
  const keyPoints: string[] = [];
  const arrayMatch = /"keyPoints"\s*:\s*\[([\s\S]*)$/.exec(raw);
  if (arrayMatch) {
    const arrayPart = arrayMatch[1].split("]")[0];
    const itemPattern = /"((?:[^"\\]|\\.)*)"/g;
    let item: RegExpExecArray | null;
    while ((item = itemPattern.exec(arrayPart)) !== null) {
      let value = item[1];
      try {
        value = JSON.parse(`"${value}"`) as string;
      } catch {
        // biarkan nilai apa adanya
      }
      const trimmed = value.trim();
      if (trimmed) keyPoints.push(trimmed);
    }
  }
  if (!intent && !summary && !nextAction && keyPoints.length === 0) return null;
  return { intent, summary, keyPoints, nextAction };
}

function humanizeTranscriptLabels(raw: string): string {
  return raw.replace(/^User:\s?/gm, "Pelanggan: ").replace(/^AI:\s?/gm, "Asisten AI: ");
}

function formatPreviewInput(log: AiUsageLogItem): string | null {
  if (!log.inputPreview) return null;
  return log.feature === "chat_summary"
    ? humanizeTranscriptLabels(log.inputPreview)
    : log.inputPreview;
}

function formatPreviewOutput(log: AiUsageLogItem): string | null {
  if (!log.outputPreview) return null;
  if (log.feature === "chat_summary") {
    const parsed = parseChatSummaryPreview(log.outputPreview);
    if (parsed) return parsed.summary || parsed.intent;
  }
  return log.outputPreview;
}

function formatDailyBreakdownDate(dateStr: string): string {
  const isoCandidate = /^\d{4}-\d{2}-\d{2}$/.test(dateStr)
    ? `${dateStr}T00:00:00+07:00`
    : dateStr;
  const formatted = formatDate(isoCandidate);
  return formatted === "-" ? dateStr : formatted;
}

function createSpendCapSchema(platformCapIdr: number | null | undefined) {
  return z.object({
    monthlySpendCapIdr: z
      .string()
      .trim()
      .superRefine((val, ctx) => {
        if (val === "") return;
        const num = Math.round(Number(val));
        if (!Number.isFinite(num) || num < MIN_TENANT_CAP_IDR) {
          ctx.addIssue({
            code: "custom",
            message: `Minimal ${formatRupiah(MIN_TENANT_CAP_IDR)} (atau kosongkan untuk ikut default platform).`,
          });
          return;
        }
        if (platformCapIdr != null && platformCapIdr > 0 && num > platformCapIdr) {
          ctx.addIssue({
            code: "custom",
            message: `Tidak boleh melebihi batas maksimal platform (${formatRupiah(platformCapIdr)}).`,
          });
        }
      }),
  });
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
  const [usageSearch, setUsageSearch] = useState("");
  const [usagePage, setUsagePage] = useState(1);
  const [usagePageSize, setUsagePageSize] = useState(20);
  const [initialLoading, setInitialLoading] = useState(true);
  const [usageLoading, setUsageLoading] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [reloadNonce, setReloadNonce] = useState(0);
  const [ackPricingLoading, setAckPricingLoading] = useState(false);
  const [spendCapDialogOpen, setSpendCapDialogOpen] = useState(false);
  const [spendCapResetting, setSpendCapResetting] = useState(false);
  const [selectedLog, setSelectedLog] = useState<AiUsageLogItem | null>(null);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [mediaDirHandle, setMediaDirHandle] = useState<FileSystemDirectoryHandle | null>(null);

  const selectedMediaLightboxItems = useMemo<LightboxImageItem[]>(
    () =>
      (selectedLog?.mediaItems ?? []).map((img, idx) => ({
        id: `${selectedLog?.id ?? "log"}-media-${idx}`,
        url: img.url,
        title: img.caption || `Gambar ${idx + 1}`,
        caption: img.caption || null,
        createdAt: selectedLog?.createdAt ?? null,
        mediaType: "image",
        contactName: selectedLog?.contactName || selectedLog?.userName || null,
      })),
    [selectedLog],
  );

  const effectiveCanViewCost = canViewCost && (usage?.canViewCost ?? canViewCost);
  const isDemo = Boolean(usage?.accountContext?.isDemo);
  const dailyQuota = usage?.dailyAiQuota ?? null;
  const dailyPercent =
    dailyQuota && dailyQuota.max > 0
      ? Math.min(100, Math.round((dailyQuota.used / dailyQuota.max) * 100))
      : 0;
  const dailyExhausted = Boolean(dailyQuota && dailyQuota.used >= dailyQuota.max);
  const dailyRemaining = dailyQuota ? Math.max(0, dailyQuota.max - dailyQuota.used) : 0;

  const trialEndsLabel = usage?.accountContext?.trialEndsAt
    ? new Intl.DateTimeFormat("id-ID", {
        day: "numeric",
        month: "long",
        year: "numeric",
        timeZone: "Asia/Jakarta",
      }).format(new Date(usage.accountContext.trialEndsAt))
    : null;

  const platformCapIdr = usage?.spendCap?.platformCapIdr ?? null;
  const spendCapSchema = useMemo(
    () => createSpendCapSchema(platformCapIdr),
    [platformCapIdr],
  );
  const spendCapForm = useForm<SpendCapFormValues>({
    resolver: zodResolver(spendCapSchema),
    defaultValues: { monthlySpendCapIdr: "" },
  });

  const hasActiveFilter =
    usagePeriod !== "monthly" ||
    usageDate !== todayWib ||
    usageMonth !== todayWib.slice(0, 7) ||
    usageStartDate !== todayWib ||
    usageEndDate !== todayWib ||
    usageFeature !== "all" ||
    usageStatus !== "all" ||
    usageSearch !== "";

  const resetFilters = useCallback(() => {
    setUsageLoading(true);
    setUsagePeriod("monthly");
    setUsageDate(todayWib);
    setUsageMonth(todayWib.slice(0, 7));
    setUsageStartDate(todayWib);
    setUsageEndDate(todayWib);
    setUsageFeature("all");
    setUsageStatus("all");
    setUsageSearch("");
    setUsagePage(1);
  }, [todayWib]);

  const handleRefresh = useCallback(() => {
    setLoadError("");
    setUsageLoading(true);
    setReloadNonce((n) => n + 1);
  }, []);

  const handleSearchChange = useCallback((next: string) => {
    setUsageLoading(true);
    setUsageSearch(next);
    setUsagePage(1);
  }, []);

  const openSpendCapDialog = () => {
    const initialCap =
      usage?.spendCap?.tenantCapIdr != null
        ? String(usage.spendCap.tenantCapIdr)
        : usage?.spendCap?.capIdr != null
          ? String(usage.spendCap.capIdr)
          : "500000";
    spendCapForm.reset({ monthlySpendCapIdr: initialCap });
    setSpendCapDialogOpen(true);
  };

  const handleSaveSpendCap = useCallback(
    async (values: SpendCapFormValues) => {
      if (spendCapResetting) return;
      const trimmed = values.monthlySpendCapIdr.trim();
      const nextCap = trimmed ? Math.round(Number(trimmed)) : null;

      try {
        const res = await fetch("/api/bot/ai-usage/spend-cap", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ monthlySpendCapIdr: nextCap }),
        });
        const json = (await res.json().catch(() => null)) as {
          ok?: boolean;
          error?: string;
          data?: AiUsageSummary["spendCap"];
        } | null;

        if (!res.ok || !json?.ok || !json.data) {
          const message = json?.error ?? "Gagal menyimpan Spend Cap bulanan.";
          spendCapForm.setError("monthlySpendCapIdr", { message });
          notify.error(message);
          return;
        }

        setUsage((prev) => (prev ? { ...prev, spendCap: json.data } : prev));
        spendCapForm.reset({
          monthlySpendCapIdr:
            json.data.tenantCapIdr != null
              ? String(json.data.tenantCapIdr)
              : json.data.capIdr != null
                ? String(json.data.capIdr)
                : "",
        });
        notify.success(
          nextCap === null
            ? "Spend Cap dikembalikan ke default platform."
            : "Spend Cap bulanan berhasil diperbarui.",
        );
        setSpendCapDialogOpen(false);
      } catch {
        const message = "Gagal menghubungi server saat menyimpan Spend Cap.";
        spendCapForm.setError("monthlySpendCapIdr", { message });
        notify.error(message);
      }
    },
    [spendCapForm, spendCapResetting],
  );

  const handleResetSpendCap = useCallback(async () => {
    setSpendCapResetting(true);
    try {
      const res = await fetch("/api/bot/ai-usage/spend-cap", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ monthlySpendCapIdr: null }),
      });
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
        data?: AiUsageSummary["spendCap"];
      } | null;

      if (!res.ok || !json?.ok || !json.data) {
        notify.error(json?.error ?? "Gagal mereset Spend Cap ke default platform.");
        return;
      }

      setUsage((prev) => (prev ? { ...prev, spendCap: json.data } : prev));
      spendCapForm.reset({
        monthlySpendCapIdr: json.data.capIdr != null ? String(json.data.capIdr) : "",
      });
      notify.success("Spend Cap dikembalikan ke default platform.");
      setSpendCapDialogOpen(false);
    } catch {
      notify.error("Gagal menghubungi server saat mereset Spend Cap.");
    } finally {
      setSpendCapResetting(false);
    }
  }, [spendCapForm]);

  const handleAckPricing = useCallback(async () => {
    const changeId = usage?.pricingNotice?.changeId;
    if (!changeId) return;
    setAckPricingLoading(true);
    try {
      const res = await fetch("/api/bot/ai-usage/ack-pricing", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ changeId }),
      });
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
      } | null;

      if (!res.ok || !json?.ok) {
        notify.error(json?.error ?? "Gagal menyimpan konfirmasi penyesuaian tarif AI.");
        return;
      }

      setUsage((prev) => (prev ? { ...prev, pricingNotice: null } : prev));
      notify.success("Konfirmasi penyesuaian tarif tersimpan.");
    } catch {
      notify.error("Gagal menghubungi server saat menyimpan konfirmasi tarif.");
    } finally {
      setAckPricingLoading(false);
    }
  }, [usage?.pricingNotice?.changeId]);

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
      .then(async (r) => {
        const json = (await r.json().catch(() => null)) as {
          ok?: boolean;
          error?: string;
          data?: AiUsageSummary;
        } | null;
        return { ok: r.ok, json };
      })
      .then(({ ok, json }) => {
        if (cancelled) return;
        if (!ok || !json?.ok || !json.data) {
          setLoadError(json?.error ?? "Gagal memuat data pemakaian AI.");
          return;
        }
        setUsage(json.data);
        setLoadError("");
      })
      .catch(() => {
        if (!cancelled) {
          setLoadError("Tidak dapat menghubungi server. Periksa koneksi lalu coba lagi.");
        }
      })
      .finally(() => {
        if (!cancelled) {
          setInitialLoading(false);
          setUsageLoading(false);
        }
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
    reloadNonce,
  ]);

  const featureColumns = useMemo<DataTableColumnDef<AiFeatureBreakdownRow>[]>(() => {
    const cols: DataTableColumnDef<AiFeatureBreakdownRow>[] = [
      {
        accessorKey: "feature",
        meta: {
          exportHeader: "Fitur",
          exportValue: (row) => formatFeatureLabel(row.feature),
          cellClassName: "hover:z-30 focus-within:z-30",
        },
        header: ({ column }) => <DataTableColumnHeader column={column} title="Fitur" />,
        cell: ({ row }) => {
          const feature = row.original.feature;
          const label = formatFeatureLabel(feature);
          const desc = getFeatureDescription(feature);
          return (
            <span className="inline-flex items-center gap-1.5">
              <StatusBadge domain="aiFeature" value={feature} label={label} />
              {desc ? (
                <Tooltip content={desc} side="right">
                  <span
                    tabIndex={0}
                    role="button"
                    aria-label={`Penjelasan ${label}: ${desc}`}
                    title={desc}
                    className="inline-flex cursor-help items-center rounded-full p-0.5 text-fg-faint outline-none transition hover:text-fg focus-visible:ring-2 focus-visible:ring-accent/35"
                  >
                    <Info size={13} weight="bold" aria-hidden="true" />
                  </span>
                </Tooltip>
              ) : null}
            </span>
          );
        },
      },
      {
        accessorKey: "model",
        meta: { exportHeader: "Model" },
        header: ({ column }) => <DataTableColumnHeader column={column} title="Model" />,
        cell: ({ row }) => (
          <span className="font-mono text-[11px] text-fg-muted">{row.original.model}</span>
        ),
      },
      {
        accessorKey: "calls",
        meta: { numeric: true, align: "right", exportHeader: "Panggilan" },
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title="Panggilan" align="right" />
        ),
        cell: ({ row }) => (
          <span className="font-mono text-xs text-fg-muted">
            {formatNumber(row.original.calls)}
          </span>
        ),
      },
      {
        accessorKey: "promptTokens",
        meta: { numeric: true, align: "right", exportHeader: "Token In" },
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title="Token In" align="right" />
        ),
        cell: ({ row }) => (
          <span className="font-mono text-xs text-fg-muted">
            {formatNumber(row.original.promptTokens)}
          </span>
        ),
      },
      {
        accessorKey: "candidatesTokens",
        meta: { numeric: true, align: "right", exportHeader: "Token Out" },
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title="Token Out" align="right" />
        ),
        cell: ({ row }) => (
          <span className="font-mono text-xs text-fg-muted">
            {formatNumber(row.original.candidatesTokens)}
          </span>
        ),
      },
      {
        accessorKey: "totalTokens",
        meta: { numeric: true, align: "right", exportHeader: "Total Token" },
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title="Total Token" align="right" />
        ),
        cell: ({ row }) => (
          <span className="font-mono text-xs font-semibold text-fg">
            {formatNumber(row.original.totalTokens)}
          </span>
        ),
      },
    ];

    if (effectiveCanViewCost) {
      cols.push({
        accessorKey: "estimatedCostIdr",
        meta: {
          numeric: true,
          align: "right",
          exportHeader: isDemo ? "Ref. Biaya (Rp)" : "Est. Biaya (Rp)",
          exportValue: (row) => Math.round(row.estimatedCostIdr ?? 0),
        },
        header: ({ column }) => (
          <DataTableColumnHeader
            column={column}
            title={isDemo ? "Ref. Biaya" : "Est. Biaya"}
            align="right"
          />
        ),
        cell: ({ row }) => (
          <div className="whitespace-nowrap font-mono">
            <div className="text-xs font-medium text-fg">
              {formatRupiah(row.original.estimatedCostIdr ?? 0)}
            </div>
            <div className="text-[10px] text-fg-faint">
              {formatUsd(row.original.estimatedCostUsd ?? 0, 4)}
            </div>
          </div>
        ),
      });
    }

    return cols;
  }, [effectiveCanViewCost, isDemo]);

  const dailyColumns = useMemo<DataTableColumnDef<AiDailyBreakdownRow>[]>(() => {
    const cols: DataTableColumnDef<AiDailyBreakdownRow>[] = [
      {
        accessorKey: "date",
        meta: {
          exportHeader: "Tanggal",
          exportValue: (row) => row.date,
        },
        header: ({ column }) => <DataTableColumnHeader column={column} title="Tanggal" />,
        cell: ({ row }) => (
          <div className="whitespace-nowrap" title={row.original.date}>
            <div className="text-xs font-medium text-fg">
              {formatDailyBreakdownDate(row.original.date)}
            </div>
            <div className="font-mono text-[10px] text-fg-faint">{row.original.date}</div>
          </div>
        ),
      },
      {
        accessorKey: "calls",
        meta: { numeric: true, align: "right", exportHeader: "Panggilan" },
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title="Panggilan" align="right" />
        ),
        cell: ({ row }) => (
          <span className="font-mono text-xs text-fg-muted">
            {formatNumber(row.original.calls)}
          </span>
        ),
      },
      {
        accessorKey: "promptTokens",
        meta: { numeric: true, align: "right", exportHeader: "Token In" },
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title="Token In" align="right" />
        ),
        cell: ({ row }) => (
          <span className="font-mono text-xs text-fg-muted">
            {formatNumber(row.original.promptTokens)}
          </span>
        ),
      },
      {
        accessorKey: "candidatesTokens",
        meta: { numeric: true, align: "right", exportHeader: "Token Out" },
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title="Token Out" align="right" />
        ),
        cell: ({ row }) => (
          <span className="font-mono text-xs text-fg-muted">
            {formatNumber(row.original.candidatesTokens)}
          </span>
        ),
      },
      {
        accessorKey: "totalTokens",
        meta: { numeric: true, align: "right", exportHeader: "Total Token" },
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title="Total Token" align="right" />
        ),
        cell: ({ row }) => (
          <span className="font-mono text-xs font-semibold text-fg">
            {formatNumber(row.original.totalTokens)}
          </span>
        ),
      },
    ];

    if (effectiveCanViewCost) {
      cols.push({
        accessorKey: "estimatedCostIdr",
        meta: {
          numeric: true,
          align: "right",
          exportHeader: isDemo ? "Ref. Biaya (Rp)" : "Est. Biaya (Rp)",
          exportValue: (row) => Math.round(row.estimatedCostIdr ?? 0),
        },
        header: ({ column }) => (
          <DataTableColumnHeader
            column={column}
            title={isDemo ? "Ref. Biaya" : "Est. Biaya"}
            align="right"
          />
        ),
        cell: ({ row }) => (
          <div className="whitespace-nowrap font-mono">
            <div className="text-xs font-medium text-fg">
              {formatRupiah(row.original.estimatedCostIdr ?? 0)}
            </div>
            <div className="text-[10px] text-fg-faint">
              {formatUsd(row.original.estimatedCostUsd ?? 0, 4)}
            </div>
          </div>
        ),
      });
    }

    return cols;
  }, [effectiveCanViewCost, isDemo]);

  const logColumns = useMemo<DataTableColumnDef<AiUsageLogItem>[]>(() => {
    const cols: DataTableColumnDef<AiUsageLogItem>[] = [
      {
        accessorKey: "createdAt",
        enableSorting: false,
        meta: {
          exportHeader: "Waktu",
          exportValue: (row) => formatDateTime(row.createdAt),
        },
        header: "Waktu",
        cell: ({ row }) => {
          const log = row.original;
          return (
            <button
              type="button"
              onClick={() => setSelectedLog(log)}
              className="block w-full whitespace-nowrap text-left font-mono text-[11px] focus-visible:outline-none focus-visible:underline"
            >
              <div className="text-fg">{formatDateTime(log.createdAt)}</div>
              <div className="mt-0.5 text-fg-faint">{formatNumber(log.latencyMs)} ms</div>
            </button>
          );
        },
      },
      {
        accessorKey: "status",
        enableSorting: false,
        meta: {
          exportHeader: "Status",
          exportValue: (row) => getStatusMeta("aiStatus", row.status).label,
        },
        header: "Status",
        cell: ({ row }) => (
          <button
            type="button"
            onClick={() => setSelectedLog(row.original)}
            className="inline-flex focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/35 rounded-full"
          >
            <StatusBadge domain="aiStatus" value={row.original.status} />
          </button>
        ),
      },
      {
        accessorKey: "feature",
        enableSorting: false,
        meta: {
          exportHeader: "Fitur",
          exportValue: (row) => formatFeatureLabel(row.feature),
        },
        header: "Fitur / Subjek",
        cell: ({ row }) => {
          const log = row.original;
          return (
            <button
              type="button"
              onClick={() => setSelectedLog(log)}
              className="block w-full text-left focus-visible:outline-none"
            >
              <div className="flex flex-wrap items-center gap-1">
                <StatusBadge
                  domain="aiFeature"
                  value={log.feature}
                  label={formatFeatureLabel(log.feature)}
                />
                {(log.mediaCount ?? 0) > 0 ? (
                  <span className="inline-flex items-center whitespace-nowrap rounded-full border border-accent/25 bg-accent/10 px-2 py-0.5 text-[10px] font-medium text-accent-bright">
                    {log.mediaCount} gambar
                  </span>
                ) : null}
              </div>
              <div className="mt-1 truncate text-[11px] text-fg-muted">
                {log.contactName || log.userName || "—"}
              </div>
            </button>
          );
        },
      },
      {
        id: "preview",
        enableSorting: false,
        meta: {
          exportHeader: "Pesan Masuk & Balasan AI",
          exportValue: (row) => {
            const parts: string[] = [];
            const inputText = formatPreviewInput(row);
            const outputText = formatPreviewOutput(row);
            if (inputText) parts.push(`In: ${inputText}`);
            if (outputText) parts.push(`Out: ${outputText}`);
            if (parts.length === 0 && row.errorMessage) parts.push(row.errorMessage);
            return parts.join(" | ");
          },
          cellClassName: "max-w-md",
        },
        header: "Pesan Masuk & Balasan AI",
        cell: ({ row }) => {
          const log = row.original;
          return (
            <button
              type="button"
              onClick={() => setSelectedLog(log)}
              className="block w-full max-w-md text-left focus-visible:outline-none"
            >
              {formatPreviewInput(log) ? (
                <p className="line-clamp-2 text-[11px] leading-relaxed text-fg">
                  <span className="font-semibold text-fg-muted">
                    {log.feature === "chat_summary" ? "Percakapan:" : "In:"}
                  </span>{" "}
                  {formatPreviewInput(log)}
                </p>
              ) : null}
              {formatPreviewOutput(log) ? (
                <p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-fg-muted">
                  <span className="font-semibold text-emerald-700">
                    {log.feature === "chat_summary" ? "Ringkasan:" : "Out:"}
                  </span>{" "}
                  {formatPreviewOutput(log)}
                </p>
              ) : null}
              {!log.inputPreview && !log.outputPreview ? (
                <span className="text-[11px] text-fg-faint">{log.errorMessage || "—"}</span>
              ) : null}
            </button>
          );
        },
      },
      {
        accessorKey: "promptTokens",
        enableSorting: false,
        meta: { numeric: true, align: "right", exportHeader: "Token In" },
        header: "Token In",
        cell: ({ row }) => (
          <span className="whitespace-nowrap font-mono text-xs text-fg-muted">
            {formatNumber(row.original.promptTokens)}
          </span>
        ),
      },
      {
        accessorKey: "candidatesTokens",
        enableSorting: false,
        meta: { numeric: true, align: "right", exportHeader: "Token Out" },
        header: "Token Out",
        cell: ({ row }) => (
          <span className="whitespace-nowrap font-mono text-xs text-fg-muted">
            {formatNumber(row.original.candidatesTokens)}
          </span>
        ),
      },
    ];

    if (effectiveCanViewCost) {
      cols.push({
        accessorKey: "estimatedCostIdr",
        enableSorting: false,
        meta: {
          numeric: true,
          align: "right",
          exportHeader: isDemo ? "Ref. Biaya (Rp)" : "Est. Biaya (Rp)",
          exportValue: (row) => Math.round(row.estimatedCostIdr ?? 0),
        },
        header: isDemo ? "Ref. Biaya" : "Est. Biaya",
        cell: ({ row }) => {
          const log = row.original;
          const mediaCount = log.mediaCount ?? 0;
          const mediaSurchargeIdr = log.mediaSurchargeIdr ?? 0;
          return (
            <div className="whitespace-nowrap font-mono">
              <div className="text-xs font-medium text-fg">
                {formatRupiah(log.estimatedCostIdr ?? 0)}
              </div>
              <div className="text-[10px] text-fg-faint">
                {formatUsd(log.estimatedCostUsd ?? 0, 5)}
              </div>
              {mediaCount > 0 ? (
                <div className="mt-0.5 text-[10px] text-accent-bright">
                  +{formatRupiah(mediaSurchargeIdr)} ({mediaCount} gbr)
                </div>
              ) : null}
            </div>
          );
        },
      });
    }

    cols.push({
      id: "actions",
      enableHiding: false,
      enableSorting: false,
      meta: { exportable: false, align: "right" },
      header: "Aksi",
      cell: ({ row }) => (
        <DataTableRowActions
          actions={[
            {
              label: "Detail",
              onClick: () => setSelectedLog(row.original),
            },
          ]}
        />
      ),
    });

    return cols;
  }, [effectiveCanViewCost, isDemo]);

  const selectedSummaryPreview =
    selectedLog && selectedLog.feature === "chat_summary"
      ? parseChatSummaryPreview(selectedLog.outputPreview)
      : null;

  if (initialLoading) {
    return (
      <div className="space-y-6" aria-busy="true" aria-label="Memuat data pemakaian AI">
        {showHeader && (
          <div className="space-y-2">
            <div className="h-7 w-64 animate-pulse rounded-lg bg-surface-2" />
            <div className="h-4 w-full max-w-xl animate-pulse rounded-lg bg-surface-2" />
          </div>
        )}
        <div className="h-28 animate-pulse rounded-2xl border border-line bg-ink-2" />
        <div className={`grid gap-4 ${canViewCost ? "sm:grid-cols-2 xl:grid-cols-4" : "sm:grid-cols-3"}`}>
          {[0, 1, 2, ...(canViewCost ? [3] : [])].map((idx) => (
            <div key={idx} className="h-24 animate-pulse rounded-2xl border border-line bg-ink-2" />
          ))}
        </div>
        <div className="h-16 animate-pulse rounded-2xl border border-line bg-ink-2" />
        <div className="h-64 animate-pulse rounded-2xl border border-line bg-ink-2" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {showHeader && (
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-2xl">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="font-display text-2xl font-bold tracking-tight text-fg">
                Penggunaan &amp; Token AI
              </h1>
              {isDemo && (
                <span className="inline-flex items-center rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-800">
                  Demo 14 Hari
                </span>
              )}
            </div>
            <p className="mt-1.5 text-sm leading-relaxed text-fg-muted">
              {isDemo
                ? "Pantau kuota harian Auto-Reply AI, konsumsi token, dan histori respons lintas fitur selama masa demo gratis."
                : "Pantau konsumsi token, latensi, status pemanggilan AI lintas fitur (Auto-Reply, Ringkasan Percakapan, Chat Audit, Template, Playground), serta rekap harian."}
            </p>
          </div>
          {isDemo && (
            <Link
              href="/langganan"
              className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-emerald-700 px-4 py-2 text-xs font-semibold text-white transition hover:bg-emerald-800"
            >
              Lihat Paket Berbayar
              <ArrowRight size={13} weight="bold" />
            </Link>
          )}
        </div>
      )}

      {loadError && <ErrorBanner message={loadError} onRetry={handleRefresh} />}

      {/* Notifikasi penyesuaian tarif — hanya untuk tenant berbayar */}
      {effectiveCanViewCost && !isDemo && usage?.pricingNotice && (
        <div className="flex flex-col gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-display text-sm font-semibold text-amber-950">
                Penyesuaian Tarif Layanan AI
              </span>
              <span className="rounded-full border border-amber-200 bg-amber-100 px-2 py-0.5 font-mono text-[10px] font-medium text-amber-900">
                {formatDate(usage.pricingNotice.createdAt)}
              </span>
            </div>
            <p className="text-xs text-amber-900">{usage.pricingNotice.summaryText}</p>
            <p className="text-[11px] text-amber-800">
              Pemakaian dan tagihan yang sudah tercatat sebelumnya tetap terkunci pada tarif saat itu dan tidak berubah.
            </p>
          </div>
          <Button
            variant="outline"
            size="sm"
            loading={ackPricingLoading}
            onClick={() => void handleAckPricing()}
            className="shrink-0 border-amber-300 bg-white text-amber-950 hover:bg-amber-100"
          >
            Saya Mengerti
          </Button>
        </div>
      )}

      {/* Panel Status Demo 14 Hari — fokus pada kuota harian, bukan tagihan */}
      {isDemo && (
        <section
          aria-label="Status kuota AI akun demo"
          className="rounded-2xl border border-line bg-surface p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
        >
          <div className={`grid gap-6 ${effectiveCanViewCost && usage?.spendCap ? "lg:grid-cols-12" : ""}`}>
            <div className={effectiveCanViewCost && usage?.spendCap ? "lg:col-span-7" : ""}>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="font-display text-base font-semibold text-fg">
                  Kuota Auto-Reply AI Hari Ini
                </h2>
                {dailyQuota && (
                  <p className="bk-tabular font-mono text-sm font-semibold text-fg">
                    {formatNumber(dailyQuota.used)} / {formatNumber(dailyQuota.max)}
                    <span className="ml-2 text-xs font-normal text-fg-faint">
                      ({dailyPercent}%)
                    </span>
                  </p>
                )}
              </div>

              {dailyQuota && (
                <div className="mt-3 h-2.5 w-full overflow-hidden rounded-full bg-surface-2">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      dailyExhausted
                        ? "bg-amber-500"
                        : dailyPercent >= 80
                          ? "bg-amber-500"
                          : "bg-emerald-600"
                    }`}
                    style={{ width: `${dailyPercent}%` }}
                  />
                </div>
              )}

              <p className="mt-2.5 text-xs leading-relaxed text-fg-muted">
                {dailyExhausted ? (
                  <>
                    Kuota harian sudah terpakai penuh. Balasan otomatis sementara beralih ke{" "}
                    <strong className="font-semibold text-fg">bot keyword &amp; menu non-AI</strong>{" "}
                    dan akan aktif kembali pukul <strong className="font-semibold text-fg">00:00 WIB</strong>.
                  </>
                ) : dailyQuota ? (
                  <>
                    Tersisa{" "}
                    <strong className="bk-tabular font-semibold text-fg">
                      {formatNumber(dailyRemaining)} balasan AI
                    </strong>{" "}
                    hari ini (reset otomatis 00:00 WIB). Setelah tercapai, sistem beralih ke bot keyword &amp; menu non-AI tanpa batas chat bulanan.
                  </>
                ) : (
                  "Kuota harian Auto-Reply AI selama masa demo adalah 50 balasan/hari (reset 00:00 WIB). Saat tercapai, sistem beralih ke bot keyword & menu non-AI."
                )}
              </p>
            </div>

            {effectiveCanViewCost && usage?.spendCap && (
              <div className="flex flex-col justify-between gap-3 border-t border-line-soft pt-4 lg:col-span-5 lg:border-l lg:border-t-0 lg:pl-6 lg:pt-0">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-fg">
                      <Info size={14} weight="fill" className="text-fg-faint" />
                      Proteksi Sistem · Tidak Ditagih
                    </span>
                    <span className="bk-tabular rounded-full bg-surface-2 px-2 py-0.5 font-mono text-[11px] font-semibold text-fg-muted">
                      {usage.spendCap.percentUsed}%
                    </span>
                  </div>
                  <p className="bk-tabular mt-1.5 text-xs text-fg-muted">
                    {usage.spendCap.capIdr != null ? (
                      <>
                        Simulasi{" "}
                        <strong className="font-semibold text-fg">
                          {formatRupiah(usage.spendCap.spentIdr ?? 0)}
                        </strong>{" "}
                        dari batas proteksi {formatRupiah(usage.spendCap.capIdr)} bulan{" "}
                        {usage.spendCap.month}.
                      </>
                    ) : (
                      <>
                        Simulasi{" "}
                        <strong className="font-semibold text-fg">
                          {formatRupiah(usage.spendCap.spentIdr ?? 0)}
                        </strong>{" "}
                        pada bulan {usage.spendCap.month}.
                      </>
                    )}
                  </p>
                  {usage.spendCap.capIdr != null && (
                    <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-surface-2">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${
                          usage.spendCap.exceeded
                            ? "bg-rose-500"
                            : usage.spendCap.percentUsed >= 80
                              ? "bg-amber-500"
                              : "bg-slate-400"
                        }`}
                        style={{ width: `${Math.min(100, usage.spendCap.percentUsed)}%` }}
                      />
                    </div>
                  )}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-fg-faint">
                  <span>
                    {trialEndsLabel
                      ? usage.accountContext?.trialExpired
                        ? `Demo berakhir ${trialEndsLabel}`
                        : `Gratis s/d ${trialEndsLabel}`
                      : "Biaya API ditanggung platform"}
                  </span>
                  <span className="font-mono">
                    {usage.spendCap.updatedAt
                      ? `Sync ${formatTimeWib(usage.spendCap.updatedAt)} WIB`
                      : "Menunggu sync"}
                  </span>
                </div>
              </div>
            )}
          </div>
        </section>
      )}

      {/* Spend Cap Card — khusus tenant berbayar */}
      {!isDemo && usage?.spendCap && (usage.spendCap.exceeded || effectiveCanViewCost) && (
        <div
          className={`rounded-2xl border p-5 ${
            usage.spendCap.exceeded
              ? "border-rose-200 bg-rose-50"
              : usage.spendCap.percentUsed >= 80
                ? "border-amber-200 bg-amber-50"
                : "border-line bg-surface"
          }`}
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="font-display text-sm font-semibold text-fg">
                {usage.spendCap.exceeded
                  ? "Batas Pemakaian AI Bulanan (Spend Cap) Tercapai"
                  : `Spend Cap AI Bulan ${usage.spendCap.month}`}
              </p>
              <p className="mt-1 text-xs text-fg-muted">
                {usage.spendCap.exceeded
                  ? "Pemanggilan AI baru dijeda sementara hingga bulan berikutnya atau hingga batas dinaikkan."
                  : effectiveCanViewCost && usage.spendCap.capIdr != null
                    ? `Terpakai ${formatRupiah(usage.spendCap.spentIdr ?? 0)} dari batas ${formatRupiah(usage.spendCap.capIdr)} (${usage.spendCap.percentUsed}%). Sisa: ${formatRupiah(usage.spendCap.remainingIdr ?? 0)}.`
                    : effectiveCanViewCost
                      ? `Terpakai ${formatRupiah(usage.spendCap.spentIdr ?? 0)} (tanpa batas platform; Anda dapat menetapkan batas mandiri).`
                      : `Penggunaan bulan ini mencapai ${usage.spendCap.percentUsed}% dari batas bulanan.`}
              </p>
              <p className="mt-1.5 font-mono text-[11px] text-fg-faint">
                {usage.spendCap.updatedAt
                  ? `Terakhir diperbarui: ${formatDateTime(usage.spendCap.updatedAt)}`
                  : "Menunggu sinkronisasi cron"}
              </p>
            </div>
            <div className="flex items-center gap-2.5">
              {usage.spendCap.capIdr != null && (
                <span className="bk-tabular font-mono text-sm font-semibold text-fg">
                  {usage.spendCap.percentUsed}%
                </span>
              )}
              {effectiveCanViewCost && (
                <Button variant="outline" size="sm" onClick={openSpendCapDialog}>
                  Atur Spend Cap
                </Button>
              )}
            </div>
          </div>
          {usage.spendCap.capIdr != null && (
            <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-surface-2">
              <div
                className={`h-full rounded-full transition-all duration-300 ${
                  usage.spendCap.exceeded
                    ? "bg-rose-600"
                    : usage.spendCap.percentUsed >= 80
                      ? "bg-amber-500"
                      : "bg-emerald-600"
                }`}
                style={{ width: `${Math.min(100, usage.spendCap.percentUsed)}%` }}
              />
            </div>
          )}
        </div>
      )}

      {/* Ringkasan KPI */}
      <div
        className={`grid gap-4 ${
          effectiveCanViewCost ? "sm:grid-cols-2 xl:grid-cols-4" : "sm:grid-cols-3"
        }`}
      >
        <div className="rounded-2xl border border-line bg-surface p-4 transition-all duration-200 hover:border-accent/30 hover:shadow-sm">
          <p className="text-xs font-medium text-fg-muted">Total Panggilan AI</p>
          <p className="bk-tabular mt-1.5 font-display text-2xl font-bold tracking-tight text-fg">
            <AnimatedCounter value={usage?.totalCalls ?? 0} format={formatNumber} />
          </p>
          {usage?.dailyBreakdown && usage.dailyBreakdown.length > 0 && (
            <div className="mt-2">
              <InteractiveSparkline
                data={usage.dailyBreakdown.map((d) => ({
                  label: formatDailyBreakdownDate(d.date),
                  value: d.calls,
                }))}
                height={30}
                valueLabel="Panggilan"
                valueFormat={formatNumber}
                ariaLabel="Tren panggilan AI"
              />
            </div>
          )}
        </div>
        <div className="rounded-2xl border border-line bg-surface p-4 transition-all duration-200 hover:border-accent/30 hover:shadow-sm">
          <p className="text-xs font-medium text-fg-muted">Total Token</p>
          <p className="bk-tabular mt-1.5 font-display text-2xl font-bold tracking-tight text-fg">
            <AnimatedCounter value={usage?.totalTokens ?? 0} format={formatNumber} />
          </p>
          {usage?.dailyBreakdown && usage.dailyBreakdown.length > 0 && (
            <div className="mt-2">
              <InteractiveSparkline
                data={usage.dailyBreakdown.map((d) => ({
                  label: formatDailyBreakdownDate(d.date),
                  value: d.totalTokens,
                }))}
                height={30}
                strokeColor="#0284c7"
                fillColor="#38bdf8"
                valueLabel="Token"
                valueFormat={formatNumber}
                ariaLabel="Tren token AI"
              />
            </div>
          )}
        </div>
        <div className="rounded-2xl border border-line bg-surface p-4 transition-all duration-200 hover:border-accent/30 hover:shadow-sm">
          <p className="text-xs font-medium text-fg-muted">Token In / Out</p>
          <p className="bk-tabular mt-2 font-display text-lg font-bold tracking-tight text-fg">
            <AnimatedCounter value={usage?.totalPromptTokens ?? 0} format={formatNumber} />
            <span className="mx-1.5 font-normal text-fg-faint">/</span>
            <AnimatedCounter value={usage?.totalCandidatesTokens ?? 0} format={formatNumber} />
          </p>
        </div>
        {effectiveCanViewCost && (
          <div
            className={`rounded-2xl border p-4 transition-all duration-200 hover:shadow-sm ${
              isDemo
                ? "border-line bg-ink-2"
                : "border-emerald-200 bg-emerald-50/60 hover:border-emerald-300"
            }`}
          >
            <p className="text-xs font-medium text-fg-muted">
              {isDemo ? "Biaya Referensi (Simulasi)" : "Est. Biaya Periode Ini"}
            </p>
            <p className="bk-tabular mt-1.5 font-display text-2xl font-bold tracking-tight text-fg">
              <AnimatedCounter value={usage?.estimatedCostIdr ?? 0} format={formatRupiah} />
            </p>
            <p className="bk-tabular mt-0.5 font-mono text-[11px] text-fg-faint">
              {formatUsd(usage?.estimatedCostUsd ?? 0, 4)}
              {isDemo ? " · Gratis selama demo" : ""}
            </p>
          </div>
        )}
      </div>

      {(usage?.faqInstantCalls ?? 0) > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-emerald-200 bg-emerald-50/70 px-4 py-3 text-xs text-emerald-900">
          <span>
            <strong className="font-semibold">FAQ Instan (0 Kredit)</strong> menghemat{" "}
            <strong className="bk-tabular font-semibold">
              {formatNumber(usage?.faqInstantCalls ?? 0)} balasan
            </strong>{" "}
            ({(usage?.faqInstantPercent ?? 0).toFixed(1)}% dari total balasan otomatis) tanpa memotong kuota AI.
          </span>
        </div>
      )}

      {/* Filter Bar */}
      <div className="rounded-2xl border border-line bg-surface p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <FilterChips
            options={[
              { value: "daily" as const, label: "Harian" },
              { value: "monthly" as const, label: "Bulanan" },
              { value: "custom" as const, label: "Rentang Tanggal" },
              { value: "all" as const, label: "Semua Waktu" },
            ]}
            value={usagePeriod}
            onChange={(next) => {
              setUsageLoading(true);
              setUsagePeriod(next);
              setUsagePage(1);
            }}
            ariaLabel="Filter periode pemakaian AI"
            size="sm"
          />

          <div className="flex flex-wrap items-center gap-2">
            {usagePeriod === "daily" && (
              <input
                type="date"
                aria-label="Pilih tanggal"
                value={usageDate}
                onChange={(e) => {
                  setUsageLoading(true);
                  setUsageDate(e.target.value);
                  setUsagePage(1);
                }}
                className="h-9 rounded-xl border border-line bg-ink-2 px-3 text-xs text-fg transition focus:border-accent-bright focus:outline-none focus:ring-2 focus:ring-accent/25"
              />
            )}
            {usagePeriod === "monthly" && (
              <input
                type="month"
                aria-label="Pilih bulan"
                value={usageMonth}
                onChange={(e) => {
                  setUsageLoading(true);
                  setUsageMonth(e.target.value);
                  setUsagePage(1);
                }}
                className="h-9 rounded-xl border border-line bg-ink-2 px-3 text-xs text-fg transition focus:border-accent-bright focus:outline-none focus:ring-2 focus:ring-accent/25"
              />
            )}
            {usagePeriod === "custom" && (
              <div className="flex items-center gap-1.5">
                <input
                  type="date"
                  aria-label="Tanggal mulai"
                  value={usageStartDate}
                  onChange={(e) => {
                    setUsageLoading(true);
                    setUsageStartDate(e.target.value);
                    setUsagePage(1);
                  }}
                  className="h-9 rounded-xl border border-line bg-ink-2 px-3 text-xs text-fg transition focus:border-accent-bright focus:outline-none focus:ring-2 focus:ring-accent/25"
                />
                <span className="text-xs text-fg-faint">s/d</span>
                <input
                  type="date"
                  aria-label="Tanggal akhir"
                  value={usageEndDate}
                  onChange={(e) => {
                    setUsageLoading(true);
                    setUsageEndDate(e.target.value);
                    setUsagePage(1);
                  }}
                  className="h-9 rounded-xl border border-line bg-ink-2 px-3 text-xs text-fg transition focus:border-accent-bright focus:outline-none focus:ring-2 focus:ring-accent/25"
                />
              </div>
            )}

            <select
              aria-label="Filter fitur AI"
              value={usageFeature}
              onChange={(e) => {
                setUsageLoading(true);
                setUsageFeature(e.target.value);
                setUsagePage(1);
              }}
              className="h-9 rounded-xl border border-line bg-ink-2 px-3 text-xs text-fg transition focus:border-accent-bright focus:outline-none focus:ring-2 focus:ring-accent/25"
            >
              <option value="all">Semua Fitur</option>
              {FEATURE_FILTER_KEYS.map((key) => (
                <option key={key} value={key}>
                  {formatFeatureLabel(key)}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter status pemanggilan"
              value={usageStatus}
              onChange={(e) => {
                setUsageLoading(true);
                setUsageStatus(e.target.value as "all" | "success" | "error");
                setUsagePage(1);
              }}
              className="h-9 rounded-xl border border-line bg-ink-2 px-3 text-xs text-fg transition focus:border-accent-bright focus:outline-none focus:ring-2 focus:ring-accent/25"
            >
              <option value="all">Semua Status</option>
              <option value="success">Berhasil</option>
              <option value="error">Error</option>
            </select>

            {hasActiveFilter && (
              <Button variant="outline" size="sm" onClick={resetFilters}>
                Reset
              </Button>
            )}

            <RefreshButton size="sm" loading={usageLoading} onRefresh={handleRefresh} />
          </div>
        </div>
      </div>

      {/* Ringkasan per Fitur */}
      <div className="rounded-2xl border border-line bg-surface p-5 sm:p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-base font-semibold text-fg">
              {effectiveCanViewCost
                ? isDemo
                  ? "Ringkasan Token & Simulasi Biaya"
                  : "Ringkasan Token & Estimasi Biaya AI"
                : "Ringkasan Pemakaian Token AI"}
            </h2>
            <p className="mt-0.5 text-xs text-fg-muted">
              Akumulasi pemakaian token per fitur dan model sesuai filter aktif.
            </p>
          </div>
          {effectiveCanViewCost && (
            <span
              className={`bk-tabular rounded-full px-3 py-1 font-mono text-xs font-semibold ${
                isDemo
                  ? "bg-surface-2 text-fg-muted"
                  : "border border-emerald-200 bg-emerald-50 text-emerald-800"
              }`}
            >
              {isDemo ? "Ref. " : "Total Est. "}
              {formatRupiah(usage?.estimatedCostIdr ?? 0)} (
              {formatUsd(usage?.estimatedCostUsd ?? 0, 4)})
            </span>
          )}
        </div>

        <DataTable<AiFeatureBreakdownRow>
          tableId="ai-usage-summary"
          mode="client"
          data={usage?.byFeature ?? []}
          columns={featureColumns}
          getRowId={(row) => `${row.feature}-${row.model}`}
          exportFilename="ringkasan-pemakaian-ai"
          exportSheetName="Ringkasan Fitur"
          searchPlaceholder="Cari fitur atau model..."
          loading={usageLoading && !usage}
          onRefresh={handleRefresh}
          pageSizeOptions={[10, 20, 50]}
          emptyTitle="Belum ada pemakaian AI"
          emptyDescription="Belum ada pemakaian AI pada periode ini."
        />
      </div>

      {/* Rekap Harian */}
      {usage?.dailyBreakdown && usage.dailyBreakdown.length > 0 && (
        <div className="rounded-2xl border border-line bg-surface p-5 sm:p-6">
          <div className="mb-4">
            <h2 className="font-display text-base font-semibold text-fg">
              Rekap Pemakaian Harian
            </h2>
            <p className="mt-0.5 text-xs text-fg-muted">
              Rincian pemakaian AI per hari pada periode terpilih.
            </p>
          </div>

          <DataTable<AiDailyBreakdownRow>
            tableId="ai-usage-daily"
            mode="client"
            data={usage.dailyBreakdown}
            columns={dailyColumns}
            getRowId={(row) => row.date}
            exportFilename="rekap-harian-ai"
            exportSheetName="Rekap Harian"
            searchPlaceholder="Cari tanggal..."
            onRefresh={handleRefresh}
            pageSizeOptions={[10, 20, 50]}
            emptyTitle="Belum ada rekap harian"
            emptyDescription="Rincian harian akan muncul ketika ada pemakaian AI."
          />
        </div>
      )}

      {/* Log Pemanggilan AI Terbaru */}
      <div className="rounded-2xl border border-line bg-surface p-5 sm:p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-base font-semibold text-fg">
              Log Pemanggilan AI Terbaru
            </h2>
            <p className="mt-0.5 text-xs text-fg-muted">
              Cuplikan pesan masuk, balasan AI, dan rincian token in/out. Klik baris atau tombol Detail untuk melihat isi lengkap.
            </p>
          </div>
          {usageLoading && (
            <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-fg-faint">
              <ArrowsClockwise size={12} className="animate-spin" aria-hidden="true" />
              Memuat...
            </span>
          )}
        </div>

        <DataTable<AiUsageLogItem>
          tableId="ai-usage-logs"
          mode="server"
          data={usage?.recentLogs ?? []}
          columns={logColumns}
          getRowId={(row) => row.id}
          exportFilename="log-pemanggilan-ai"
          exportSheetName="Log AI"
          loading={usageLoading}
          onRefresh={handleRefresh}
          searchValue={usageSearch}
          onSearchChange={handleSearchChange}
          searchPlaceholder="Cari pesan / kontak..."
          hasActiveFilters={hasActiveFilter}
          onResetFilters={resetFilters}
          page={usage?.pagination?.page ?? usagePage}
          pageSize={usage?.pagination?.pageSize ?? usagePageSize}
          totalCount={usage?.pagination?.total ?? usage?.recentLogs?.length ?? 0}
          onPageChange={(nextPage) => {
            setUsageLoading(true);
            setUsagePage(nextPage);
          }}
          onPageSizeChange={(nextSize) => {
            setUsageLoading(true);
            setUsagePageSize(nextSize);
            setUsagePage(1);
          }}
          pageSizeOptions={[10, 20, 50, 100]}
          emptyTitle="Belum ada log pemanggilan AI"
          emptyDescription="Belum ada histori pesan AI yang cocok dengan filter saat ini."
          renderMobileCard={(log) => (
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <StatusBadge
                    domain="aiFeature"
                    value={log.feature}
                    label={formatFeatureLabel(log.feature)}
                  />
                  <StatusBadge domain="aiStatus" value={log.status} />
                </div>
                <span className="font-mono text-[11px] text-fg-faint">
                  {formatNumber(log.latencyMs)} ms
                </span>
              </div>
              <div className="text-[11px] text-fg-muted">
                <span className="font-mono">{formatDateTime(log.createdAt)}</span>
                {" · "}
                <span>{log.contactName || log.userName || "—"}</span>
              </div>
              {formatPreviewInput(log) ? (
                <p className="line-clamp-2 text-xs leading-relaxed text-fg">
                  <span className="font-semibold text-fg-muted">
                    {log.feature === "chat_summary" ? "Percakapan:" : "In:"}
                  </span>{" "}
                  {formatPreviewInput(log)}
                </p>
              ) : null}
              {formatPreviewOutput(log) ? (
                <p className="line-clamp-2 text-xs leading-relaxed text-fg-muted">
                  <span className="font-semibold text-emerald-700">
                    {log.feature === "chat_summary" ? "Ringkasan:" : "Out:"}
                  </span>{" "}
                  {formatPreviewOutput(log)}
                </p>
              ) : null}
              {!log.inputPreview && !log.outputPreview && log.errorMessage ? (
                <p className="line-clamp-2 text-xs text-rose-700">{log.errorMessage}</p>
              ) : null}
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line-soft pt-2.5">
                <div className="bk-tabular font-mono text-[11px] text-fg-muted">
                  {formatNumber(log.promptTokens)} in / {formatNumber(log.candidatesTokens)} out
                  {effectiveCanViewCost ? (
                    <>
                      {" · "}
                      <span className="font-semibold text-fg">
                        {formatRupiah(log.estimatedCostIdr ?? 0)}
                      </span>
                    </>
                  ) : null}
                </div>
                <Button variant="outline" size="sm" onClick={() => setSelectedLog(log)}>
                  Detail
                </Button>
              </div>
            </div>
          )}
        />
      </div>

      {/* FormDialog Atur Spend Cap */}
      {effectiveCanViewCost && !isDemo && usage?.spendCap && (
        <FormDialog<SpendCapFormValues>
          open={spendCapDialogOpen}
          onOpenChange={(next) => {
            if (!next && spendCapResetting) return;
            setSpendCapDialogOpen(next);
          }}
          form={spendCapForm}
          title="Atur Spend Cap Bulanan"
          description={
            usage.spendCap.platformCapIdr != null
              ? `Bulan ${usage.spendCap.month}. Batas maksimal platform ${formatRupiah(usage.spendCap.platformCapIdr)}.`
              : `Bulan ${usage.spendCap.month}. Tetapkan batas mandiri untuk menjaga biaya pemakaian AI.`
          }
          onSubmit={handleSaveSpendCap}
          submitLabel="Simpan"
          cancelLabel="Batal"
        >
          <FormField
            name="monthlySpendCapIdr"
            label="Batas Spend Cap Bulanan (Rp)"
            htmlFor="spend-cap-input"
            hint={
              usage.spendCap.platformCapIdr != null
                ? `Minimal ${formatRupiah(MIN_TENANT_CAP_IDR)}, maksimal ${formatRupiah(usage.spendCap.platformCapIdr)}. Kosongkan untuk mengikuti default platform.`
                : `Minimal ${formatRupiah(MIN_TENANT_CAP_IDR)}. Kosongkan untuk tanpa batas mandiri.`
            }
          >
            <FormInput
              id="spend-cap-input"
              name="monthlySpendCapIdr"
              type="number"
              min={MIN_TENANT_CAP_IDR}
              max={usage.spendCap.platformCapIdr ?? undefined}
              step={10000}
              placeholder="Contoh: 250000"
              disabled={spendCapResetting}
              className="bk-tabular font-mono"
            />
          </FormField>

          {usage.spendCap.tenantCapIdr != null && (
            <div className="flex items-center justify-between gap-3 rounded-xl border border-line bg-ink-2 px-3.5 py-2.5 text-xs">
              <span className="text-fg-muted">
                Batas mandiri aktif: <strong className="font-mono text-fg">{formatRupiah(usage.spendCap.tenantCapIdr)}</strong>
              </span>
              <Button
                variant="outline"
                size="sm"
                loading={spendCapResetting}
                disabled={spendCapForm.formState.isSubmitting}
                onClick={() => void handleResetSpendCap()}
              >
                Reset ke Default
              </Button>
            </div>
          )}
        </FormDialog>
      )}

      {/* Detail Drawer Log Pemanggilan AI */}
      <Drawer
        open={Boolean(selectedLog) && lightboxIndex === null}
        onOpenChange={(open) => {
          if (!open && lightboxIndex === null) setSelectedLog(null);
        }}
        title={
          selectedLog?.feature === "chat_summary"
            ? "Detail Ringkasan Percakapan"
            : "Detail Pemanggilan AI"
        }
        description={
          selectedLog
            ? `${formatFeatureLabel(selectedLog.feature)} · ${formatDateTime(selectedLog.createdAt)}`
            : undefined
        }
        side="right"
        footer={
          <Button variant="outline" size="sm" onClick={() => setSelectedLog(null)}>
            Tutup
          </Button>
        }
      >
        {selectedLog ? (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge
                domain="aiFeature"
                value={selectedLog.feature}
                label={formatFeatureLabel(selectedLog.feature)}
              />
              <StatusBadge domain="aiStatus" value={selectedLog.status} />
            </div>

            {selectedLog.feature === "chat_summary" && selectedSummaryPreview ? (
              <>
                <section className="space-y-4 rounded-2xl border border-line bg-ink-2 p-4">
                  <div>
                    <p className="text-[11px] font-medium text-fg-faint">Kontak</p>
                    <p className="mt-0.5 text-sm font-semibold text-fg">
                      {selectedLog.contactName || selectedLog.userName || "—"}
                    </p>
                  </div>
                  {selectedSummaryPreview.intent ? (
                    <div>
                      <p className="text-[11px] font-medium text-fg-faint">Inti Permintaan</p>
                      <p className="mt-0.5 text-sm leading-relaxed text-fg">
                        {selectedSummaryPreview.intent}
                      </p>
                    </div>
                  ) : null}
                  {selectedSummaryPreview.summary ? (
                    <div>
                      <p className="text-[11px] font-medium text-fg-faint">Ringkasan</p>
                      <p className="mt-0.5 text-sm leading-relaxed text-fg">
                        {selectedSummaryPreview.summary}
                      </p>
                    </div>
                  ) : null}
                  {selectedSummaryPreview.keyPoints.length > 0 ? (
                    <div>
                      <p className="text-[11px] font-medium text-fg-faint">Poin Penting</p>
                      <ul className="mt-1 list-disc space-y-1 pl-4 text-sm leading-relaxed text-fg">
                        {selectedSummaryPreview.keyPoints.map((point, idx) => (
                          <li key={idx}>{point}</li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                  {selectedSummaryPreview.nextAction ? (
                    <div>
                      <p className="text-[11px] font-medium text-fg-faint">Saran Tindak Lanjut</p>
                      <p className="mt-0.5 text-sm leading-relaxed text-fg">
                        {selectedSummaryPreview.nextAction}
                      </p>
                    </div>
                  ) : null}
                </section>

                {selectedLog.errorMessage ? (
                  <div className="space-y-1.5">
                    <h3 className="text-xs font-semibold text-rose-800">Pesan Error</h3>
                    <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-xl border border-rose-200 bg-rose-50 p-3 font-mono text-xs leading-relaxed text-rose-900">
                      {selectedLog.errorMessage}
                    </pre>
                  </div>
                ) : null}

                <div className="space-y-1.5">
                  <h3 className="text-xs font-semibold text-fg-muted">Percakapan yang Dirangkum</h3>
                  {selectedLog.inputPreview ? (
                    <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-xl border border-line bg-ink-2 p-3 font-sans text-xs leading-relaxed text-fg">
                      {humanizeTranscriptLabels(selectedLog.inputPreview)}
                    </pre>
                  ) : (
                    <p className="rounded-xl border border-dashed border-line bg-ink-2 px-3 py-4 text-xs text-fg-faint">
                      Tidak ada percakapan tersimpan untuk log ini.
                    </p>
                  )}
                </div>

                <details className="rounded-xl border border-line bg-ink-2 p-3 text-xs text-fg-muted">
                  <summary className="cursor-pointer list-none rounded font-medium text-fg-muted outline-none transition hover:text-fg focus-visible:ring-2 focus-visible:ring-accent/30 [&::-webkit-details-marker]:hidden">
                    Detail teknis
                  </summary>
                  <dl className="mt-3 grid grid-cols-2 gap-3 border-t border-line-soft pt-3">
                    <div className="col-span-2">
                      <dt className="text-fg-faint">Model</dt>
                      <dd className="mt-0.5 break-all font-mono font-medium text-fg">
                        {selectedLog.model}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-fg-faint">Latensi</dt>
                      <dd className="bk-tabular mt-0.5 font-mono font-medium text-fg">
                        {formatNumber(selectedLog.latencyMs)} ms
                      </dd>
                    </div>
                    <div>
                      <dt className="text-fg-faint">Token In / Out</dt>
                      <dd className="bk-tabular mt-0.5 font-mono font-medium text-fg">
                        {formatNumber(selectedLog.promptTokens)} / {formatNumber(selectedLog.candidatesTokens)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-fg-faint">Total Token</dt>
                      <dd className="bk-tabular mt-0.5 font-mono font-semibold text-fg">
                        {formatNumber(selectedLog.totalTokens)}
                      </dd>
                    </div>
                    {effectiveCanViewCost ? (
                      <div className="col-span-2 border-t border-line-soft pt-3">
                        <dt className="text-fg-faint">
                          {isDemo ? "Ref. Biaya (Simulasi)" : "Estimasi Biaya"}
                        </dt>
                        <dd className="bk-tabular mt-0.5 font-mono text-sm font-semibold text-fg">
                          {formatRupiah(selectedLog.estimatedCostIdr ?? 0)}{" "}
                          <span className="text-xs font-normal text-fg-muted">
                            ({formatUsd(selectedLog.estimatedCostUsd ?? 0, 5)})
                          </span>
                        </dd>
                      </div>
                    ) : null}
                    {selectedLog.conversationId ? (
                      <div className="col-span-2">
                        <dt className="text-fg-faint">ID Percakapan</dt>
                        <dd className="mt-0.5 break-all font-mono text-[11px] text-fg-muted">
                          {selectedLog.conversationId}
                        </dd>
                      </div>
                    ) : null}
                  </dl>
                </details>
              </>
            ) : (
              <>
                <dl className="grid grid-cols-2 gap-3 rounded-2xl border border-line bg-ink-2 p-4 text-xs">
                  <div className="col-span-2">
                    <dt className="text-fg-faint">Model</dt>
                    <dd className="mt-0.5 break-all font-mono font-medium text-fg">
                      {selectedLog.model}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-fg-faint">Subjek / Kontak</dt>
                    <dd className="mt-0.5 font-medium text-fg">
                      {selectedLog.contactName || selectedLog.userName || "—"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-fg-faint">Latensi</dt>
                    <dd className="bk-tabular mt-0.5 font-mono font-medium text-fg">
                      {formatNumber(selectedLog.latencyMs)} ms
                    </dd>
                  </div>
                  <div>
                    <dt className="text-fg-faint">Token In / Out</dt>
                    <dd className="bk-tabular mt-0.5 font-mono font-medium text-fg">
                      {formatNumber(selectedLog.promptTokens)} / {formatNumber(selectedLog.candidatesTokens)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-fg-faint">Total Token</dt>
                    <dd className="bk-tabular mt-0.5 font-mono font-semibold text-fg">
                      {formatNumber(selectedLog.totalTokens)}
                    </dd>
                  </div>
                  {(selectedLog.mediaCount ?? 0) > 0 || (selectedLog.weight ?? 0) > 1 ? (
                    <>
                      <div>
                        <dt className="text-fg-faint">Gambar Terkirim</dt>
                        <dd className="bk-tabular mt-0.5 font-mono font-medium text-fg">
                          {selectedLog.mediaCount ?? 0} gambar
                        </dd>
                      </div>
                      <div>
                        <dt className="text-fg-faint">Kredit AI</dt>
                        <dd className="bk-tabular mt-0.5 font-mono font-medium text-fg">
                          {selectedLog.weight ?? 1} kredit
                          {(selectedLog.mediaCreditBonus ?? 0) > 0
                            ? ` (+${selectedLog.mediaCreditBonus} media)`
                            : ""}
                        </dd>
                      </div>
                    </>
                  ) : null}
                  {effectiveCanViewCost ? (
                    <div className="col-span-2 border-t border-line-soft pt-3">
                      <dt className="text-fg-faint">
                        {isDemo ? "Ref. Biaya (Simulasi)" : "Estimasi Biaya"}
                      </dt>
                      <dd className="bk-tabular mt-0.5 font-mono text-sm font-semibold text-fg">
                        {formatRupiah(selectedLog.estimatedCostIdr ?? 0)}{" "}
                        <span className="text-xs font-normal text-fg-muted">
                          ({formatUsd(selectedLog.estimatedCostUsd ?? 0, 5)})
                        </span>
                      </dd>
                      {(selectedLog.mediaCount ?? 0) > 0 ? (
                        <p className="mt-1 font-mono text-[11px] text-fg-muted">
                          Termasuk surcharge media:{" "}
                          {formatRupiah(selectedLog.mediaSurchargeIdr ?? 0)} ({selectedLog.mediaCount}{" "}
                          gambar) · Token:{" "}
                          {formatRupiah(
                            Math.max(
                              0,
                              (selectedLog.estimatedCostIdr ?? 0) -
                                (selectedLog.mediaSurchargeIdr ?? 0),
                            ),
                          )}
                        </p>
                      ) : null}
                    </div>
                  ) : null}
                  {selectedLog.conversationId ? (
                    <div className="col-span-2">
                      <dt className="text-fg-faint">ID Percakapan</dt>
                      <dd className="mt-0.5 break-all font-mono text-[11px] text-fg-muted">
                        {selectedLog.conversationId}
                      </dd>
                    </div>
                  ) : null}
                </dl>

                {selectedLog.mediaItems && selectedLog.mediaItems.length > 0 ? (
                  <div className="space-y-2">
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-fg-muted">
                      Preview Gambar Terkirim ({selectedLog.mediaItems.length})
                    </h3>
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      {selectedLog.mediaItems.map((img, idx) => (
                        <button
                          key={`${img.url}-${idx}`}
                          type="button"
                          onClick={() => setLightboxIndex(idx)}
                          className="group overflow-hidden rounded-xl border border-line bg-ink-2 text-left transition-colors hover:border-accent/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
                        >
                          <div className="aspect-video w-full overflow-hidden bg-surface">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={img.url}
                              alt={img.caption || `Gambar ${idx + 1}`}
                              loading="lazy"
                              className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.02]"
                            />
                          </div>
                          <div className="flex items-center justify-between gap-2 px-3 py-2 text-[11px]">
                            <span className="truncate text-fg-muted">
                              {img.caption || `Gambar ${idx + 1}`}
                            </span>
                            <span className="shrink-0 font-medium text-accent-bright group-hover:underline">
                              Preview
                            </span>
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                ) : null}

                {selectedLog.errorMessage ? (
                  <div className="space-y-1.5">
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-rose-800">
                      Pesan Error
                    </h3>
                    <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-xl border border-rose-200 bg-rose-50 p-3 font-mono text-xs leading-relaxed text-rose-900">
                      {selectedLog.errorMessage}
                    </pre>
                  </div>
                ) : null}

                <div className="space-y-1.5">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-fg-muted">
                    Prompt / Pesan Masuk
                  </h3>
                  {selectedLog.inputPreview ? (
                    <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-xl border border-line bg-ink-2 p-3 font-mono text-xs leading-relaxed text-fg">
                      {selectedLog.feature === "chat_summary"
                        ? humanizeTranscriptLabels(selectedLog.inputPreview)
                        : selectedLog.inputPreview}
                    </pre>
                  ) : (
                    <p className="rounded-xl border border-dashed border-line bg-ink-2 px-3 py-4 text-xs text-fg-faint">
                      Tidak ada preview pesan masuk.
                    </p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-fg-muted">
                    {selectedLog.feature === "chat_summary"
                      ? "Respons Ringkasan"
                      : "Respons / Balasan AI"}
                  </h3>
                  {selectedLog.feature === "chat_summary" ? (
                    <p className="rounded-xl border border-dashed border-line bg-ink-2 px-3 py-4 text-xs text-fg-faint">
                      Isi ringkasan tidak tersedia pada log ini.
                    </p>
                  ) : selectedLog.outputPreview ? (
                    <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-xl border border-line bg-ink-2 p-3 font-mono text-xs leading-relaxed text-fg">
                      {selectedLog.outputPreview}
                    </pre>
                  ) : (
                    <p className="rounded-xl border border-dashed border-line bg-ink-2 px-3 py-4 text-xs text-fg-faint">
                      Tidak ada preview balasan AI.
                    </p>
                  )}
                </div>
              </>
            )}
          </div>
        ) : null}
      </Drawer>

      <MediaLightbox
        items={selectedMediaLightboxItems}
        activeIndex={lightboxIndex}
        onChangeIndex={(next) => setLightboxIndex(next)}
        onClose={() => setLightboxIndex(null)}
        directoryHandle={mediaDirHandle}
        onDirectoryHandleChange={setMediaDirHandle}
      />
    </div>
  );
}
