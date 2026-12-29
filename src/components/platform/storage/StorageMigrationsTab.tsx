"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowCounterClockwise,
  ArrowRight,
  Broom,
  CaretDown,
  CaretUp,
  Pause,
  Play,
  Stop,
  WarningCircle,
} from "@phosphor-icons/react";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { ErrorBanner } from "@/components/ui/ErrorBanner";
import { Field, Input, selectCls } from "@/components/ui/controls";
import { formatBytes, formatDateTime, formatNumber } from "@/lib/format";
import { notify } from "@/lib/notify";
import type { StorageProviderItem } from "./StorageProvidersTab";

export type MigrationStatus =
  | "pending"
  | "running"
  | "paused"
  | "completed"
  | "completed_with_errors"
  | "cancelled";

export interface MigrationJobItem {
  id: string;
  sourceStorageId: string;
  targetStorageId: string;
  filterTenantId: string | null;
  normalizeKeys: boolean;
  status: MigrationStatus;
  totalCount: number;
  copiedCount: number;
  skippedCount: number;
  failedCount: number;
  copiedBytes: number;
  sourceCleanedAt: string | null;
  lockedUntil: string | null;
  lastError: string | null;
  createdByUserId: string | null;
  createdAt: string;
  updatedAt: string;
  finishedAt: string | null;
}

interface MigrationFailedItem {
  id: string;
  mediaAssetId: string;
  sourceKey: string;
  targetKey: string;
  sizeBytes: number;
  status: string;
  error: string | null;
  updatedAt: string;
}

const STATUS_META: Record<
  MigrationStatus,
  { label: string; className: string }
> = {
  pending: {
    label: "Menunggu",
    className: "bg-slate-100 text-slate-800 border-slate-200",
  },
  running: {
    label: "Berjalan",
    className: "bg-sky-50 text-sky-800 border-sky-200",
  },
  paused: {
    label: "Dijeda",
    className: "bg-amber-50 text-amber-800 border-amber-200",
  },
  completed: {
    label: "Selesai",
    className: "bg-emerald-50 text-emerald-800 border-emerald-200",
  },
  completed_with_errors: {
    label: "Selesai (Ada Error)",
    className: "bg-amber-50 text-amber-800 border-amber-200",
  },
  cancelled: {
    label: "Dibatalkan",
    className: "bg-rose-50 text-rose-800 border-rose-200",
  },
};

interface StorageMigrationsTabProps {
  providers: StorageProviderItem[];
  jobs: MigrationJobItem[];
  loading: boolean;
  onRefresh: () => Promise<void>;
}

export function StorageMigrationsTab({
  providers,
  jobs,
  loading,
  onRefresh,
}: StorageMigrationsTabProps) {
  const providerMap = useMemo(() => {
    const map = new Map<string, StorageProviderItem>();
    for (const p of providers) map.set(p.id, p);
    return map;
  }, [providers]);

  const defaultTargetId = useMemo(() => {
    return providers.find((p) => p.isDefault)?.id ?? providers[0]?.id ?? "";
  }, [providers]);

  const [selectedSourceId, setSourceStorageId] = useState("");
  const [selectedTargetId, setTargetStorageId] = useState("");
  const targetStorageId = selectedTargetId || defaultTargetId;
  const sourceStorageId = useMemo(() => {
    if (selectedSourceId) return selectedSourceId;
    if (providers.length === 0) return "";
    const nonDefault = providers.find((p) => p.id !== targetStorageId);
    return nonDefault?.id ?? providers[0].id;
  }, [selectedSourceId, providers, targetStorageId]);
  const [filterTenantId, setFilterTenantId] = useState("");
  const [normalizeKeys, setNormalizeKeys] = useState(false);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  const [activeJobId, setActiveJobId] = useState<string | null>(null);
  const [cleaningJobId, setCleaningJobId] = useState<string | null>(null);
  const [actionJobId, setActionJobId] = useState<string | null>(null);
  const [expandedJobId, setExpandedJobId] = useState<string | null>(null);
  const [failedItemsByJob, setFailedItemsByJob] = useState<
    Record<string, MigrationFailedItem[]>
  >({});
  const [loadingFailedJobId, setLoadingFailedJobId] = useState<string | null>(null);

  const [cancelTarget, setCancelTarget] = useState<MigrationJobItem | null>(null);
  const [cleanupTarget, setCleanupTarget] = useState<MigrationJobItem | null>(null);

  const stopRef = useRef<Record<string, boolean>>({});
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    const stops = stopRef.current;
    return () => {
      mountedRef.current = false;
      for (const key of Object.keys(stops)) {
        stops[key] = true;
      }
    };
  }, []);

  function getProviderLabel(id: string): string {
    const p = providerMap.get(id);
    return p ? p.name : id;
  }

  async function handleCreateJob(e: React.FormEvent) {
    e.preventDefault();
    setCreateError(null);

    if (!sourceStorageId || !targetStorageId) {
      setCreateError("Pilih provider sumber dan target.");
      return;
    }
    if (sourceStorageId === targetStorageId) {
      setCreateError("Provider sumber dan target tidak boleh sama.");
      return;
    }

    setCreating(true);
    try {
      const res = await fetch("/api/platform/storage/migrations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sourceStorageId,
          targetStorageId,
          filterTenantId: filterTenantId.trim() || null,
          normalizeKeys,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        job?: MigrationJobItem;
      };
      if (!res.ok) {
        throw new Error(data.error ?? "Gagal membuat job migrasi.");
      }

      notify.success(
        "Job migrasi dibuat",
        data.job
          ? `${formatNumber(data.job.totalCount)} aset dijadwalkan untuk dipindahkan.`
          : undefined,
      );
      setFilterTenantId("");
      setNormalizeKeys(false);
      await onRefresh();
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : "Gagal membuat job migrasi.");
    } finally {
      setCreating(false);
    }
  }

  async function runJobLoop(job: MigrationJobItem) {
    stopRef.current[job.id] = false;
    setActiveJobId(job.id);

    try {
      if (job.status === "paused") {
        const resumeRes = await fetch(
          `/api/platform/storage/migrations/${job.id}/action`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "resume" }),
          },
        );
        const resumeData = (await resumeRes.json().catch(() => ({}))) as {
          error?: string;
        };
        if (!resumeRes.ok) {
          throw new Error(resumeData.error ?? "Gagal melanjutkan job migrasi.");
        }
      }

      let done = false;
      let emptyStepCount = 0;
      let hitBusyLimit = false;
      while (!done && !stopRef.current[job.id] && mountedRef.current) {
        const res = await fetch(`/api/platform/storage/migrations/${job.id}/step`, {
          method: "POST",
        });
        const data = (await res.json().catch(() => ({}))) as {
          error?: string;
          done?: boolean;
          processed?: number;
          job?: MigrationJobItem;
        };
        if (!res.ok) {
          throw new Error(data.error ?? "Batch migrasi gagal dijalankan.");
        }

        done = Boolean(data.done);
        await onRefresh();

        if (data.job?.status === "paused" || data.job?.status === "cancelled") {
          break;
        }

        if (!done && (data.processed ?? 0) === 0) {
          emptyStepCount += 1;
          if (emptyStepCount >= 3) {
            hitBusyLimit = true;
            break;
          }
          await new Promise((r) => setTimeout(r, 2000));
        } else {
          emptyStepCount = 0;
        }
      }

      if (mountedRef.current) {
        if (hitBusyLimit) {
          notify.info(
            "Job sedang diproses oleh sesi lain",
            "Coba lanjutkan beberapa saat lagi.",
          );
        } else if (done) {
          notify.success("Migrasi batch selesai");
        }
      }
    } catch (err) {
      if (mountedRef.current) {
        notify.error(err instanceof Error ? err.message : "Gagal menjalankan migrasi.");
        await onRefresh();
      }
    } finally {
      if (mountedRef.current) {
        setActiveJobId((prev) => (prev === job.id ? null : prev));
      }
    }
  }

  async function handlePause(job: MigrationJobItem) {
    stopRef.current[job.id] = true;
    setActionJobId(job.id);
    try {
      const res = await fetch(`/api/platform/storage/migrations/${job.id}/action`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "pause" }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        throw new Error(data.error ?? "Gagal menjeda job migrasi.");
      }
      notify.info("Job migrasi dijeda");
      await onRefresh();
    } catch (err) {
      notify.error(err instanceof Error ? err.message : "Gagal menjeda job migrasi.");
    } finally {
      setActionJobId(null);
    }
  }

  async function handleRetryFailed(job: MigrationJobItem) {
    setActionJobId(job.id);
    try {
      const res = await fetch(`/api/platform/storage/migrations/${job.id}/action`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "retry_failed" }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        retriedCount?: number;
      };
      if (!res.ok) {
        throw new Error(data.error ?? "Gagal mengulang item yang gagal.");
      }
      notify.success(
        `${formatNumber(data.retriedCount ?? 0)} item gagal dijadwalkan ulang`,
      );
      setFailedItemsByJob((prev) => {
        const next = { ...prev };
        delete next[job.id];
        return next;
      });
      await onRefresh();
    } catch (err) {
      notify.error(
        err instanceof Error ? err.message : "Gagal mengulang item yang gagal.",
      );
    } finally {
      setActionJobId(null);
    }
  }

  async function handleConfirmCancel() {
    if (!cancelTarget) return;
    stopRef.current[cancelTarget.id] = true;
    const res = await fetch(
      `/api/platform/storage/migrations/${cancelTarget.id}/action`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "cancel" }),
      },
    );
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      throw new Error(data.error ?? "Gagal membatalkan job migrasi.");
    }
    notify.success("Job migrasi dibatalkan");
    setCancelTarget(null);
    await onRefresh();
  }

  async function handleConfirmCleanup() {
    if (!cleanupTarget) return;
    const job = cleanupTarget;
    setCleanupTarget(null);
    setCleaningJobId(job.id);

    try {
      const MAX_CLEANUP_CHUNKS = 200;
      let remaining = 1;
      let stuckCount = 0;
      let totalDeleted = 0;
      let chunks = 0;
      let stoppedEarly = false;

      while (remaining > 0 && chunks < MAX_CLEANUP_CHUNKS && mountedRef.current) {
        chunks += 1;
        const res = await fetch(
          `/api/platform/storage/migrations/${job.id}/action`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "cleanup_source" }),
          },
        );
        const data = (await res.json().catch(() => ({}))) as {
          error?: string;
          deletedCount?: number;
          remainingToClean?: number;
          stuckCount?: number;
        };
        if (!res.ok) {
          throw new Error(data.error ?? "Gagal membersihkan file sumber.");
        }

        const batchDeleted = data.deletedCount ?? 0;
        totalDeleted += batchDeleted;
        remaining = data.remainingToClean ?? 0;
        stuckCount = data.stuckCount ?? 0;
        await onRefresh();

        if (batchDeleted === 0 || (remaining === 0 && stuckCount > 0)) {
          stoppedEarly = remaining > 0 || stuckCount > 0;
          break;
        }

        if (remaining > 0 && chunks < MAX_CLEANUP_CHUNKS) {
          await new Promise((r) => setTimeout(r, 250));
        }
      }

      if (mountedRef.current) {
        if (stuckCount > 0) {
          notify.warning(
            "Pembersihan selesai dengan beberapa item tertahan",
            `${formatNumber(totalDeleted)} objek dihapus, ${formatNumber(stuckCount)} objek gagal dibersihkan dan perlu diperiksa manual.`,
          );
        } else if (stoppedEarly || remaining > 0) {
          notify.warning(
            "Pembersihan dihentikan sementara",
            `${formatNumber(totalDeleted)} objek dihapus, masih ada ${formatNumber(remaining)} objek tersisa. Silakan coba lagi.`,
          );
        } else {
          notify.success(
            "File sumber berhasil dibersihkan",
            `${formatNumber(totalDeleted)} objek lama dihapus dari storage sumber.`,
          );
        }
      }
    } catch (err) {
      if (mountedRef.current) {
        notify.error(
          err instanceof Error ? err.message : "Gagal membersihkan file sumber.",
        );
        await onRefresh();
      }
    } finally {
      if (mountedRef.current) {
        setCleaningJobId(null);
      }
    }
  }

  async function toggleFailedItems(job: MigrationJobItem) {
    if (expandedJobId === job.id) {
      setExpandedJobId(null);
      return;
    }

    setExpandedJobId(job.id);
    setLoadingFailedJobId(job.id);
    try {
      const res = await fetch(`/api/platform/storage/migrations/${job.id}`);
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        failedItems?: MigrationFailedItem[];
      };
      if (!res.ok) {
        throw new Error(data.error ?? "Gagal memuat daftar error.");
      }
      setFailedItemsByJob((prev) => ({
        ...prev,
        [job.id]: data.failedItems ?? [],
      }));
    } catch (err) {
      notify.error(err instanceof Error ? err.message : "Gagal memuat daftar error.");
    } finally {
      setLoadingFailedJobId(null);
    }
  }

  return (
    <div className="space-y-6">
      {/* Create Migration Job Form */}
      <form
        onSubmit={handleCreateJob}
        className="space-y-4 rounded-2xl border border-line bg-surface p-5"
      >
        <div>
          <h2 className="font-display text-lg font-semibold text-fg">
            Buat Job Migrasi Batch
          </h2>
          <p className="text-sm text-fg-muted">
            Pindahkan aset media antar provider secara bertahap. File sumber tidak akan dihapus otomatis sampai Anda mengklik <span className="font-medium text-fg">Bersihkan File Sumber</span>.
          </p>
        </div>

        {createError ? <ErrorBanner message={createError} /> : null}

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Field label="Provider Sumber" htmlFor="migration-source" required>
            <select
              id="migration-source"
              value={sourceStorageId}
              onChange={(e) => setSourceStorageId(e.target.value)}
              disabled={creating || providers.length === 0}
              className={selectCls}
            >
              {providers.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({formatNumber(p.assetCount ?? 0)} aset)
                </option>
              ))}
            </select>
          </Field>

          <Field label="Provider Target" htmlFor="migration-target" required>
            <select
              id="migration-target"
              value={targetStorageId}
              onChange={(e) => setTargetStorageId(e.target.value)}
              disabled={creating || providers.length === 0}
              className={selectCls}
            >
              {providers
                .filter((p) => p.isActive)
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                    {p.isDefault ? " (Default)" : ""}
                  </option>
                ))}
            </select>
          </Field>

          <Field
            label="Filter Tenant ID (opsional)"
            htmlFor="migration-tenant"
            hint="Kosongkan untuk migrasi seluruh tenant."
          >
            <Input
              id="migration-tenant"
              value={filterTenantId}
              onChange={(e) => setFilterTenantId(e.target.value)}
              placeholder="Semua tenant"
              className="font-mono"
              disabled={creating}
            />
          </Field>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
          <label className="flex cursor-pointer items-center gap-2.5 text-sm text-fg">
            <input
              type="checkbox"
              checked={normalizeKeys}
              onChange={(e) => setNormalizeKeys(e.target.checked)}
              disabled={creating}
              className="h-4 w-4 rounded border-line accent-emerald-600"
            />
            <span>Rapikan struktur folder kanonis</span>
          </label>

          <Button type="submit" size="sm" loading={creating} disabled={providers.length < 2}>
            Buat Job Migrasi
          </Button>
        </div>
      </form>

      {/* Jobs List */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-lg font-semibold text-fg">
            Riwayat & Antrean Migrasi
          </h2>
          <span className="text-xs text-fg-muted">
            {formatNumber(jobs.length)} job
          </span>
        </div>

        {loading && jobs.length === 0 ? (
          <div className="rounded-2xl border border-line bg-surface p-8 text-center text-sm text-fg-muted">
            Memuat daftar job migrasi...
          </div>
        ) : jobs.length === 0 ? (
          <div className="rounded-2xl border border-line bg-surface p-8 text-center text-sm text-fg-muted">
            Belum ada job migrasi storage.
          </div>
        ) : (
          jobs.map((job) => {
            const meta = STATUS_META[job.status] ?? STATUS_META.pending;
            const processed = job.copiedCount + job.skippedCount + job.failedCount;
            const pct =
              job.totalCount > 0
                ? Math.min(100, Math.round((processed / job.totalCount) * 100))
                : 100;
            const isLoopRunning = activeJobId === job.id;
            const isBusy = actionJobId === job.id || cleaningJobId === job.id;
            const canRun =
              !isLoopRunning &&
              (job.status === "pending" ||
                job.status === "running" ||
                job.status === "paused");
            const canPause = isLoopRunning || job.status === "running";
            const canCancel =
              job.status === "pending" ||
              job.status === "running" ||
              job.status === "paused";
            const canRetry =
              job.status === "completed_with_errors" &&
              job.failedCount > 0 &&
              !isLoopRunning;
            const canCleanup =
              job.status === "completed" &&
              job.failedCount === 0 &&
              !job.sourceCleanedAt &&
              !isLoopRunning;
            const isExpanded = expandedJobId === job.id;
            const failedItems = failedItemsByJob[job.id] ?? [];

            return (
              <div
                key={job.id}
                className="rounded-2xl border border-line bg-surface p-5"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${meta.className}`}
                      >
                        {meta.label}
                      </span>
                      <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-fg">
                        <span>{getProviderLabel(job.sourceStorageId)}</span>
                        <ArrowRight size={13} className="text-fg-muted" />
                        <span>{getProviderLabel(job.targetStorageId)}</span>
                      </span>
                      {job.normalizeKeys ? (
                        <span className="rounded-full bg-surface-2 px-2 py-0.5 text-[11px] font-medium text-fg-muted">
                          Kanonis
                        </span>
                      ) : null}
                      {job.sourceCleanedAt ? (
                        <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-800">
                          Sumber dibersihkan
                        </span>
                      ) : null}
                    </div>

                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-fg-muted">
                      <span className="font-mono">ID: {job.id.slice(0, 12)}...</span>
                      {job.filterTenantId ? (
                        <span className="font-mono">Tenant: {job.filterTenantId}</span>
                      ) : (
                        <span>Semua tenant</span>
                      )}
                      <span>Dibuat: {formatDateTime(job.createdAt)}</span>
                      {job.sourceCleanedAt ? (
                        <span>Dibersihkan: {formatDateTime(job.sourceCleanedAt)}</span>
                      ) : null}
                    </div>
                  </div>

                  {/* Action Buttons */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    {canRun ? (
                      <Button
                        size="sm"
                        disabled={Boolean(activeJobId && activeJobId !== job.id) || isBusy}
                        onClick={() => runJobLoop(job)}
                      >
                        <Play size={13} weight="fill" />
                        {job.status === "paused" || processed > 0
                          ? "Lanjutkan"
                          : "Jalankan"}
                      </Button>
                    ) : null}

                    {canPause ? (
                      <Button
                        variant="outline"
                        size="sm"
                        loading={actionJobId === job.id}
                        onClick={() => handlePause(job)}
                      >
                        <Pause size={13} weight="fill" />
                        Jeda
                      </Button>
                    ) : null}

                    {canRetry ? (
                      <Button
                        variant="secondary"
                        size="sm"
                        loading={actionJobId === job.id}
                        onClick={() => handleRetryFailed(job)}
                      >
                        <ArrowCounterClockwise size={13} weight="bold" />
                        Retry Gagal
                      </Button>
                    ) : null}

                    {canCleanup ? (
                      <Button
                        variant="outline"
                        size="sm"
                        loading={cleaningJobId === job.id}
                        className="border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100"
                        onClick={() => setCleanupTarget(job)}
                      >
                        <Broom size={13} />
                        Bersihkan File Sumber
                      </Button>
                    ) : null}

                    {canCancel ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={isBusy}
                        className="text-rose-700 hover:bg-rose-50 hover:text-rose-800"
                        onClick={() => setCancelTarget(job)}
                      >
                        <Stop size={13} weight="fill" />
                        Batalkan
                      </Button>
                    ) : null}
                  </div>
                </div>

                {/* Progress Bar */}
                <div className="mt-4 space-y-2">
                  <div className="h-2.5 w-full overflow-hidden rounded-full bg-surface-2">
                    <div
                      className={`h-full rounded-full transition-all ${
                        job.failedCount > 0 ? "bg-amber-500" : "bg-emerald-600"
                      }`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-fg-muted">
                    <div className="flex flex-wrap gap-x-4 gap-y-1">
                      <span>
                        Progres:{" "}
                        <strong className="font-mono text-fg">
                          {formatNumber(processed)} / {formatNumber(job.totalCount)}
                        </strong>{" "}
                        ({pct}%)
                      </span>
                      <span>
                        Disalin:{" "}
                        <strong className="font-mono text-emerald-800">
                          {formatNumber(job.copiedCount)}
                        </strong>
                      </span>
                      <span>
                        Dilewati:{" "}
                        <strong className="font-mono text-fg">
                          {formatNumber(job.skippedCount)}
                        </strong>
                      </span>
                      <span>
                        Gagal:{" "}
                        <strong
                          className={`font-mono ${
                            job.failedCount > 0 ? "text-rose-800" : "text-fg"
                          }`}
                        >
                          {formatNumber(job.failedCount)}
                        </strong>
                      </span>
                    </div>
                    <span className="font-mono text-fg">
                      {formatBytes(job.copiedBytes)}
                    </span>
                  </div>
                </div>

                {job.lastError ? (
                  <div className="mt-3 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                    <WarningCircle size={15} weight="fill" className="mt-0.5 shrink-0" />
                    <span className="break-all">{job.lastError}</span>
                  </div>
                ) : null}

                {/* Expandable Failed Items */}
                {job.failedCount > 0 ? (
                  <div className="mt-3 border-t border-line pt-3">
                    <button
                      type="button"
                      onClick={() => toggleFailedItems(job)}
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-rose-800 hover:underline"
                    >
                      {isExpanded ? <CaretUp size={13} /> : <CaretDown size={13} />}
                      {isExpanded
                        ? "Sembunyikan daftar item gagal"
                        : `Lihat detail ${formatNumber(job.failedCount)} item gagal`}
                    </button>

                    {isExpanded ? (
                      <div className="mt-2.5 overflow-x-auto rounded-xl border border-rose-200 bg-rose-50/40">
                        {loadingFailedJobId === job.id ? (
                          <p className="px-3 py-3 text-xs text-fg-muted">
                            Memuat daftar error...
                          </p>
                        ) : failedItems.length === 0 ? (
                          <p className="px-3 py-3 text-xs text-fg-muted">
                            Tidak ada item gagal yang ditemukan.
                          </p>
                        ) : (
                          <table className="min-w-full divide-y divide-rose-200 text-left text-xs">
                            <thead className="bg-rose-50 text-rose-800">
                              <tr>
                                <th className="px-3 py-2 font-semibold">Asset ID</th>
                                <th className="px-3 py-2 font-semibold">Source Key</th>
                                <th className="px-3 py-2 font-semibold">Error</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-rose-100">
                              {failedItems.map((item) => (
                                <tr key={item.id}>
                                  <td className="px-3 py-2 font-mono text-[11px] text-fg">
                                    {item.mediaAssetId.slice(0, 12)}...
                                  </td>
                                  <td className="max-w-[260px] truncate px-3 py-2 font-mono text-[11px] text-fg-muted">
                                    {item.sourceKey}
                                  </td>
                                  <td className="px-3 py-2 text-rose-800">
                                    {item.error ?? "Error tidak diketahui"}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        )}
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </div>
            );
          })
        )}
      </div>

      {/* Cancel Confirm */}
      <ConfirmDialog
        open={Boolean(cancelTarget)}
        onOpenChange={(open) => {
          if (!open) setCancelTarget(null);
        }}
        title="Batalkan Job Migrasi"
        description="Job yang dibatalkan tidak dapat dilanjutkan kembali. File yang sudah berhasil disalin tetap berada di storage target."
        confirmLabel="Batalkan Job"
        tone="danger"
        onConfirm={handleConfirmCancel}
      />

      {/* Cleanup Source Confirm */}
      <ConfirmDialog
        open={Boolean(cleanupTarget)}
        onOpenChange={(open) => {
          if (!open) setCleanupTarget(null);
        }}
        title="Bersihkan File Sumber"
        description={
          cleanupTarget
            ? `Semua file asli yang telah berhasil dipindahkan oleh job ini (${formatNumber(cleanupTarget.copiedCount)} aset) akan dihapus permanen dari provider "${getProviderLabel(cleanupTarget.sourceStorageId)}". Tindakan ini tidak dapat dibatalkan.`
            : ""
        }
        confirmLabel="Hapus File Sumber"
        tone="danger"
        onConfirm={handleConfirmCleanup}
      />
    </div>
  );
}
