"use client";

import { Fragment, useCallback, useEffect, useState } from "react";
import {
  ArrowsClockwise,
  CaretDown,
  CaretUp,
  Image as ImageIcon,
  SpinnerGap,
  WarningCircle,
  X,
} from "@phosphor-icons/react";
import { Badge } from "@/components/ui/Badge";
import type { BadgeTone } from "@/lib/statusMeta";
import type { OcrFingerprintRecord, OcrFingerprintStatus } from "@/lib/ocr/fingerprint";

const STATUS_OPTIONS: Array<{ value: "all" | OcrFingerprintStatus; label: string }> = [
  { value: "all", label: "Semua Status" },
  { value: "valid", label: "Valid" },
  { value: "needs_review", label: "Perlu Ditinjau" },
  { value: "duplicate", label: "Duplikat" },
  { value: "non_document", label: "Bukan Dokumen" },
];

function statusMeta(status: OcrFingerprintStatus): { label: string; tone: BadgeTone } {
  switch (status) {
    case "valid":
      return { label: "Valid", tone: "success" };
    case "needs_review":
      return { label: "Perlu Ditinjau", tone: "warning" };
    case "duplicate":
      return { label: "Duplikat", tone: "info" };
    case "non_document":
      return { label: "Bukan Dokumen", tone: "neutral" };
  }
}

function formatDateTimeId(iso: string): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function parseSummaryJson(raw: string | null): Record<string, unknown> | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    return null;
  } catch {
    return null;
  }
}

function formatTier(tier: string): string {
  if (tier === "smart") return "Smart";
  if (tier === "standard") return "Standard";
  if (tier === "basic") return "Basic";
  return tier;
}

export function OcrRecordsTable() {
  const [statusFilter, setStatusFilter] = useState<"all" | OcrFingerprintStatus>("all");
  const [rows, setRows] = useState<OcrFingerprintRecord[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [previewRecord, setPreviewRecord] = useState<OcrFingerprintRecord | null>(null);
  const [imageError, setImageError] = useState(false);

  const loadRecords = useCallback(async (filter: "all" | OcrFingerprintStatus) => {
    setLoading(true);
    setErr("");
    try {
      const params = new URLSearchParams({ limit: "50" });
      if (filter !== "all") params.set("status", filter);
      const res = await fetch(`/api/ocr/records?${params.toString()}`, {
        cache: "no-store",
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.ok) {
        throw new Error(json.error ?? "Gagal memuat riwayat OCR.");
      }
      setRows(Array.isArray(json.rows) ? (json.rows as OcrFingerprintRecord[]) : []);
      setTotal(typeof json.total === "number" ? json.total : 0);
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : "Gagal memuat riwayat OCR.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const params = new URLSearchParams({ limit: "50" });
        if (statusFilter !== "all") params.set("status", statusFilter);
        const res = await fetch(`/api/ocr/records?${params.toString()}`, {
          cache: "no-store",
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok || !json.ok) {
          throw new Error(json.error ?? "Gagal memuat riwayat OCR.");
        }
        if (!active) return;
        setErr("");
        setRows(Array.isArray(json.rows) ? (json.rows as OcrFingerprintRecord[]) : []);
        setTotal(typeof json.total === "number" ? json.total : 0);
      } catch (e: unknown) {
        if (!active) return;
        setErr(e instanceof Error ? e.message : "Gagal memuat riwayat OCR.");
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [statusFilter]);

  useEffect(() => {
    if (!previewRecord) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setPreviewRecord(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [previewRecord]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {STATUS_OPTIONS.map((opt) => {
            const active = statusFilter === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => {
                  if (opt.value !== statusFilter) {
                    setLoading(true);
                    setStatusFilter(opt.value);
                  }
                }}
                className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                  active
                    ? "border-accent bg-accent/10 text-fg"
                    : "border-line bg-surface text-fg-muted hover:text-fg"
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          <span className="text-xs text-fg-faint">{total} rekaman (90 hari)</span>
          <button
            type="button"
            onClick={() => void loadRecords(statusFilter)}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-1.5 text-xs font-medium text-fg-muted hover:text-fg disabled:opacity-50"
          >
            <ArrowsClockwise size={14} className={loading ? "animate-spin" : undefined} />
            Muat Ulang
          </button>
        </div>
      </div>

      {err && (
        <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          <WarningCircle size={18} className="mt-0.5 shrink-0" />
          <span>{err}</span>
        </div>
      )}

      <div className="overflow-x-auto rounded-2xl border border-line bg-surface">
        {loading && rows.length === 0 ? (
          <div className="flex items-center justify-center gap-2 py-14 text-sm text-fg-muted">
            <SpinnerGap size={18} className="animate-spin" />
            Memuat riwayat OCR...
          </div>
        ) : rows.length === 0 ? (
          <div className="py-14 text-center text-sm text-fg-muted">
            Belum ada riwayat analisa gambar untuk filter ini.
          </div>
        ) : (
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead>
              <tr className="border-b border-line text-xs uppercase tracking-wider text-fg-faint">
                <th className="px-4 py-3 font-medium">Waktu</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium">Tier / Model</th>
                <th className="px-4 py-3 font-medium">Confidence</th>
                <th className="px-4 py-3 font-medium">Referensi</th>
                <th className="px-4 py-3 text-right font-medium">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rows.map((row) => {
                const meta = statusMeta(row.status);
                const expanded = expandedId === row.id;
                const summary = parseSummaryJson(row.summaryJson);
                return (
                  <Fragment key={row.id}>
                    <tr className="hover:bg-surface-2/40">
                      <td className="whitespace-nowrap px-4 py-3 text-xs text-fg-muted">
                        {formatDateTimeId(row.createdAt)}
                      </td>
                      <td className="px-4 py-3">
                        <Badge tone={meta.tone}>{meta.label}</Badge>
                      </td>
                      <td className="px-4 py-3 text-xs">
                        <span className="font-medium text-fg">{formatTier(row.tier)}</span>
                        <span className="block font-mono text-[11px] text-fg-faint">
                          {row.modelUsed}
                        </span>
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-fg-muted">
                        {row.confidence !== null ? `${Math.round(row.confidence * 100)}%` : "—"}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-fg">
                        {row.referenceKey || "—"}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          {row.r2Key && (
                            <button
                              type="button"
                              onClick={() => {
                                setImageError(false);
                                setPreviewRecord(row);
                              }}
                              className="inline-flex items-center gap-1 rounded-lg border border-line bg-ink-2 px-2.5 py-1 text-xs font-medium text-fg-muted hover:text-fg"
                            >
                              <ImageIcon size={13} /> Gambar
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setExpandedId(expanded ? null : row.id)}
                            className="inline-flex items-center gap-1 rounded-lg border border-line bg-ink-2 px-2.5 py-1 text-xs font-medium text-fg-muted hover:text-fg"
                          >
                            Detail
                            {expanded ? <CaretUp size={13} /> : <CaretDown size={13} />}
                          </button>
                        </div>
                      </td>
                    </tr>
                    {expanded && (
                      <tr className="bg-ink-2/60">
                        <td colSpan={6} className="px-4 py-4">
                          <div className="space-y-3 text-xs">
                            {row.reason && (
                              <p className="text-fg-muted">
                                <span className="font-medium text-fg">Alasan / Catatan:</span>{" "}
                                {row.reason}
                              </p>
                            )}
                            <div className="flex flex-wrap gap-x-6 gap-y-1 font-mono text-[11px] text-fg-faint">
                              <span>SHA-256: {row.sha256.slice(0, 16)}...</span>
                              {row.conversationId && <span>Conv: {row.conversationId}</span>}
                            </div>
                            {summary && Object.keys(summary).length > 0 ? (
                              <dl className="grid gap-2 rounded-xl border border-line bg-surface p-3 sm:grid-cols-2 lg:grid-cols-3">
                                {Object.entries(summary).map(([key, value]) => (
                                  <div key={key}>
                                    <dt className="font-mono text-[10px] uppercase tracking-wider text-fg-faint">
                                      {key}
                                    </dt>
                                    <dd className="mt-0.5 break-words text-xs text-fg">
                                      {value === null || value === undefined
                                        ? "—"
                                        : typeof value === "object"
                                          ? JSON.stringify(value)
                                          : String(value)}
                                    </dd>
                                  </div>
                                ))}
                              </dl>
                            ) : (
                              <p className="text-fg-faint">
                                Tidak ada field ekstraksi yang tersimpan untuk rekaman ini.
                              </p>
                            )}
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {/* Authenticated Image Preview Modal */}
      {previewRecord && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Preview Gambar OCR"
          onClick={() => setPreviewRecord(null)}
        >
          <div
            className="w-full max-w-2xl overflow-hidden rounded-2xl border border-line bg-surface shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-line px-4 py-3">
              <div>
                <p className="text-sm font-semibold text-fg">Preview Gambar OCR</p>
                <p className="font-mono text-[11px] text-fg-faint">
                  {previewRecord.referenceKey || previewRecord.id} ·{" "}
                  {formatDateTimeId(previewRecord.createdAt)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewRecord(null)}
                aria-label="Tutup preview"
                className="rounded-lg p-1.5 text-fg-muted hover:bg-surface-2 hover:text-fg"
              >
                <X size={18} />
              </button>
            </div>
            <div className="flex max-h-[70vh] items-center justify-center overflow-auto bg-ink-2 p-4">
              {imageError ? (
                <div className="py-10 text-center text-sm text-fg-muted">
                  Gambar tidak tersedia atau sudah terhapus dari penyimpanan.
                </div>
              ) : (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={`/api/ocr/records/${encodeURIComponent(previewRecord.id)}/media`}
                  alt={`Preview OCR ${previewRecord.referenceKey || previewRecord.id}`}
                  onError={() => setImageError(true)}
                  className="max-h-[62vh] w-auto rounded-lg object-contain"
                />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
