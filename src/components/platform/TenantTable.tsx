"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { DownloadSimple } from "@phosphor-icons/react";
import type { SortingState } from "@tanstack/react-table";
import {
  DataTable,
  DataTableColumnHeader,
  type DataTableColumnDef,
} from "@/components/data-table";
import { StatusBadge } from "@/components/ui/Badge";
import { Select } from "@/components/ui/controls";
import { formatDate, formatNumber } from "@/lib/format";
import type { TenantListRow, TenantListStatus, TenantSortBy } from "@/lib/platform";

interface PlanOption {
  id: string;
  name: string;
}

interface TenantTableProps {
  plans?: PlanOption[];
}

const DEFAULT_PAGE_SIZE = 20;
const VALID_STATUSES: ReadonlySet<string> = new Set([
  "all",
  "active",
  "suspended",
  "archived",
]);
const VALID_SORT_BY: ReadonlySet<string> = new Set([
  "name",
  "createdAt",
  "planName",
  "devices",
  "users",
  "messages",
]);

function getTenantStatus(t: TenantListRow): "archived" | "suspended" | "active" {
  if (t.archivedAt) return "archived";
  if (t.suspendedAt) return "suspended";
  return "active";
}

export function TenantTable({ plans = [] }: TenantTableProps) {
  const router = useRouter();
  const sp = useSearchParams();

  const initialQ = sp.get("q") ?? "";
  const rawStatus = sp.get("status") ?? "all";
  const initialStatus: TenantListStatus = VALID_STATUSES.has(rawStatus)
    ? (rawStatus as TenantListStatus)
    : "all";
  const initialPlanId = sp.get("planId") ?? "";
  const initialPage = Math.max(1, Number(sp.get("page") ?? "1") || 1);
  const rawSortBy = sp.get("sortBy") ?? "createdAt";
  const initialSortBy: TenantSortBy = VALID_SORT_BY.has(rawSortBy)
    ? (rawSortBy as TenantSortBy)
    : "createdAt";
  const initialSortDir = sp.get("sortDir") === "asc" ? "asc" : "desc";

  const [rows, setRows] = useState<TenantListRow[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);

  const [searchInput, setSearchInput] = useState(initialQ);
  const [debouncedQ, setDebouncedQ] = useState(initialQ.trim());
  const [status, setStatus] = useState<TenantListStatus>(initialStatus);
  const [planId, setPlanId] = useState(initialPlanId);
  const [page, setPage] = useState(initialPage);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const [sorting, setSorting] = useState<SortingState>([
    { id: initialSortBy, desc: initialSortDir === "desc" },
  ]);

  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const activeSort = sorting[0];
  const sortBy: TenantSortBy =
    activeSort && VALID_SORT_BY.has(activeSort.id)
      ? (activeSort.id as TenantSortBy)
      : "createdAt";
  const sortDir: "asc" | "desc" = activeSort ? (activeSort.desc ? "desc" : "asc") : "desc";

  const fetchTenants = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (debouncedQ) qs.set("q", debouncedQ);
      if (status !== "all") qs.set("status", status);
      if (planId) qs.set("planId", planId);
      qs.set("sortBy", sortBy);
      qs.set("sortDir", sortDir);
      qs.set("page", String(page));
      qs.set("limit", String(pageSize));

      const res = await fetch(`/api/platform/tenants?${qs.toString()}`, {
        cache: "no-store",
      });
      const data = (await res.json().catch(() => null)) as {
        tenants?: TenantListRow[];
        total?: number;
        error?: string;
      } | null;
      if (!res.ok) {
        throw new Error(data?.error ?? "Gagal memuat daftar tenant");
      }
      setRows(Array.isArray(data?.tenants) ? data.tenants : []);
      setTotal(Number(data?.total ?? 0));
      setLastUpdated(new Date());
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal memuat daftar tenant");
    } finally {
      setLoading(false);
    }
  }, [debouncedQ, status, planId, sortBy, sortDir, page, pageSize]);

  useEffect(() => {
    const t = setTimeout(() => {
      void fetchTenants();
    }, 0);
    return () => clearTimeout(t);
  }, [fetchTenants]);

  useEffect(() => {
    const qs = new URLSearchParams();
    if (debouncedQ) qs.set("q", debouncedQ);
    if (status !== "all") qs.set("status", status);
    if (planId) qs.set("planId", planId);
    if (page > 1) qs.set("page", String(page));
    if (sortBy !== "createdAt") qs.set("sortBy", sortBy);
    if (sortDir !== "desc") qs.set("sortDir", sortDir);
    const queryStr = qs.toString();
    router.replace(queryStr ? `/platform/tenants?${queryStr}` : "/platform/tenants", {
      scroll: false,
    });
  }, [debouncedQ, status, planId, page, sortBy, sortDir, router]);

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
      const next: TenantListStatus = VALID_STATUSES.has(nextRaw)
        ? (nextRaw as TenantListStatus)
        : "all";
      if (next === status) return;
      setStatus(next);
      setPage(1);
    },
    [status],
  );

  const handlePlanChange = useCallback(
    (next: string) => {
      if (next === planId) return;
      setPlanId(next);
      setPage(1);
    },
    [planId],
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
      status === "all" &&
      planId === "" &&
      page === 1;
    if (isAlreadyDefault) return;
    setSearchInput("");
    setDebouncedQ("");
    setStatus("all");
    setPlanId("");
    setPage(1);
  }, [searchInput, debouncedQ, status, planId, page]);

  const exportUrl = useMemo(() => {
    const qs = new URLSearchParams();
    if (debouncedQ) qs.set("q", debouncedQ);
    if (status !== "all") qs.set("status", status);
    if (planId) qs.set("planId", planId);
    const queryStr = qs.toString();
    return queryStr
      ? `/api/platform/tenants/export?${queryStr}`
      : "/api/platform/tenants/export";
  }, [debouncedQ, status, planId]);

  const columns = useMemo<DataTableColumnDef<TenantListRow>[]>(
    () => [
      {
        id: "name",
        accessorKey: "name",
        meta: { sticky: true, exportHeader: "Nama Tenant" },
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title="Tenant" />
        ),
        cell: ({ row }) => {
          const t = row.original;
          return (
            <div className="min-w-[160px]">
              <Link
                href={`/platform/tenants/${t.id}`}
                className="font-medium text-fg transition-colors hover:text-emerald-700"
              >
                {t.name}
              </Link>
            </div>
          );
        },
      },
      {
        id: "planName",
        accessorKey: "planName",
        meta: {
          exportHeader: "Plan",
          exportValue: (t) => t.planName ?? "",
        },
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title="Plan" />
        ),
        cell: ({ row }) => (
          <span className="text-fg-muted">{row.original.planName ?? "—"}</span>
        ),
      },
      {
        id: "devices",
        accessorKey: "devices",
        meta: { numeric: true, align: "right", exportHeader: "Device" },
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title="Device" align="right" />
        ),
        cell: ({ row }) => (
          <span className="text-fg-muted">{formatNumber(row.original.devices)}</span>
        ),
      },
      {
        id: "users",
        accessorKey: "users",
        meta: { numeric: true, align: "right", exportHeader: "User" },
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title="User" align="right" />
        ),
        cell: ({ row }) => (
          <span className="text-fg-muted">{formatNumber(row.original.users)}</span>
        ),
      },
      {
        id: "messages",
        accessorKey: "messages",
        meta: { numeric: true, align: "right", exportHeader: "Pesan" },
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title="Pesan" align="right" />
        ),
        cell: ({ row }) => (
          <span className="text-fg-muted">{formatNumber(row.original.messages)}</span>
        ),
      },
      {
        id: "status",
        accessorFn: (t) => getTenantStatus(t),
        enableSorting: false,
        meta: {
          exportHeader: "Status",
          exportValue: (t) => getTenantStatus(t),
        },
        header: "Status",
        cell: ({ row }) => {
          const t = row.original;
          const st = getTenantStatus(t);
          return (
            <div className="flex flex-wrap items-center gap-1.5">
              <StatusBadge domain="tenantStatus" value={st} />
              {t.delayEnabled && !t.archivedAt ? (
                <span
                  className="inline-flex items-center whitespace-nowrap rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-900"
                  title="Random delay kirim aktif"
                >
                  Delay
                </span>
              ) : null}
            </div>
          );
        },
      },
      {
        id: "createdAt",
        accessorKey: "createdAt",
        meta: {
          exportHeader: "Dibuat Pada",
          exportValue: (t) => formatDate(t.createdAt),
        },
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title="Dibuat" />
        ),
        cell: ({ row }) => (
          <span className="whitespace-nowrap text-xs text-fg-muted">
            {formatDate(row.original.createdAt)}
          </span>
        ),
      },
    ],
    [],
  );

  const hasActiveFilters = status !== "all" || planId !== "";

  return (
    <DataTable<TenantListRow>
      tableId="platform-tenants"
      mode="server"
      data={rows}
      columns={columns}
      getRowId={(t) => t.id}
      exportFilename="pintasend-tenants"
      exportSheetName="Tenants"
      loading={loading}
      error={error}
      onRetry={() => void fetchTenants()}
      onRefresh={() => void fetchTenants()}
      lastUpdated={lastUpdated}
      searchValue={searchInput}
      onSearchChange={handleSearchChange}
      searchPlaceholder="Cari nama tenant…"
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
      emptyTitle="Belum ada tenant"
      emptyDescription="Buat tenant baru untuk mulai menggunakan platform PintaSend."
      filterControls={
        <div className="flex flex-wrap items-center gap-2">
          <Select
            aria-label="Filter status tenant"
            value={status}
            onChange={(e) => handleStatusChange(e.target.value)}
            className="w-auto min-w-[140px] py-2 text-xs sm:text-xs"
          >
            <option value="all">Semua status</option>
            <option value="active">Aktif</option>
            <option value="suspended">Ditangguhkan</option>
            <option value="archived">Diarsipkan</option>
          </Select>
          {plans.length > 0 ? (
            <Select
              aria-label="Filter plan tenant"
              value={planId}
              onChange={(e) => handlePlanChange(e.target.value)}
              className="w-auto min-w-[140px] py-2 text-xs sm:text-xs"
            >
              <option value="">Semua plan</option>
              {plans.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Select>
          ) : null}
          <a
            href={exportUrl}
            className="inline-flex h-9 items-center gap-1.5 rounded-full border border-line bg-surface px-3.5 text-xs font-semibold text-fg transition hover:border-fg-faint/40 hover:bg-surface-2"
          >
            <DownloadSimple size={14} weight="bold" aria-hidden="true" />
            Export CSV (Server)
          </a>
        </div>
      }
      renderMobileCard={(t) => {
        const st = getTenantStatus(t);
        return (
          <div className="space-y-2">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <Link
                  href={`/platform/tenants/${t.id}`}
                  className="font-medium text-fg hover:text-emerald-700"
                >
                  {t.name}
                </Link>
                <p className="text-xs text-fg-muted">{t.planName ?? "Tanpa plan"}</p>
              </div>
              <StatusBadge domain="tenantStatus" value={st} />
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-fg-muted">
              <span>Device: {formatNumber(t.devices)}</span>
              <span>User: {formatNumber(t.users)}</span>
              <span>Pesan: {formatNumber(t.messages)}</span>
              <span>{formatDate(t.createdAt)}</span>
            </div>
          </div>
        );
      }}
    />
  );
}
