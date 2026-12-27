"use client";

import { useCallback, useEffect, useState } from "react";
import { AiUsagePanel } from "@/components/ai/AiUsagePanel";
import { RefreshButton } from "@/components/ui/RefreshButton";
import {
  ArrowSquareOut,
  CheckCircle,
  Clock,
  MagnifyingGlass,
  Printer,
  Receipt,
  X,
  XCircle,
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

function formatRp(amount: number): string {
  return `Rp ${Math.round(amount).toLocaleString("id-ID")}`;
}

function formatDate(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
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
    case "monthly_invoice":
      return "Tagihan Bulanan";
    default:
      return kind;
  }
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
  const [error, setError] = useState("");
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

  const handleRefresh = useCallback(() => {
    setLoading(true);
    setReloadKey((k) => k + 1);
  }, []);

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
        setError("");
      })
      .catch((e) => {
        if (!cancelled) {
          setError(e instanceof Error ? e.message : "Gagal memuat daftar billing/invoice");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [statusFilter, kindFilter, searchQuery, page, pageSize, reloadKey]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-fg-faint">
            Akun · Tagihan & Pembayaran
          </p>
          <h1 className="mt-1 font-display text-2xl font-bold tracking-tight text-fg">
            Billing & Invoice
          </h1>
          <p className="mt-1 text-sm text-fg-muted">
            Pantau seluruh tagihan langganan, perpanjangan, add-on, dan top-up yang sudah dibayar maupun belum dibayar.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {activeTab === "invoices" && (
            <RefreshButton size="sm" loading={loading} onRefresh={handleRefresh} />
          )}
          <a
            href="/langganan"
            className="inline-flex items-center gap-2 rounded-xl border border-accent/40 bg-accent/15 px-4 py-2 text-xs font-semibold text-accent-bright transition hover:bg-accent/25"
          >
            Kelola Paket & Top-up
          </a>
        </div>
      </div>

      {/* Tabs Billing & Penggunaan AI */}
      <div className="inline-flex flex-wrap gap-1 rounded-2xl border border-line bg-surface p-1.5">
        <button
          type="button"
          onClick={() => setActiveTab("invoices")}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition-colors ${
            activeTab === "invoices" ? "bg-accent text-white" : "text-fg-muted hover:text-fg"
          }`}
        >
          <Receipt size={15} weight="duotone" />
          Tagihan & Invoice
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("ai-usage")}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition-colors ${
            activeTab === "ai-usage" ? "bg-accent text-white" : "text-fg-muted hover:text-fg"
          }`}
        >
          Penggunaan & Biaya AI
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
            {formatRp(summary.unpaidAmount)}
          </p>
          <p className="mt-1 text-xs text-fg-muted">{summary.unpaidCount} tagihan menunggu pembayaran</p>
        </div>

        <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/5 p-5">
          <div className="flex items-center justify-between text-xs text-emerald-300">
            <span>Sudah Dibayar</span>
            <CheckCircle size={16} weight="duotone" />
          </div>
          <p className="bk-tabular mt-2 font-display text-2xl font-bold text-fg">
            {formatRp(summary.paidAmount)}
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
          <p className="mt-1 text-xs text-fg-muted">Seluruh invoice & order tenant</p>
        </div>
      </div>

      {/* Filter & Search Bar */}
      <div className="rounded-2xl border border-line bg-surface p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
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
                onClick={() => {
                  setStatusFilter(opt.id);
                  setPage(1);
                }}
                className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                  statusFilter === opt.id
                    ? "bg-accent text-white"
                    : "bg-ink-2 text-fg-muted hover:text-fg"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={kindFilter}
              onChange={(e) => {
                setKindFilter(e.target.value);
                setPage(1);
              }}
              className="rounded-xl border border-line bg-ink-2 px-3 py-1.5 text-xs text-fg focus:border-accent focus:outline-none"
            >
              <option value="all">Semua Jenis</option>
              <option value="first_subscription">Aktivasi Paket</option>
              <option value="renewal_subscription">Perpanjangan</option>
              <option value="addon">Add-on</option>
              <option value="topup">Top-up Kredit</option>
              <option value="monthly_invoice">Tagihan Bulanan</option>
            </select>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                setSearchQuery(searchInput.trim());
                setPage(1);
              }}
              className="flex items-center gap-1.5"
            >
              <div className="relative">
                <MagnifyingGlass
                  size={14}
                  className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-fg-faint"
                />
                <input
                  type="text"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="Cari no. invoice / item..."
                  className="w-48 rounded-xl border border-line bg-ink-2 py-1.5 pl-8 pr-3 text-xs text-fg placeholder:text-fg-faint focus:border-accent focus:outline-none"
                />
              </div>
              <button
                type="submit"
                className="rounded-xl border border-line bg-ink-2 px-3 py-1.5 text-xs font-medium text-fg hover:border-accent"
              >
                Cari
              </button>
            </form>
          </div>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-xs text-red-200">
          {error}
        </div>
      )}

      {/* Tabel Daftar Invoice */}
      <div className="rounded-2xl border border-line bg-surface p-5">
        {loading ? (
          <p className="py-8 text-center text-xs text-fg-muted">Memuat daftar tagihan...</p>
        ) : items.length === 0 ? (
          <p className="py-8 text-center text-xs text-fg-muted">
            Tidak ada tagihan atau invoice yang cocok dengan filter saat ini.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-line bg-ink-2 font-mono text-[10px] uppercase tracking-wider text-fg-faint">
                <tr>
                  <th className="px-3 py-2.5">No. Invoice</th>
                  <th className="px-3 py-2.5">Tagihan</th>
                  <th className="px-3 py-2.5">Tanggal / Periode</th>
                  <th className="px-3 py-2.5">Metode</th>
                  <th className="px-3 py-2.5 text-right">Nominal</th>
                  <th className="px-3 py-2.5">Status</th>
                  <th className="px-3 py-2.5 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line-soft">
                {items.map((item) => (
                  <tr key={item.id} className="hover:bg-surface-2/50">
                    <td className="px-3 py-3 font-mono text-[11px] font-semibold text-fg">
                      {item.invoiceNumber}
                    </td>
                    <td className="px-3 py-3">
                      <p className="font-medium text-fg">{item.title}</p>
                      <p className="text-[11px] text-fg-faint">{kindLabel(item.kind)}</p>
                    </td>
                    <td className="px-3 py-3 text-fg-muted">
                      <p>{formatDate(item.createdAt)}</p>
                      {item.periodStart && item.periodEnd && (
                        <p className="text-[10px] text-fg-faint">
                          {formatDate(item.periodStart)} – {formatDate(item.periodEnd)}
                        </p>
                      )}
                    </td>
                    <td className="px-3 py-3 font-mono text-[11px] text-fg-muted">
                      {item.payMethod ?? "—"}
                    </td>
                    <td className="bk-tabular px-3 py-3 text-right font-mono font-semibold text-fg">
                      {formatRp(item.amount)}
                    </td>
                    <td className="px-3 py-3">
                      {item.status === "paid" ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-300">
                          <CheckCircle size={12} weight="fill" /> Lunas
                        </span>
                      ) : item.status === "unpaid" ? (
                        <span className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-900">
                          <Clock size={12} weight="fill" /> Belum Dibayar
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full bg-zinc-500/20 px-2.5 py-0.5 text-[11px] font-semibold text-fg-faint">
                          <XCircle size={12} weight="fill" /> {item.rawStatus}
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        {item.status === "unpaid" && (item.checkoutUrl || item.source === "order") && (
                          <a
                            href={item.checkoutUrl || `/checkout?orderId=${item.id}`}
                            target={item.checkoutUrl ? "_blank" : undefined}
                            rel={item.checkoutUrl ? "noreferrer" : undefined}
                            className="inline-flex items-center gap-1 rounded-lg bg-accent px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-accent-bright"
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
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4 text-xs text-fg-muted">
          <div className="flex items-center gap-2">
            <span>
              Menampilkan{" "}
              <strong className="text-fg">
                {pagination.total === 0 ? 0 : (pagination.page - 1) * pagination.pageSize + 1}
              </strong>
              –
              <strong className="text-fg">
                {Math.min(pagination.page * pagination.pageSize, pagination.total)}
              </strong>{" "}
              dari <strong className="text-fg">{pagination.total}</strong> tagihan
            </span>
            <select
              value={pageSize}
              onChange={(e) => {
                setPageSize(Number(e.target.value));
                setPage(1);
              }}
              className="rounded-lg border border-line bg-ink-2 px-2 py-1 text-xs text-fg"
            >
              <option value={10}>10 / hal</option>
              <option value={20}>20 / hal</option>
              <option value={50}>50 / hal</option>
            </select>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={pagination.page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="rounded-lg border border-line bg-ink-2 px-3 py-1 text-xs text-fg disabled:opacity-40"
            >
              Sebelumnya
            </button>
            <span className="px-2 font-mono text-[11px]">
              Hal {pagination.page} / {pagination.totalPages}
            </span>
            <button
              type="button"
              disabled={pagination.page >= pagination.totalPages}
              onClick={() => setPage((p) => Math.min(pagination.totalPages, p + 1))}
              className="rounded-lg border border-line bg-ink-2 px-3 py-1 text-xs text-fg disabled:opacity-40"
            >
              Berikutnya
            </button>
          </div>
        </div>
      </div>

      {/* Modal Detail / Cetak Invoice */}
      {selectedInvoice && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-lg rounded-2xl border border-line bg-surface p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-3 border-b border-line pb-4">
              <div>
                <p className="font-mono text-[11px] uppercase tracking-wider text-fg-faint">
                  Rincian Invoice
                </p>
                <h2 className="mt-0.5 font-display text-lg font-bold text-fg">
                  {selectedInvoice.invoiceNumber}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setSelectedInvoice(null)}
                className="rounded-lg p-1 text-fg-muted hover:bg-ink-2 hover:text-fg"
              >
                <X size={18} />
              </button>
            </div>

            <div className="mt-4 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-2 rounded-xl bg-ink-2 p-3">
                <div>
                  <span className="text-fg-faint">Status</span>
                  <p className="font-semibold text-fg">
                    {selectedInvoice.status === "paid"
                      ? "Sudah Dibayar (Lunas)"
                      : selectedInvoice.status === "unpaid"
                        ? "Belum Dibayar"
                        : selectedInvoice.rawStatus}
                  </p>
                </div>
                <div>
                  <span className="text-fg-faint">Tanggal Terbit</span>
                  <p className="font-semibold text-fg">{formatDate(selectedInvoice.createdAt)}</p>
                </div>
                <div>
                  <span className="text-fg-faint">Metode Pembayaran</span>
                  <p className="font-semibold text-fg">{selectedInvoice.payMethod ?? "—"}</p>
                </div>
                <div>
                  <span className="text-fg-faint">Tanggal Lunas</span>
                  <p className="font-semibold text-fg">{formatDate(selectedInvoice.paidAt)}</p>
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
                        {formatRp(it.unitPrice * it.quantity)}
                      </span>
                    </div>
                  ))}
                </div>
                <div className="flex items-center justify-between border-t border-line bg-ink-2 px-3 py-2.5 font-semibold">
                  <span className="text-fg">Total Tagihan</span>
                  <span className="bk-tabular font-mono text-sm text-accent-bright">
                    {formatRp(selectedInvoice.amount)}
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
                className="rounded-xl bg-accent px-4 py-2 text-xs font-semibold text-white hover:bg-accent-bright"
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
