"use client";

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type MouseEvent,
} from "react";
import Link from "next/link";
import {
  ArrowLeft,
  CheckCircle,
  DownloadSimple,
  FileCsv,
  FileXls,
  Info,
  SpinnerGap,
  UploadSimple,
  Warning,
  WarningCircle,
  X,
} from "@phosphor-icons/react";
import {
  classifyImportRows,
  MAX_IMPORT_FILE_BYTES,
  MAX_KB_IMPORT_ROWS,
  parseKnowledgeFile,
  type ClassifiedKnowledgeRow,
  type KnowledgeImportSummary,
  type ParsedKnowledgeRow,
} from "@/lib/ai/knowledgeImport";
import {
  buildKnowledgeCsvTemplate,
  buildKnowledgeXlsxTemplate,
  KB_TEMPLATE_CSV_FILENAME,
  KB_TEMPLATE_XLSX_FILENAME,
} from "@/lib/ai/knowledgeTemplate";

export interface KnowledgeImportQuota {
  used: number;
  max: number | null;
}

export interface ImportedKnowledgeEntry {
  id: string;
  tenantId: string;
  title: string;
  category: string;
  content: string;
  keywords: string;
  isActive: boolean;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface KnowledgeImportModalProps {
  open: boolean;
  onClose: () => void;
  existingTitles: string[];
  quota: KnowledgeImportQuota | null;
  onImported: (inserted: ImportedKnowledgeEntry[], quota: KnowledgeImportQuota | null) => void;
}

type ModalStage = "upload" | "preview" | "result";
type PreviewFilter = "all" | "ready" | "skipped";

interface ImportResultWarning {
  rowNumber: number;
  title: string;
  status: string;
  reason: string;
}

interface ImportResultState {
  summary: {
    total: number;
    imported: number;
    skippedDuplicate: number;
    skippedQuota: number;
    skippedInvalid: number;
  };
  warnings: ImportResultWarning[];
  quota: KnowledgeImportQuota | null;
}

function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

function formatQuotaLabel(quota: KnowledgeImportQuota | null): string {
  if (!quota) return "Memuat kuota...";
  if (quota.max === null) return `Tanpa batas (${quota.used} terpakai)`;
  return `${quota.used} / ${quota.max}`;
}

function statusBadge(row: ClassifiedKnowledgeRow): {
  label: string;
  className: string;
} {
  switch (row.status) {
    case "ready":
      return {
        label: "Siap",
        className: "border-emerald-200 bg-emerald-50 text-emerald-700",
      };
    case "duplicate_db":
    case "duplicate_file":
      return {
        label: "Duplikat",
        className: "border-amber-200 bg-amber-50 text-amber-800",
      };
    case "over_quota":
      return {
        label: "Kuota",
        className: "border-amber-200 bg-amber-50 text-amber-800",
      };
    case "invalid":
      return {
        label: "Error",
        className: "border-rose-200 bg-rose-50 text-rose-700",
      };
  }
}

export function KnowledgeImportModal(props: KnowledgeImportModalProps) {
  if (!props.open) return null;
  return <KnowledgeImportModalBody {...props} />;
}

function KnowledgeImportModalBody({
  onClose,
  existingTitles,
  quota,
  onImported,
}: KnowledgeImportModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [stage, setStage] = useState<ModalStage>("upload");
  const [fetchedQuota, setFetchedQuota] = useState<KnowledgeImportQuota | null>(null);
  const [fetchedTitles, setFetchedTitles] = useState<string[]>([]);
  const [loadingQuota, setLoadingQuota] = useState<boolean>(() => quota === null);
  const [quotaLoadError, setQuotaLoadError] = useState<string>("");

  const [dragging, setDragging] = useState(false);
  const [parsing, setParsing] = useState(false);
  const [parseError, setParseError] = useState<string>("");

  const [fileMeta, setFileMeta] = useState<{
    name: string;
    format: "csv" | "xlsx";
    sheetName?: string;
  } | null>(null);
  const [parsedRows, setParsedRows] = useState<ParsedKnowledgeRow[] | null>(null);
  const [filterTab, setFilterTab] = useState<PreviewFilter>("all");

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string>("");
  const [importResult, setImportResult] = useState<ImportResultState | null>(null);

  // Fetch /api/bot/knowledge once when quota prop is null on open.
  useEffect(() => {
    if (quota !== null) return;
    let cancelled = false;

    fetch("/api/bot/knowledge")
      .then(async (res) => {
        const json = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          error?: string;
          data?: Array<{ title?: unknown }>;
          quota?: { used?: unknown; max?: unknown };
        };
        if (!res.ok || !json.ok) {
          throw new Error(json.error ?? "Gagal memuat informasi kuota Knowledge Base.");
        }
        if (cancelled) return;

        if (
          json.quota &&
          typeof json.quota.used === "number" &&
          (json.quota.max === null || typeof json.quota.max === "number")
        ) {
          setFetchedQuota({
            used: json.quota.used,
            max: json.quota.max,
          });
        }
        if (Array.isArray(json.data)) {
          setFetchedTitles(
            json.data
              .map((item) => (typeof item?.title === "string" ? item.title : ""))
              .filter((t) => t.length > 0),
          );
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setQuotaLoadError(
          err instanceof Error ? err.message : "Gagal memuat informasi kuota FAQ.",
        );
      })
      .finally(() => {
        if (!cancelled) {
          setLoadingQuota(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [quota]);

  // Close with Escape when not submitting.
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && !submitting) {
        onClose();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose, submitting]);

  const effectiveQuota = quota ?? fetchedQuota;

  const effectiveExistingTitles = useMemo(() => {
    if (existingTitles.length > 0 && fetchedTitles.length === 0) {
      return existingTitles;
    }
    if (existingTitles.length === 0) {
      return fetchedTitles;
    }
    return [...existingTitles, ...fetchedTitles];
  }, [existingTitles, fetchedTitles]);

  const remainingQuota = useMemo<number | null>(() => {
    if (!effectiveQuota || effectiveQuota.max === null) return null;
    return Math.max(0, effectiveQuota.max - effectiveQuota.used);
  }, [effectiveQuota]);

  const classified = useMemo<{
    rows: ClassifiedKnowledgeRow[];
    summary: KnowledgeImportSummary;
  } | null>(() => {
    if (!parsedRows) return null;
    return classifyImportRows(parsedRows, effectiveExistingTitles, remainingQuota);
  }, [parsedRows, effectiveExistingTitles, remainingQuota]);

  const skippedCount = classified
    ? classified.summary.skippedDuplicate +
      classified.summary.skippedQuota +
      classified.summary.skippedInvalid
    : 0;

  const filteredRows = useMemo(() => {
    if (!classified) return [];
    if (filterTab === "ready") {
      return classified.rows.filter((r) => r.status === "ready");
    }
    if (filterTab === "skipped") {
      return classified.rows.filter((r) => r.status !== "ready");
    }
    return classified.rows;
  }, [classified, filterTab]);

  function handleBackdropClick(e: MouseEvent<HTMLDivElement>) {
    if (e.target === e.currentTarget && !submitting) {
      onClose();
    }
  }

  function handleDownloadXlsx() {
    const bytes = buildKnowledgeXlsxTemplate();
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const blob = new Blob([copy.buffer], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
    triggerBlobDownload(blob, KB_TEMPLATE_XLSX_FILENAME);
  }

  function handleDownloadCsv() {
    const csv = buildKnowledgeCsvTemplate();
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    triggerBlobDownload(blob, KB_TEMPLATE_CSV_FILENAME);
  }

  async function processSelectedFile(file: File) {
    setParseError("");
    setSubmitError("");

    const lowerName = file.name.trim().toLowerCase();
    const isXlsLegacy = lowerName.endsWith(".xls") && !lowerName.endsWith(".xlsx");
    const isSupportedExt = lowerName.endsWith(".xlsx") || lowerName.endsWith(".csv");

    if (isXlsLegacy || !isSupportedExt) {
      const result = parseKnowledgeFile(file.name, new Uint8Array([1]));
      setParseError(result.ok ? "Format file tidak didukung." : result.error);
      return;
    }

    if (file.size === 0) {
      const result = parseKnowledgeFile(file.name, new Uint8Array(0));
      setParseError(result.ok ? "File kosong." : result.error);
      return;
    }

    if (file.size > MAX_IMPORT_FILE_BYTES) {
      setParseError("Ukuran file melebihi batas maksimal 2 MB.");
      return;
    }

    setParsing(true);
    try {
      const buffer = await file.arrayBuffer();
      const bytes = new Uint8Array(buffer);
      const parsed = parseKnowledgeFile(file.name, bytes);

      if (!parsed.ok) {
        setParseError(parsed.error);
        return;
      }

      setFileMeta({
        name: file.name,
        format: parsed.format,
        ...(parsed.sheetName ? { sheetName: parsed.sheetName } : {}),
      });
      setParsedRows(parsed.rows);
      setFilterTab("all");
      setStage("preview");
    } catch {
      setParseError("Gagal membaca file. Pastikan file tidak rusak atau terkunci.");
    } finally {
      setParsing(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    }
  }

  function handleFileInputChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (file) {
      void processSelectedFile(file);
    }
  }

  function handleDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    e.stopPropagation();
    setDragging(false);
    if (parsing) return;
    const file = e.dataTransfer.files?.[0];
    if (file) {
      void processSelectedFile(file);
    }
  }

  function handleDragOver(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    e.stopPropagation();
    if (!dragging) setDragging(true);
  }

  function handleDragLeave(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    e.stopPropagation();
    setDragging(false);
  }

  function resetToUpload() {
    if (submitting) return;
    setParsedRows(null);
    setFileMeta(null);
    setParseError("");
    setSubmitError("");
    setFilterTab("all");
    setStage("upload");
  }

  async function handleSubmitImport() {
    if (!classified || classified.summary.ready === 0 || submitting) return;

    const readyEntries = classified.rows
      .filter((row) => row.status === "ready")
      .map((row) => ({
        rowNumber: row.rowNumber,
        title: row.title,
        category: row.category,
        keywords: row.keywords,
        content: row.content,
        isActive: row.isActive,
      }));

    if (readyEntries.length === 0) return;

    setSubmitting(true);
    setSubmitError("");

    try {
      const res = await fetch("/api/bot/knowledge/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ entries: readyEntries }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        data?: {
          inserted?: ImportedKnowledgeEntry[];
          summary?: ImportResultState["summary"];
          warnings?: ImportResultWarning[];
        };
        quota?: KnowledgeImportQuota | null;
      };

      if (!res.ok || !json.ok || !json.data) {
        throw new Error(json.error ?? "Gagal mengimpor Knowledge Base.");
      }

      const inserted = Array.isArray(json.data.inserted) ? json.data.inserted : [];
      const nextQuota = json.quota ?? null;

      onImported(inserted, nextQuota);

      setImportResult({
        summary: json.data.summary ?? {
          total: readyEntries.length,
          imported: inserted.length,
          skippedDuplicate: 0,
          skippedQuota: 0,
          skippedInvalid: 0,
        },
        warnings: Array.isArray(json.data.warnings) ? json.data.warnings : [],
        quota: nextQuota,
      });
      setStage("result");
    } catch (err) {
      setSubmitError(
        err instanceof Error ? err.message : "Terjadi kesalahan saat mengimpor Knowledge Base.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="kb-import-modal-title"
      onClick={handleBackdropClick}
    >
      <div className="flex max-h-[90dvh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-4 sm:px-6">
          <div className="flex items-start gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-accent/25 bg-accent/10 text-accent-bright">
              <UploadSimple size={18} weight="bold" />
            </span>
            <div>
              <h2
                id="kb-import-modal-title"
                className="font-display text-base font-semibold tracking-tight text-fg sm:text-lg"
              >
                Import Knowledge Base
              </h2>
              <p className="mt-0.5 text-xs text-fg-muted">
                {stage === "upload" &&
                  "Unggah file .xlsx atau .csv untuk menambahkan banyak entri FAQ sekaligus."}
                {stage === "preview" &&
                  "Tinjau hasil validasi sebelum menyimpan entri ke Knowledge Base."}
                {stage === "result" && "Ringkasan proses import Knowledge Base."}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label="Tutup modal import Knowledge Base"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-fg-muted transition-colors hover:bg-surface-2 hover:text-fg disabled:cursor-not-allowed disabled:opacity-50"
          >
            <X size={18} />
          </button>
        </div>

        {/* Body */}
        <div className="min-h-0 flex-1 overflow-y-auto p-5 sm:p-6">
          {stage === "upload" && (
            <div className="space-y-4">
              {/* Strip Status Kuota FAQ */}
              <div className="rounded-2xl border border-line bg-surface-2/60 px-4 py-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-semibold text-fg">
                    <Info size={16} className="shrink-0 text-accent-bright" />
                    <span>Sisa Kuota FAQ</span>
                  </div>
                  <div className="bk-tabular text-xs font-semibold text-fg">
                    {loadingQuota ? (
                      <span className="inline-flex items-center gap-1.5 text-fg-muted">
                        <SpinnerGap size={13} className="animate-spin" />
                        Memuat kuota...
                      </span>
                    ) : effectiveQuota ? (
                      effectiveQuota.max === null ? (
                        <span className="text-emerald-700">
                          Tanpa batas ({effectiveQuota.used} terpakai)
                        </span>
                      ) : (
                        <span>
                          {remainingQuota} tersisa{" "}
                          <span className="font-normal text-fg-muted">
                            ({effectiveQuota.used} / {effectiveQuota.max})
                          </span>
                        </span>
                      )
                    ) : (
                      <span className="text-fg-muted">{quotaLoadError || "Tidak tersedia"}</span>
                    )}
                  </div>
                </div>

                {remainingQuota === 0 && (
                  <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                    <div className="flex items-center gap-2">
                      <Warning size={15} weight="fill" className="shrink-0 text-amber-600" />
                      <span>
                        Kuota FAQ paket Anda sudah penuh. Baris baru tidak dapat diimpor sebelum
                        kuota tersedia.
                      </span>
                    </div>
                    <Link
                      href="/langganan"
                      className="font-semibold text-amber-900 underline decoration-amber-500 underline-offset-2 hover:text-amber-700"
                    >
                      Upgrade paket
                    </Link>
                  </div>
                )}
              </div>

              {/* Kartu Download Sample Template */}
              <div className="rounded-2xl border border-line bg-surface p-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <h3 className="font-display text-sm font-semibold text-fg">
                      Download Sample Template
                    </h3>
                    <p className="mt-0.5 text-xs text-fg-muted">
                      Gunakan template resmi agar header kolom dan format data langsung sesuai.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handleDownloadXlsx}
                      className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface-2 px-3.5 py-2 text-xs font-semibold text-fg transition-colors hover:border-accent/50 hover:text-accent-bright"
                    >
                      <FileXls size={15} weight="duotone" className="text-emerald-600" />
                      Excel (.xlsx)
                    </button>
                    <button
                      type="button"
                      onClick={handleDownloadCsv}
                      className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface-2 px-3.5 py-2 text-xs font-semibold text-fg transition-colors hover:border-accent/50 hover:text-accent-bright"
                    >
                      <FileCsv size={15} weight="duotone" className="text-accent-bright" />
                      CSV (.csv)
                    </button>
                  </div>
                </div>

                {/* Ringkasan Kolom */}
                <div className="mt-3 grid grid-cols-1 gap-2 border-t border-line-soft pt-3 text-xs sm:grid-cols-2">
                  <div className="rounded-xl bg-surface-2/70 px-3 py-2">
                    <span className="font-semibold text-fg">Kolom wajib:</span>{" "}
                    <code className="font-mono text-[11px] text-accent-bright">judul</code>,{" "}
                    <code className="font-mono text-[11px] text-accent-bright">konten</code>
                  </div>
                  <div className="rounded-xl bg-surface-2/70 px-3 py-2">
                    <span className="font-semibold text-fg">Kolom opsional:</span>{" "}
                    <code className="font-mono text-[11px] text-fg-muted">kategori</code>,{" "}
                    <code className="font-mono text-[11px] text-fg-muted">kata_kunci</code>,{" "}
                    <code className="font-mono text-[11px] text-fg-muted">aktif</code>
                  </div>
                </div>
              </div>

              {/* Dropzone Upload */}
              <div
                onDrop={handleDrop}
                onDragOver={handleDragOver}
                onDragLeave={handleDragLeave}
                className={`rounded-2xl border-2 border-dashed p-6 text-center transition-colors ${
                  dragging
                    ? "border-accent bg-accent/5"
                    : "border-line bg-ink-2 hover:border-accent/50"
                }`}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".xlsx,.csv"
                  aria-label="Pilih file Excel (.xlsx) atau CSV (.csv)"
                  onChange={handleFileInputChange}
                  className="sr-only"
                />

                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-line bg-surface text-accent-bright">
                  {parsing ? (
                    <SpinnerGap size={22} className="animate-spin" />
                  ) : (
                    <UploadSimple size={22} weight="bold" />
                  )}
                </div>

                <p className="mt-3 text-sm font-semibold text-fg">
                  {parsing
                    ? "Membaca & memvalidasi file..."
                    : "Seret file ke sini atau pilih dari perangkat"}
                </p>
                <p className="mt-1 text-xs text-fg-muted">
                  Hanya mendukung format <span className="font-semibold">.xlsx</span> atau{" "}
                  <span className="font-semibold">.csv</span> &middot; Maks. 2 MB &amp;{" "}
                  <span className="bk-tabular">{MAX_KB_IMPORT_ROWS}</span> baris per import.
                </p>

                <div className="mt-4">
                  <button
                    type="button"
                    disabled={parsing}
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-2 rounded-full bg-accent px-5 py-2 text-xs font-semibold text-accent-ink transition-all hover:bg-accent-bright disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <DownloadSimple size={14} weight="bold" className="rotate-180" />
                    Pilih File (.xlsx / .csv)
                  </button>
                </div>
              </div>

              {parseError && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800"
                >
                  <WarningCircle size={16} weight="fill" className="mt-0.5 shrink-0 text-rose-600" />
                  <span>{parseError}</span>
                </div>
              )}
            </div>
          )}

          {stage === "preview" && classified && fileMeta && (
            <div className="space-y-4">
              {/* Info File */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-line bg-surface-2/60 px-4 py-2.5 text-xs">
                <div className="flex min-w-0 items-center gap-2">
                  {fileMeta.format === "xlsx" ? (
                    <FileXls size={16} weight="duotone" className="shrink-0 text-emerald-600" />
                  ) : (
                    <FileCsv size={16} weight="duotone" className="shrink-0 text-accent-bright" />
                  )}
                  <span className="truncate font-semibold text-fg">{fileMeta.name}</span>
                  {fileMeta.sheetName && (
                    <span className="rounded-full border border-line bg-surface px-2 py-0.5 text-[10px] font-medium text-fg-muted">
                      Sheet: {fileMeta.sheetName}
                    </span>
                  )}
                </div>
                <span className="bk-tabular text-fg-muted">
                  Total terdeteksi: <strong className="text-fg">{classified.summary.total}</strong>{" "}
                  baris
                </span>
              </div>

              {/* 4 Chip Ringkasan */}
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 px-3.5 py-2.5">
                  <p className="text-[11px] font-medium text-emerald-800">Siap Import</p>
                  <p className="bk-tabular mt-0.5 font-display text-xl font-semibold text-emerald-700">
                    {classified.summary.ready}
                  </p>
                </div>
                <div className="rounded-2xl border border-amber-200 bg-amber-50/70 px-3.5 py-2.5">
                  <p className="text-[11px] font-medium text-amber-900">Duplikat (skip)</p>
                  <p className="bk-tabular mt-0.5 font-display text-xl font-semibold text-amber-800">
                    {classified.summary.skippedDuplicate}
                  </p>
                </div>
                <div className="rounded-2xl border border-amber-200 bg-amber-50/70 px-3.5 py-2.5">
                  <p className="text-[11px] font-medium text-amber-900">Kuota (skip)</p>
                  <p className="bk-tabular mt-0.5 font-display text-xl font-semibold text-amber-800">
                    {classified.summary.skippedQuota}
                  </p>
                </div>
                <div className="rounded-2xl border border-rose-200 bg-rose-50/70 px-3.5 py-2.5">
                  <p className="text-[11px] font-medium text-rose-800">Error (skip)</p>
                  <p className="bk-tabular mt-0.5 font-display text-xl font-semibold text-rose-700">
                    {classified.summary.skippedInvalid}
                  </p>
                </div>
              </div>

              {/* Banner Warning Amber bila ada baris skip */}
              {skippedCount > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
                  <div className="flex items-start gap-2">
                    <Warning size={16} weight="fill" className="mt-0.5 shrink-0 text-amber-600" />
                    <span>
                      <strong className="bk-tabular">{skippedCount}</strong> baris akan dilewati
                      otomatis. Hanya{" "}
                      <strong className="bk-tabular">{classified.summary.ready}</strong> baris yang
                      berstatus siap yang akan diimpor.
                    </span>
                  </div>
                  {classified.summary.skippedQuota > 0 && (
                    <Link
                      href="/langganan"
                      className="font-semibold text-amber-900 underline decoration-amber-500 underline-offset-2 hover:text-amber-700"
                    >
                      Upgrade paket
                    </Link>
                  )}
                </div>
              )}

              {/* Filter Tab Cepat */}
              <div className="flex flex-wrap items-center gap-2">
                {(
                  [
                    { id: "all", label: "Semua", count: classified.summary.total },
                    { id: "ready", label: "Siap", count: classified.summary.ready },
                    { id: "skipped", label: "Skip / Warning", count: skippedCount },
                  ] as const
                ).map((tab) => {
                  const active = filterTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setFilterTab(tab.id)}
                      className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors ${
                        active
                          ? "border-accent bg-accent text-accent-ink"
                          : "border-line bg-surface text-fg-muted hover:border-accent/50 hover:text-fg"
                      }`}
                    >
                      <span>{tab.label}</span>
                      <span
                        className={`bk-tabular rounded-full px-1.5 py-0.5 text-[10px] ${
                          active ? "bg-white/20 text-white" : "bg-surface-2 text-fg-muted"
                        }`}
                      >
                        {tab.count}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Tabel Preview Responsif */}
              <div className="max-h-[42vh] overflow-auto rounded-2xl border border-line bg-surface">
                <table className="w-full border-collapse text-left text-xs">
                  <thead className="sticky top-0 z-10 border-b border-line bg-surface-2 text-[11px] font-semibold text-fg-muted">
                    <tr>
                      <th className="whitespace-nowrap px-3.5 py-2.5">Baris</th>
                      <th className="min-w-[180px] px-3.5 py-2.5">Judul</th>
                      <th className="whitespace-nowrap px-3.5 py-2.5">Kategori</th>
                      <th className="whitespace-nowrap px-3.5 py-2.5">Aktif</th>
                      <th className="min-w-[200px] px-3.5 py-2.5">Status / Alasan</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line-soft">
                    {filteredRows.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-4 py-8 text-center text-xs text-fg-muted">
                          Tidak ada baris pada filter ini.
                        </td>
                      </tr>
                    ) : (
                      filteredRows.map((row, idx) => {
                        const badge = statusBadge(row);
                        return (
                          <tr
                            key={`${row.rowNumber}-${idx}`}
                            className={row.status === "ready" ? "bg-surface" : "bg-surface-2/40"}
                          >
                            <td className="bk-tabular whitespace-nowrap px-3.5 py-2.5 font-mono text-fg-muted">
                              {row.rowNumber}
                            </td>
                            <td className="px-3.5 py-2.5 font-medium text-fg">
                              <div className="max-w-[260px] truncate" title={row.title}>
                                {row.title || <span className="italic text-fg-faint">(Kosong)</span>}
                              </div>
                            </td>
                            <td className="whitespace-nowrap px-3.5 py-2.5 text-fg-muted">
                              {row.category || "Umum"}
                            </td>
                            <td className="whitespace-nowrap px-3.5 py-2.5">
                              <span
                                className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                  row.isActive
                                    ? "bg-emerald-50 text-emerald-700"
                                    : "bg-surface-2 text-fg-faint"
                                }`}
                              >
                                {row.isActive ? "Aktif" : "Nonaktif"}
                              </span>
                            </td>
                            <td className="px-3.5 py-2.5">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span
                                  className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-semibold ${badge.className}`}
                                >
                                  {badge.label}
                                </span>
                                {row.reason && (
                                  <span className="text-[11px] text-fg-muted">{row.reason}</span>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>

              {submitError && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800"
                >
                  <WarningCircle size={16} weight="fill" className="mt-0.5 shrink-0 text-rose-600" />
                  <span>{submitError}</span>
                </div>
              )}
            </div>
          )}

          {stage === "result" && importResult && (
            <div className="space-y-4">
              {importResult.summary.imported > 0 ? (
                <div className="flex items-start gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-4 text-emerald-900">
                  <CheckCircle
                    size={22}
                    weight="fill"
                    className="mt-0.5 shrink-0 text-emerald-600"
                  />
                  <div>
                    <h3 className="font-display text-sm font-semibold">
                      Berhasil mengimpor{" "}
                      <span className="bk-tabular">{importResult.summary.imported}</span> entri
                      Knowledge Base
                    </h3>
                    <p className="mt-1 text-xs text-emerald-800">
                      Entri baru sudah aktif di daftar Knowledge Base dan siap digunakan asisten AI.
                    </p>
                  </div>
                </div>
              ) : (
                <div className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-4 text-amber-900">
                  <Warning size={22} weight="fill" className="mt-0.5 shrink-0 text-amber-600" />
                  <div>
                    <h3 className="font-display text-sm font-semibold">
                      Tidak ada entri baru yang diimpor
                    </h3>
                    <p className="mt-1 text-xs text-amber-800">
                      Semua baris yang dikirim dilewati karena duplikat, melebihi kuota, atau tidak
                      valid.
                    </p>
                  </div>
                </div>
              )}

              {/* Info Kuota Terbaru */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-line bg-surface-2/60 px-4 py-3 text-xs">
                <span className="font-semibold text-fg">Kuota FAQ Terbaru</span>
                <span className="bk-tabular font-semibold text-fg">
                  {importResult.quota
                    ? formatQuotaLabel(importResult.quota)
                    : effectiveQuota
                      ? formatQuotaLabel(effectiveQuota)
                      : "Tidak tersedia"}
                </span>
              </div>

              {/* Daftar Rincian Warning */}
              {importResult.warnings.length > 0 && (
                <div className="rounded-2xl border border-line bg-surface">
                  <div className="flex items-center justify-between gap-2 border-b border-line-soft px-4 py-2.5">
                    <span className="text-xs font-semibold text-fg">
                      Rincian Baris Dilewati ({importResult.warnings.length})
                    </span>
                    {importResult.summary.skippedQuota > 0 && (
                      <Link
                        href="/langganan"
                        className="text-xs font-semibold text-accent-bright underline underline-offset-2"
                      >
                        Upgrade paket
                      </Link>
                    )}
                  </div>
                  <ul className="max-h-[32vh] divide-y divide-line-soft overflow-y-auto">
                    {importResult.warnings.map((w, idx) => (
                      <li
                        key={`${w.rowNumber}-${idx}`}
                        className="flex flex-wrap items-baseline justify-between gap-2 px-4 py-2.5 text-xs"
                      >
                        <div className="min-w-0">
                          <span className="bk-tabular mr-2 font-mono text-fg-muted">
                            Baris {w.rowNumber}
                          </span>
                          <span className="font-medium text-fg">
                            {w.title || "(Tanpa judul)"}
                          </span>
                        </div>
                        <span className="text-amber-800">{w.reason}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line bg-surface px-5 py-3.5 sm:px-6">
          {stage === "upload" && (
            <>
              <span className="text-xs text-fg-faint">
                Tips: Gunakan sheet pertama untuk file .xlsx.
              </span>
              <button
                type="button"
                onClick={onClose}
                className="rounded-full border border-line bg-surface px-4 py-2 text-xs font-semibold text-fg transition-colors hover:bg-surface-2"
              >
                Batal
              </button>
            </>
          )}

          {stage === "preview" && classified && (
            <>
              <button
                type="button"
                onClick={resetToUpload}
                disabled={submitting}
                className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-4 py-2 text-xs font-semibold text-fg transition-colors hover:border-accent/50 hover:text-accent-bright disabled:cursor-not-allowed disabled:opacity-50"
              >
                <ArrowLeft size={14} weight="bold" />
                Ganti File
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  disabled={submitting}
                  className="rounded-full border border-line bg-surface px-4 py-2 text-xs font-semibold text-fg transition-colors hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={() => void handleSubmitImport()}
                  disabled={classified.summary.ready === 0 || submitting}
                  className="inline-flex items-center gap-2 rounded-full bg-accent px-5 py-2 text-xs font-semibold text-accent-ink shadow-[0_10px_24px_-14px_rgba(16,185,129,0.9)] transition-all hover:bg-accent-bright disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {submitting && <SpinnerGap size={14} className="animate-spin" />}
                  <span className="bk-tabular">
                    Import {classified.summary.ready} Entri
                  </span>
                </button>
              </div>
            </>
          )}

          {stage === "result" && (
            <div className="ml-auto">
              <button
                type="button"
                onClick={onClose}
                className="inline-flex items-center gap-2 rounded-full bg-accent px-5 py-2 text-xs font-semibold text-accent-ink transition-all hover:bg-accent-bright"
              >
                Selesai
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
