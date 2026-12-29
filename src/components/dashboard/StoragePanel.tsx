"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowClockwise,
  DownloadSimple,
  HardDrive,
  MagnifyingGlassPlus,
  SpinnerGap,
  Trash,
} from "@phosphor-icons/react";
import {
  DataTable,
  DataTableColumnHeader,
  type DataTableColumnDef,
} from "@/components/data-table";
import { MediaLightbox, type LightboxImageItem } from "@/components/inbox/MediaLightbox";
import { Badge, StatusBadge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Checkbox } from "@/components/ui/controls";
import { formatBytes, formatDateTime } from "@/lib/format";
import { downloadMediaToUserStorage } from "@/lib/inbox/mediaDownload";
import { notify } from "@/lib/notify";
import { getStatusMeta, type BadgeTone } from "@/lib/statusMeta";

interface StorageQuota {
  planMb: number;
  addonMb: number;
  limitMb: number;
  usedBytes: number;
  usedMb: number;
  remainingBytes: number;
  percent: number;
}

interface MediaAssetItem {
  id: string;
  r2Key: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  conversationId: string | null;
  source: string;
  createdAt: string;
}

type SortMode = "largest" | "newest" | "oldest";

interface BulkDeleteTarget {
  rows: MediaAssetItem[];
  clearSelection: () => void;
}

function fmtMb(mb: number): string {
  return `${new Intl.NumberFormat("id-ID", { maximumFractionDigits: 1 }).format(mb)} MB`;
}

function getAssetFolder(r2Key: string): string {
  const withoutTenant = r2Key.startsWith("tenants/")
    ? r2Key.replace(/^tenants\/[^/]+\//, "")
    : r2Key.includes("/")
      ? r2Key.split("/").slice(1).join("/")
      : r2Key;
  if (!withoutTenant.includes("/")) return "inbox";
  return withoutTenant.split("/").slice(0, -1).join("/") || "inbox";
}

function getChannelTypeFromKey(
  r2Key: string,
): "livechat_web" | "whatsapp_baileys" | "inbox" {
  if (/\/livechat\//i.test(r2Key)) return "livechat_web";
  if (/\/whatsapp\//i.test(r2Key)) return "whatsapp_baileys";
  return "inbox";
}

function getMimeBadgeMeta(mimeType: string): { label: string; tone: BadgeTone } {
  const mime = (mimeType || "").toLowerCase();
  if (mime.startsWith("image/")) return { label: "Gambar", tone: "info" };
  if (mime.startsWith("video/")) return { label: "Video", tone: "accent" };
  if (mime.startsWith("audio/")) return { label: "Audio", tone: "warning" };
  if (mime === "application/pdf") return { label: "PDF", tone: "danger" };
  if (
    mime.includes("word") ||
    mime.includes("document") ||
    mime.includes("spreadsheet") ||
    mime.includes("excel") ||
    mime.includes("presentation") ||
    mime.includes("powerpoint") ||
    mime.startsWith("text/") ||
    mime === "application/csv" ||
    mime === "application/json"
  ) {
    return { label: "Dokumen", tone: "success" };
  }
  return { label: "File", tone: "neutral" };
}

export function StoragePanel() {
  const [quota, setQuota] = useState<StorageQuota | null>(null);
  const [assets, setAssets] = useState<MediaAssetItem[]>([]);
  const [autoCleanup, setAutoCleanup] = useState(false);
  const [sort, setSort] = useState<SortMode>("newest");
  const [loading, setLoading] = useState(true);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [cleaning, setCleaning] = useState(false);
  const [savingSetting, setSavingSetting] = useState(false);
  const [error, setError] = useState("");
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [dirHandle, setDirHandle] = useState<FileSystemDirectoryHandle | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<MediaAssetItem | null>(null);
  const [bulkDeleteTarget, setBulkDeleteTarget] = useState<BulkDeleteTarget | null>(null);
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const [cleanupConfirmOpen, setCleanupConfirmOpen] = useState(false);

  const load = useCallback(async (sortMode: SortMode, silent = false) => {
    if (!silent) setLoading(true);
    setError("");
    try {
      const res = await fetch(`/api/storage?sort=${sortMode}`);
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        data?: { quota: StorageQuota; assets: MediaAssetItem[]; autoCleanup: boolean };
      };
      if (!res.ok || !json.ok || !json.data) {
        throw new Error(json.error ?? "Gagal memuat storage");
      }
      setQuota(json.data.quota);
      setAssets(json.data.assets);
      setAutoCleanup(json.data.autoCleanup);
      setLastUpdated(new Date());
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Gagal memuat storage";
      setError(msg);
      notify.error("Gagal memuat storage", msg);
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => void load(sort), 0);
    return () => clearTimeout(t);
  }, [load, sort]);

  const handleOpenPreview = useCallback(
    (asset: MediaAssetItem) => {
      const imgList = assets.filter((x) => x.mimeType.startsWith("image/"));
      const idx = imgList.findIndex((x) => x.id === asset.id);
      if (idx >= 0) setLightboxIndex(idx);
    },
    [assets],
  );

  const handleDownloadAsset = useCallback(
    async (asset: MediaAssetItem) => {
      setDownloadingId(asset.id);
      try {
        const res = await downloadMediaToUserStorage(
          {
            url: `/api/media/a/${asset.id}`,
            originalName: asset.filename,
            mimetype: asset.mimeType,
            createdAt: asset.createdAt,
            channelType: getChannelTypeFromKey(asset.r2Key),
          },
          { directoryHandle: dirHandle },
        );
        if (res.ok) {
          notify.success("File berhasil diunduh", res.displayPath);
        } else {
          notify.error("Gagal mengunduh file", res.error || "Terjadi kesalahan saat mengunduh.");
        }
      } catch (e) {
        const msg = e instanceof Error ? e.message : "Gagal mengunduh file";
        notify.error("Gagal mengunduh file", msg);
      } finally {
        setDownloadingId(null);
      }
    },
    [dirHandle],
  );

  async function handleConfirmDeleteAsset() {
    if (!deleteTarget) return;
    const asset = deleteTarget;
    setBusyId(asset.id);
    try {
      const res = await fetch(`/api/storage/${encodeURIComponent(asset.id)}`, {
        method: "DELETE",
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(json.error ?? "Gagal menghapus file");
      notify.success("File dihapus", `"${asset.filename}" telah dihapus dari storage.`);
      setDeleteTarget(null);
      await load(sort, true);
    } finally {
      setBusyId(null);
    }
  }

  async function handleConfirmBulkDelete() {
    if (!bulkDeleteTarget || bulkDeleteTarget.rows.length === 0) return;
    const { rows, clearSelection } = bulkDeleteTarget;
    setBulkDeleting(true);
    try {
      const results = await Promise.allSettled(
        rows.map(async (asset) => {
          const res = await fetch(`/api/storage/${encodeURIComponent(asset.id)}`, {
            method: "DELETE",
          });
          const json = (await res.json().catch(() => ({}))) as { error?: string };
          if (!res.ok) throw new Error(json.error ?? `Gagal menghapus ${asset.filename}`);
          return asset.id;
        }),
      );
      const succeeded = results.filter((r) => r.status === "fulfilled").length;
      const failed = results.length - succeeded;

      if (succeeded > 0 && failed === 0) {
        notify.success(
          `${succeeded} file dihapus`,
          "Semua file terpilih berhasil dihapus dari storage.",
        );
      } else if (succeeded > 0 && failed > 0) {
        notify.warning(
          `${succeeded} dihapus, ${failed} gagal`,
          "Sebagian file gagal dihapus. Silakan muat ulang dan coba lagi.",
        );
      } else {
        throw new Error(`Gagal menghapus ${failed} file terpilih.`);
      }

      clearSelection();
      setBulkDeleteTarget(null);
      await load(sort, true);
    } finally {
      setBulkDeleting(false);
    }
  }

  async function handleConfirmCleanup() {
    setCleaning(true);
    try {
      const res = await fetch("/api/storage", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "cleanup", olderThanDays: 90 }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        error?: string;
        data?: { deletedCount: number; freedBytes: number };
      };
      if (!res.ok) throw new Error(json.error ?? "Gagal membersihkan media");
      const d = json.data ?? { deletedCount: 0, freedBytes: 0 };
      if (d.deletedCount > 0) {
        notify.success(
          "Pembersihan selesai",
          `${d.deletedCount} file dihapus (${formatBytes(d.freedBytes)} dibebaskan).`,
        );
      } else {
        notify.info("Tidak ada file lama", "Tidak ada media lebih dari 90 hari.");
      }
      setCleanupConfirmOpen(false);
      await load(sort, true);
    } finally {
      setCleaning(false);
    }
  }

  async function toggleAutoCleanup(next: boolean) {
    setSavingSetting(true);
    try {
      const res = await fetch("/api/storage", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ autoCleanup: next }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(json.error ?? "Gagal menyimpan pengaturan");
      setAutoCleanup(next);
      notify.success(
        next ? "Auto-cleanup diaktifkan" : "Auto-cleanup dimatikan",
        next ? "Media > 90 hari akan dibersihkan otomatis." : undefined,
      );
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Gagal menyimpan pengaturan";
      notify.error("Gagal menyimpan pengaturan", msg);
    } finally {
      setSavingSetting(false);
    }
  }

  const columns = useMemo<DataTableColumnDef<MediaAssetItem>[]>(
    () => [
      {
        accessorKey: "filename",
        meta: {
          exportHeader: "Nama File",
          sticky: true,
          exportValue: (row) => row.filename,
        },
        header: ({ column }) => <DataTableColumnHeader column={column} title="Nama File" />,
        cell: ({ row }) => {
          const asset = row.original;
          return (
            <div className="max-w-[260px]" title={asset.filename}>
              <div className="truncate font-medium text-fg">{asset.filename}</div>
              <div className="truncate font-mono text-[10px] text-fg-faint">
                {getAssetFolder(asset.r2Key)}
              </div>
            </div>
          );
        },
      },
      {
        accessorKey: "mimeType",
        meta: {
          exportHeader: "Tipe",
          exportValue: (row) => getMimeBadgeMeta(row.mimeType).label,
        },
        header: ({ column }) => <DataTableColumnHeader column={column} title="Tipe" />,
        cell: ({ row }) => {
          const meta = getMimeBadgeMeta(row.original.mimeType);
          return (
            <span title={row.original.mimeType}>
              <Badge tone={meta.tone}>{meta.label}</Badge>
            </span>
          );
        },
      },
      {
        accessorKey: "sizeBytes",
        meta: {
          exportHeader: "Ukuran",
          numeric: true,
          align: "right",
          exportValue: (row) => formatBytes(row.sizeBytes),
        },
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title="Ukuran" align="right" />
        ),
        cell: ({ row }) => (
          <span className="font-mono text-xs text-fg-muted">
            {formatBytes(row.original.sizeBytes)}
          </span>
        ),
      },
      {
        accessorKey: "source",
        meta: {
          exportHeader: "Sumber",
          exportValue: (row) => getStatusMeta("storageSource", row.source).label,
        },
        header: ({ column }) => <DataTableColumnHeader column={column} title="Sumber" />,
        cell: ({ row }) => <StatusBadge domain="storageSource" value={row.original.source} />,
      },
      {
        accessorKey: "createdAt",
        meta: {
          exportHeader: "Dibuat",
          exportValue: (row) => formatDateTime(row.createdAt),
        },
        header: ({ column }) => <DataTableColumnHeader column={column} title="Dibuat" />,
        cell: ({ row }) => (
          <span className="whitespace-nowrap text-xs text-fg-muted">
            {formatDateTime(row.original.createdAt)}
          </span>
        ),
      },
      {
        id: "actions",
        enableSorting: false,
        enableHiding: false,
        meta: { exportable: false, align: "right" },
        header: () => <span className="sr-only">Aksi</span>,
        cell: ({ row }) => {
          const asset = row.original;
          return (
            <div className="inline-flex items-center justify-end gap-1.5">
              {asset.mimeType.startsWith("image/") ? (
                <button
                  type="button"
                  onClick={() => handleOpenPreview(asset)}
                  title="Pratinjau gambar"
                  className="inline-flex items-center gap-1 rounded-lg border border-line bg-ink-2 px-2 py-1 text-[11px] font-medium text-fg transition-colors hover:border-accent hover:text-accent-bright"
                >
                  <MagnifyingGlassPlus size={12} />
                  Lihat
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => void handleDownloadAsset(asset)}
                disabled={downloadingId === asset.id}
                title="Unduh file"
                className="inline-flex items-center gap-1 rounded-lg border border-line bg-ink-2 px-2 py-1 text-[11px] font-medium text-fg transition-colors hover:border-accent hover:text-accent-bright disabled:opacity-50"
              >
                {downloadingId === asset.id ? (
                  <SpinnerGap size={11} className="animate-spin" />
                ) : (
                  <DownloadSimple size={11} />
                )}
                Unduh
              </button>
              <button
                type="button"
                onClick={() => setDeleteTarget(asset)}
                disabled={busyId === asset.id}
                className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2 py-1 text-[11px] font-semibold text-rose-700 transition-colors hover:bg-rose-100 disabled:opacity-50"
              >
                {busyId === asset.id ? (
                  <SpinnerGap size={11} className="animate-spin" />
                ) : (
                  <Trash size={11} />
                )}
                Hapus
              </button>
            </div>
          );
        },
      },
    ],
    [busyId, downloadingId, handleDownloadAsset, handleOpenPreview],
  );

  const lightboxItems = useMemo<LightboxImageItem[]>(
    () =>
      assets
        .filter((x) => x.mimeType.startsWith("image/"))
        .map((x) => ({
          id: x.id,
          url: `/api/media/a/${x.id}`,
          title: x.filename,
          caption: x.filename,
          createdAt: x.createdAt,
          mimetype: x.mimeType,
          mediaType: "image",
          channelType: getChannelTypeFromKey(x.r2Key),
        })),
    [assets],
  );

  const pct = quota?.percent ?? 0;
  const barColor = pct >= 90 ? "bg-rose-500" : pct >= 75 ? "bg-amber-500" : "bg-accent";

  const bulkDeleteSize = bulkDeleteTarget
    ? bulkDeleteTarget.rows.reduce((sum, item) => sum + item.sizeBytes, 0)
    : 0;

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-line bg-surface p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-accent/20 bg-accent/5 text-accent-bright">
              <HardDrive size={20} />
            </span>
            <div>
              <p className="text-sm font-semibold text-fg">Pemakaian Storage Media (R2)</p>
              <p className="text-xs text-fg-muted">
                {quota
                  ? `${fmtMb(quota.usedMb)} / ${fmtMb(quota.limitMb)} (${quota.percent.toFixed(1)}%)`
                  : loading
                    ? "Memuat..."
                    : "—"}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              loading={loading}
              onClick={() => void load(sort)}
            >
              {!loading ? <ArrowClockwise size={13} /> : null}
              Muat ulang
            </Button>
            <Button
              variant="outline"
              size="sm"
              loading={cleaning}
              onClick={() => setCleanupConfirmOpen(true)}
            >
              {!cleaning ? <Trash size={13} /> : null}
              Bersihkan media &gt; 90 hari
            </Button>
          </div>
        </div>

        {quota ? (
          <>
            <div className="mt-4 h-3 overflow-hidden rounded-full bg-surface-2">
              <div
                className={`h-full rounded-full transition-all ${barColor}`}
                style={{ width: `${Math.min(100, Math.max(pct, pct > 0 ? 2 : 0))}%` }}
              />
            </div>
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-fg-muted">
              <span>
                Paket: {fmtMb(quota.planMb)}
                {quota.addonMb > 0 ? ` + Add-on: ${fmtMb(quota.addonMb)}` : ""} · Total kuota{" "}
                {fmtMb(quota.limitMb)}
              </span>
              <span>Sisa {formatBytes(quota.remainingBytes)}</span>
            </div>
            {pct >= 90 ? (
              <p className="mt-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-[11px] text-amber-900">
                Kuota hampir penuh. Hapus file lama atau tambah add-on Extra Storage 5 GB / 10 GB
                di menu Langganan.
              </p>
            ) : null}
          </>
        ) : null}

        <label className="mt-4 flex cursor-pointer items-center gap-2 text-xs text-fg-muted">
          <Checkbox
            checked={autoCleanup}
            disabled={savingSetting}
            onChange={(e) => void toggleAutoCleanup(e.target.checked)}
          />
          Auto-Cleanup Media &gt; 90 hari (otomatis dijalankan maksimal 1x per hari saat halaman
          dibuka)
        </label>
      </div>

      <DataTable<MediaAssetItem>
        tableId="storage-assets"
        mode="client"
        data={assets}
        columns={columns}
        getRowId={(row) => row.id}
        exportFilename="storage-media"
        exportSheetName="Storage Media"
        loading={loading && assets.length === 0}
        error={error || null}
        onRetry={() => void load(sort)}
        onRefresh={() => load(sort, false)}
        lastUpdated={lastUpdated}
        searchPlaceholder="Cari nama file, tipe, atau sumber..."
        pageSizeOptions={[10, 20, 50, 100]}
        filterControls={
          <select
            aria-label="Urutkan pengambilan file"
            value={sort}
            onChange={(e) => setSort(e.target.value as SortMode)}
            className="h-9 rounded-lg border border-line bg-surface px-2.5 text-xs font-medium text-fg focus:border-accent focus:outline-none"
          >
            <option value="newest">Terbaru (500 teratas)</option>
            <option value="oldest">Terlama (500 teratas)</option>
            <option value="largest">Terbesar (500 teratas)</option>
          </select>
        }
        hasActiveFilters={sort !== "newest"}
        onResetFilters={() => setSort("newest")}
        bulkActions={({ selectedRows, clearSelection }) => (
          <Button
            variant="danger"
            size="sm"
            loading={bulkDeleting}
            onClick={() => setBulkDeleteTarget({ rows: selectedRows, clearSelection })}
          >
            <Trash size={13} />
            Hapus {selectedRows.length} file
          </Button>
        )}
        emptyTitle="Belum ada file media"
        emptyDescription="Belum ada file media yang tercatat untuk tenant ini."
        renderMobileCard={(asset, { selected, toggle }) => {
          const mimeMeta = getMimeBadgeMeta(asset.mimeType);
          return (
            <div className="space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div className="flex min-w-0 items-start gap-2.5">
                  <Checkbox
                    checked={selected}
                    onChange={toggle}
                    aria-label={`Pilih ${asset.filename}`}
                    className="mt-0.5"
                  />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-fg">{asset.filename}</p>
                    <p className="truncate font-mono text-[10px] text-fg-faint">
                      {getAssetFolder(asset.r2Key)}
                    </p>
                  </div>
                </div>
                <span className="shrink-0 font-mono text-xs text-fg-muted">
                  {formatBytes(asset.sizeBytes)}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <span title={asset.mimeType}>
                  <Badge tone={mimeMeta.tone}>{mimeMeta.label}</Badge>
                </span>
                <StatusBadge domain="storageSource" value={asset.source} />
                <span className="ml-auto text-[11px] text-fg-muted">
                  {formatDateTime(asset.createdAt)}
                </span>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-1.5 pt-1">
                {asset.mimeType.startsWith("image/") ? (
                  <button
                    type="button"
                    onClick={() => handleOpenPreview(asset)}
                    className="inline-flex items-center gap-1 rounded-lg border border-line bg-ink-2 px-2.5 py-1 text-[11px] font-medium text-fg transition-colors hover:border-accent hover:text-accent-bright"
                  >
                    <MagnifyingGlassPlus size={12} />
                    Lihat
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={() => void handleDownloadAsset(asset)}
                  disabled={downloadingId === asset.id}
                  className="inline-flex items-center gap-1 rounded-lg border border-line bg-ink-2 px-2.5 py-1 text-[11px] font-medium text-fg transition-colors hover:border-accent hover:text-accent-bright disabled:opacity-50"
                >
                  {downloadingId === asset.id ? (
                    <SpinnerGap size={11} className="animate-spin" />
                  ) : (
                    <DownloadSimple size={11} />
                  )}
                  Unduh
                </button>
                <button
                  type="button"
                  onClick={() => setDeleteTarget(asset)}
                  disabled={busyId === asset.id}
                  className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-rose-700 transition-colors hover:bg-rose-100 disabled:opacity-50"
                >
                  {busyId === asset.id ? (
                    <SpinnerGap size={11} className="animate-spin" />
                  ) : (
                    <Trash size={11} />
                  )}
                  Hapus
                </button>
              </div>
            </div>
          );
        }}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        tone="danger"
        title="Hapus file media?"
        description={
          deleteTarget
            ? `File "${deleteTarget.filename}" (${formatBytes(deleteTarget.sizeBytes)}) akan dihapus permanen dari storage R2.`
            : ""
        }
        confirmLabel="Hapus file"
        loading={Boolean(deleteTarget && busyId === deleteTarget.id)}
        onConfirm={handleConfirmDeleteAsset}
      />

      <ConfirmDialog
        open={Boolean(bulkDeleteTarget)}
        onOpenChange={(open) => {
          if (!open) setBulkDeleteTarget(null);
        }}
        tone="danger"
        title="Hapus file terpilih?"
        description={
          bulkDeleteTarget
            ? `${bulkDeleteTarget.rows.length} file (${formatBytes(bulkDeleteSize)}) akan dihapus permanen dari storage R2.`
            : ""
        }
        confirmLabel="Hapus semua"
        loading={bulkDeleting}
        onConfirm={handleConfirmBulkDelete}
      />

      <ConfirmDialog
        open={cleanupConfirmOpen}
        onOpenChange={setCleanupConfirmOpen}
        tone="danger"
        title="Bersihkan media > 90 hari?"
        description="Hapus semua media yang lebih lama dari 90 hari? File di R2 dan pencatatannya akan dihapus permanen."
        confirmLabel="Bersihkan sekarang"
        loading={cleaning}
        onConfirm={handleConfirmCleanup}
      />

      <MediaLightbox
        items={lightboxItems}
        activeIndex={lightboxIndex}
        onChangeIndex={(next) => setLightboxIndex(next)}
        onClose={() => setLightboxIndex(null)}
        directoryHandle={dirHandle}
        onDirectoryHandleChange={setDirHandle}
      />
    </div>
  );
}
