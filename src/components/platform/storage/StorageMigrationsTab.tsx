"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import {
  ArrowCounterClockwise,
  ArrowRight,
  Broom,
  Eye,
  Pause,
  Play,
  Plus,
  Stop,
  WarningCircle,
} from "@phosphor-icons/react";
import {
  DataTable,
  DataTableColumnHeader,
  type DataTableColumnDef,
} from "@/components/data-table";
import { FormDialog } from "@/components/form/FormDialog";
import {
  FormField,
  FormInput,
  FormSelect,
  FormSwitch,
} from "@/components/form/FormFields";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Dialog } from "@/components/ui/Dialog";
import { ErrorBanner } from "@/components/ui/ErrorBanner";
import { Select } from "@/components/ui/controls";
import { formatBytes, formatDateTime, formatNumber } from "@/lib/format";
import { notify } from "@/lib/notify";
import type { BadgeTone } from "@/lib/statusMeta";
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

const STATUS_META: Record<MigrationStatus, { label: string; tone: BadgeTone }> = {
  pending: { label: "Menunggu", tone: "neutral" },
  running: { label: "Berjalan", tone: "info" },
  paused: { label: "Dijeda", tone: "warning" },
  completed: { label: "Selesai", tone: "success" },
  completed_with_errors: { label: "Selesai (Error)", tone: "warning" },
  cancelled: { label: "Dibatalkan", tone: "danger" },
};

const createMigrationSchema = z
  .object({
    sourceStorageId: z.string().min(1, "Pilih storage sumber"),
    targetStorageId: z.string().min(1, "Pilih storage tujuan"),
    filterTenantId: z.string().trim().max(128),
    normalizeKeys: z.boolean(),
  })
  .refine((data) => data.sourceStorageId !== data.targetStorageId, {
    path: ["targetStorageId"],
    message: "Storage sumber dan tujuan harus berbeda",
  });

type CreateMigrationValues = z.infer<typeof createMigrationSchema>;

const MAX_EMPTY_STEPS = 3;
const EMPTY_STEP_DELAY_MS = 2000;
const MAX_CLEANUP_CHUNKS = 200;
const CLEANUP_DELAY_MS = 250;

interface StorageMigrationsTabProps {
  providers: StorageProviderItem[];
  jobs: MigrationJobItem[];
  loading: boolean;
  lastUpdated: Date | null;
  onRefresh: () => Promise<void>;
}

export function StorageMigrationsTab({
  providers,
  jobs,
  loading,
  lastUpdated,
  onRefresh,
}: StorageMigrationsTabProps) {
  const providerMap = useMemo(() => {
    const map = new Map<string, StorageProviderItem>();
    for (const p of providers) map.set(p.id, p);
    return map;
  }, [providers]);

  const activeProviders = useMemo(
    () => providers.filter((p) => p.isActive),
    [providers],
  );

  const [searchInput, setSearchInput] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | MigrationStatus>("all");

  const [createOpen, setCreateOpen] = useState(false);
  const [detailJob, setDetailJob] = useState<MigrationJobItem | null>(null);
  const [failedItems, setFailedItems] = useState<MigrationFailedItem[]>([]);
  const [copiedPendingCleanup, setCopiedPendingCleanup] = useState(0);
  const [detailLoading, setDetailLoading] = useState(false);

  const [runningJobId, setRunningJobId] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [cancelTarget, setCancelTarget] = useState<MigrationJobItem | null>(null);
  const [cleanupTarget, setCleanupTarget] = useState<MigrationJobItem | null>(null);

  const stopRef = useRef<Record<string, boolean>>({});
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const createForm = useForm<CreateMigrationValues>({
    resolver: zodResolver(createMigrationSchema),
    defaultValues: {
      sourceStorageId: "",
      targetStorageId: "",
      filterTenantId: "",
      normalizeKeys: true,
    },
  });

  const openCreateDialog = useCallback(() => {
    const defTarget =
      providers.find((p) => p.isDefault && p.isActive)?.id ??
      activeProviders[0]?.id ??
      "";
    const defSource =
      providers.find((p) => p.id !== defTarget)?.id ?? providers[0]?.id ?? "";
    createForm.reset({
      sourceStorageId: defSource,
      targetStorageId: defTarget,
      filterTenantId: "",
      normalizeKeys: true,
    });
    setCreateOpen(true);
  }, [activeProviders, createForm, providers]);

  const loadJobDetail = useCallback(async (job: MigrationJobItem) => {
    setDetailJob(job);
    setDetailLoading(true);
    setFailedItems([]);
    setCopiedPendingCleanup(0);
    try {
      const res = await fetch(`/api/platform/storage/migrations/${job.id}`, {
        cache: "no-store",
      });
      const data = (await res.json().catch(() => null)) as {
        error?: string;
        job?: MigrationJobItem;
        failedItems?: MigrationFailedItem[];
        copiedPendingCleanupCount?: number;
      } | null;
      if (!res.ok) {
        throw new Error(data?.error ?? "Gagal memuat detail job migrasi.");
      }
      if (data?.job) setDetailJob(data.job);
      setFailedItems(data?.failedItems ?? []);
      setCopiedPendingCleanup(data?.copiedPendingCleanupCount ?? 0);
    } catch (err) {
      notify.error(
        err instanceof Error ? err.message : "Gagal memuat detail job migrasi.",
      );
    } finally {
      setDetailLoading(false);
    }
  }, []);

  const handleCreateSubmit = useCallback(
    async (values: CreateMigrationValues) => {
      createForm.clearErrors("root.serverError");
      try {
        const res = await fetch("/api/platform/storage/migrations", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            sourceStorageId: values.sourceStorageId,
            targetStorageId: values.targetStorageId,
            filterTenantId: values.filterTenantId.trim() || null,
            normalizeKeys: values.normalizeKeys,
          }),
        });
        const data = (await res.json().catch(() => null)) as {
          error?: string;
          job?: MigrationJobItem;
        } | null;
        if (!res.ok) {
          throw new Error(data?.error ?? "Gagal membuat job migrasi.");
        }
        setCreateOpen(false);
        notify.success(
          `Job migrasi dibuat (${formatNumber(data?.job?.totalCount ?? 0)} aset media).`,
        );
        await onRefresh();
      } catch (err) {
        const message =
          err instanceof Error ? err.message : "Gagal membuat job migrasi.";
        createForm.setError("root.serverError", { message });
        notify.error(message);
      }
    },
    [createForm, onRefresh],
  );

  const runJobLoop = useCallback(
    async (job: MigrationJobItem) => {
      if (runningJobId) return;
      stopRef.current[job.id] = false;
      setRunningJobId(job.id);
      let emptyStepCount = 0;
      let hitBusyLimit = false;
      try {
        while (mountedRef.current && !stopRef.current[job.id]) {
          const res = await fetch(`/api/platform/storage/migrations/${job.id}/step`, {
            method: "POST",
          });
          const data = (await res.json().catch(() => null)) as {
            ok?: boolean;
            error?: string;
            processed?: number;
            done?: boolean;
            job?: MigrationJobItem;
          } | null;
          if (!res.ok) {
            throw new Error(data?.error ?? "Gagal menjalankan batch migrasi.");
          }
          if (data?.job && detailJob?.id === job.id) {
            setDetailJob(data.job);
          }
          if (data?.done) {
            notify.success("Migrasi batch selesai.");
            break;
          }
          if ((data?.processed ?? 0) === 0) {
            emptyStepCount += 1;
            if (emptyStepCount >= MAX_EMPTY_STEPS) {
              hitBusyLimit = true;
              notify.info("Job sedang diproses oleh sesi lain.");
              break;
            }
            await new Promise((r) => setTimeout(r, EMPTY_STEP_DELAY_MS));
          } else {
            emptyStepCount = 0;
          }
          await onRefresh();
        }
        if (!hitBusyLimit) {
          await onRefresh();
        }
      } catch (err) {
        notify.error(
          err instanceof Error ? err.message : "Gagal menjalankan batch migrasi.",
        );
      } finally {
        if (mountedRef.current) {
          setRunningJobId(null);
        }
      }
    },
    [detailJob, onRefresh, runningJobId],
  );

  const handlePause = useCallback(
    async (job: MigrationJobItem) => {
      stopRef.current[job.id] = true;
      setBusyAction(`pause:${job.id}`);
      try {
        const res = await fetch(
          `/api/platform/storage/migrations/${job.id}/action`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "pause" }),
          },
        );
        const data = (await res.json().catch(() => null)) as { error?: string } | null;
        if (!res.ok) {
          throw new Error(data?.error ?? "Gagal menjeda job migrasi.");
        }
        notify.info("Job migrasi dijeda.");
        await onRefresh();
      } catch (err) {
        notify.error(
          err instanceof Error ? err.message : "Gagal menjeda job migrasi.",
        );
      } finally {
        setBusyAction(null);
      }
    },
    [onRefresh],
  );

  const handleResume = useCallback(
    async (job: MigrationJobItem) => {
      setBusyAction(`resume:${job.id}`);
      try {
        const res = await fetch(
          `/api/platform/storage/migrations/${job.id}/action`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "resume" }),
          },
        );
        const data = (await res.json().catch(() => null)) as { error?: string } | null;
        if (!res.ok) {
          throw new Error(data?.error ?? "Gagal melanjutkan job migrasi.");
        }
        await onRefresh();
        void runJobLoop(job);
      } catch (err) {
        notify.error(
          err instanceof Error ? err.message : "Gagal melanjutkan job migrasi.",
        );
      } finally {
        setBusyAction(null);
      }
    },
    [onRefresh, runJobLoop],
  );

  const handleRetryFailed = useCallback(
    async (job: MigrationJobItem) => {
      setBusyAction(`retry:${job.id}`);
      try {
        const res = await fetch(
          `/api/platform/storage/migrations/${job.id}/action`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "retry_failed" }),
          },
        );
        const data = (await res.json().catch(() => null)) as { error?: string } | null;
        if (!res.ok) {
          throw new Error(data?.error ?? "Gagal mereset item gagal.");
        }
        notify.success("Item gagal dikembalikan ke antrean. Siap dijalankan ulang.");
        await onRefresh();
        if (detailJob?.id === job.id) {
          setFailedItems([]);
        }
      } catch (err) {
        notify.error(
          err instanceof Error ? err.message : "Gagal mereset item gagal.",
        );
      } finally {
        setBusyAction(null);
      }
    },
    [detailJob, onRefresh],
  );

  const handleConfirmCancel = useCallback(async () => {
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
    const data = (await res.json().catch(() => null)) as { error?: string } | null;
    if (!res.ok) {
      throw new Error(data?.error ?? "Gagal membatalkan job migrasi.");
    }
    notify.success("Job migrasi dibatalkan. File yang sudah tersalin tetap aman.");
    setCancelTarget(null);
    await onRefresh();
  }, [cancelTarget, onRefresh]);

  const handleConfirmCleanup = useCallback(async () => {
    if (!cleanupTarget) return;
    const job = cleanupTarget;
    setCleanupTarget(null);
    setBusyAction(`cleanup:${job.id}`);
    let totalDeleted = 0;
    let remaining = 1;
    let stuckCount = 0;
    let chunks = 0;
    try {
      while (remaining > 0 && mountedRef.current && chunks < MAX_CLEANUP_CHUNKS) {
        chunks += 1;
        const res = await fetch(
          `/api/platform/storage/migrations/${job.id}/action`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "cleanup_source" }),
          },
        );
        const data = (await res.json().catch(() => null)) as {
          error?: string;
          deletedCount?: number;
          remainingToClean?: number;
          stuckCount?: number;
        } | null;
        if (!res.ok) {
          throw new Error(data?.error ?? "Gagal membersihkan file sumber.");
        }
        const batchDeleted = data?.deletedCount ?? 0;
        remaining = data?.remainingToClean ?? 0;
        stuckCount = data?.stuckCount ?? 0;
        totalDeleted += batchDeleted;
        if (batchDeleted === 0 || (remaining === 0 && stuckCount > 0)) {
          break;
        }
        if (remaining > 0) {
          await new Promise((r) => setTimeout(r, CLEANUP_DELAY_MS));
        }
      }
      if (stuckCount > 0) {
        notify.warning(
          `Cleanup selesai sebagian: ${formatNumber(totalDeleted)} file dihapus, ${formatNumber(stuckCount)} item tertahan/perlu dicek.`,
        );
      } else if (remaining > 0) {
        notify.warning(
          `Cleanup dihentikan sementara (${formatNumber(totalDeleted)} file dihapus, ${formatNumber(remaining)} tersisa).`,
        );
      } else {
        notify.success(
          `Cleanup selesai: ${formatNumber(totalDeleted)} file sumber dihapus.`,
        );
      }
      await onRefresh();
    } catch (err) {
      notify.error(
        err instanceof Error ? err.message : "Gagal membersihkan file sumber.",
      );
    } finally {
      setBusyAction(null);
    }
  }, [cleanupTarget, onRefresh]);

  const filteredJobs = useMemo(() => {
    const q = searchInput.trim().toLowerCase();
    return jobs.filter((job) => {
      if (statusFilter !== "all" && job.status !== statusFilter) return false;
      if (!q) return true;
      const srcName = (providerMap.get(job.sourceStorageId)?.name ?? "").toLowerCase();
      const dstName = (providerMap.get(job.targetStorageId)?.name ?? "").toLowerCase();
      return (
        job.id.toLowerCase().includes(q) ||
        srcName.includes(q) ||
        dstName.includes(q) ||
        (job.filterTenantId ?? "").toLowerCase().includes(q)
      );
    });
  }, [jobs, providerMap, searchInput, statusFilter]);

  const hasActiveFilters = searchInput.trim() !== "" || statusFilter !== "all";

  const handleResetFilters = useCallback(() => {
    setSearchInput("");
    setStatusFilter("all");
  }, []);

  const columns = useMemo<DataTableColumnDef<MigrationJobItem>[]>(
    () => [
      {
        id: "route",
        header: "Sumber → Tujuan",
        cell: ({ row }) => {
          const j = row.original;
          const src = providerMap.get(j.sourceStorageId)?.name ?? j.sourceStorageId.slice(0, 8);
          const dst = providerMap.get(j.targetStorageId)?.name ?? j.targetStorageId.slice(0, 8);
          return (
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5 text-xs font-medium text-fg">
                <span className="truncate">{src}</span>
                <ArrowRight size={12} className="shrink-0 text-fg-muted" />
                <span className="truncate">{dst}</span>
              </div>
              <div className="mt-0.5 flex flex-wrap items-center gap-2 font-mono text-[11px] text-fg-muted">
                <span>{j.id.slice(0, 13)}…</span>
                {j.filterTenantId ? <span>tenant: {j.filterTenantId}</span> : null}
                {j.normalizeKeys ? <span>kanonis</span> : null}
              </div>
            </div>
          );
        },
        meta: {
          exportHeader: "Sumber → Tujuan",
          exportValue: (j) =>
            `${providerMap.get(j.sourceStorageId)?.name ?? j.sourceStorageId} -> ${providerMap.get(j.targetStorageId)?.name ?? j.targetStorageId}`,
        },
      },
      {
        accessorKey: "status",
        header: ({ column }) => <DataTableColumnHeader column={column} title="Status" />,
        cell: ({ row }) => {
          const meta = STATUS_META[row.original.status];
          return <Badge tone={meta.tone}>{meta.label}</Badge>;
        },
        meta: {
          exportHeader: "Status",
          exportValue: (j) => STATUS_META[j.status].label,
        },
      },
      {
        id: "progress",
        header: "Progres",
        cell: ({ row }) => {
          const j = row.original;
          const done = j.copiedCount + j.skippedCount + j.failedCount;
          const pct = j.totalCount > 0 ? Math.min(100, Math.round((done / j.totalCount) * 100)) : 0;
          return (
            <div className="w-[180px] space-y-1">
              <div className="flex justify-between font-mono text-[11px] tabular-nums text-fg-muted">
                <span>
                  {formatNumber(done)} / {formatNumber(j.totalCount)}
                </span>
                <span>{pct}%</span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-surface-2">
                <div
                  className={`h-full transition-all ${
                    j.failedCount > 0 ? "bg-amber-500" : "bg-emerald-600"
                  }`}
                  style={{ width: `${pct}%` }}
                />
              </div>
              <div className="text-[11px] tabular-nums text-fg-muted">
                {formatBytes(j.copiedBytes)}
                {j.failedCount > 0 ? (
                  <span className="ml-1.5 font-medium text-rose-700">
                    · {formatNumber(j.failedCount)} gagal
                  </span>
                ) : null}
              </div>
            </div>
          );
        },
        meta: {
          exportHeader: "Progres",
          exportValue: (j) =>
            `${j.copiedCount + j.skippedCount + j.failedCount}/${j.totalCount}`,
        },
      },
      {
        accessorKey: "sourceCleanedAt",
        header: "File Sumber",
        cell: ({ row }) =>
          row.original.sourceCleanedAt ? (
            <Badge tone="success">Dibersihkan</Badge>
          ) : (
            <span className="text-xs text-fg-muted">Utuh</span>
          ),
        meta: {
          exportHeader: "File Sumber",
          exportValue: (j) => (j.sourceCleanedAt ? "Dibersihkan" : "Utuh"),
        },
      },
      {
        accessorKey: "createdAt",
        header: ({ column }) => <DataTableColumnHeader column={column} title="Dibuat" />,
        cell: ({ row }) => (
          <span className="whitespace-nowrap text-xs text-fg-muted">
            {formatDateTime(row.original.createdAt)}
          </span>
        ),
        meta: {
          exportHeader: "Dibuat",
          exportValue: (j) => formatDateTime(j.createdAt),
        },
      },
      {
        id: "actions",
        header: "Aksi",
        enableSorting: false,
        enableHiding: false,
        meta: { align: "right", exportable: false },
        cell: ({ row }) => {
          const j = row.original;
          const isLoopRunning = runningJobId === j.id;
          const canRun =
            !isLoopRunning && (j.status === "pending" || j.status === "running");
          const canResume = !isLoopRunning && j.status === "paused";
          const canPause = isLoopRunning || j.status === "running" || j.status === "pending";
          const canRetry =
            j.status === "completed_with_errors" && j.failedCount > 0 && !isLoopRunning;
          const canCancel =
            !isLoopRunning &&
            (j.status === "pending" || j.status === "paused");
          const canCleanup =
            j.status === "completed" &&
            j.failedCount === 0 &&
            !j.sourceCleanedAt &&
            !isLoopRunning;

          return (
            <div className="flex flex-wrap items-center justify-end gap-1">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => void loadJobDetail(j)}
                title="Detail & item gagal"
              >
                <Eye size={14} />
              </Button>
              {canRun ? (
                <Button
                  size="sm"
                  disabled={runningJobId !== null}
                  onClick={() => void runJobLoop(j)}
                >
                  <Play size={14} weight="fill" />
                  Jalankan
                </Button>
              ) : null}
              {canResume ? (
                <Button
                  size="sm"
                  loading={busyAction === `resume:${j.id}`}
                  disabled={runningJobId !== null}
                  onClick={() => void handleResume(j)}
                >
                  <Play size={14} weight="fill" />
                  Lanjutkan
                </Button>
              ) : null}
              {canPause ? (
                <Button
                  variant="outline"
                  size="sm"
                  loading={busyAction === `pause:${j.id}`}
                  onClick={() => void handlePause(j)}
                >
                  <Pause size={14} />
                  Jeda
                </Button>
              ) : null}
              {canRetry ? (
                <Button
                  variant="outline"
                  size="sm"
                  loading={busyAction === `retry:${j.id}`}
                  onClick={() => void handleRetryFailed(j)}
                >
                  <ArrowCounterClockwise size={14} />
                  Retry
                </Button>
              ) : null}
              {canCleanup ? (
                <Button
                  variant="outline"
                  size="sm"
                  loading={busyAction === `cleanup:${j.id}`}
                  onClick={() => setCleanupTarget(j)}
                  className="text-amber-800 hover:bg-amber-50"
                >
                  <Broom size={14} />
                  Bersihkan Sumber
                </Button>
              ) : null}
              {canCancel ? (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setCancelTarget(j)}
                  title="Batalkan job"
                  className="text-rose-700 hover:bg-rose-50 hover:text-rose-800"
                >
                  <Stop size={14} />
                </Button>
              ) : null}
            </div>
          );
        },
      },
    ],
    [
      busyAction,
      handlePause,
      handleResume,
      handleRetryFailed,
      loadJobDetail,
      providerMap,
      runJobLoop,
      runningJobId,
    ],
  );

  const createServerError = createForm.formState.errors.root?.serverError?.message;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-fg-muted">
          Migrasi berjalan per batch (maks 10 objek / 20 MB) dengan prinsip{" "}
          <strong>copy → verify HEAD → flip pointer</strong>. File sumber tetap aman
          sampai Anda menekan <strong>Bersihkan Sumber</strong>.
        </p>
        <Button
          size="sm"
          disabled={providers.length < 2}
          onClick={openCreateDialog}
          title={
            providers.length < 2
              ? "Tambahkan minimal 2 provider storage untuk menjalankan migrasi"
              : undefined
          }
        >
          <Plus size={14} weight="bold" />
          Buat Job Migrasi
        </Button>
      </div>

      <DataTable
        tableId="platform-storage-migrations"
        mode="client"
        data={filteredJobs}
        columns={columns}
        getRowId={(row) => row.id}
        exportFilename="platform-storage-migrations"
        exportSheetName="StorageMigrations"
        loading={loading}
        onRetry={() => void onRefresh()}
        onRefresh={() => void onRefresh()}
        lastUpdated={lastUpdated}
        searchValue={searchInput}
        onSearchChange={setSearchInput}
        searchPlaceholder="Cari ID job, provider, atau tenant…"
        hasActiveFilters={hasActiveFilters}
        onResetFilters={handleResetFilters}
        filterControls={
          <Select
            aria-label="Filter status job migrasi"
            value={statusFilter}
            onChange={(e) =>
              setStatusFilter(e.target.value as "all" | MigrationStatus)
            }
            className="w-[170px]"
          >
            <option value="all">Semua status</option>
            <option value="pending">Menunggu</option>
            <option value="running">Berjalan</option>
            <option value="paused">Dijeda</option>
            <option value="completed">Selesai</option>
            <option value="completed_with_errors">Selesai (Error)</option>
            <option value="cancelled">Dibatalkan</option>
          </Select>
        }
        emptyTitle="Belum ada job migrasi"
        emptyDescription="Buat job migrasi untuk menyalin aset media dari provider lama ke provider baru."
        emptyAction={
          !hasActiveFilters && providers.length >= 2 ? (
            <Button size="sm" onClick={openCreateDialog}>
              <Plus size={14} weight="bold" />
              Buat Job Migrasi
            </Button>
          ) : undefined
        }
        renderMobileCard={(j) => {
          const meta = STATUS_META[j.status];
          const done = j.copiedCount + j.skippedCount + j.failedCount;
          const pct = j.totalCount > 0 ? Math.min(100, Math.round((done / j.totalCount) * 100)) : 0;
          return (
            <div className="space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 text-xs font-medium text-fg">
                  <div>{providerMap.get(j.sourceStorageId)?.name ?? j.sourceStorageId}</div>
                  <div className="text-fg-muted">
                    → {providerMap.get(j.targetStorageId)?.name ?? j.targetStorageId}
                  </div>
                </div>
                <Badge tone={meta.tone}>{meta.label}</Badge>
              </div>
              <div className="space-y-1">
                <div className="flex justify-between font-mono text-[11px] tabular-nums text-fg-muted">
                  <span>
                    {formatNumber(done)} / {formatNumber(j.totalCount)}
                  </span>
                  <span>{pct}%</span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-surface-2">
                  <div
                    className={`h-full ${j.failedCount > 0 ? "bg-amber-500" : "bg-emerald-600"}`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5 border-t border-line-soft pt-2.5">
                <Button variant="ghost" size="sm" onClick={() => void loadJobDetail(j)}>
                  <Eye size={14} />
                  Detail
                </Button>
                {runningJobId !== j.id && (j.status === "pending" || j.status === "running") ? (
                  <Button size="sm" onClick={() => void runJobLoop(j)}>
                    <Play size={14} weight="fill" />
                    Jalankan
                  </Button>
                ) : null}
              </div>
            </div>
          );
        }}
      />

      {/* CREATE JOB DIALOG */}
      <FormDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        form={createForm}
        title="Buat Job Migrasi Batch"
        description="Snapshot aset media akan dibuat dari provider sumber tanpa menghapus file asli."
        size="md"
        submitLabel="Buat Job"
        onSubmit={handleCreateSubmit}
      >
        {createServerError ? <ErrorBanner message={createServerError} /> : null}

        <FormField name="sourceStorageId" label="Storage Sumber" required>
          <FormSelect name="sourceStorageId">
            <option value="">Pilih sumber…</option>
            {providers.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({formatNumber(p.assetCount ?? 0)} aset)
              </option>
            ))}
          </FormSelect>
        </FormField>

        <FormField name="targetStorageId" label="Storage Tujuan (Aktif)" required>
          <FormSelect name="targetStorageId">
            <option value="">Pilih tujuan…</option>
            {activeProviders.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
                {p.isDefault ? " (Default)" : ""}
              </option>
            ))}
          </FormSelect>
        </FormField>

        <FormField
          name="filterTenantId"
          label="Filter Tenant ID (Opsional)"
          hint="Kosongkan untuk memigrasikan aset seluruh tenant."
        >
          <FormInput
            name="filterTenantId"
            placeholder="UUID tenant tertentu (opsional)"
            className="font-mono text-xs"
          />
        </FormField>

        <FormSwitch
          name="normalizeKeys"
          label="Rapikan struktur folder kanonis (tenants/<tenantId>/<module>/<YYYY-MM>/...)"
        />
      </FormDialog>

      {/* DETAIL DIALOG */}
      <Dialog
        open={detailJob !== null}
        onOpenChange={(open) => {
          if (!open) setDetailJob(null);
        }}
        title="Detail Job Migrasi"
        description={detailJob ? `Job ID: ${detailJob.id}` : undefined}
        size="lg"
      >
        {detailJob ? (
          <div className="space-y-4">
            <dl className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
              <div>
                <dt className="text-fg-muted">Status</dt>
                <dd className="mt-1">
                  <Badge tone={STATUS_META[detailJob.status].tone}>
                    {STATUS_META[detailJob.status].label}
                  </Badge>
                </dd>
              </div>
              <div>
                <dt className="text-fg-muted">Disalin</dt>
                <dd className="mt-1 bk-tabular font-semibold text-emerald-700">
                  {formatNumber(detailJob.copiedCount)} ({formatBytes(detailJob.copiedBytes)})
                </dd>
              </div>
              <div>
                <dt className="text-fg-muted">Dilewati</dt>
                <dd className="mt-1 bk-tabular font-semibold text-fg">
                  {formatNumber(detailJob.skippedCount)}
                </dd>
              </div>
              <div>
                <dt className="text-fg-muted">Gagal</dt>
                <dd className="mt-1 bk-tabular font-semibold text-rose-700">
                  {formatNumber(detailJob.failedCount)}
                </dd>
              </div>
              <div>
                <dt className="text-fg-muted">Menunggu Cleanup</dt>
                <dd className="mt-1 bk-tabular text-fg">
                  {formatNumber(copiedPendingCleanup)}
                </dd>
              </div>
              <div>
                <dt className="text-fg-muted">Normalisasi Key</dt>
                <dd className="mt-1 text-fg">
                  {detailJob.normalizeKeys ? "Ya (kanonis)" : "Tidak"}
                </dd>
              </div>
              <div className="col-span-2">
                <dt className="text-fg-muted">Dibuat / Selesai</dt>
                <dd className="mt-1 text-fg">
                  {formatDateTime(detailJob.createdAt)}
                  {detailJob.finishedAt ? ` → ${formatDateTime(detailJob.finishedAt)}` : ""}
                </dd>
              </div>
            </dl>

            {detailJob.lastError ? (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                <WarningCircle size={14} className="mr-1 inline" />
                {detailJob.lastError}
              </div>
            ) : null}

            {detailLoading ? (
              <p className="text-xs text-fg-muted">Memuat detail item…</p>
            ) : failedItems.length > 0 ? (
              <div className="space-y-2">
                <h4 className="text-xs font-semibold text-fg">
                  Daftar Item Gagal ({formatNumber(failedItems.length)})
                </h4>
                <div className="max-h-60 overflow-auto rounded-lg border border-line">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-line bg-surface-2 text-fg-muted">
                      <tr>
                        <th className="px-3 py-2 font-medium">Aset / Key Sumber</th>
                        <th className="px-3 py-2 font-medium">Ukuran</th>
                        <th className="px-3 py-2 font-medium">Error</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line-soft">
                      {failedItems.map((item) => (
                        <tr key={item.id}>
                          <td className="px-3 py-2 font-mono text-[11px] text-fg">
                            {item.sourceKey}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2 bk-tabular text-fg-muted">
                            {formatBytes(item.sizeBytes)}
                          </td>
                          <td className="px-3 py-2 text-rose-700">
                            {item.error || "Unknown error"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : (
              <p className="text-xs text-fg-muted">Tidak ada item gagal pada job ini.</p>
            )}
          </div>
        ) : null}
      </Dialog>

      {/* CANCEL CONFIRM */}
      <ConfirmDialog
        open={cancelTarget !== null}
        onOpenChange={(open) => {
          if (!open) setCancelTarget(null);
        }}
        title="Batalkan Job Migrasi?"
        description="Aset yang sudah berhasil disalin ke storage tujuan tetap valid dan tidak dihapus."
        confirmLabel="Batalkan Job"
        cancelLabel="Kembali"
        tone="danger"
        onConfirm={handleConfirmCancel}
      />

      {/* CLEANUP SOURCE CONFIRM */}
      <ConfirmDialog
        open={cleanupTarget !== null}
        onOpenChange={(open) => {
          if (!open) setCleanupTarget(null);
        }}
        title="Bersihkan File Sumber?"
        description="Aksi ini akan menghapus permanen salinan file lama di storage sumber setelah memverifikasi file tujuan tersedia. Tindakan tidak dapat dibatalkan."
        confirmLabel="Ya, Bersihkan Sumber"
        cancelLabel="Batal"
        tone="warning"
        onConfirm={handleConfirmCleanup}
      />
    </div>
  );
}
