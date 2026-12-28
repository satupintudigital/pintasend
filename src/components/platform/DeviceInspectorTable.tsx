"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowClockwise, Buildings, Power } from "@phosphor-icons/react";
import {
  DataTable,
  DataTableColumnHeader,
  type DataTableColumnDef,
} from "@/components/data-table";
import { StatusBadge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Select } from "@/components/ui/controls";
import { formatDateTime, formatNumber, formatPhoneId } from "@/lib/format";
import { notify } from "@/lib/notify";

export interface PlatformDeviceRow {
  id: string;
  label: string;
  tenantId: string;
  tenantName: string;
  status: string;
  phoneNumber: string | null;
  sessionId: string;
  messagesIn: number;
  messagesOut: number;
  messagesTotal: number;
  updatedAt: string;
  createdAt: string;
}

interface DeviceInspectorTableProps {
  initialDevices: PlatformDeviceRow[];
  total: number;
  currentPage: number;
  limit: number;
  currentQ?: string;
  currentStatus?: string;
}

type PendingDeviceAction = {
  device: PlatformDeviceRow;
  action: "restart" | "logout";
};

const VALID_STATUSES: ReadonlySet<string> = new Set([
  "",
  "ready",
  "pairing",
  "disconnected",
  "banned",
]);

export function DeviceInspectorTable({
  initialDevices,
  total: initialTotal,
  currentPage,
  limit: initialLimit,
  currentQ = "",
  currentStatus = "",
}: DeviceInspectorTableProps) {
  const router = useRouter();

  const [rows, setRows] = useState<PlatformDeviceRow[]>(initialDevices);
  const [total, setTotal] = useState(initialTotal);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);

  const [searchInput, setSearchInput] = useState(currentQ);
  const [debouncedQ, setDebouncedQ] = useState(currentQ.trim());
  const [status, setStatus] = useState(VALID_STATUSES.has(currentStatus) ? currentStatus : "");
  const [page, setPage] = useState(Math.max(1, currentPage || 1));
  const [pageSize, setPageSize] = useState(Math.min(100, Math.max(1, initialLimit || 20)));

  const [pendingAction, setPendingAction] = useState<PendingDeviceAction | null>(null);

  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const didMountRef = useRef(false);

  const fetchDevices = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (debouncedQ) qs.set("q", debouncedQ);
      if (status) qs.set("status", status);
      qs.set("page", String(page));
      qs.set("limit", String(pageSize));

      const res = await fetch(`/api/platform/devices?${qs.toString()}`, {
        cache: "no-store",
      });
      const data = (await res.json().catch(() => null)) as {
        devices?: PlatformDeviceRow[];
        total?: number;
        error?: string;
      } | null;
      if (!res.ok) {
        throw new Error(data?.error ?? "Gagal memuat daftar device");
      }
      setRows(Array.isArray(data?.devices) ? data.devices : []);
      setTotal(Number(data?.total ?? 0));
      setLastUpdated(new Date());
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal memuat daftar device");
    } finally {
      setLoading(false);
    }
  }, [debouncedQ, status, page, pageSize]);

  useEffect(() => {
    if (!didMountRef.current) {
      didMountRef.current = true;
      return;
    }
    const t = setTimeout(() => {
      void fetchDevices();
    }, 0);
    return () => clearTimeout(t);
  }, [fetchDevices]);

  useEffect(() => {
    const qs = new URLSearchParams();
    if (debouncedQ) qs.set("q", debouncedQ);
    if (status) qs.set("status", status);
    if (page > 1) qs.set("page", String(page));
    if (pageSize !== 20) qs.set("limit", String(pageSize));
    const queryStr = qs.toString();
    router.replace(queryStr ? `/platform/devices?${queryStr}` : "/platform/devices", {
      scroll: false,
    });
  }, [debouncedQ, status, page, pageSize, router]);

  useEffect(() => {
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, []);

  const handleSearchChange = useCallback(
    (next: string) => {
      setSearchInput(next);
      if (debounceRef.current) {
        clearTimeout(debounceRef.current);
        debounceRef.current = null;
      }
      const trimmed = next.trim();
      if (trimmed === debouncedQ) return;
      debounceRef.current = setTimeout(() => {
        setDebouncedQ(trimmed);
        setPage(1);
      }, 300);
    },
    [debouncedQ],
  );

  const handleStatusChange = useCallback(
    (nextRaw: string) => {
      const next = VALID_STATUSES.has(nextRaw) ? nextRaw : "";
      if (next === status) return;
      setStatus(next);
      setPage(1);
    },
    [status],
  );

  const handlePageChange = useCallback(
    (next: number) => {
      if (next === page) return;
      setPage(next);
    },
    [page],
  );

  const handlePageSizeChange = useCallback(
    (next: number) => {
      if (next === pageSize) return;
      setPageSize(next);
      setPage(1);
    },
    [pageSize],
  );

  const handleResetFilters = useCallback(() => {
    if (debounceRef.current) {
      clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
    const isAlreadyDefault =
      searchInput === "" && debouncedQ === "" && status === "" && page === 1;
    if (isAlreadyDefault) return;
    setSearchInput("");
    setDebouncedQ("");
    setStatus("");
    setPage(1);
  }, [searchInput, debouncedQ, status, page]);

  const handleConfirmAction = useCallback(async () => {
    if (!pendingAction) return;
    const { device, action } = pendingAction;
    const res = await fetch(`/api/platform/devices/${device.id}/${action}`, {
      method: "POST",
    });
    const data = (await res.json().catch(() => null)) as { error?: string } | null;
    if (!res.ok) {
      throw new Error(
        data?.error || (action === "logout" ? "Gagal logout device" : "Gagal restart device"),
      );
    }
    setPendingAction(null);
    notify.success(
      action === "logout"
        ? `Device "${device.label}" berhasil di-logout.`
        : `Session device "${device.label}" berhasil di-restart.`,
    );
    await fetchDevices();
  }, [pendingAction, fetchDevices]);

  const columns = useMemo<DataTableColumnDef<PlatformDeviceRow>[]>(
    () => [
      {
        id: "label",
        accessorKey: "label",
        enableSorting: false,
        meta: {
          sticky: true,
          exportHeader: "Device",
          exportValue: (d) => `${d.label} (${d.tenantName})`,
        },
        header: ({ column }) => <DataTableColumnHeader column={column} title="Device & Tenant" />,
        cell: ({ row }) => {
          const d = row.original;
          return (
            <div className="min-w-[170px]">
              <div className="font-medium text-fg">{d.label}</div>
              <Link
                href={`/platform/tenants/${d.tenantId}`}
                className="mt-0.5 inline-flex items-center gap-1 text-xs text-fg-muted transition-colors hover:text-emerald-700"
              >
                <Buildings size={12} aria-hidden="true" />
                <span>{d.tenantName}</span>
              </Link>
            </div>
          );
        },
      },
      {
        id: "phoneNumber",
        accessorKey: "phoneNumber",
        enableSorting: false,
        meta: {
          exportHeader: "Nomor WhatsApp",
          exportValue: (d) => (d.phoneNumber ? formatPhoneId(d.phoneNumber) : "-"),
        },
        header: "Nomor WhatsApp",
        cell: ({ row }) => (
          <span className="bk-tabular font-mono text-xs text-fg-muted">
            {row.original.phoneNumber ? formatPhoneId(row.original.phoneNumber) : "—"}
          </span>
        ),
      },
      {
        id: "status",
        accessorKey: "status",
        enableSorting: false,
        meta: {
          exportHeader: "Status",
          exportValue: (d) => d.status,
        },
        header: "Status",
        cell: ({ row }) => <StatusBadge domain="device" value={row.original.status} />,
      },
      {
        id: "messagesIn",
        accessorKey: "messagesIn",
        enableSorting: false,
        meta: {
          numeric: true,
          align: "right",
          exportHeader: "Pesan Masuk",
        },
        header: "Masuk",
        cell: ({ row }) => (
          <span className="bk-tabular text-xs font-medium text-sky-800">
            {formatNumber(row.original.messagesIn)}
          </span>
        ),
      },
      {
        id: "messagesOut",
        accessorKey: "messagesOut",
        enableSorting: false,
        meta: {
          numeric: true,
          align: "right",
          exportHeader: "Pesan Keluar",
        },
        header: "Keluar",
        cell: ({ row }) => (
          <span className="bk-tabular text-xs font-medium text-emerald-800">
            {formatNumber(row.original.messagesOut)}
          </span>
        ),
      },
      {
        id: "sessionId",
        accessorKey: "sessionId",
        enableSorting: false,
        meta: {
          exportHeader: "Session ID",
        },
        header: "Session ID",
        cell: ({ row }) => (
          <span className="font-mono text-xs text-fg-muted">{row.original.sessionId}</span>
        ),
      },
      {
        id: "updatedAt",
        accessorKey: "updatedAt",
        enableSorting: false,
        meta: {
          exportHeader: "Diperbarui",
          exportValue: (d) => formatDateTime(d.updatedAt),
        },
        header: "Diperbarui",
        cell: ({ row }) => (
          <span className="whitespace-nowrap text-xs text-fg-muted">
            {formatDateTime(row.original.updatedAt)}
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
          const d = row.original;
          return (
            <div className="flex items-center justify-end gap-1.5">
              <Button
                variant="outline"
                size="sm"
                title="Restart Session"
                onClick={() => setPendingAction({ device: d, action: "restart" })}
              >
                <ArrowClockwise size={13} weight="bold" aria-hidden="true" />
                Restart
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className="text-rose-700 hover:bg-rose-50 hover:text-rose-800"
                title="Force Logout"
                onClick={() => setPendingAction({ device: d, action: "logout" })}
              >
                <Power size={13} weight="bold" aria-hidden="true" />
                Logout
              </Button>
            </div>
          );
        },
      },
    ],
    [],
  );

  const hasActiveFilters = Boolean(searchInput.trim() || debouncedQ || status);

  return (
    <>
      <DataTable
        tableId="platform-devices"
        mode="server"
        data={rows}
        columns={columns}
        getRowId={(d) => d.id}
        exportFilename="platform-devices"
        exportSheetName="Devices"
        loading={loading}
        error={error}
        onRetry={() => void fetchDevices()}
        onRefresh={fetchDevices}
        lastUpdated={lastUpdated}
        searchValue={searchInput}
        onSearchChange={handleSearchChange}
        searchPlaceholder="Cari label, nomor HP, atau tenant..."
        hasActiveFilters={hasActiveFilters}
        onResetFilters={handleResetFilters}
        page={page}
        pageSize={pageSize}
        totalCount={total}
        onPageChange={handlePageChange}
        onPageSizeChange={handlePageSizeChange}
        filterControls={
          <Select
            aria-label="Filter status device"
            value={status}
            onChange={(e) => handleStatusChange(e.target.value)}
            className="h-9 min-w-[160px] rounded-full px-3 py-1 text-xs"
          >
            <option value="">Semua Status</option>
            <option value="ready">Terhubung (ready)</option>
            <option value="pairing">Pairing</option>
            <option value="disconnected">Terputus</option>
            <option value="banned">Diblokir</option>
          </Select>
        }
        renderMobileCard={(d) => (
          <div className="space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="truncate font-semibold text-fg">{d.label}</p>
                <Link
                  href={`/platform/tenants/${d.tenantId}`}
                  className="mt-0.5 inline-flex items-center gap-1 text-xs text-fg-muted hover:text-emerald-700"
                >
                  <Buildings size={12} aria-hidden="true" />
                  <span className="truncate">{d.tenantName}</span>
                </Link>
              </div>
              <StatusBadge domain="device" value={d.status} />
            </div>

            <div className="grid grid-cols-2 gap-2 text-xs">
              <div>
                <p className="text-fg-faint">Nomor WA</p>
                <p className="bk-tabular font-mono text-fg">
                  {d.phoneNumber ? formatPhoneId(d.phoneNumber) : "—"}
                </p>
              </div>
              <div>
                <p className="text-fg-faint">Pesan In / Out</p>
                <p className="bk-tabular text-fg">
                  <span className="text-sky-800">{formatNumber(d.messagesIn)}</span>
                  {" / "}
                  <span className="text-emerald-800">{formatNumber(d.messagesOut)}</span>
                </p>
              </div>
            </div>

            <p className="truncate font-mono text-[11px] text-fg-faint">
              Session: {d.sessionId}
            </p>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setPendingAction({ device: d, action: "restart" })}
              >
                <ArrowClockwise size={13} weight="bold" aria-hidden="true" />
                Restart
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className="text-rose-700 hover:bg-rose-50 hover:text-rose-800"
                onClick={() => setPendingAction({ device: d, action: "logout" })}
              >
                <Power size={13} weight="bold" aria-hidden="true" />
                Logout
              </Button>
            </div>
          </div>
        )}
        emptyTitle="Tidak ada device ditemukan"
        emptyDescription="Coba ubah kata kunci pencarian atau filter status."
      />

      <ConfirmDialog
        open={pendingAction !== null}
        onOpenChange={(open) => {
          if (!open) setPendingAction(null);
        }}
        title={
          pendingAction?.action === "logout"
            ? "Force Logout Device?"
            : "Restart Session Device?"
        }
        description={
          pendingAction?.action === "logout" ? (
            <>
              Device <strong>{pendingAction.device.label}</strong> milik{" "}
              <strong>{pendingAction.device.tenantName}</strong> akan diputuskan dari WhatsApp dan
              harus dipasangkan ulang dengan QR code.
            </>
          ) : (
            <>
              Session WhatsApp untuk device <strong>{pendingAction?.device.label}</strong> milik{" "}
              <strong>{pendingAction?.device.tenantName}</strong> akan dimulai ulang.
            </>
          )
        }
        confirmLabel={pendingAction?.action === "logout" ? "Force Logout" : "Restart"}
        tone={pendingAction?.action === "logout" ? "danger" : "warning"}
        onConfirm={handleConfirmAction}
      />
    </>
  );
}
