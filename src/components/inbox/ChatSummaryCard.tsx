"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  ArrowClockwise,
  Sparkle,
  SpinnerGap,
  WarningCircle,
  X,
} from "@phosphor-icons/react";
import {
  readDismissedSummaryCount,
  shouldShowSummaryNudge,
  writeDismissedSummaryCount,
} from "./chatSummaryHelpers";
import { formatRelativeTime } from "./inboxHelpers";

interface ConversationSummaryData {
  conversationId: string;
  summaryText: string;
  intent: string;
  keyPoints: string[];
  nextAction: string;
  messageCount: number;
  lastMessageId: string | null;
  generatedBy: "handoff" | "manual";
  creditCost: number;
  model: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ChatSummaryCardProps {
  conversationId: string;
}

export function ChatSummaryCard({ conversationId }: ChatSummaryCardProps) {
  const [summary, setSummary] = useState<ConversationSummaryData | null>(null);
  const [creditCost, setCreditCost] = useState(0);
  const [hasNewMessages, setHasNewMessages] = useState(false);
  const [messageCount, setMessageCount] = useState(0);
  const [dismissedAtCount, setDismissedAtCount] = useState<number | null>(() =>
    readDismissedSummaryCount(conversationId),
  );
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [isDesktop, setIsDesktop] = useState(false);
  const [anchorRect, setAnchorRect] = useState<{
    top: number;
    left: number;
    height: number;
  } | null>(null);
  const cardRef = useRef<HTMLDivElement | null>(null);

  const loadSummary = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch(
        `/api/inbox/conversations/${encodeURIComponent(conversationId)}/summary`,
        { cache: "no-store" },
      );
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        data?: {
          summary?: ConversationSummaryData | null;
          creditCost?: number;
          hasNewMessages?: boolean;
          messageCount?: number;
        };
      };
      if (!res.ok || !json.ok || !json.data) {
        throw new Error(json.error ?? "Gagal memuat ringkasan percakapan.");
      }
      setSummary(json.data.summary ?? null);
      setCreditCost(Number.isFinite(json.data.creditCost) ? Number(json.data.creditCost) : 0);
      setHasNewMessages(Boolean(json.data.hasNewMessages));
      setMessageCount(
        Number.isFinite(json.data.messageCount) ? Number(json.data.messageCount) : 0,
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Gagal memuat ringkasan percakapan.",
      );
    } finally {
      setLoading(false);
    }
  }, [conversationId]);

  useEffect(() => {
    const t = setTimeout(() => {
      void loadSummary();
    }, 0);
    return () => clearTimeout(t);
  }, [loadSummary]);

  const handleDismissNudge = useCallback(() => {
    writeDismissedSummaryCount(conversationId, messageCount);
    setDismissedAtCount(messageCount);
  }, [conversationId, messageCount]);

  const handleGenerate = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch(
        `/api/inbox/conversations/${encodeURIComponent(conversationId)}/summary`,
        { method: "POST" },
      );
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        creditCost?: number;
        data?: {
          summary?: ConversationSummaryData;
          creditCost?: number;
        };
      };
      if (!res.ok || !json.ok || !json.data?.summary) {
        if (Number.isFinite(json.creditCost)) {
          setCreditCost(Number(json.creditCost));
        }
        throw new Error(json.error ?? "Gagal membuat ringkasan AI.");
      }
      setSummary(json.data.summary);
      if (Number.isFinite(json.data.creditCost)) {
        setCreditCost(Number(json.data.creditCost));
      }
      setMessageCount((prev) =>
        Math.max(prev, json.data?.summary?.messageCount ?? prev),
      );
      setHasNewMessages(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal membuat ringkasan AI.");
    } finally {
      setBusy(false);
    }
  }, [busy, conversationId]);

  const costLabel = creditCost === 0 ? "Gratis" : `${creditCost} kredit`;
  const showNudge =
    !loading &&
    !busy &&
    shouldShowSummaryNudge({
      messageCount,
      hasSummary: Boolean(summary),
      summaryMessageCount: summary?.messageCount ?? null,
      hasNewMessages,
      dismissedAtCount,
    });

  useEffect(() => {
    if (typeof window === "undefined") return;
    const mq = window.matchMedia("(min-width: 1024px)");
    const sync = () => setIsDesktop(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  useLayoutEffect(() => {
    if (!showNudge || !isDesktop || !cardRef.current) {
      return;
    }
    const updateRect = () => {
      const el = cardRef.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      // Pastikan hanya ditampilkan bila kartu terlihat di layar (bukan sidebar hidden).
      if (r.width === 0 || r.height === 0) {
        setAnchorRect(null);
        return;
      }
      setAnchorRect({ top: r.top, left: r.left, height: r.height });
    };
    updateRect();
    window.addEventListener("resize", updateRect);
    window.addEventListener("scroll", updateRect, true);
    return () => {
      window.removeEventListener("resize", updateRect);
      window.removeEventListener("scroll", updateRect, true);
    };
  }, [showNudge, isDesktop]);

  useEffect(() => {
    if (!showNudge) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") handleDismissNudge();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [showNudge, handleDismissNudge]);

  const nudgeHeadline = summary
    ? "Obrolan makin panjang — perbarui ringkasan!"
    : "Hemat waktu — jangan scroll dari awal!";
  const nudgeDesc = summary
    ? "Ada banyak pesan baru sejak ringkasan terakhir. Perbarui ringkasan agar isinya tetap sesuai."
    : "Percakapan ini sudah cukup panjang. Gunakan Ringkasan Percakapan untuk langsung tahu inti permintaan pelanggan.";
  const nudgeCtaLabel = summary
    ? `Perbarui Sekarang (${costLabel})`
    : `Ringkas Sekarang (${costLabel})`;

  const floatingTooltip =
    showNudge &&
    isDesktop &&
    anchorRect &&
    typeof document !== "undefined"
      ? createPortal(
          <div
            role="tooltip"
            aria-label="Saran gunakan Ringkasan Percakapan"
            style={{
              position: "fixed",
              top: Math.max(16, Math.min(anchorRect.top + 4, window.innerHeight - 230)),
              left: Math.max(16, anchorRect.left - 276),
              width: 264,
            }}
            className="z-50 rounded-2xl border border-accent/40 bg-surface p-3.5 shadow-xl shadow-ink/20 motion-safe:animate-[bkPop_0.22s_ease-out]"
          >
            {/* Arrow mengarah ke kanan menuju ChatSummaryCard */}
            <span
              aria-hidden="true"
              className="pointer-events-none absolute -right-[7px] top-6 h-3 w-3 rotate-45 border-r border-t border-accent/40 bg-surface"
            />
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <span className="inline-flex h-6 w-6 items-center justify-center rounded-lg bg-accent/15 text-accent-bright">
                  <Sparkle size={13} weight="fill" />
                </span>
                <span className="rounded-full bg-amber-500/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-amber-800">
                  {messageCount} pesan
                </span>
              </div>
              <button
                type="button"
                onClick={handleDismissNudge}
                aria-label="Tutup saran ringkasan"
                className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-fg-faint transition-colors hover:bg-surface-2 hover:text-fg"
              >
                <X size={13} />
              </button>
            </div>
            <p className="mt-2 text-xs font-semibold leading-snug text-fg">
              {nudgeHeadline}
            </p>
            <p className="mt-1 text-[11px] leading-relaxed text-fg-muted">
              {nudgeDesc}
            </p>
            <div className="mt-3 flex items-center gap-2">
              <button
                type="button"
                onClick={() => void handleGenerate()}
                disabled={busy}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-accent px-2.5 py-1.5 text-[11px] font-semibold text-accent-ink transition-opacity hover:opacity-90 disabled:opacity-50"
              >
                <Sparkle size={12} weight="fill" />
                <span className="truncate">{nudgeCtaLabel}</span>
              </button>
              <button
                type="button"
                onClick={handleDismissNudge}
                className="shrink-0 rounded-lg px-2 py-1.5 text-[11px] font-medium text-fg-muted transition-colors hover:bg-surface-2 hover:text-fg"
              >
                Nanti
              </button>
            </div>
          </div>,
          document.body,
        )
      : null;

  return (
    <div
      ref={cardRef}
      className={`space-y-2.5 rounded-xl border p-3 text-xs transition-shadow ${
        showNudge
          ? "border-accent/50 bg-ink-2 ring-2 ring-accent/20"
          : "border-line bg-ink-2"
      }`}
    >
      {floatingTooltip}

      {/* Inline callout fallback untuk mobile/tablet drawer */}
      {showNudge && !isDesktop && (
        <div
          role="note"
          className="space-y-2 rounded-xl border border-accent/35 bg-accent/10 p-2.5"
        >
          <div className="flex items-start justify-between gap-2">
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-amber-800">
              <Sparkle size={10} weight="fill" />
              {messageCount} pesan
            </span>
            <button
              type="button"
              onClick={handleDismissNudge}
              aria-label="Tutup saran ringkasan"
              className="inline-flex h-5 w-5 items-center justify-center rounded-md text-fg-faint hover:bg-surface-2 hover:text-fg"
            >
              <X size={12} />
            </button>
          </div>
          <p className="text-[11px] font-semibold leading-snug text-fg">
            {nudgeHeadline}
          </p>
          <p className="text-[10px] leading-relaxed text-fg-muted">{nudgeDesc}</p>
        </div>
      )}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-fg">
          <Sparkle size={13} weight="duotone" className="text-accent-bright" />
          <span>Ringkasan Percakapan</span>
        </div>
        <div className="flex items-center gap-1">
          <span
            className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold ${
              creditCost === 0
                ? "bg-emerald-500/15 text-emerald-700"
                : "bg-accent/10 text-accent-bright"
            }`}
          >
            {costLabel}
          </span>
          <button
            type="button"
            onClick={() => void loadSummary()}
            disabled={loading || busy}
            aria-label="Muat ulang ringkasan"
            title="Muat ulang ringkasan"
            className="inline-flex h-5 w-5 items-center justify-center rounded-md text-fg-faint transition-colors hover:bg-surface-2 hover:text-fg disabled:opacity-50"
          >
            <ArrowClockwise size={11} className={loading ? "animate-spin" : ""} />
          </button>
        </div>
      </div>

      {loading && !summary ? (
        <div className="flex items-center gap-2 py-2 text-[11px] text-fg-muted">
          <SpinnerGap size={13} className="animate-spin text-accent" />
          <span>Memuat ringkasan...</span>
        </div>
      ) : summary ? (
        <div className="space-y-2.5">
          {hasNewMessages && (
            <div className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
              Ada pesan baru sejak ringkasan terakhir
            </div>
          )}

          {summary.intent && (
            <div className="space-y-0.5">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-fg-faint">
                Inti Permintaan
              </p>
              <p className="font-medium text-fg">{summary.intent}</p>
            </div>
          )}

          <div className="space-y-0.5">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-fg-faint">
              Ringkasan
            </p>
            <p className="leading-relaxed text-fg-muted">{summary.summaryText}</p>
          </div>

          {summary.keyPoints.length > 0 && (
            <div className="space-y-1">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-fg-faint">
                Poin Penting
              </p>
              <ul className="list-disc space-y-0.5 pl-4 text-[11px] text-fg-muted">
                {summary.keyPoints.map((pt, idx) => (
                  <li key={`${idx}-${pt.slice(0, 12)}`}>{pt}</li>
                ))}
              </ul>
            </div>
          )}

          {summary.nextAction && (
            <div className="space-y-0.5 rounded-lg border border-accent/20 bg-accent/5 px-2.5 py-2">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-accent-bright">
                Saran Tindak Lanjut
              </p>
              <p className="text-[11px] text-fg">{summary.nextAction}</p>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 border-t border-line-soft pt-2 font-mono text-[10px] text-fg-faint">
            <span>
              {summary.generatedBy === "handoff"
                ? "Dibuat otomatis"
                : "Dibuat operator"}
            </span>
            <span>·</span>
            <span>{summary.messageCount} pesan</span>
            {summary.updatedAt && (
              <>
                <span>·</span>
                <span>{formatRelativeTime(summary.updatedAt)}</span>
              </>
            )}
          </div>

          {error && (
            <div className="flex items-start gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-2 text-[11px] text-rose-700">
              <WarningCircle size={13} className="mt-0.5 shrink-0" />
              <div className="min-w-0 flex-1 space-y-1">
                <p>{error}</p>
                <button
                  type="button"
                  onClick={() => void handleGenerate()}
                  disabled={busy}
                  className="font-semibold underline hover:no-underline"
                >
                  Coba Lagi
                </button>
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={() => void handleGenerate()}
            disabled={busy}
            className={`inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-1.5 text-[11px] font-semibold text-fg transition-colors hover:border-accent hover:text-accent-bright disabled:opacity-50 ${
              showNudge ? "border-accent/60 ring-2 ring-accent/25" : ""
            }`}
          >
            {busy ? (
              <SpinnerGap size={12} className="animate-spin" />
            ) : (
              <Sparkle size={12} weight="duotone" className="text-accent-bright" />
            )}
            {busy ? "Merangkum..." : `Perbarui Ringkasan (${costLabel})`}
          </button>
        </div>
      ) : (
        <div className="space-y-2.5">
          <p className="text-[11px] leading-relaxed text-fg-muted">
            Ringkas inti permintaan pelanggan &amp; hasil diskusi agar tidak perlu scroll dari awal.
          </p>

          {error && (
            <div className="flex items-start gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-2 text-[11px] text-rose-700">
              <WarningCircle size={13} className="mt-0.5 shrink-0" />
              <div className="min-w-0 flex-1 space-y-1">
                <p>{error}</p>
                <button
                  type="button"
                  onClick={() => void handleGenerate()}
                  disabled={busy}
                  className="font-semibold underline hover:no-underline"
                >
                  Coba Lagi
                </button>
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={() => void handleGenerate()}
            disabled={busy}
            className={`inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-[11px] font-semibold text-accent-ink transition-opacity hover:opacity-90 disabled:opacity-50 ${
              showNudge ? "ring-2 ring-accent/35 ring-offset-1 ring-offset-ink-2" : ""
            }`}
          >
            {busy ? (
              <SpinnerGap size={12} className="animate-spin" />
            ) : (
              <Sparkle size={12} weight="fill" />
            )}
            {busy ? "Merangkum..." : `Buat Ringkasan (${costLabel})`}
          </button>
        </div>
      )}
    </div>
  );
}
