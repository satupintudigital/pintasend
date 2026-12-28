"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import {
  Eye,
  Megaphone,
  PaperPlaneTilt,
  PencilSimple,
  Plus,
  Prohibit,
  Trash,
} from "@phosphor-icons/react";
import {
  DataTable,
  DataTableColumnHeader,
  type DataTableColumnDef,
} from "@/components/data-table";
import { FormDialog } from "@/components/form/FormDialog";
import { FormField, FormInput, FormTextarea } from "@/components/form/FormFields";
import { StatusBadge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Dialog } from "@/components/ui/Dialog";
import { ErrorBanner } from "@/components/ui/ErrorBanner";
import { formatDateTime, formatNumber } from "@/lib/format";
import { notify } from "@/lib/notify";

interface BroadcastRow {
  id: string;
  name: string;
  messageBody: string;
  status: string;
  targetMode: string;
  createdBy: string | null;
  scheduledAt: string | null;
  startedAt: string | null;
  completedAt: string | null;
  failReason: string | null;
  totalJobs: number;
  sentCount: number;
  failedCount: number;
  createdAt: string;
}

interface BroadcastJobRow {
  id: string;
  deviceLabel?: string | null;
  chatId?: string | null;
  status: string;
  attempts?: number;
  error?: string | null;
  sentAt?: string | null;
}

interface BroadcastDetail extends BroadcastRow {
  jobSummary: {
    pending: number;
    sending: number;
    sent: number;
    failed: number;
    skipped: number;
  };
  jobs?: BroadcastJobRow[];
}

const broadcastFormSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Nama broadcast wajib diisi")
    .max(120, "Nama maksimal 120 karakter"),
  messageBody: z
    .string()
    .trim()
    .min(1, "Isi pesan wajib diisi")
    .max(4096, "Isi pesan maksimal 4096 karakter"),
});

type BroadcastFormValues = z.infer<typeof broadcastFormSchema>;

function formatProgress(b: BroadcastRow): string {
  if (b.status === "draft") return "Belum mulai";
  const done = b.sentCount + b.failedCount;
  return `${formatNumber(done)}/${formatNumber(b.totalJobs)} selesai (${formatNumber(
    b.sentCount,
  )} terkirim, ${formatNumber(b.failedCount)} gagal)`;
}

export function BroadcastTable() {
  const [broadcasts, setBroadcasts] = useState<BroadcastRow[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [searchInput, setSearchInput] = useState("");

  // Create dialog
  const [createOpen, setCreateOpen] = useState(false);
  const createForm = useForm<BroadcastFormValues>({
    resolver: zodResolver(broadcastFormSchema),
    defaultValues: { name: "", messageBody: "" },
  });

  // Edit draft dialog
  const [editing, setEditing] = useState<BroadcastRow | null>(null);
  const editForm = useForm<BroadcastFormValues>({
    resolver: zodResolver(broadcastFormSchema),
    defaultValues: { name: "", messageBody: "" },
  });

  // Confirm dialogs
  const [startingTarget, setStartingTarget] = useState<BroadcastRow | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<BroadcastRow | null>(null);

  // Detail dialog
  const [detailOpen, setDetailOpen] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [detail, setDetail] = useState<BroadcastDetail | null>(null);

  const fetchBroadcasts = useCallback(async (opts?: { silent?: boolean }) => {
    if (!opts?.silent) {
      setLoading(true);
    }
    setError(null);
    try {
      const res = await fetch("/api/platform/broadcasts?limit=50", {
        cache: "no-store",
      });
      const data = (await res.json().catch(() => null)) as {
        broadcasts?: BroadcastRow[];
        total?: number;
        error?: string;
      } | null;
      if (!res.ok) {
        throw new Error(data?.error ?? "Gagal memuat daftar broadcast");
      }
      setBroadcasts(Array.isArray(data?.broadcasts) ? data.broadcasts : []);
      setTotal(Number(data?.total ?? 0));
      setLastUpdated(new Date());
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal memuat daftar broadcast");
    } finally {
      if (!opts?.silent) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => {
      void fetchBroadcasts();
    }, 0);
    return () => clearTimeout(t);
  }, [fetchBroadcasts]);

  const hasRunning = useMemo(
    () => broadcasts.some((b) => b.status === "running"),
    [broadcasts],
  );

  useEffect(() => {
    if (!hasRunning) return;
    const id = setInterval(() => {
      void fetchBroadcasts({ silent: true });
    }, 5000);
    return () => clearInterval(id);
  }, [hasRunning, fetchBroadcasts]);

  const filteredBroadcasts = useMemo(() => {
    const q = searchInput.trim().toLowerCase();
    if (!q) return broadcasts;
    return broadcasts.filter(
      (b) =>
        b.name.toLowerCase().includes(q) ||
        b.messageBody.toLowerCase().includes(q) ||
        b.status.toLowerCase().includes(q),
    );
  }, [broadcasts, searchInput]);

  const openCreateDialog = useCallback(() => {
    createForm.reset({ name: "", messageBody: "" });
    setCreateOpen(true);
  }, [createForm]);

  const openEditDialog = useCallback(
    (row: BroadcastRow) => {
      editForm.reset({ name: row.name, messageBody: row.messageBody });
      setEditing(row);
    },
    [editForm],
  );

  const openDetailDialog = useCallback(async (row: BroadcastRow) => {
    setDetailOpen(true);
    setDetailLoading(true);
    setDetailError(null);
    setDetail(null);
    try {
      const res = await fetch(`/api/platform/broadcasts/${row.id}`, {
        cache: "no-store",
      });
      const data = (await res.json().catch(() => null)) as {
        broadcast?: BroadcastDetail;
        error?: string;
      } | null;
      if (!res.ok || !data?.broadcast) {
        throw new Error(data?.error ?? "Gagal memuat detail broadcast");
      }
      setDetail(data.broadcast);
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Gagal memuat detail broadcast";
      setDetailError(msg);
      notify.error(msg);
    } finally {
      setDetailLoading(false);
    }
  }, []);

  const handleCreateSubmit = useCallback(
    async (values: BroadcastFormValues) => {
      createForm.clearErrors("root.serverError");
      try {
        const res = await fetch("/api/platform/broadcasts", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            name: values.name.trim(),
            messageBody: values.messageBody.trim(),
          }),
        });
        const data = (await res.json().catch(() => null)) as { error?: string } | null;
        if (!res.ok) {
          throw new Error(data?.error ?? "Gagal membuat broadcast");
        }
        createForm.reset({ name: "", messageBody: "" });
        setCreateOpen(false);
        notify.success("Broadcast draft dibuat — silakan review lalu Start.");
        await fetchBroadcasts();
      } catch (err) {
        const message = err instanceof Error ? err.message : "Gagal membuat broadcast";
        createForm.setError("root.serverError", { message });
        notify.error(message);
      }
    },
    [createForm, fetchBroadcasts],
  );

  const handleEditSubmit = useCallback(
    async (values: BroadcastFormValues) => {
      if (!editing) return;
      editForm.clearErrors("root.serverError");
      try {
        const res = await fetch(`/api/platform/broadcasts/${editing.id}`, {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            name: values.name.trim(),
            messageBody: values.messageBody.trim(),
          }),
        });
        const data = (await res.json().catch(() => null)) as { error?: string } | null;
        if (!res.ok) {
          throw new Error(data?.error ?? "Gagal memperbarui draft broadcast");
        }
        editForm.reset({ name: "", messageBody: "" });
        setEditing(null);
        notify.success("Draft broadcast berhasil diperbarui.");
        await fetchBroadcasts();
      } catch (err) {
        const message = err instanceof Error ? err.message : "Gagal memperbarui draft broadcast";
        editForm.setError("root.serverError", { message });
        notify.error(message);
      }
    },
    [editing, editForm, fetchBroadcasts],
  );

  const handleConfirmStart = useCallback(async () => {
    if (!startingTarget) return;
    const res = await fetch(`/api/platform/broadcasts/${startingTarget.id}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "start" }),
    });
    const data = (await res.json().catch(() => null)) as {
      jobs?: number;
      error?: string;
    } | null;
    if (!res.ok) {
      throw new Error(data?.error ?? "Gagal memulai broadcast");
    }
    const jobCount = Number(data?.jobs ?? 0);
    setStartingTarget(null);
    notify.success(`Broadcast dimulai (${formatNumber(jobCount)} perangkat sasaran).`);
    await fetchBroadcasts();
  }, [startingTarget, fetchBroadcasts]);

  const handleConfirmDeleteOrCancel = useCallback(async () => {
    if (!deleteTarget) return;
    const isDraft = deleteTarget.status === "draft";
    const res = await fetch(`/api/platform/broadcasts/${deleteTarget.id}`, {
      method: "DELETE",
    });
    const data = (await res.json().catch(() => null)) as {
      mode?: "deleted" | "cancelled";
      error?: string;
    } | null;
    if (!res.ok) {
      throw new Error(
        data?.error ?? (isDraft ? "Gagal menghapus draft broadcast" : "Gagal membatalkan broadcast"),
      );
    }
    setDeleteTarget(null);
    notify.success(
      data?.mode === "deleted"
        ? "Draft broadcast berhasil dihapus."
        : "Broadcast berhasil dibatalkan.",
    );
    await fetchBroadcasts();
  }, [deleteTarget, fetchBroadcasts]);

  const columns = useMemo<DataTableColumnDef<BroadcastRow>[]>(
    () => [
      {
        id: "name",
        accessorKey: "name",
        meta: {
          sticky: true,
          exportHeader: "Nama Broadcast",
        },
        header: ({ column }) => <DataTableColumnHeader column={column} title="Broadcast" />,
        cell: ({ row }) => {
          const b = row.original;
          return (
            <div className="min-w-[200px] max-w-md">
              <p className="font-medium text-fg">{b.name}</p>
              <p className="truncate text-xs text-fg-muted">{b.messageBody}</p>
              {b.failReason ? (
                <p className="mt-0.5 text-xs text-rose-700">{b.failReason}</p>
              ) : null}
            </div>
          );
        },
      },
      {
        id: "createdAt",
        accessorKey: "createdAt",
        meta: {
          exportHeader: "Dibuat",
          exportValue: (b) => formatDateTime(b.createdAt),
        },
        header: ({ column }) => <DataTableColumnHeader column={column} title="Dibuat" />,
        cell: ({ row }) => (
          <span className="whitespace-nowrap text-xs text-fg-muted">
            {formatDateTime(row.original.createdAt)}
          </span>
        ),
      },
      {
        id: "status",
        accessorKey: "status",
        meta: {
          exportHeader: "Status",
        },
        header: ({ column }) => <DataTableColumnHeader column={column} title="Status" />,
        cell: ({ row }) => <StatusBadge domain="broadcast" value={row.original.status} />,
      },
      {
        id: "progress",
        accessorFn: (b) => formatProgress(b),
        enableSorting: false,
        meta: {
          exportHeader: "Progres",
          exportValue: (b) => formatProgress(b),
        },
        header: "Progres",
        cell: ({ row }) => (
          <span className="bk-tabular whitespace-nowrap text-xs text-fg-muted">
            {formatProgress(row.original)}
          </span>
        ),
      },
      {
        id: "actions",
        enableSorting: false,
        enableHiding: false,
        meta: {
          exportable: false,
          align: "right",
        },
        header: "Aksi",
        cell: ({ row }) => {
          const b = row.original;
          const isDraft = b.status === "draft";
          const isCancellable = b.status === "running" || b.status === "scheduled";
          return (
            <div className="flex flex-wrap items-center justify-end gap-1.5">
              <Button
                variant="outline"
                size="sm"
                title="Detail & Ringkasan Job"
                onClick={() => void openDetailDialog(b)}
              >
                <Eye size={13} weight="bold" aria-hidden="true" />
                Detail
              </Button>
              {isDraft ? (
                <>
                  <Button
                    variant="outline"
                    size="sm"
                    title="Edit Draft"
                    onClick={() => openEditDialog(b)}
                  >
                    <PencilSimple size={13} weight="bold" aria-hidden="true" />
                    Edit
                  </Button>
                  <Button
                    variant="primary"
                    size="sm"
                    title="Mulai Broadcast"
                    onClick={() => setStartingTarget(b)}
                  >
                    <PaperPlaneTilt size={13} weight="bold" aria-hidden="true" />
                    Start
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="text-rose-700 hover:bg-rose-50 hover:text-rose-800"
                    title="Hapus Draft"
                    onClick={() => setDeleteTarget(b)}
                  >
                    <Trash size={13} weight="bold" aria-hidden="true" />
                    Hapus
                  </Button>
                </>
              ) : null}
              {isCancellable ? (
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-rose-700 hover:bg-rose-50 hover:text-rose-800"
                  title="Batalkan Broadcast"
                  onClick={() => setDeleteTarget(b)}
                >
                  <Prohibit size={13} weight="bold" aria-hidden="true" />
                  Batalkan
                </Button>
              ) : null}
            </div>
          );
        },
      },
    ],
    [openDetailDialog, openEditDialog],
  );

  const jobColumns = useMemo<DataTableColumnDef<BroadcastJobRow>[]>(
    () => [
      {
        id: "deviceLabel",
        accessorKey: "deviceLabel",
        header: "Device",
        cell: ({ row }) => (
          <span className="font-medium text-fg">{row.original.deviceLabel ?? "—"}</span>
        ),
      },
      {
        id: "chatId",
        accessorKey: "chatId",
        header: "Nomor",
        cell: ({ row }) => (
          <span className="font-mono text-xs text-fg-muted">{row.original.chatId ?? "—"}</span>
        ),
      },
      {
        id: "status",
        accessorKey: "status",
        header: "Status",
        cell: ({ row }) => <StatusBadge domain="broadcastJob" value={row.original.status} />,
      },
      {
        id: "attempts",
        accessorKey: "attempts",
        meta: { numeric: true, align: "right" },
        header: "Percobaan",
        cell: ({ row }) => (
          <span className="bk-tabular text-xs text-fg-muted">
            {formatNumber(row.original.attempts ?? 0)}
          </span>
        ),
      },
      {
        id: "error",
        accessorKey: "error",
        header: "Catatan",
        cell: ({ row }) => (
          <span className="text-xs text-rose-700">{row.original.error ?? "—"}</span>
        ),
      },
    ],
    [],
  );

  const createServerError = createForm.formState.errors.root?.serverError?.message;
  const editServerError = editForm.formState.errors.root?.serverError?.message;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs font-medium text-fg-muted">
          {formatNumber(total)} broadcast tercatat
          {hasRunning ? " · Auto-refresh aktif (5 detik)" : ""}
        </p>
        <Button variant="primary" size="sm" onClick={openCreateDialog}>
          <Plus size={14} weight="bold" aria-hidden="true" />
          Buat broadcast
        </Button>
      </div>

      <DataTable
        tableId="platform-broadcasts"
        mode="client"
        data={filteredBroadcasts}
        columns={columns}
        getRowId={(b) => b.id}
        exportFilename="platform-broadcasts"
        exportSheetName="Broadcasts"
        loading={loading}
        error={error}
        onRetry={() => void fetchBroadcasts()}
        onRefresh={() => fetchBroadcasts()}
        lastUpdated={lastUpdated}
        searchValue={searchInput}
        onSearchChange={setSearchInput}
        searchPlaceholder="Cari nama, isi pesan, atau status..."
        hasActiveFilters={Boolean(searchInput.trim())}
        onResetFilters={() => setSearchInput("")}
        renderMobileCard={(b) => {
          const isDraft = b.status === "draft";
          const isCancellable = b.status === "running" || b.status === "scheduled";
          return (
            <div className="space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate font-semibold text-fg">{b.name}</p>
                  <p className="mt-0.5 line-clamp-2 text-xs text-fg-muted">{b.messageBody}</p>
                </div>
                <StatusBadge domain="broadcast" value={b.status} />
              </div>

              {b.failReason ? (
                <p className="text-xs text-rose-700">{b.failReason}</p>
              ) : null}

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-fg-muted">
                <span>{formatDateTime(b.createdAt)}</span>
                <span className="bk-tabular">{formatProgress(b)}</span>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <Button variant="outline" size="sm" onClick={() => void openDetailDialog(b)}>
                  <Eye size={13} weight="bold" aria-hidden="true" />
                  Detail
                </Button>
                {isDraft ? (
                  <>
                    <Button variant="outline" size="sm" onClick={() => openEditDialog(b)}>
                      <PencilSimple size={13} weight="bold" aria-hidden="true" />
                      Edit
                    </Button>
                    <Button variant="primary" size="sm" onClick={() => setStartingTarget(b)}>
                      <PaperPlaneTilt size={13} weight="bold" aria-hidden="true" />
                      Start
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="text-rose-700 hover:bg-rose-50 hover:text-rose-800"
                      onClick={() => setDeleteTarget(b)}
                    >
                      <Trash size={13} weight="bold" aria-hidden="true" />
                      Hapus
                    </Button>
                  </>
                ) : null}
                {isCancellable ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="text-rose-700 hover:bg-rose-50 hover:text-rose-800"
                    onClick={() => setDeleteTarget(b)}
                  >
                    <Prohibit size={13} weight="bold" aria-hidden="true" />
                    Batalkan
                  </Button>
                ) : null}
              </div>
            </div>
          );
        }}
        emptyTitle="Belum ada broadcast"
        emptyDescription="Buat broadcast draft untuk mengirim pengumuman ke pemilik perangkat aktif."
        emptyAction={
          <Button variant="primary" size="sm" onClick={openCreateDialog}>
            <Megaphone size={14} weight="bold" aria-hidden="true" />
            Buat broadcast pertama
          </Button>
        }
      />

      {/* Create Broadcast Dialog */}
      <FormDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        form={createForm}
        title="Buat broadcast baru"
        description="Dikirim ke nomor pemilik tiap perangkat yang siap (status ready) — watermark iklan tenant tetap dihormati."
        submitLabel="Buat draft"
        onSubmit={handleCreateSubmit}
      >
        {createServerError ? <ErrorBanner message={createServerError} /> : null}
        <FormField name="name" label="Nama broadcast" required>
          <FormInput
            name="name"
            placeholder="Mis. Maintenance Server 12 Jan"
            maxLength={120}
          />
        </FormField>
        <FormField
          name="messageBody"
          label="Isi pesan"
          hint="Maksimal 4096 karakter. Draft dapat ditinjau atau diedit sebelum di-Start."
          required
        >
          <FormTextarea
            name="messageBody"
            placeholder="Tulis pengumuman platform di sini..."
            maxLength={4096}
            rows={5}
          />
        </FormField>
      </FormDialog>

      {/* Edit Draft Dialog */}
      <FormDialog
        open={editing !== null}
        onOpenChange={(open) => {
          if (!open) setEditing(null);
        }}
        form={editForm}
        title="Edit draft broadcast"
        description="Hanya broadcast berstatus draft yang dapat diubah sebelum dimulai."
        submitLabel="Simpan perubahan"
        onSubmit={handleEditSubmit}
      >
        {editServerError ? <ErrorBanner message={editServerError} /> : null}
        <FormField name="name" label="Nama broadcast" required>
          <FormInput name="name" maxLength={120} />
        </FormField>
        <FormField name="messageBody" label="Isi pesan" required>
          <FormTextarea name="messageBody" maxLength={4096} rows={5} />
        </FormField>
      </FormDialog>

      {/* Start Broadcast Confirm */}
      <ConfirmDialog
        open={startingTarget !== null}
        onOpenChange={(open) => {
          if (!open) setStartingTarget(null);
        }}
        title="Mulai Broadcast Sekarang?"
        description={
          <>
            Broadcast <strong>{startingTarget?.name}</strong> akan membuat antrean pengiriman ke
            seluruh perangkat aktif (status ready) milik tenant yang tidak ditangguhkan. Setelah
            dimulai, isi pesan tidak dapat diubah.
          </>
        }
        confirmLabel="Start Broadcast"
        tone="warning"
        onConfirm={handleConfirmStart}
      />

      {/* Delete Draft / Cancel Running Confirm */}
      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        title={
          deleteTarget?.status === "draft"
            ? "Hapus Draft Broadcast?"
            : "Batalkan Broadcast?"
        }
        description={
          deleteTarget?.status === "draft" ? (
            <>
              Draft <strong>{deleteTarget.name}</strong> akan <strong>dihapus permanen</strong>{" "}
              dari database karena belum pernah dikirim. Tindakan ini tidak dapat dibatalkan.
            </>
          ) : (
            <>
              Broadcast <strong>{deleteTarget?.name}</strong> berstatus{" "}
              <strong>{deleteTarget?.status}</strong> akan <strong>dibatalkan</strong> (soft-cancel).
              Riwayat job yang sudah terkirim tetap tersimpan.
            </>
          )
        }
        confirmLabel={deleteTarget?.status === "draft" ? "Hapus Permanen" : "Batalkan Broadcast"}
        tone="danger"
        onConfirm={handleConfirmDeleteOrCancel}
      />

      {/* Detail & Job Summary Dialog */}
      <Dialog
        open={detailOpen}
        onOpenChange={(open) => {
          setDetailOpen(open);
          if (!open) {
            setDetail(null);
            setDetailError(null);
          }
        }}
        title={detail ? detail.name : "Detail Broadcast"}
        description="Ringkasan status pengiriman dan statistik job broadcast."
        size="lg"
        footer={
          <Button variant="outline" size="sm" onClick={() => setDetailOpen(false)}>
            Tutup
          </Button>
        }
      >
        {detailLoading ? (
          <p className="py-8 text-center text-sm text-fg-muted">Memuat detail broadcast…</p>
        ) : detailError ? (
          <ErrorBanner message={detailError} />
        ) : detail ? (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge domain="broadcast" value={detail.status} />
              <span className="rounded-full border border-line bg-surface-2 px-2.5 py-0.5 text-[11px] font-medium text-fg-muted">
                Target: {detail.targetMode}
              </span>
              {detail.createdBy ? (
                <span className="text-xs text-fg-muted">Oleh: {detail.createdBy}</span>
              ) : null}
            </div>

            {detail.failReason ? <ErrorBanner message={detail.failReason} /> : null}

            <div className="rounded-xl border border-line bg-ink-2/60 p-4">
              <p className="text-xs font-medium uppercase tracking-wider text-fg-faint">
                Isi Pesan
              </p>
              <p className="mt-1.5 whitespace-pre-wrap text-sm leading-relaxed text-fg">
                {detail.messageBody}
              </p>
            </div>

            <div>
              <p className="mb-2 text-xs font-medium uppercase tracking-wider text-fg-faint">
                Ringkasan Job ({formatNumber(detail.totalJobs)} total)
              </p>
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
                <div className="rounded-xl border border-amber-300 bg-amber-50 p-3">
                  <p className="text-[11px] font-medium text-amber-900">Menunggu</p>
                  <p className="bk-tabular mt-1 text-lg font-semibold text-amber-950">
                    {formatNumber(detail.jobSummary.pending)}
                  </p>
                </div>
                <div className="rounded-xl border border-sky-200 bg-sky-50 p-3">
                  <p className="text-[11px] font-medium text-sky-800">Mengirim</p>
                  <p className="bk-tabular mt-1 text-lg font-semibold text-sky-950">
                    {formatNumber(detail.jobSummary.sending)}
                  </p>
                </div>
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3">
                  <p className="text-[11px] font-medium text-emerald-800">Terkirim</p>
                  <p className="bk-tabular mt-1 text-lg font-semibold text-emerald-950">
                    {formatNumber(detail.jobSummary.sent)}
                  </p>
                </div>
                <div className="rounded-xl border border-rose-200 bg-rose-50 p-3">
                  <p className="text-[11px] font-medium text-rose-800">Gagal</p>
                  <p className="bk-tabular mt-1 text-lg font-semibold text-rose-950">
                    {formatNumber(detail.jobSummary.failed)}
                  </p>
                </div>
                <div className="rounded-xl border border-line bg-surface-2 p-3">
                  <p className="text-[11px] font-medium text-fg-muted">Dilewati</p>
                  <p className="bk-tabular mt-1 text-lg font-semibold text-fg">
                    {formatNumber(detail.jobSummary.skipped)}
                  </p>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2 text-xs text-fg-muted sm:grid-cols-3">
              <div>
                <p className="text-fg-faint">Dibuat</p>
                <p className="text-fg">{formatDateTime(detail.createdAt)}</p>
              </div>
              <div>
                <p className="text-fg-faint">Dimulai</p>
                <p className="text-fg">{formatDateTime(detail.startedAt)}</p>
              </div>
              <div>
                <p className="text-fg-faint">Selesai</p>
                <p className="text-fg">{formatDateTime(detail.completedAt)}</p>
              </div>
            </div>

            {Array.isArray(detail.jobs) && detail.jobs.length > 0 ? (
              <div className="space-y-2">
                <p className="text-xs font-medium uppercase tracking-wider text-fg-faint">
                  Daftar Job
                </p>
                <DataTable
                  tableId="platform-broadcast-jobs"
                  mode="client"
                  data={detail.jobs}
                  columns={jobColumns}
                  getRowId={(j) => j.id}
                  exportFilename={`broadcast-${detail.id}-jobs`}
                />
              </div>
            ) : null}
          </div>
        ) : null}
      </Dialog>
    </div>
  );
}
