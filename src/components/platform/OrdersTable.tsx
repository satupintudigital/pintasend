"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ArrowClockwise,
  CheckCircle,
  DownloadSimple,
  XCircle,
} from "@phosphor-icons/react";
import type { SortingState } from "@tanstack/react-table";
import {
  DataTable,
  DataTableColumnHeader,
  type DataTableColumnDef,
} from "@/components/data-table";
import { StatusBadge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Select } from "@/components/ui/controls";
import { formatDateTime, formatRupiah } from "@/lib/format";
import { notify } from "@/lib/notify";
import type {
  OrderSortBy,
  OrderSortDir,
  PlatformOrderRow,
} from "@/lib/platform";

interface OrdersTableProps {
  initial?: PlatformOrderRow[];
  initialTotal?: number;
}

const DEFAULT_PAGE_SIZE = 25;

const KIND_LABEL: Record<string, string> = {
  first_subscription: "Paket pertama",
  renewal_subscription: "Perpanjangan",
  addon: "Add-on",
  topup: "Top-up",
  ai_wallet_topup: "Top-up AI Wallet",
};

const VALID_STATUSES = new Set(["", "pending", "paid", "expired", "cancelled"]);
const VALID_KINDS = new Set([
  "",
  "first_subscription",
  "renewal_subscription",
  "addon",
  "topup",
  "ai_wallet_topup",
]);
const VALID_SORT_BY = new Set([
  "createdAt",
  "amount",
  "status",
  "kind",
  "tenantName",
  "paidAt",
]);

export function OrdersTable({ initial, initialTotal }: OrdersTableProps) {
  const router = useRouter();
  const sp = useSearchParams();

  const initialQ = sp.get("q") ?? "";
  const rawStatus = sp.get("status") ?? "";
  const initialStatus = VALID_STATUSES.has(rawStatus) ? rawStatus : "";
  const rawKind = sp.get("kind") ?? "";
  const initialKind = VALID_KINDS.has(rawKind) ? rawKind : "";
  const rawSortBy = sp.get("sortBy") ?? "createdAt";
  const initialSortBy: OrderSortBy = VALID_SORT_BY.has(rawSortBy)
    ? (rawSortBy as OrderSortBy)
    : "createdAt";
  const initialSortDir: OrderSortDir = sp.get("sortDir") === "asc" ? "asc" : "desc";
  const initialPage = Math.max(1, Number(sp.get("page") ?? "1") || 1);

  const hasMatchingSsrInitial =
    Array.isArray(initial) &&
    !initialQ &&
    !initialStatus &&
    !initialKind &&
    initialPage === 1 &&
    initialSortBy === "createdAt" &&
    initialSortDir === "desc";

  const [rows, setRows] = useState<PlatformOrderRow[]>(
    hasMatchingSsrInitial ? initial : [],
  );
  const [total, setTotal] = useState<number>(
    hasMatchingSsrInitial ? (initialTotal ?? initial.length) : 0,
  );
  const [loading, setLoading] = useState<boolean>(!hasMatchingSsrInitial);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);

  const [searchInput, setSearchInput] = useState(initialQ);
  const [debouncedQ, setDebouncedQ] = useState(initialQ.trim());
  const [status, setStatus] = useState(initialStatus);
  const [kind, setKind] = useState(initialKind);
  const [page, setPage] = useState(initialPage);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const [sorting, setSorting] = useState<SortingState>([
    { id: initialSortBy, desc: initialSortDir === "desc" },
  ]);

  const [syncing, setSyncing] = useState(false);
  const [markPaidTarget, setMarkPaidTarget] = useState<PlatformOrderRow | null>(null);
  const [cancelTarget, setCancelTarget] = useState<PlatformOrderRow | null>(null);

  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const skipInitialFetchRef = useRef<boolean>(hasMatchingSsrInitial);

  const activeSort = sorting[0];
  const sortBy: OrderSortBy =
    activeSort && VALID_SORT_BY.has(activeSort.id)
      ? (activeSort.id as OrderSortBy)
      : "createdAt";
  const sortDir: OrderSortDir = activeSort
    ? activeSort.desc
      ? "desc"
      : "asc"
    : "desc";

  const fetchOrders = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (debouncedQ) qs.set("q", debouncedQ);
      if (status) qs.set("status", status);
      if (kind) qs.set("kind", kind);
      qs.set("sortBy", sortBy);
      qs.set("sortDir", sortDir);
      qs.set("page", String(page));
      qs.set("pageSize", String(pageSize));

      const res = await fetch(`/api/platform/orders?${qs.toString()}`, {
        cache: "no-store",
      });
      const data = (await res.json().catch(() => null)) as {
        orders?: PlatformOrderRow[];
        total?: number;
        error?: string;
      } | null;
      if (!res.ok) {
        throw new Error(data?.error ?? "Gagal memuat daftar order");
      }
      setRows(Array.isArray(data?.orders) ? data.orders : []);
      setTotal(Number(data?.total ?? 0));
      setLastUpdated(new Date());
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal memuat daftar order");
    } finally {
      setLoading(false);
    }
  }, [debouncedQ, status, kind, sortBy, sortDir, page, pageSize]);

  useEffect(() => {
    if (skipInitialFetchRef.current) {
      skipInitialFetchRef.current = false;
      return;
    }
    const t = setTimeout(() => {
      void fetchOrders();
    }, 0);
    return () => clearTimeout(t);
  }, [fetchOrders]);

  useEffect(() => {
    const qs = new URLSearchParams();
    if (debouncedQ) qs.set("q", debouncedQ);
    if (status) qs.set("status", status);
    if (kind) qs.set("kind", kind);
    if (page > 1) qs.set("page", String(page));
    if (sortBy !== "createdAt") qs.set("sortBy", sortBy);
    if (sortDir !== "desc") qs.set("sortDir", sortDir);
    const queryStr = qs.toString();
    router.replace(queryStr ? `/platform/orders?${queryStr}` : "/platform/orders", {
      scroll: false,
    });
  }, [debouncedQ, status, kind, page, sortBy, sortDir, router]);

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

  const handleKindChange = useCallback(
    (nextRaw: string) => {
      const next = VALID_KINDS.has(nextRaw) ? nextRaw : "";
      if (next === kind) return;
      setKind(next);
      setPage(1);
    },
    [kind],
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
      searchInput === "" &&
      debouncedQ === "" &&
      status === "" &&
      kind === "" &&
      page === 1;
    if (isAlreadyDefault) return;
    setSearchInput("");
    setDebouncedQ("");
    setStatus("");
    setKind("");
    setPage(1);
  }, [searchInput, debouncedQ, status, kind, page]);

  async function handleResyncTripay() {
    if (syncing) return;
    setSyncing(true);
    try {
      const res = await fetch("/api/billing/sync", { method: "POST" });
      const d = (await res.json().catch(() => ({}))) as {
        expired?: number;
        paid?: number;
        expiredFromGateway?: number;
        stillPending?: number;
        error?: string;
      };
      if (!res.ok) throw new Error(d.error ?? "Sinkronisasi Tripay gagal");
      notify.success(
        `Resync selesai: ${d.paid ?? 0} lunas, ${d.expiredFromGateway ?? 0} expired lokal, ${d.expired ?? 0} expired waktu, ${d.stillPending ?? 0} masih pending.`,
      );
      await fetchOrders();
    } catch (e) {
      notify.error(e instanceof Error ? e.message : "Sinkronisasi Tripay gagal");
    } finally {
      setSyncing(false);
    }
  }

  async function handleConfirmMarkPaid() {
    if (!markPaidTarget) return;
    const order = markPaidTarget;
    const res = await fetch(`/api/platform/orders/${order.id}/mark-paid`, {
      method: "POST",
    });
    const d = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      throw new Error(d.error ?? "Gagal menandai order lunas");
    }
    notify.success(
      `Order ${order.id.slice(0, 8)}… (${order.tenantName}) ditandai lunas.`,
    );
    setMarkPaidTarget(null);
    await fetchOrders();
  }

  async function handleConfirmCancel() {
    if (!cancelTarget) return;
    const order = cancelTarget;
    const res = await fetch(`/api/platform/orders/${order.id}/cancel`, {
      method: "POST",
    });
    const d = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      throw new Error(d.error ?? "Gagal membatalkan order");
    }
    notify.success(
      `Order ${order.id.slice(0, 8)}… (${order.tenantName}) dibatalkan.`,
    );
    setCancelTarget(null);
    await fetchOrders();
  }

  const exportUrl = useMemo(() => {
    const qs = new URLSearchParams();
    if (debouncedQ) qs.set("q", debouncedQ);
    if (status) qs.set("status", status);
    if (kind) qs.set("kind", kind);
    const queryStr = qs.toString();
    return queryStr
      ? `/api/platform/orders/export?${queryStr}`
      : "/api/platform/orders/export";
  }, [debouncedQ, status, kind]);

  const columns = useMemo<DataTableColumnDef<PlatformOrderRow>[]>(
    () => [
      {
        id: "tenantName",
        accessorKey: "tenantName",
        meta: { sticky: true, exportHeader: "Tenant" },
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title="Tenant" />
        ),
        cell: ({ row }) => {
          const o = row.original;
          return (
            <div className="min-w-[160px]">
              <p className="font-medium text-fg">{o.tenantName}</p>
              <p className="font-mono text-[11px] text-fg-muted">
                {o.id.slice(0, 8)}…
              </p>
            </div>
          );
        },
      },
      {
        id: "kind",
        accessorKey: "kind",
        meta: {
          exportHeader: "Jenis",
          exportValue: (o) => KIND_LABEL[o.kind] ?? o.kind,
        },
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title="Jenis" />
        ),
        cell: ({ row }) => (
          <span className="whitespace-nowrap text-fg-muted">
            {KIND_LABEL[row.original.kind] ?? row.original.kind}
          </span>
        ),
      },
      {
        id: "status",
        accessorKey: "status",
        meta: { exportHeader: "Status" },
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title="Status" />
        ),
        cell: ({ row }) => (
          <StatusBadge domain="order" value={row.original.status} />
        ),
      },
      {
        id: "amount",
        accessorKey: "amount",
        meta: {
          numeric: true,
          align: "right",
          exportHeader: "Jumlah (Rp)",
        },
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title="Jumlah" align="right" />
        ),
        cell: ({ row }) => (
          <span className="whitespace-nowrap font-medium text-fg bk-tabular">
            {formatRupiah(row.original.amount)}
          </span>
        ),
      },
      {
        id: "payMethod",
        accessorKey: "payMethod",
        enableSorting: false,
        meta: {
          exportHeader: "Metode Bayar",
          exportValue: (o) => o.payMethod ?? "",
        },
        header: "Metode",
        cell: ({ row }) =>
          row.original.payMethod ? (
            <StatusBadge domain="payMethod" value={row.original.payMethod} />
          ) : (
            <span className="text-xs text-fg-muted">—</span>
          ),
      },
      {
        id: "createdAt",
        accessorKey: "createdAt",
        meta: {
          exportHeader: "Dibuat Pada",
          exportValue: (o) => formatDateTime(o.createdAt),
        },
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title="Dibuat" />
        ),
        cell: ({ row }) => (
          <span className="whitespace-nowrap text-xs text-fg-muted">
            {formatDateTime(row.original.createdAt)}
          </span>
        ),
      },
      {
        id: "paidAt",
        accessorKey: "paidAt",
        meta: {
          exportHeader: "Lunas Pada",
          exportValue: (o) => (o.paidAt ? formatDateTime(o.paidAt) : ""),
        },
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title="Lunas" />
        ),
        cell: ({ row }) => (
          <span className="whitespace-nowrap text-xs text-fg-muted">
            {row.original.paidAt ? formatDateTime(row.original.paidAt) : "—"}
          </span>
        ),
      },
      {
        id: "actions",
        enableSorting: false,
        enableHiding: false,
        meta: { align: "right", exportable: false },
        header: () => <span className="sr-only">Aksi</span>,
        cell: ({ row }) => {
          const o = row.original;
          if (o.status !== "pending") {
            return <span className="text-xs text-fg-muted">—</span>;
          }
          return (
            <div className="inline-flex items-center justify-end gap-1.5">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setMarkPaidTarget(o)}
              >
                <CheckCircle size={13} weight="bold" aria-hidden="true" />
                Tandai Lunas
              </Button>
              <Button
                variant="danger"
                size="sm"
                onClick={() => setCancelTarget(o)}
              >
                <XCircle size={13} weight="bold" aria-hidden="true" />
                Batalkan
              </Button>
            </div>
          );
        },
      },
    ],
    [],
  );

  const hasActiveFilters = status !== "" || kind !== "";

  return (
    <>
      <DataTable<PlatformOrderRow>
        tableId="platform-orders"
        mode="server"
        data={rows}
        columns={columns}
        getRowId={(o) => o.id}
        exportFilename="pintasend-orders"
        exportSheetName="Orders"
        loading={loading}
        error={error}
        onRetry={() => void fetchOrders()}
        onRefresh={() => void fetchOrders()}
        lastUpdated={lastUpdated}
        searchValue={searchInput}
        onSearchChange={handleSearchChange}
        searchPlaceholder="Cari tenant atau ID order…"
        hasActiveFilters={hasActiveFilters}
        onResetFilters={handleResetFilters}
        sorting={sorting}
        onSortingChange={(updater) => {
          setSorting((prev) => {
            const next = typeof updater === "function" ? updater(prev) : updater;
            return next.length > 0 ? next : [{ id: "createdAt", desc: true }];
          });
          setPage(1);
        }}
        page={page}
        pageSize={pageSize}
        totalCount={total}
        onPageChange={handlePageChange}
        onPageSizeChange={handlePageSizeChange}
        emptyTitle="Tidak ada order"
        emptyDescription="Belum ada order pembayaran yang sesuai dengan filter saat ini."
        filterControls={
          <div className="flex flex-wrap items-center gap-2">
            <Select
              aria-label="Filter status order"
              value={status}
              onChange={(e) => handleStatusChange(e.target.value)}
              className="w-auto min-w-[145px] py-2 text-xs sm:text-xs"
            >
              <option value="">Semua status</option>
              <option value="pending">Menunggu bayar</option>
              <option value="paid">Lunas</option>
              <option value="expired">Kedaluwarsa</option>
              <option value="cancelled">Dibatalkan</option>
            </Select>
            <Select
              aria-label="Filter jenis order"
              value={kind}
              onChange={(e) => handleKindChange(e.target.value)}
              className="w-auto min-w-[145px] py-2 text-xs sm:text-xs"
            >
              <option value="">Semua jenis</option>
              <option value="first_subscription">Paket pertama</option>
              <option value="renewal_subscription">Perpanjangan</option>
              <option value="addon">Add-on</option>
              <option value="topup">Top-up</option>
              <option value="ai_wallet_topup">Top-up AI Wallet</option>
            </Select>
            <a
              href={exportUrl}
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-line bg-surface px-3.5 text-xs font-semibold text-fg transition hover:border-fg-faint/40 hover:bg-surface-2"
            >
              <DownloadSimple size={14} weight="bold" aria-hidden="true" />
              Export CSV (Server)
            </a>
            <Button
              variant="primary"
              size="sm"
              loading={syncing}
              onClick={() => void handleResyncTripay()}
            >
              {!syncing ? (
                <ArrowClockwise size={14} weight="bold" aria-hidden="true" />
              ) : null}
              Resync Tripay
            </Button>
          </div>
        }
        renderMobileCard={(o) => (
          <div className="space-y-2.5">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="truncate font-medium text-fg">{o.tenantName}</p>
                <p className="font-mono text-[11px] text-fg-muted">
                  {o.id.slice(0, 8)}… · {KIND_LABEL[o.kind] ?? o.kind}
                </p>
              </div>
              <StatusBadge domain="order" value={o.status} />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-fg bk-tabular">
                {formatRupiah(o.amount)}
              </span>
              {o.payMethod ? (
                <StatusBadge domain="payMethod" value={o.payMethod} />
              ) : null}
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-fg-muted">
              <span>Dibuat: {formatDateTime(o.createdAt)}</span>
              {o.paidAt ? <span>Lunas: {formatDateTime(o.paidAt)}</span> : null}
            </div>
            {o.status === "pending" ? (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setMarkPaidTarget(o)}
                >
                  <CheckCircle size={13} weight="bold" aria-hidden="true" />
                  Tandai Lunas
                </Button>
                <Button
                  variant="danger"
                  size="sm"
                  onClick={() => setCancelTarget(o)}
                >
                  <XCircle size={13} weight="bold" aria-hidden="true" />
                  Batalkan
                </Button>
              </div>
            ) : null}
          </div>
        )}
      />

      <ConfirmDialog
        open={Boolean(markPaidTarget)}
        onOpenChange={(open) => {
          if (!open) setMarkPaidTarget(null);
        }}
        title="Tandai Order Lunas?"
        description={
          markPaidTarget ? (
            <>
              Order{" "}
              <span className="font-mono font-semibold">
                {markPaidTarget.id.slice(0, 8)}…
              </span>{" "}
              milik <b>{markPaidTarget.tenantName}</b> sebesar{" "}
              <b>{formatRupiah(markPaidTarget.amount)}</b> akan ditandai lunas secara
              manual. Efeknya sama dengan pembayaran Tripay sukses (aktifkan tenant /
              grant add-on / isi kredit).
            </>
          ) : null
        }
        confirmLabel="Ya, Tandai Lunas"
        tone="default"
        onConfirm={handleConfirmMarkPaid}
      />

      <ConfirmDialog
        open={Boolean(cancelTarget)}
        onOpenChange={(open) => {
          if (!open) setCancelTarget(null);
        }}
        title="Batalkan Order Pending?"
        description={
          cancelTarget ? (
            <>
              Order{" "}
              <span className="font-mono font-semibold">
                {cancelTarget.id.slice(0, 8)}…
              </span>{" "}
              milik <b>{cancelTarget.tenantName}</b> sebesar{" "}
              <b>{formatRupiah(cancelTarget.amount)}</b> akan diubah statusnya menjadi{" "}
              <b>cancelled</b>. Tindakan ini tidak dapat dikembalikan.
            </>
          ) : null
        }
        confirmLabel="Ya, Batalkan Order"
        tone="danger"
        onConfirm={handleConfirmCancel}
      />
    </>
  );
}
