"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AiUsagePanel } from "@/components/ai/AiUsagePanel";
import { DataTable } from "@/components/data-table/DataTable";
import { DataTableColumnHeader } from "@/components/data-table/DataTableColumnHeader";
import type { DataTableColumnDef } from "@/components/data-table/types";
import { StatusBadge } from "@/components/ui/Badge";
import { Checkbox } from "@/components/ui/controls";
import { formatDate, formatDateTime, formatRupiah } from "@/lib/format";
import { notify } from "@/lib/notify";
import {
  ArrowSquareOut,
  CheckCircle,
  Clock,
  Printer,
  Receipt,
  X,
} from "@phosphor-icons/react";

interface OrderItem {
  type: string;
  refId?: string | null;
  name: string;
  quantity: number;
  unitPrice: number;
}

interface BillingInvoiceItem {
  id: string;
  invoiceNumber: string;
  source: "order" | "invoice";
  kind: string;
  title: string;
  items: OrderItem[];
  amount: number;
  status: "unpaid" | "paid" | "expired";
  rawStatus: string;
  payMethod: string | null;
  payCode: string | null;
  checkoutUrl: string | null;
  paidAt: string | null;
  expiresAt: string | null;
  periodStart: string | null;
  periodEnd: string | null;
  createdAt: string;
}

interface BillingSummary {
  unpaidCount: number;
  unpaidAmount: number;
  paidCount: number;
  paidAmount: number;
  totalCount: number;
}

interface PaginationState {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

function kindLabel(kind: string): string {
  switch (kind) {
    case "first_subscription":
      return "Aktivasi Paket";
    case "renewal_subscription":
      return "Perpanjangan Paket";
    case "addon":
      return "Add-on";
    case "topup":
      return "Top-up Kredit";
    case "ai_wallet_topup":
      return "Top-up AI Wallet";
    case "monthly_invoice":
      return "Tagihan Bulanan";
    default:
      return kind;
  }
}

function InvoiceStatusBadge({ item }: { item: Pick<BillingInvoiceItem, "source" | "rawStatus"> }) {
  return (
    <StatusBadge
      domain={item.source === "invoice" ? "invoice" : "order"}
      value={item.rawStatus}
    />
  );
}

export function BillingInvoicesPanel({
  initialTab = "invoices",
}: {
  initialTab?: "invoices" | "ai-usage";
}) {
  const [activeTab, setActiveTab] = useState<"invoices" | "ai-usage">(initialTab);
  const [statusFilter, setStatusFilter] = useState<"all" | "unpaid" | "paid" | "expired">("all");
  const [kindFilter, setKindFilter] = useState<string>("all");
  const [searchInput, setSearchInput] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const [loading, setLoading] = useState(true);
  const [reloadKey, setReloadKey] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [summary, setSummary] = useState<BillingSummary>({
    unpaidCount: 0,
    unpaidAmount: 0,
    paidCount: 0,
    paidAmount: 0,
    totalCount: 0,
  });
  const [items, setItems] = useState<BillingInvoiceItem[]>([]);
  const [pagination, setPagination] = useState<PaginationState>({
    page: 1,
    pageSize: 10,
    total: 0,
    totalPages: 1,
  });
  const [selectedInvoice, setSelectedInvoice] = useState<BillingInvoiceItem | null>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const handleRefresh = useCallback(() => {
    setError(null);
    setLoading(true);
    setReloadKey((k) => k + 1);
  }, []);

  const handleStatusChange = useCallback(
    (next: "all" | "unpaid" | "paid" | "expired") => {
      if (next === statusFilter && page === 1) return;
      setStatusFilter(next);
      setPage(1);
      setLoading(true);
    },
    [statusFilter, page],
  );

  const handleKindChange = useCallback(
    (next: string) => {
      if (next === kindFilter && page === 1) return;
      setKindFilter(next);
      setPage(1);
      setLoading(true);
    },
    [kindFilter, page],
  );

  const handleSearchChange = useCallback((next: string) => {
    setSearchInput(next);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      const trimmed = next.trim();
      setSearchQuery((prev) => {
        if (prev === trimmed) return prev;
        setPage(1);
        setLoading(true);
        return trimmed;
      });
    }, 300);
  }, []);

  const handlePageChange = useCallback(
    (nextPage: number) => {
      if (nextPage === page) return;
      setPage(nextPage);
      setLoading(true);
    },
    [page],
  );

  const handlePageSizeChange = useCallback(
    (nextSize: number) => {
      if (nextSize === pageSize && page === 1) return;
      setPageSize(nextSize);
      setPage(1);
      setLoading(true);
    },
    [pageSize, page],
  );

  const handleResetFilters = useCallback(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    const willFetch =
      statusFilter !== "all" ||
      kindFilter !== "all" ||
      searchQuery !== "" ||
      page !== 1;
    setSearchInput("");
    if (!willFetch) return;
    setStatusFilter("all");
    setKindFilter("all");
    setSearchQuery("");
    setPage(1);
    setLoading(true);
  }, [statusFilter, kindFilter, searchQuery, page]);

  useEffect(() => {
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, []);

  useEffect(() => {
    if (!selectedInvoice) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSelectedInvoice(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selectedInvoice]);

  useEffect(() => {
    let cancelled = false;
    const qs = new URLSearchParams({
      status: statusFilter,
      kind: kindFilter,
      search: searchQuery,
      page: String(page),
      pageSize: String(pageSize),
    });
    fetch(`/api/billing/invoices?${qs.toString()}`)
      .then((res) =>
        res.json().then((json) => ({
          ok: res.ok,
          json: json as {
            ok?: boolean;
            error?: string;
            data?: {
              summary: BillingSummary;
              items: BillingInvoiceItem[];
              pagination: PaginationState;
            };
          },
        })),
      )
      .then(({ ok, json }) => {
        if (cancelled) return;
        if (!ok || !json.ok || !json.data) {
          throw new Error(json.error ?? "Gagal memuat daftar billing/invoice");
        }
        setSummary(json.data.summary);
        setItems(json.data.items);
        setPagination(json.data.pagination);
        setError(null);
        setLastUpdated(new Date());
      })
      .catch((e) => {
        if (!cancelled) {
          const msg = e instanceof Error ? e.message : "Gagal memuat daftar billing/invoice";
          setError(msg);
          notify.error("Gagal memuat daftar tagihan", msg);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [statusFilter, kindFilter, searchQuery, page, pageSize, reloadKey]);

  const handleExportAll = useCallback(async () => {
    const collected: BillingInvoiceItem[] = [];
    let currentPage = 1;
    let totalPages = 1;
    while (currentPage <= totalPages && currentPage <= 10) {
      const qs = new URLSearchParams({
        status: statusFilter,
        kind: kindFilter,
        search: searchQuery,
        page: String(currentPage),
        pageSize: "50",
      });
      const res = await fetch(`/api/billing/invoices?${qs.toString()}`);
      const json = (await res.json()) as {
        ok?: boolean;
        error?: string;
        data?: {
          items: BillingInvoiceItem[];
          pagination: PaginationState;
        };
      };
      if (!res.ok || !json.ok || !json.data) {
        throw new Error(json.error ?? "Gagal mengekspor seluruh tagihan");
      }
      collected.push(...json.data.items);
      totalPages = json.data.pagination.totalPages;
      currentPage += 1;
    }
    return collected;
  }, [statusFilter, kindFilter, searchQuery]);

  const columns = useMemo<DataTableColumnDef<BillingInvoiceItem>[]>(
    () => [
      {
        accessorKey: "invoiceNumber",
        enableSorting: false,
        meta: {
          exportHeader: "No. Invoice",
          exportValue: (row) => row.invoiceNumber,
          sticky: true,
        },
        header: ({ column }) => <DataTableColumnHeader column={column} title="No. Invoice" />,
        cell: ({ row }) => (
          <span className="font-mono text-xs font-semibold text-fg">
            {row.original.invoiceNumber}
          </span>
        ),
      },
      {
        accessorKey: "title",
        enableSorting: false,
        meta: {
          exportHeader: "Tagihan",
          exportValue: (row) => `${row.title} (${kindLabel(row.kind)})`,
        },
        header: ({ column }) => <DataTableColumnHeader column={column} title="Tagihan" />,
        cell: ({ row }) => (
          <div className="min-w-[180px]">
            <p className="font-medium text-fg">{row.original.title}</p>
            <p className="text-[11px] text-fg-faint">{kindLabel(row.original.kind)}</p>
          </div>
        ),
      },
      {
        accessorKey: "createdAt",
        enableSorting: false,
        meta: {
          exportHeader: "Tanggal",
          exportValue: (row) => formatDate(row.createdAt),
        },
        header: ({ column }) => <DataTableColumnHeader column={column} title="Tanggal / Periode" />,
        cell: ({ row }) => (
          <div className="whitespace-nowrap text-xs text-fg-muted">
            <p>{formatDate(row.original.createdAt)}</p>
            {row.original.periodStart && row.original.periodEnd && (
              <p className="text-[10px] text-fg-faint">
                {formatDate(row.original.periodStart)} – {formatDate(row.original.periodEnd)}
              </p>
            )}
          </div>
        ),
      },
      {
        accessorKey: "payMethod",
        enableSorting: false,
        meta: {
          exportHeader: "Metode",
          exportValue: (row) => row.payMethod ?? "-",
        },
        header: ({ column }) => <DataTableColumnHeader column={column} title="Metode" />,
        cell: ({ row }) =>
          row.original.payMethod ? (
            <StatusBadge domain="payMethod" value={row.original.payMethod} />
          ) : (
            <span className="text-xs text-fg-faint">—</span>
          ),
      },
      {
        accessorKey: "amount",
        enableSorting: false,
        meta: {
          exportHeader: "Nominal",
          exportValue: (row) => row.amount,
          numeric: true,
          align: "right",
        },
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title="Nominal" align="right" />
        ),
        cell: ({ row }) => (
          <span className="bk-tabular font-mono text-xs font-semibold text-fg">
            {formatRupiah(row.original.amount)}
          </span>
        ),
      },
      {
        accessorKey: "rawStatus",
        enableSorting: false,
        meta: {
          exportHeader: "Status",
          exportValue: (row) => row.rawStatus,
        },
        header: ({ column }) => <DataTableColumnHeader column={column} title="Status" />,
        cell: ({ row }) => <InvoiceStatusBadge item={row.original} />,
      },
      {
        id: "actions",
        enableSorting: false,
        enableHiding: false,
        meta: {
          exportable: false,
          align: "right",
        },
        header: () => <span className="sr-only">Aksi</span>,
        cell: ({ row }) => {
          const item = row.original;
          return (
            <div className="inline-flex items-center justify-end gap-1.5">
              {item.status === "unpaid" && (item.checkoutUrl || item.source === "order") && (
                <a
                  href={item.checkoutUrl || `/checkout?orderId=${encodeURIComponent(item.id)}`}
                  target={item.checkoutUrl ? "_blank" : undefined}
                  rel={item.checkoutUrl ? "noreferrer" : undefined}
                  className="inline-flex items-center gap-1 rounded-lg bg-accent px-2.5 py-1 text-[11px] font-semibold text-accent-ink transition hover:bg-accent-bright"
                >
                  Bayar <ArrowSquareOut size={11} />
                </a>
              )}
              <button
                type="button"
                onClick={() => setSelectedInvoice(item)}
                className="rounded-lg border border-line bg-ink-2 px-2.5 py-1 text-[11px] font-medium text-fg transition hover:border-accent"
              >
                Detail
              </button>
            </div>
          );
        },
      },
    ],
    [],
  );

  const hasActiveFilters = statusFilter !== "all" || kindFilter !== "all";

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-fg-faint">
            Akun · Tagihan &amp; Pembayaran
          </p>
          <h1 className="mt-1 font-display text-2xl font-bold tracking-tight text-fg">
            Billing &amp; Invoice
          </h1>
          <p className="mt-1 text-sm text-fg-muted">
            Pantau seluruh tagihan langganan, perpanjangan, add-on, dan top-up yang sudah dibayar maupun belum dibayar.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <a
            href="/langganan"
            className="inline-flex items-center gap-2 rounded-xl border border-accent/40 bg-accent/15 px-4 py-2 text-xs font-semibold text-accent-bright transition hover:bg-accent/25"
          >
            Kelola Paket &amp; Top-up
          </a>
        </div>
      </div>

      {/* Tabs Billing & Penggunaan AI */}
      <div className="inline-flex flex-wrap gap-1 rounded-2xl border border-line bg-surface p-1.5">
        <button
          type="button"
          onClick={() => setActiveTab("invoices")}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition-colors ${
            activeTab === "invoices" ? "bg-accent text-accent-ink" : "text-fg-muted hover:text-fg"
          }`}
        >
          <Receipt size={15} weight="duotone" />
          Tagihan &amp; Invoice
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("ai-usage")}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition-colors ${
            activeTab === "ai-usage" ? "bg-accent text-accent-ink" : "text-fg-muted hover:text-fg"
          }`}
        >
          Penggunaan &amp; Biaya AI
        </button>
      </div>

      {activeTab === "ai-usage" ? (
        <AiUsagePanel canViewCost showHeader={false} />
      ) : (
        <>
          {/* Ringkasan Tagihan */}
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="rounded-2xl border border-amber-300 bg-amber-50 p-5">
              <div className="flex items-center justify-between text-xs font-medium text-amber-900">
                <span>Belum Dibayar</span>
                <Clock size={16} weight="duotone" />
              </div>
              <p className="bk-tabular mt-2 font-display text-2xl font-bold text-fg">
                {formatRupiah(summary.unpaidAmount)}
              </p>
              <p className="mt-1 text-xs text-fg-muted">
                {summary.unpaidCount} tagihan menunggu pembayaran
              </p>
            </div>

            <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-5">
              <div className="flex items-center justify-between text-xs font-medium text-emerald-800">
                <span>Sudah Dibayar</span>
                <CheckCircle size={16} weight="duotone" />
              </div>
              <p className="bk-tabular mt-2 font-display text-2xl font-bold text-fg">
                {formatRupiah(summary.paidAmount)}
              </p>
              <p className="mt-1 text-xs text-fg-muted">{summary.paidCount} tagihan lunas</p>
            </div>

            <div className="rounded-2xl border border-line bg-surface p-5">
              <div className="flex items-center justify-between text-xs text-fg-muted">
                <span>Total Tagihan Tercatat</span>
                <Receipt size={16} weight="duotone" />
              </div>
              <p className="bk-tabular mt-2 font-display text-2xl font-bold text-fg">
                {summary.totalCount}
              </p>
              <p className="mt-1 text-xs text-fg-muted">Seluruh invoice &amp; order tenant</p>
            </div>
          </div>

          <DataTable<BillingInvoiceItem>
            tableId="billing-invoices"
            mode="server"
            data={items}
            columns={columns}
            getRowId={(row) => row.id}
            exportFilename="billing-invoices"
            exportSheetName="Invoices"
            onExportAll={handleExportAll}
            loading={loading}
            error={error}
            onRetry={handleRefresh}
            onRefresh={handleRefresh}
            lastUpdated={lastUpdated}
            searchValue={searchInput}
            onSearchChange={handleSearchChange}
            searchPlaceholder="Cari no. invoice / item..."
            hasActiveFilters={hasActiveFilters}
            onResetFilters={handleResetFilters}
            page={pagination.page}
            pageSize={pageSize}
            totalCount={pagination.total}
            onPageChange={handlePageChange}
            onPageSizeChange={handlePageSizeChange}
            pageSizeOptions={[10, 20, 50]}
            emptyTitle="Belum ada tagihan atau invoice"
            emptyDescription="Seluruh tagihan langganan, add-on, dan top-up akan tercatat di sini."
            filterControls={
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex flex-wrap items-center gap-1">
                  {(
                    [
                      { id: "all", label: "Semua" },
                      { id: "unpaid", label: "Belum Dibayar" },
                      { id: "paid", label: "Sudah Dibayar" },
                      { id: "expired", label: "Kedaluwarsa / Batal" },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => handleStatusChange(opt.id)}
                      className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                        statusFilter === opt.id
                          ? "bg-accent text-accent-ink"
                          : "border border-line bg-ink-2 text-fg-muted hover:text-fg"
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                <select
                  aria-label="Filter jenis tagihan"
                  value={kindFilter}
                  onChange={(e) => handleKindChange(e.target.value)}
                  className="rounded-xl border border-line bg-ink-2 px-3 py-1.5 text-xs text-fg focus:border-accent focus:outline-none"
                >
                  <option value="all">Semua Jenis</option>
                  <option value="first_subscription">Aktivasi Paket</option>
                  <option value="renewal_subscription">Perpanjangan</option>
                  <option value="addon">Add-on</option>
                  <option value="ai_wallet_topup">Top-up AI Wallet</option>
                  <option value="topup">Top-up Kredit</option>
                  <option value="monthly_invoice">Tagihan Bulanan</option>
                </select>
              </div>
            }
            renderMobileCard={(item, { selected, toggle }) => (
              <div className="space-y-2.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-2.5">
                    <Checkbox
                      checked={selected}
                      onChange={toggle}
                      aria-label={`Pilih ${item.invoiceNumber}`}
                      className="mt-0.5"
                    />
                    <div className="min-w-0">
                      <p className="font-mono text-xs font-semibold text-fg">
                        {item.invoiceNumber}
                      </p>
                      <p className="mt-0.5 text-sm font-medium text-fg">{item.title}</p>
                      <p className="text-[11px] text-fg-faint">{kindLabel(item.kind)}</p>
                    </div>
                  </div>
                  <InvoiceStatusBadge item={item} />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pl-6 text-xs">
                  <div className="text-fg-muted">
                    <span>{formatDate(item.createdAt)}</span>
                    {item.payMethod && (
                      <span className="ml-2 inline-block align-middle">
                        <StatusBadge domain="payMethod" value={item.payMethod} />
                      </span>
                    )}
                  </div>
                  <span className="bk-tabular font-mono text-sm font-semibold text-fg">
                    {formatRupiah(item.amount)}
                  </span>
                </div>

                <div className="flex items-center justify-end gap-1.5 pl-6">
                  {item.status === "unpaid" && (item.checkoutUrl || item.source === "order") && (
                    <a
                      href={item.checkoutUrl || `/checkout?orderId=${encodeURIComponent(item.id)}`}
                      target={item.checkoutUrl ? "_blank" : undefined}
                      rel={item.checkoutUrl ? "noreferrer" : undefined}
                      className="inline-flex items-center gap-1 rounded-lg bg-accent px-2.5 py-1 text-[11px] font-semibold text-accent-ink hover:bg-accent-bright"
                    >
                      Bayar <ArrowSquareOut size={11} />
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => setSelectedInvoice(item)}
                    className="rounded-lg border border-line bg-ink-2 px-2.5 py-1 text-[11px] font-medium text-fg hover:border-accent"
                  >
                    Detail
                  </button>
                </div>
              </div>
            )}
          />

          {/* Modal Detail / Cetak Invoice */}
          {selectedInvoice && (
            <div
              className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
              role="dialog"
              aria-modal="true"
              aria-labelledby="invoice-detail-title"
              onClick={(e) => {
                if (e.target === e.currentTarget) setSelectedInvoice(null);
              }}
            >
              <div className="w-full max-w-lg rounded-2xl border border-line bg-surface p-6 shadow-2xl">
                <div className="flex items-start justify-between gap-3 border-b border-line pb-4">
                  <div>
                    <p className="font-mono text-[11px] uppercase tracking-wider text-fg-faint">
                      Rincian Invoice
                    </p>
                    <h2
                      id="invoice-detail-title"
                      className="mt-0.5 font-display text-lg font-bold text-fg"
                    >
                      {selectedInvoice.invoiceNumber}
                    </h2>
                  </div>
                  <button
                    type="button"
                    aria-label="Tutup rincian invoice"
                    onClick={() => setSelectedInvoice(null)}
                    className="rounded-lg p-1 text-fg-muted hover:bg-ink-2 hover:text-fg"
                  >
                    <X size={18} />
                  </button>
                </div>

                <div className="mt-4 space-y-3 text-xs">
                  <div className="grid grid-cols-2 gap-3 rounded-xl bg-ink-2 p-3">
                    <div>
                      <span className="block text-fg-faint">Status</span>
                      <div className="mt-1">
                        <InvoiceStatusBadge item={selectedInvoice} />
                      </div>
                    </div>
                    <div>
                      <span className="block text-fg-faint">Tanggal Terbit</span>
                      <p className="mt-1 font-semibold text-fg">
                        {formatDateTime(selectedInvoice.createdAt)}
                      </p>
                    </div>
                    <div>
                      <span className="block text-fg-faint">Metode Pembayaran</span>
                      <div className="mt-1">
                        {selectedInvoice.payMethod ? (
                          <StatusBadge domain="payMethod" value={selectedInvoice.payMethod} />
                        ) : (
                          <span className="font-semibold text-fg">—</span>
                        )}
                      </div>
                    </div>
                    <div>
                      <span className="block text-fg-faint">Tanggal Lunas</span>
                      <p className="mt-1 font-semibold text-fg">
                        {formatDateTime(selectedInvoice.paidAt)}
                      </p>
                    </div>
                  </div>

                  <div className="rounded-xl border border-line">
                    <div className="border-b border-line bg-ink-2 px-3 py-2 font-mono text-[10px] uppercase text-fg-faint">
                      Item Tagihan
                    </div>
                    <div className="divide-y divide-line-soft">
                      {selectedInvoice.items.map((it, idx) => (
                        <div key={idx} className="flex items-center justify-between px-3 py-2.5">
                          <div>
                            <p className="font-medium text-fg">{it.name}</p>
                            <p className="text-[11px] text-fg-faint">Qty: {it.quantity}</p>
                          </div>
                          <span className="bk-tabular font-mono font-semibold text-fg">
                            {formatRupiah(it.unitPrice * it.quantity)}
                          </span>
                        </div>
                      ))}
                    </div>
                    <div className="flex items-center justify-between border-t border-line bg-ink-2 px-3 py-2.5 font-semibold">
                      <span className="text-fg">Total Tagihan</span>
                      <span className="bk-tabular font-mono text-sm text-accent-bright">
                        {formatRupiah(selectedInvoice.amount)}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="mt-5 flex items-center justify-end gap-2 print:hidden">
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-ink-2 px-3.5 py-2 text-xs font-semibold text-fg hover:border-accent"
                  >
                    <Printer size={14} /> Cetak / PDF
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedInvoice(null)}
                    className="rounded-xl bg-accent px-4 py-2 text-xs font-semibold text-accent-ink hover:bg-accent-bright"
                  >
                    Tutup
                  </button>
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
