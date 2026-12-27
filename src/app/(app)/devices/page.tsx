"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import {
  Broadcast,
  CheckCircle,
  DeviceMobile,
  PaperPlaneTilt,
  PencilSimple,
  Phone,
  Plus,
  Power,
  QrCode,
  SpinnerGap,
  Trash,
  Warning,
} from "@phosphor-icons/react";
import {
  DataTable,
  DataTableColumnHeader,
  type DataTableColumnDef,
} from "@/components/data-table";
import {
  FormDialog,
  FormField,
  FormInput,
  zodResolver,
} from "@/components/form";
import { QuickSendModal } from "@/components/dashboard/QuickSendModal";
import { StatusComposerModal } from "@/components/status/StatusComposerModal";
import { Badge, StatusBadge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Dialog } from "@/components/ui/Dialog";
import { ErrorBanner } from "@/components/ui/ErrorBanner";
import { Select } from "@/components/ui/controls";
import { formatDate, formatDateTime, formatPhoneId } from "@/lib/format";
import { notify } from "@/lib/notify";

interface Device {
  id: string;
  tenantId: string;
  label: string;
  sessionId: string;
  phone: string | null;
  restriction: string | null;
  status: string;
  /** Alasan kegagalan dari engine, sudah diterjemahkan (dari GET /api/devices/:id). */
  lastError?: string | null;
  createdAt: string;
  updatedAt?: string;
}

interface RestrictionInfo {
  kind: string;
  code: string;
  expiresAt: string | null;
  label: string;
}

type PairState =
  | { phase: "qr"; device: Device; qr?: string }
  | { phase: "done"; device: Device }
  | { phase: "error"; message: string };

type StatusFilter = "" | "ready" | "qr_ready" | "offline";

const PAIR_TIMEOUT_MS = 180_000;
const MAX_POLL_FAILURES = 3;

const addDeviceLabelSchema = z.object({
  label: z
    .string()
    .trim()
    .min(1, "Label device wajib diisi")
    .max(50, "Label maksimal 50 karakter"),
});

const deviceLabelSchema = z.object({
  label: z
    .string()
    .trim()
    .min(1, "Label device wajib diisi")
    .max(80, "Label maksimal 80 karakter"),
});

type DeviceLabelValues = z.infer<typeof deviceLabelSchema>;

const EMPTY_DEVICE_LABEL: DeviceLabelValues = { label: "" };

function restrictionInfo(raw: string | null): RestrictionInfo | null {
  if (!raw) return null;
  try {
    const o = JSON.parse(raw) as {
      kind?: unknown;
      code?: unknown;
      expiresAt?: unknown;
    };
    if (!o || typeof o.kind !== "string" || !o.kind) return null;
    const kind = o.kind;
    const label =
      kind === "reachout_timelock"
        ? "Time-lock jangkauan"
        : kind === "tos_block"
          ? "Blokir ToS WhatsApp"
          : kind === "proxy_block"
            ? "Proxy diblokir"
            : kind;
    return {
      kind,
      code: typeof o.code === "string" ? o.code : "",
      expiresAt: typeof o.expiresAt === "string" ? o.expiresAt : null,
      label,
    };
  } catch {
    return null;
  }
}

function deviceStatusBadgeProps(status: string): { value: string; label?: string } {
  switch (status) {
    case "failed":
      return { value: "error", label: "Gagal" };
    case "action_required":
      return { value: "restricted", label: "Aksi Diperlukan" };
    case "authenticating":
      return { value: "initializing", label: "Menghubungkan…" };
    default:
      return { value: status };
  }
}

function deviceStatusExportLabel(status: string): string {
  switch (status) {
    case "ready":
      return "Terhubung";
    case "qr_ready":
      return "Menunggu QR";
    case "initializing":
      return "Inisialisasi";
    case "authenticating":
      return "Menghubungkan";
    case "action_required":
      return "Aksi Diperlukan";
    case "failed":
      return "Gagal";
    case "disconnected":
      return "Terputus";
    default:
      return status;
  }
}

async function readJson<T extends Record<string, unknown>>(
  res: Response,
): Promise<Partial<T> & { error?: string }> {
  const text = await res.text();
  if (!text) return {};
  try {
    return JSON.parse(text) as Partial<T> & { error?: string };
  } catch {
    return {};
  }
}

export default function DevicesPage() {
  const [devices, setDevices] = useState<Device[]>([]);
  const [loading, setLoading] = useState(true);
  const [pageError, setPageError] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("");

  const [addOpen, setAddOpen] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);

  const [pairState, setPairState] = useState<PairState | null>(null);
  const [pairPollWarning, setPairPollWarning] = useState<string | null>(null);

  const [renamingDevice, setRenamingDevice] = useState<Device | null>(null);
  const [renameError, setRenameError] = useState<string | null>(null);

  const [logoutDevice, setLogoutDevice] = useState<Device | null>(null);
  const [deletingDevice, setDeletingDevice] = useState<Device | null>(null);
  const [startingDeviceId, setStartingDeviceId] = useState<string | null>(null);

  const [quickSendOpen, setQuickSendOpen] = useState(false);
  const [quickSendDevice, setQuickSendDevice] = useState<Device | null>(null);
  const [statusDevice, setStatusDevice] = useState<Device | null>(null);

  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const pollGenRef = useRef(0);

  const addForm = useForm<DeviceLabelValues>({
    resolver: zodResolver(addDeviceLabelSchema),
    defaultValues: EMPTY_DEVICE_LABEL,
  });

  const renameForm = useForm<DeviceLabelValues>({
    resolver: zodResolver(deviceLabelSchema),
    defaultValues: EMPTY_DEVICE_LABEL,
  });

  const stopPolling = useCallback(() => {
    pollGenRef.current += 1;
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const loadDevices = useCallback(async () => {
    try {
      const res = await fetch("/api/devices");
      const data = await readJson<{ devices: Device[] }>(res);
      if (!res.ok) {
        throw new Error(data.error ?? "Gagal memuat daftar device");
      }
      setDevices(Array.isArray(data.devices) ? data.devices : []);
      setPageError(null);
      setLastUpdated(new Date());
    } catch (e) {
      const message =
        e instanceof Error && e.message.trim()
          ? e.message
          : "Gagal memuat daftar device";
      setPageError(message);
      notify.error(message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => {
      void loadDevices();
    }, 0);
    return () => {
      clearTimeout(t);
      stopPolling();
    };
  }, [loadDevices, stopPolling]);

  const pollPairing = useCallback(
    (deviceId: string) => {
      stopPolling();
      const gen = pollGenRef.current;
      setPairPollWarning(null);
      const startedAt = Date.now();
      let qrShown = false;
      let consecutiveFailures = 0;

      timerRef.current = setInterval(async () => {
        if (pollGenRef.current !== gen) return;
        try {
          const res = await fetch(`/api/devices/${deviceId}`);
          const data = await readJson<{ device: Device }>(res);
          if (pollGenRef.current !== gen) return;
          if (!res.ok) {
            throw new Error(data.error ?? "Gagal memeriksa status pairing");
          }
          consecutiveFailures = 0;
          setPairPollWarning(null);

          const device = data.device;
          const status = device?.status;

          if ((status === "initializing" || status === "qr_ready") && !qrShown) {
            const qrRes = await fetch(`/api/devices/${deviceId}/qr`);
            const qrData = await readJson<{ qrCode: string }>(qrRes);
            if (pollGenRef.current !== gen) return;
            if (qrRes.ok && qrData.qrCode) {
              qrShown = true;
              setPairState((s) =>
                s && s.phase === "qr" ? { ...s, qr: qrData.qrCode } : s,
              );
              void loadDevices();
            } else if (!qrRes.ok && qrRes.status !== 404) {
              setPairPollWarning(
                qrData.error ?? "QR code belum tersedia, mencoba ulang…",
              );
            }
          } else if (status === "ready" && device) {
            stopPolling();
            setPairState({ phase: "done", device });
            notify.success(`Device "${device.label}" berhasil tersambung.`);
            void loadDevices();
          } else if (status === "failed" || status === "action_required") {
            stopPolling();
            const reason =
              typeof device?.lastError === "string" && device.lastError.trim()
                ? device.lastError
                : null;
            const message =
              reason ??
              `Device berhenti dengan status "${status}". Coba mulai ulang.`;
            setPairState({ phase: "error", message });
            notify.error(message);
            void loadDevices();
          } else if (Date.now() - startedAt > PAIR_TIMEOUT_MS) {
            stopPolling();
            const message =
              "Waktu pairing habis. Tutup dialog lalu mulai ulang device.";
            setPairState({ phase: "error", message });
            notify.warning(message);
          }
        } catch (err) {
          if (pollGenRef.current !== gen) return;
          consecutiveFailures += 1;
          const msg =
            err instanceof Error && err.message.trim()
              ? err.message
              : "Gagal memeriksa status pairing.";
          if (consecutiveFailures >= MAX_POLL_FAILURES) {
            stopPolling();
            setPairState({ phase: "error", message: msg });
            notify.error(msg);
          } else {
            setPairPollWarning(`${msg} Mencoba ulang…`);
          }
        }
      }, 2500);
    },
    [loadDevices, stopPolling],
  );

  const openAddDialog = useCallback(() => {
    setAddError(null);
    addForm.reset(EMPTY_DEVICE_LABEL);
    setAddOpen(true);
  }, [addForm]);

  const closePairDialog = useCallback(() => {
    stopPolling();
    setPairState(null);
    setPairPollWarning(null);
  }, [stopPolling]);

  const openRenameDialog = useCallback(
    (device: Device) => {
      setRenameError(null);
      setRenamingDevice(device);
      renameForm.reset({ label: device.label });
    },
    [renameForm],
  );

  async function handleAddSubmit(values: DeviceLabelValues) {
    setAddError(null);
    try {
      const res = await fetch("/api/devices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ label: values.label.trim() }),
      });
      const data = await readJson<{ device: Device }>(res);
      if (!res.ok || !data.device) {
        throw new Error(data.error ?? "Gagal membuat device");
      }

      const createdDevice = data.device;
      const startRes = await fetch(`/api/devices/${createdDevice.id}/start`, {
        method: "POST",
      });
      const startData = await readJson<Record<string, unknown>>(startRes);

      addForm.reset(EMPTY_DEVICE_LABEL);
      setAddOpen(false);
      await loadDevices();

      if (!startRes.ok) {
        const message =
          startData.error ?? "Device dibuat, tetapi gagal memulai session.";
        setPairState({ phase: "error", message });
        notify.error(message);
        return;
      }

      setPairState({ phase: "qr", device: createdDevice });
      pollPairing(createdDevice.id);
    } catch (err) {
      const message =
        err instanceof Error && err.message.trim()
          ? err.message
          : "Gagal membuat device";
      setAddError(message);
      notify.error(message);
    }
  }

  async function handleRenameSubmit(values: DeviceLabelValues) {
    if (!renamingDevice) return;
    setRenameError(null);

    const nextLabel = values.label.trim();
    if (nextLabel === renamingDevice.label) {
      renameForm.reset(EMPTY_DEVICE_LABEL);
      setRenamingDevice(null);
      notify.info("Tidak ada perubahan pada label device.");
      return;
    }

    try {
      const res = await fetch(`/api/devices/${renamingDevice.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ label: nextLabel }),
      });
      const data = await readJson<{ device: Device }>(res);
      if (!res.ok) {
        const message = data.error ?? "Gagal memperbarui label device";
        renameForm.setError("label", { message });
        throw new Error(message);
      }

      renameForm.reset(EMPTY_DEVICE_LABEL);
      setRenamingDevice(null);
      notify.success(`Label device diperbarui menjadi "${nextLabel}".`);
      await loadDevices();
    } catch (err) {
      const message =
        err instanceof Error && err.message.trim()
          ? err.message
          : "Gagal memperbarui label device";
      setRenameError(message);
      notify.error(message);
    }
  }

  const handleStartDevice = useCallback(
    async (device: Device) => {
      setStartingDeviceId(device.id);
      try {
        const res = await fetch(`/api/devices/${device.id}/start`, {
          method: "POST",
        });
        const data = await readJson<Record<string, unknown>>(res);
        if (!res.ok) {
          throw new Error(data.error ?? "Gagal memulai session device");
        }
        notify.success(`Session "${device.label}" dimulai.`);
        await loadDevices();
      } catch (err) {
        const message =
          err instanceof Error && err.message.trim()
            ? err.message
            : "Gagal memulai session device";
        notify.error(message);
      } finally {
        setStartingDeviceId(null);
      }
    },
    [loadDevices],
  );

  async function confirmLogoutDevice() {
    if (!logoutDevice) return;
    const target = logoutDevice;
    const res = await fetch(`/api/devices/${target.id}/logout`, {
      method: "POST",
    });
    const data = await readJson<Record<string, unknown>>(res);
    if (!res.ok) {
      throw new Error(data.error ?? "Gagal logout device");
    }
    setLogoutDevice(null);
    notify.success(`Device "${target.label}" berhasil di-logout.`);
    await loadDevices();
  }

  async function confirmDeleteDevice() {
    if (!deletingDevice) return;
    const target = deletingDevice;
    const res = await fetch(`/api/devices/${target.id}`, {
      method: "DELETE",
    });
    const data = await readJson<Record<string, unknown>>(res);
    if (!res.ok) {
      throw new Error(data.error ?? "Gagal menghapus device");
    }
    setDeletingDevice(null);
    notify.success(`Device "${target.label}" dihapus.`);
    await loadDevices();
  }

  const readyCount = useMemo(
    () => devices.filter((d) => d.status === "ready").length,
    [devices],
  );
  const qrCount = useMemo(
    () =>
      devices.filter(
        (d) => d.status === "initializing" || d.status === "qr_ready",
      ).length,
    [devices],
  );
  const offlineCount = devices.length - readyCount - qrCount;

  const filteredDevices = useMemo(() => {
    if (!statusFilter) return devices;
    return devices.filter((d) => {
      if (statusFilter === "ready") return d.status === "ready";
      if (statusFilter === "qr_ready") {
        return d.status === "initializing" || d.status === "qr_ready";
      }
      return (
        d.status !== "ready" &&
        d.status !== "initializing" &&
        d.status !== "qr_ready"
      );
    });
  }, [devices, statusFilter]);

  const columns = useMemo<DataTableColumnDef<Device>[]>(
    () => [
      {
        id: "label",
        accessorKey: "label",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title="Device" />
        ),
        meta: { exportHeader: "Label Device" },
        cell: ({ row }) => {
          const d = row.original;
          const restriction = restrictionInfo(d.restriction);
          return (
            <div className="min-w-0 space-y-1">
              <div className="flex items-center gap-2.5">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-line bg-surface-2 text-fg-muted">
                  <DeviceMobile size={16} />
                </span>
                <div className="min-w-0">
                  <p className="truncate font-semibold text-fg">{d.label}</p>
                  <p className="font-mono text-[11px] text-fg-faint">
                    Session: {d.sessionId.slice(0, 10)}…
                  </p>
                </div>
              </div>
              {restriction ? (
                <div className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-2 py-0.5 text-[11px] text-rose-800">
                  <Warning size={12} weight="fill" className="shrink-0" />
                  <span className="font-medium">{restriction.label}</span>
                  {restriction.expiresAt ? (
                    <span className="font-mono text-[10px] text-rose-700">
                      · s/d {formatDate(restriction.expiresAt)}
                    </span>
                  ) : null}
                </div>
              ) : null}
            </div>
          );
        },
      },
      {
        id: "phone",
        accessorKey: "phone",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title="Nomor WhatsApp" />
        ),
        meta: {
          exportHeader: "Nomor WhatsApp",
          exportValue: (row) => formatPhoneId(row.phone),
        },
        cell: ({ row }) =>
          row.original.phone ? (
            <span className="bk-tabular inline-flex items-center gap-1.5 font-mono text-xs text-fg">
              <Phone size={13} className="shrink-0 text-emerald-600" />
              {formatPhoneId(row.original.phone)}
            </span>
          ) : (
            <span className="text-xs text-fg-faint">Belum terhubung</span>
          ),
      },
      {
        id: "status",
        accessorKey: "status",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title="Status" />
        ),
        meta: {
          exportHeader: "Status",
          exportValue: (row) => deviceStatusExportLabel(row.status),
        },
        cell: ({ row }) => {
          const badgeProps = deviceStatusBadgeProps(row.original.status);
          return (
            <StatusBadge
              domain="device"
              value={badgeProps.value}
              label={badgeProps.label}
            />
          );
        },
      },
      {
        id: "createdAt",
        accessorKey: "createdAt",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title="Terdaftar" />
        ),
        meta: {
          exportHeader: "Terdaftar",
          exportValue: (row) => formatDateTime(row.createdAt),
        },
        cell: ({ row }) => (
          <span
            className="whitespace-nowrap text-xs text-fg-muted"
            title={formatDateTime(row.original.createdAt)}
          >
            {formatDateTime(row.original.createdAt)}
          </span>
        ),
      },
      {
        id: "actions",
        header: () => <span className="sr-only">Aksi</span>,
        enableSorting: false,
        enableHiding: false,
        enableGlobalFilter: false,
        meta: {
          exportable: false,
          align: "right",
          headerClassName: "w-[260px] text-right",
          cellClassName: "whitespace-nowrap text-right",
        },
        cell: ({ row }) => {
          const d = row.original;
          const isReady = d.status === "ready";
          const isQrReady =
            d.status === "initializing" || d.status === "qr_ready";
          const isStarting = startingDeviceId === d.id;

          return (
            <div className="flex items-center justify-end gap-1">
              {isReady ? (
                <>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setQuickSendDevice(d);
                      setQuickSendOpen(true);
                    }}
                    title="Kirim Uji Coba"
                  >
                    <PaperPlaneTilt size={13} />
                    <span className="hidden xl:inline">Uji Coba</span>
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    title="Kirim Status WhatsApp"
                    aria-label={`Kirim status ${d.label}`}
                    onClick={() => setStatusDevice(d)}
                  >
                    <Broadcast size={15} />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    title="Logout dari WhatsApp"
                    aria-label={`Logout ${d.label}`}
                    onClick={() => setLogoutDevice(d)}
                    className="hover:bg-amber-50 hover:text-amber-800"
                  >
                    <Power size={15} />
                  </Button>
                </>
              ) : isQrReady ? (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setPairState({ phase: "qr", device: d });
                    pollPairing(d.id);
                  }}
                  className="border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100"
                >
                  <QrCode size={13} weight="bold" />
                  Scan QR
                </Button>
              ) : (
                <Button
                  variant="primary"
                  size="sm"
                  loading={isStarting}
                  onClick={() => void handleStartDevice(d)}
                >
                  {!isStarting ? <Power size={13} /> : null}
                  Hubungkan
                </Button>
              )}
              <Button
                variant="ghost"
                size="icon"
                title="Ubah label device"
                aria-label={`Ubah label ${d.label}`}
                onClick={() => openRenameDialog(d)}
              >
                <PencilSimple size={15} />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                title="Hapus device"
                aria-label={`Hapus ${d.label}`}
                onClick={() => setDeletingDevice(d)}
                className="text-fg-faint hover:bg-rose-50 hover:text-rose-700"
              >
                <Trash size={15} />
              </Button>
            </div>
          );
        },
      },
    ],
    [handleStartDevice, openRenameDialog, pollPairing, startingDeviceId],
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-700">
            <DeviceMobile size={20} weight="bold" />
          </span>
          <div>
            <h1 className="font-display text-2xl font-semibold tracking-tight text-fg md:text-3xl">
              Device WhatsApp
            </h1>
            <p className="text-xs text-fg-muted">
              Kelola multi-nomor WhatsApp aktif, status sinkronisasi, dan pairing QR.
            </p>
          </div>
        </div>
        <Button variant="primary" size="md" onClick={openAddDialog}>
          <Plus size={15} weight="bold" />
          Tambah Device
        </Button>
      </div>

      {/* Telemetry Stats Bar */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-2xl border border-line bg-surface p-4">
          <p className="text-xs text-fg-muted">Total Device</p>
          <p className="bk-tabular mt-1 font-mono text-2xl font-semibold text-fg">
            {devices.length}
          </p>
        </div>
        <div className="rounded-2xl border border-line bg-surface p-4">
          <p className="flex items-center gap-1.5 text-xs text-emerald-700">
            <span className="h-2 w-2 rounded-full bg-emerald-500" />
            Terhubung
          </p>
          <p className="bk-tabular mt-1 font-mono text-2xl font-semibold text-fg">
            {readyCount}
          </p>
        </div>
        <div className="rounded-2xl border border-line bg-surface p-4">
          <p className="flex items-center gap-1.5 text-xs text-amber-800">
            <span className="h-2 w-2 rounded-full bg-amber-500" />
            Menunggu Scan
          </p>
          <p className="bk-tabular mt-1 font-mono text-2xl font-semibold text-fg">
            {qrCount}
          </p>
        </div>
        <div className="rounded-2xl border border-line bg-surface p-4">
          <p className="flex items-center gap-1.5 text-xs text-fg-muted">
            <span className="h-2 w-2 rounded-full bg-slate-400" />
            Terputus / Lainnya
          </p>
          <p className="bk-tabular mt-1 font-mono text-2xl font-semibold text-fg">
            {offlineCount}
          </p>
        </div>
      </div>

      {/* DataTable */}
      <DataTable
        tableId="devices"
        mode="client"
        data={filteredDevices}
        columns={columns}
        getRowId={(row) => row.id}
        exportFilename="devices"
        exportSheetName="Device WhatsApp"
        loading={loading}
        error={pageError}
        onRetry={() => void loadDevices()}
        onRefresh={loadDevices}
        lastUpdated={lastUpdated}
        searchPlaceholder="Cari label device atau nomor WhatsApp…"
        filterControls={
          <Select
            aria-label="Filter status device"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
            className="h-9 min-w-[155px] py-1.5 text-xs sm:text-xs"
          >
            <option value="">Semua status</option>
            <option value="ready">Terhubung</option>
            <option value="qr_ready">Menunggu QR</option>
            <option value="offline">Terputus / Lainnya</option>
          </Select>
        }
        hasActiveFilters={Boolean(statusFilter)}
        onResetFilters={() => setStatusFilter("")}
        emptyTitle="Belum ada device yang cocok"
        emptyDescription={
          statusFilter
            ? "Coba ubah filter status atau kata kunci pencarian."
            : "Belum ada device WhatsApp terhubung. Klik Tambah Device untuk mulai."
        }
        emptyAction={
          !statusFilter ? (
            <Button variant="primary" size="sm" onClick={openAddDialog}>
              <Plus size={14} weight="bold" />
              Tambah Device
            </Button>
          ) : undefined
        }
        renderMobileCard={(d) => {
          const badgeProps = deviceStatusBadgeProps(d.status);
          const isReady = d.status === "ready";
          const isQrReady =
            d.status === "initializing" || d.status === "qr_ready";
          const isStarting = startingDeviceId === d.id;
          const restriction = restrictionInfo(d.restriction);

          return (
            <div className="space-y-3 rounded-2xl border border-line bg-surface p-4">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate font-semibold text-fg">{d.label}</p>
                  <p className="font-mono text-[11px] text-fg-faint">
                    Session: {d.sessionId.slice(0, 10)}…
                  </p>
                </div>
                <StatusBadge
                  domain="device"
                  value={badgeProps.value}
                  label={badgeProps.label}
                />
              </div>

              {restriction ? (
                <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-2.5 text-xs text-rose-800">
                  <Warning size={14} className="mt-0.5 shrink-0" weight="fill" />
                  <div className="min-w-0">
                    <p className="font-semibold">{restriction.label}</p>
                    {restriction.expiresAt ? (
                      <p className="font-mono text-[10px] text-rose-700">
                        Hingga {formatDate(restriction.expiresAt)}
                      </p>
                    ) : null}
                  </div>
                </div>
              ) : null}

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-fg-muted">
                <span className="bk-tabular inline-flex items-center gap-1.5 font-mono text-fg">
                  <Phone size={13} className="text-emerald-600" />
                  {d.phone ? formatPhoneId(d.phone) : "Belum terhubung"}
                </span>
                <span>{formatDateTime(d.createdAt)}</span>
              </div>

              <div className="flex flex-wrap items-center gap-2 border-t border-line-soft pt-3">
                {isReady ? (
                  <>
                    <Button
                      variant="outline"
                      size="sm"
                      className="flex-1"
                      onClick={() => {
                        setQuickSendDevice(d);
                        setQuickSendOpen(true);
                      }}
                    >
                      <PaperPlaneTilt size={13} />
                      Uji Coba
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setStatusDevice(d)}
                    >
                      <Broadcast size={13} />
                      Status
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`Logout ${d.label}`}
                      onClick={() => setLogoutDevice(d)}
                      className="hover:bg-amber-50 hover:text-amber-800"
                    >
                      <Power size={15} />
                    </Button>
                  </>
                ) : isQrReady ? (
                  <Button
                    variant="outline"
                    size="sm"
                    className="flex-1 border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100"
                    onClick={() => {
                      setPairState({ phase: "qr", device: d });
                      pollPairing(d.id);
                    }}
                  >
                    <QrCode size={13} weight="bold" />
                    Scan QR Sekarang
                  </Button>
                ) : (
                  <Button
                    variant="primary"
                    size="sm"
                    className="flex-1"
                    loading={isStarting}
                    onClick={() => void handleStartDevice(d)}
                  >
                    {!isStarting ? <Power size={13} /> : null}
                    Mulai / Hubungkan
                  </Button>
                )}
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`Ubah label ${d.label}`}
                  onClick={() => openRenameDialog(d)}
                >
                  <PencilSimple size={15} />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`Hapus ${d.label}`}
                  onClick={() => setDeletingDevice(d)}
                  className="text-fg-faint hover:bg-rose-50 hover:text-rose-700"
                >
                  <Trash size={15} />
                </Button>
              </div>
            </div>
          );
        }}
      />

      {/* Add Device FormDialog */}
      <FormDialog
        open={addOpen}
        onOpenChange={(next) => {
          setAddOpen(next);
          if (!next) {
            setAddError(null);
            addForm.reset(EMPTY_DEVICE_LABEL);
          }
        }}
        form={addForm}
        title="Tambah Device"
        description="Beri label pengenal untuk nomor WhatsApp ini."
        size="sm"
        submitLabel="Lanjutkan ke Scan QR"
        onSubmit={handleAddSubmit}
      >
        {addError ? <ErrorBanner message={addError} /> : null}
        <FormField
          name="label"
          label="Label Device"
          htmlFor="add-device-label"
          required
          hint="Contoh: WhatsApp Kasir, CS 1, Marketing."
        >
          <FormInput
            id="add-device-label"
            name="label"
            placeholder="mis. WhatsApp Kasir"
            maxLength={50}
            autoFocus
          />
        </FormField>
      </FormDialog>

      {/* Rename Device FormDialog */}
      <FormDialog
        open={renamingDevice !== null}
        onOpenChange={(next) => {
          if (!next) {
            setRenamingDevice(null);
            setRenameError(null);
            renameForm.reset(EMPTY_DEVICE_LABEL);
          }
        }}
        form={renameForm}
        title="Ubah Label Device"
        description={
          renamingDevice
            ? `Perbarui nama pengenal untuk session ${renamingDevice.sessionId.slice(0, 10)}….`
            : undefined
        }
        size="sm"
        submitLabel="Simpan Label"
        onSubmit={handleRenameSubmit}
      >
        {renameError ? <ErrorBanner message={renameError} /> : null}
        <FormField
          name="label"
          label="Label Device"
          htmlFor="rename-device-label"
          required
        >
          <FormInput
            id="rename-device-label"
            name="label"
            placeholder="mis. CS Utama"
            maxLength={80}
            autoFocus
          />
        </FormField>
      </FormDialog>

      {/* QR Pairing / Done / Error Dialog */}
      <Dialog
        open={pairState !== null}
        onOpenChange={(next) => {
          if (!next) closePairDialog();
        }}
        title={
          pairState?.phase === "qr"
            ? "Scan QR WhatsApp"
            : pairState?.phase === "done"
              ? "Device Tersambung!"
              : "Gagal Menghubungkan"
        }
        description={
          pairState?.phase === "qr"
            ? "Buka WA > Menu > Perangkat Tertaut > Tautkan Perangkat."
            : undefined
        }
        size="sm"
        footer={
          pairState?.phase === "done" ? (
            <Button variant="primary" size="sm" onClick={closePairDialog}>
              Selesai
            </Button>
          ) : pairState?.phase === "error" ? (
            <Button variant="outline" size="sm" onClick={closePairDialog}>
              Tutup
            </Button>
          ) : (
            <Button variant="outline" size="sm" onClick={closePairDialog}>
              Tutup
            </Button>
          )
        }
      >
        {pairState?.phase === "qr" ? (
          <div className="space-y-4">
            <div className="flex justify-center">
              {pairState.qr ? (
                <div className="rounded-2xl border border-line bg-white p-3 shadow-sm">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={pairState.qr}
                    alt="QR code WhatsApp"
                    width={240}
                    height={240}
                    className="h-56 w-56 object-contain"
                  />
                </div>
              ) : (
                <div className="flex h-56 w-56 flex-col items-center justify-center gap-3 rounded-2xl border border-line bg-ink-2 text-fg-faint">
                  <SpinnerGap size={24} className="animate-spin text-accent" />
                  <p className="text-xs">Menyiapkan QR Code…</p>
                </div>
              )}
            </div>

            {pairState.device.phone ? (
              <p className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-center text-xs text-amber-900">
                Device ini terikat ke nomor{" "}
                <span className="font-mono font-semibold">
                  {formatPhoneId(pairState.device.phone)}
                </span>
                . Scan QR dengan nomor tersebut; nomor lain akan ditolak.
              </p>
            ) : null}

            {pairPollWarning ? (
              <div className="flex items-center justify-center gap-2">
                <Badge tone="warning">{pairPollWarning}</Badge>
              </div>
            ) : null}

            <p className="text-center text-xs text-fg-faint">
              Status akan otomatis tersambung begitu QR dipindai.
            </p>
          </div>
        ) : pairState?.phase === "done" ? (
          <div className="space-y-3 py-4 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-emerald-200 bg-emerald-50 text-emerald-700">
              <CheckCircle size={24} weight="fill" />
            </div>
            <p className="text-sm text-fg-muted">
              Device{" "}
              <span className="font-semibold text-fg">
                {pairState.device.label}
              </span>{" "}
              siap mengirim &amp; menerima pesan.
            </p>
            {pairState.device.phone ? (
              <p className="font-mono text-sm font-medium text-emerald-700">
                {formatPhoneId(pairState.device.phone)}
              </p>
            ) : null}
          </div>
        ) : pairState?.phase === "error" ? (
          <div className="space-y-3 py-4 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-rose-200 bg-rose-50 text-rose-700">
              <Warning size={24} weight="fill" />
            </div>
            <p className="text-sm text-fg-muted">{pairState.message}</p>
          </div>
        ) : null}
      </Dialog>

      {/* Logout Confirmation */}
      <ConfirmDialog
        open={logoutDevice !== null}
        onOpenChange={(next) => {
          if (!next) setLogoutDevice(null);
        }}
        title={`Logout device "${logoutDevice?.label ?? ""}"?`}
        description="Nomor WhatsApp akan terputus dari PintaSend. Anda perlu scan QR ulang untuk menghubungkannya kembali."
        confirmLabel="Logout"
        tone="warning"
        onConfirm={confirmLogoutDevice}
      />

      {/* Delete Confirmation */}
      <ConfirmDialog
        open={deletingDevice !== null}
        onOpenChange={(next) => {
          if (!next) setDeletingDevice(null);
        }}
        title={`Hapus device "${deletingDevice?.label ?? ""}"?`}
        description="Nomor WhatsApp akan ter-logout dari PintaSend dan data device ini akan dihapus permanen."
        confirmLabel="Hapus Device"
        tone="danger"
        onConfirm={confirmDeleteDevice}
      />

      {/* Quick Send Test Modal */}
      {quickSendOpen && quickSendDevice ? (
        <QuickSendModal
          devices={devices.map((d) => ({
            id: d.id,
            label: d.label,
            phone: d.phone ?? null,
            status: d.status,
            updatedAt: d.updatedAt ?? d.createdAt,
          }))}
          isOpen={quickSendOpen}
          onClose={() => {
            setQuickSendOpen(false);
            setQuickSendDevice(null);
          }}
        />
      ) : null}

      <StatusComposerModal
        open={statusDevice !== null}
        deviceId={statusDevice?.id}
        deviceLabel={statusDevice?.label}
        onClose={() => setStatusDevice(null)}
      />
    </div>
  );
}
