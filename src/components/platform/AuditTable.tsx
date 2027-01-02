"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  CaretDown,
  Check,
  Copy,
  DownloadSimple,
  Eye,
} from "@phosphor-icons/react";
import {
  DataTable,
  type DataTableColumnDef,
} from "@/components/data-table";
import { StatusBadge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { formatDateTime } from "@/lib/format";
import { notify } from "@/lib/notify";
import { parseUserAgent } from "@/lib/userAgent";

export interface AuditRow {
  id: string;
  tenantId: string | null;
  actorUserId: string | null;
  actorEmail: string;
  actorRole: string;
  action: string;
  targetType: string | null;
  targetId: string | null;
  meta: string;
  ip: string | null;
  userAgent: string | null;
  createdAt: string;
}

interface TenantOption {
  id: string;
  name: string;
}

interface AuditTableProps {
  tenants?: TenantOption[];
}

const DEFAULT_PAGE_SIZE = 25;

const toolbarControlCls =
  "h-10 w-full rounded-full border border-line bg-surface px-3.5 text-xs text-fg transition-colors focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20 sm:h-9 sm:w-auto";
const toolbarSelectCls = `${toolbarControlCls} cursor-pointer appearance-none pr-8`;

const ACTION_PRESETS = [
  "tenant.create",
  "tenant.update",
  "tenant.suspend",
  "tenant.unsuspend",
  "tenant.archive",
  "tenant.plan",
  "tenant.impersonate",
  "order.mark_paid",
  "order.cancel",
  "invoice.create",
  "invoice.generate",
  "invoice.mark_paid",
  "invoice.void",
  "plan.create",
  "plan.update",
  "plan.archive",
  "addon.create",
  "addon.update",
  "addon.archive",
  "broadcast.create",
  "broadcast.update",
  "broadcast.cancel",
  "broadcast.delete",
  "user.create",
  "user.update",
  "user.delete",
  "device.restart",
  "device.logout",
  "api_key.create",
  "api_key.revoke",
  "webhook.create",
  "webhook.delete",
] as const;

function prettyJson(raw: string): string {
  try {
    return JSON.stringify(JSON.parse(raw), null, 2);
  } catch {
    return raw;
  }
}

export function AuditTable({ tenants = [] }: AuditTableProps) {
  const router = useRouter();
  const sp = useSearchParams();

  const initialQ = sp.get("q") ?? "";
  const initialAction = sp.get("action") ?? "";
  const initialTenantId = sp.get("tenantId") ?? "";
  const initialFrom = sp.get("from") ?? "";
  const initialTo = sp.get("to") ?? "";
  const initialPage = Math.max(1, Number(sp.get("page") ?? "1") || 1);

  const [rows, setRows] = useState<AuditRow[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);

  const [searchInput, setSearchInput] = useState(initialQ);
  const [debouncedQ, setDebouncedQ] = useState(initialQ.trim());
  const [action, setAction] = useState(initialAction);
  const [tenantId, setTenantId] = useState(initialTenantId);
  const [from, setFrom] = useState(initialFrom);
  const [to, setTo] = useState(initialTo);
  const [page, setPage] = useState(initialPage);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);

  const [detailRow, setDetailRow] = useState<AuditRow | null>(null);
  const [copiedMeta, setCopiedMeta] = useState(false);

  const detailUa = useMemo(
    () => parseUserAgent(detailRow?.userAgent),
    [detailRow],
  );

  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const tenantNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const t of tenants) map.set(t.id, t.name);
    return map;
  }, [tenants]);

  const fetchLogs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (debouncedQ) qs.set("q", debouncedQ);
      if (action) qs.set("action", action);
      if (tenantId) qs.set("tenantId", tenantId);
      if (from) qs.set("from", from);
      if (to) qs.set("to", to);
      qs.set("page", String(page));
      qs.set("limit", String(pageSize));

      const res = await fetch(`/api/platform/audit?${qs.toString()}`, {
        cache: "no-store",
      });
      const data = (await res.json().catch(() => null)) as {
        logs?: AuditRow[];
        total?: number;
        error?: string;
      } | null;
      if (!res.ok) {
        throw new Error(data?.error ?? "Gagal memuat audit log");
      }
      setRows(Array.isArray(data?.logs) ? data.logs : []);
      setTotal(Number(data?.total ?? 0));
      setLastUpdated(new Date());
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal memuat audit log");
    } finally {
      setLoading(false);
    }
  }, [debouncedQ, action, tenantId, from, to, page, pageSize]);

  useEffect(() => {
    const t = setTimeout(() => {
      void fetchLogs();
    }, 0);
    return () => clearTimeout(t);
  }, [fetchLogs]);

  useEffect(() => {
    const qs = new URLSearchParams();
    if (debouncedQ) qs.set("q", debouncedQ);
    if (action) qs.set("action", action);
    if (tenantId) qs.set("tenantId", tenantId);
    if (from) qs.set("from", from);
    if (to) qs.set("to", to);
    if (page > 1) qs.set("page", String(page));
    const queryStr = qs.toString();
    router.replace(queryStr ? `/platform/audit?${queryStr}` : "/platform/audit", {
      scroll: false,
    });
  }, [debouncedQ, action, tenantId, from, to, page, router]);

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

  const handleActionChange = useCallback(
    (next: string) => {
      if (next === action) return;
      setAction(next);
      setPage(1);
    },
    [action],
  );

  const handleTenantChange = useCallback(
    (next: string) => {
      if (next === tenantId) return;
      setTenantId(next);
      setPage(1);
    },
    [tenantId],
  );

  const handleFromChange = useCallback(
    (next: string) => {
      if (next === from) return;
      setFrom(next);
      setPage(1);
    },
    [from],
  );

  const handleToChange = useCallback(
    (next: string) => {
      if (next === to) return;
      setTo(next);
      setPage(1);
    },
    [to],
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
      action === "" &&
      tenantId === "" &&
      from === "" &&
      to === "" &&
      page === 1;
    if (isAlreadyDefault) return;
    setSearchInput("");
    setDebouncedQ("");
    setAction("");
    setTenantId("");
    setFrom("");
    setTo("");
    setPage(1);
  }, [searchInput, debouncedQ, action, tenantId, from, to, page]);

  async function handleCopyMeta(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedMeta(true);
      notify.success("JSON meta disalin ke clipboard.");
      setTimeout(() => setCopiedMeta(false), 1800);
    } catch {
      notify.error("Gagal menyalin ke clipboard.");
    }
  }

  const exportUrl = useMemo(() => {
    const qs = new URLSearchParams();
    if (debouncedQ) qs.set("q", debouncedQ);
    if (action) qs.set("action", action);
    if (tenantId) qs.set("tenantId", tenantId);
    if (from) qs.set("from", from);
    if (to) qs.set("to", to);
    const queryStr = qs.toString();
    return queryStr
      ? `/api/platform/audit/export?${queryStr}`
      : "/api/platform/audit/export";
  }, [debouncedQ, action, tenantId, from, to]);

  const columns = useMemo<DataTableColumnDef<AuditRow>[]>(
    () => [
      {
        id: "createdAt",
        accessorKey: "createdAt",
        enableSorting: false,
        meta: {
          sticky: true,
          exportHeader: "Waktu",
          exportValue: (row) => formatDateTime(row.createdAt),
        },
        header: "Waktu",
        cell: ({ row }) => (
          <span className="whitespace-nowrap text-xs text-fg-muted">
            {formatDateTime(row.original.createdAt)}
          </span>
        ),
      },
      {
        id: "actorEmail",
        accessorKey: "actorEmail",
        enableSorting: false,
        meta: { exportHeader: "Aktor" },
        header: "Aktor",
        cell: ({ row }) => {
          const r = row.original;
          return (
            <div className="min-w-[160px] space-y-1">
              <p className="text-sm text-fg">{r.actorEmail}</p>
              <div className="flex flex-wrap items-center gap-1.5">
                <StatusBadge domain="agentRole" value={r.actorRole} />
                {r.ip ? (
                  <span className="font-mono text-[11px] text-fg-muted">
                    {r.ip}
                  </span>
                ) : null}
              </div>
            </div>
          );
        },
      },
      {
        id: "action",
        accessorKey: "action",
        enableSorting: false,
        meta: { exportHeader: "Action" },
        header: "Action",
        cell: ({ row }) => (
          <div className="space-y-1">
            <StatusBadge domain="auditAction" value={row.original.action} />
            <p className="font-mono text-[11px] text-fg-muted">
              {row.original.action}
            </p>
          </div>
        ),
      },
      {
        id: "target",
        accessorFn: (r) =>
          r.targetType ? `${r.targetType} ${r.targetId ?? ""}`.trim() : "",
        enableSorting: false,
        meta: { exportHeader: "Target" },
        header: "Target",
        cell: ({ row }) => {
          const r = row.original;
          if (!r.targetType) {
            return <span className="text-xs text-fg-muted">—</span>;
          }
          return (
            <div className="text-xs text-fg-muted">
              <span>{r.targetType}</span>{" "}
              {r.targetId ? (
                <span className="font-mono text-fg">{r.targetId}</span>
              ) : null}
            </div>
          );
        },
      },
      {
        id: "tenantId",
        accessorKey: "tenantId",
        enableSorting: false,
        meta: {
          exportHeader: "Tenant",
          exportValue: (r) =>
            r.tenantId
              ? tenantNameMap.get(r.tenantId) ?? r.tenantId
              : "Platform",
        },
        header: "Tenant",
        cell: ({ row }) => {
          const tid = row.original.tenantId;
          if (!tid) {
            return <span className="text-xs text-fg-muted">Platform</span>;
          }
          const tname = tenantNameMap.get(tid);
          return (
            <div className="min-w-[120px]">
              {tname ? (
                <p className="text-xs font-medium text-fg">{tname}</p>
              ) : null}
              <p className="font-mono text-[11px] text-fg-muted">{tid}</p>
            </div>
          );
        },
      },
      {
        id: "detail",
        enableSorting: false,
        enableHiding: false,
        meta: { align: "right", exportable: false },
        header: () => <span className="sr-only">Detail</span>,
        cell: ({ row }) => (
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setCopiedMeta(false);
              setDetailRow(row.original);
            }}
          >
            <Eye size={13} weight="bold" aria-hidden="true" />
            Meta
          </Button>
        ),
      },
    ],
    [tenantNameMap],
  );

  const hasActiveFilters =
    action !== "" || tenantId !== "" || from !== "" || to !== "";
  const formattedMeta = detailRow ? prettyJson(detailRow.meta) : "";

  return (
    <>
      <DataTable<AuditRow>
        tableId="platform-audit"
        mode="server"
        data={rows}
        columns={columns}
        getRowId={(r) => r.id}
        exportFilename="pintasend-audit-log"
        exportSheetName="Audit Log"
        loading={loading}
        error={error}
        onRetry={() => void fetchLogs()}
        onRefresh={() => void fetchLogs()}
        lastUpdated={lastUpdated}
        searchValue={searchInput}
        onSearchChange={handleSearchChange}
        searchPlaceholder="Cari action / target / isi meta…"
        hasActiveFilters={hasActiveFilters}
        onResetFilters={handleResetFilters}
        page={page}
        pageSize={pageSize}
        totalCount={total}
        onPageChange={handlePageChange}
        onPageSizeChange={handlePageSizeChange}
        emptyTitle="Belum ada entri audit"
        emptyDescription="Tidak ada aktivitas yang cocok dengan filter saat ini."
        filterControls={
          <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center">
            <div className="relative w-full sm:w-auto">
              <select
                aria-label="Filter action audit"
                value={action}
                onChange={(e) => handleActionChange(e.target.value)}
                className={`${toolbarSelectCls} sm:min-w-[156px]`}
              >
                <option value="">Semua action</option>
                {action &&
                !(ACTION_PRESETS as readonly string[]).includes(action) ? (
                  <option value={action}>{action}</option>
                ) : null}
                {ACTION_PRESETS.map((preset) => (
                  <option key={preset} value={preset}>
                    {preset}
                  </option>
                ))}
              </select>
              <CaretDown
                size={12}
                weight="bold"
                className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-fg-muted"
                aria-hidden="true"
              />
            </div>
            {tenants.length > 0 ? (
              <div className="relative w-full sm:w-auto">
                <select
                  aria-label="Filter tenant audit"
                  value={tenantId}
                  onChange={(e) => handleTenantChange(e.target.value)}
                  className={`${toolbarSelectCls} sm:min-w-[150px] sm:max-w-[190px]`}
                >
                  <option value="">Semua tenant</option>
                  {tenants.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
                <CaretDown
                  size={12}
                  weight="bold"
                  className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-fg-muted"
                  aria-hidden="true"
                />
              </div>
            ) : (
              <input
                aria-label="Filter tenant ID audit"
                value={tenantId}
                onChange={(e) => handleTenantChange(e.target.value.trim())}
                placeholder="Tenant ID"
                className={`${toolbarControlCls} sm:w-[150px]`}
              />
            )}
            <div
              role="group"
              aria-label="Rentang tanggal"
              className="flex h-10 w-full items-center rounded-full border border-line bg-surface transition-colors focus-within:border-accent focus-within:ring-2 focus-within:ring-accent/20 sm:h-9 sm:w-auto"
            >
              <label className="flex h-full min-w-0 flex-1 items-center gap-1.5 pl-3.5 pr-2 sm:flex-initial">
                <span
                  className="shrink-0 text-[11px] font-medium text-fg-muted"
                  aria-hidden="true"
                >
                  Dari
                </span>
                <input
                  aria-label="Dari tanggal"
                  type="date"
                  value={from}
                  onChange={(e) => handleFromChange(e.target.value)}
                  className="h-full min-w-0 flex-1 bg-transparent text-xs text-fg outline-none bk-tabular"
                />
              </label>
              <span className="h-5 w-px shrink-0 bg-line" aria-hidden="true" />
              <label className="flex h-full min-w-0 flex-1 items-center gap-1.5 pl-2 pr-3.5 sm:flex-initial">
                <span
                  className="shrink-0 text-[11px] font-medium text-fg-muted"
                  aria-hidden="true"
                >
                  Sampai
                </span>
                <input
                  aria-label="Sampai tanggal"
                  type="date"
                  value={to}
                  onChange={(e) => handleToChange(e.target.value)}
                  className="h-full min-w-0 flex-1 bg-transparent text-xs text-fg outline-none bk-tabular"
                />
              </label>
            </div>
            <a
              href={exportUrl}
              className="inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-full border border-line bg-surface px-3.5 text-xs font-semibold text-fg transition hover:border-fg-faint/40 hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/35 focus-visible:ring-offset-2 active:scale-[0.97] sm:h-9 sm:w-auto"
            >
              <DownloadSimple size={14} weight="bold" aria-hidden="true" />
              Export CSV (Server)
            </a>
          </div>
        }
        renderMobileCard={(r) => (
          <div className="space-y-2">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-fg">
                  {r.actorEmail}
                </p>
                <p className="text-xs text-fg-muted">
                  {formatDateTime(r.createdAt)}
                </p>
              </div>
              <StatusBadge domain="auditAction" value={r.action} />
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-fg-muted">
              <span className="font-mono text-fg">{r.action}</span>
              <span>·</span>
              <span>
                {r.tenantId
                  ? tenantNameMap.get(r.tenantId) ?? r.tenantId
                  : "Platform"}
              </span>
            </div>
            {r.targetType ? (
              <p className="text-xs text-fg-muted">
                Target: {r.targetType}{" "}
                <span className="font-mono text-fg">{r.targetId}</span>
              </p>
            ) : null}
            <div className="pt-1">
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setCopiedMeta(false);
                  setDetailRow(r);
                }}
              >
                <Eye size={13} weight="bold" aria-hidden="true" />
                Lihat Detail Meta
              </Button>
            </div>
          </div>
        )}
      />

      <Dialog
        open={Boolean(detailRow)}
        onOpenChange={(open) => {
          if (!open) setDetailRow(null);
        }}
        title="Detail Audit Log"
        description={
          detailRow ? (
            <>
              <span className="font-mono">{detailRow.action}</span> ·{" "}
              {formatDateTime(detailRow.createdAt)}
            </>
          ) : null
        }
        size="lg"
        footer={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void handleCopyMeta(formattedMeta)}
            >
              {copiedMeta ? (
                <Check size={14} weight="bold" aria-hidden="true" />
              ) : (
                <Copy size={14} weight="bold" aria-hidden="true" />
              )}
              {copiedMeta ? "Disalin" : "Salin JSON"}
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={() => setDetailRow(null)}
            >
              Tutup
            </Button>
          </>
        }
      >
        {detailRow ? (
          <div className="space-y-4">
            <div className="grid gap-3 rounded-xl border border-line bg-ink-2/60 p-4 text-xs sm:grid-cols-2">
              <div>
                <p className="text-fg-muted">ID Log</p>
                <p className="mt-0.5 break-all font-mono text-fg">
                  {detailRow.id}
                </p>
              </div>
              <div>
                <p className="text-fg-muted">Waktu</p>
                <p className="mt-0.5 text-fg">
                  {formatDateTime(detailRow.createdAt)}
                </p>
              </div>
              <div>
                <p className="text-fg-muted">Aktor</p>
                <p className="mt-0.5 text-fg">{detailRow.actorEmail}</p>
                <div className="mt-1 flex flex-wrap items-center gap-1.5">
                  <StatusBadge domain="agentRole" value={detailRow.actorRole} />
                  {detailRow.actorUserId ? (
                    <span className="break-all font-mono text-[11px] text-fg-muted">
                      {detailRow.actorUserId}
                    </span>
                  ) : null}
                </div>
              </div>
              <div>
                <p className="text-fg-muted">IP</p>
                <p className="mt-0.5 break-all font-mono text-fg">
                  {detailRow.ip ?? "—"}
                </p>
              </div>
              <div className="sm:col-span-2">
                <p className="text-fg-muted">Browser &amp; Perangkat</p>
                {detailRow.userAgent ? (
                  <>
                    <p className="mt-0.5 text-fg">
                      {detailUa.summary ?? "Tidak dikenali"}
                    </p>
                    <p className="mt-1 break-all font-mono text-[11px] text-fg-muted">
                      {detailRow.userAgent}
                    </p>
                  </>
                ) : (
                  <p className="mt-0.5 text-fg-muted">—</p>
                )}
              </div>
              <div>
                <p className="text-fg-muted">Tenant</p>
                <p className="mt-0.5 text-fg">
                  {detailRow.tenantId
                    ? tenantNameMap.get(detailRow.tenantId) ?? detailRow.tenantId
                    : "Platform"}
                </p>
                {detailRow.tenantId ? (
                  <p className="font-mono text-[11px] text-fg-muted">
                    {detailRow.tenantId}
                  </p>
                ) : null}
              </div>
              <div>
                <p className="text-fg-muted">Target</p>
                <p className="mt-0.5 break-all text-fg">
                  {detailRow.targetType ? (
                    <>
                      {detailRow.targetType}{" "}
                      <span className="font-mono">{detailRow.targetId}</span>
                    </>
                  ) : (
                    "—"
                  )}
                </p>
              </div>
            </div>

            <div>
              <p className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-fg-muted">
                Metadata JSON
              </p>
              <pre className="max-h-80 overflow-auto whitespace-pre-wrap rounded-xl border border-line bg-ink-2 p-3 font-mono text-xs text-fg">
                {formattedMeta || "{}"}
              </pre>
            </div>
          </div>
        ) : null}
      </Dialog>
    </>
  );
}
