"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import {
  CalendarPlus,
  CheckCircle,
  DownloadSimple,
  Plus,
  Prohibit,
} from "@phosphor-icons/react";
import {
  DataTable,
  type DataTableColumnDef,
} from "@/components/data-table";
import { FormDialog } from "@/components/form/FormDialog";
import {
  FormField,
  FormInput,
  FormSelect,
} from "@/components/form/FormFields";
import { StatusBadge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { ErrorBanner } from "@/components/ui/ErrorBanner";
import { Input, Select } from "@/components/ui/controls";
import { formatDate, formatRupiah } from "@/lib/format";
import { notify } from "@/lib/notify";

export interface InvoiceRow {
  id: string;
  tenantId: string;
  tenantName: string;
  planId: string | null;
  planName: string;
  priceMonthly: number | null;
  periodStart: string;
  periodEnd: string;
  status: string;
  paidAt: string | null;
  createdAt: string;
}

interface TenantOption {
  id: string;
  name: string;
}

interface PlanOption {
  id: string;
  name: string;
  priceMonthly: number | null;
}

interface InvoicesTableProps {
  tenants?: TenantOption[];
  plans?: PlanOption[];
}

const DEFAULT_PAGE_SIZE = 25;
const VALID_STATUSES = new Set(["", "issued", "paid", "void"]);

const createInvoiceFormSchema = z
  .object({
    tenantId: z.string().trim().min(1, "Tenant wajib dipilih atau diisi"),
    planId: z.string().trim(),
    planName: z
      .string()
      .trim()
      .min(1, "Nama plan wajib diisi")
      .max(120, "Nama plan maksimal 120 karakter"),
    priceMonthly: z
      .string()
      .trim()
      .refine(
        (v) => v === "" || (/^\d+$/.test(v) && Number.isSafeInteger(Number(v))),
        "Masukkan nominal bulat ≥ 0 atau kosongkan untuk Gratis",
      ),
    periodStart: z.string().trim().min(1, "Tanggal mulai periode wajib diisi"),
    periodEnd: z.string().trim().min(1, "Tanggal akhir periode wajib diisi"),
  })
  .refine(
    (data) => {
      if (!data.periodStart || !data.periodEnd) return true;
      return new Date(data.periodEnd) > new Date(data.periodStart);
    },
    {
      message: "Tanggal akhir periode harus setelah tanggal mulai",
      path: ["periodEnd"],
    },
  );

type CreateInvoiceFormValues = z.infer<typeof createInvoiceFormSchema>;

const generateFormSchema = z.object({
  year: z
    .string()
    .trim()
    .refine((v) => {
      if (!/^\d{4}$/.test(v)) return false;
      const n = Number(v);
      return n >= 2020 && n <= 2100;
    }, "Tahun harus antara 2020 hingga 2100"),
  month: z
    .string()
    .trim()
    .refine((v) => {
      if (!/^\d{1,2}$/.test(v)) return false;
      const n = Number(v);
      return n >= 1 && n <= 12;
    }, "Bulan harus antara 1 hingga 12"),
});

type GenerateFormValues = z.infer<typeof generateFormSchema>;

const MONTH_LABELS = [
  "Januari",
  "Februari",
  "Maret",
  "April",
  "Mei",
  "Juni",
  "Juli",
  "Agustus",
  "September",
  "Oktober",
  "November",
  "Desember",
];

function getDefaultPeriodDates(): { start: string; end: string } {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth();
  const start = new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10);
  const end = new Date(Date.UTC(y, m + 1, 0)).toISOString().slice(0, 10);
  return { start, end };
}

function fmtPeriodMonth(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "-";
  return d.toLocaleDateString("id-ID", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "short",
  });
}

export function InvoicesTable({ tenants = [], plans = [] }: InvoicesTableProps) {
  const router = useRouter();
  const sp = useSearchParams();

  const rawStatus = sp.get("status") ?? "";
  const initialStatus = VALID_STATUSES.has(rawStatus) ? rawStatus : "";
  const initialTenantId = sp.get("tenantId") ?? "";
  const initialYear = sp.get("year") ?? "";
  const initialMonth = sp.get("month") ?? "";
  const initialPage = Math.max(1, Number(sp.get("page") ?? "1") || 1);

  const [rows, setRows] = useState<InvoiceRow[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);

  const [status, setStatus] = useState(initialStatus);
  const [tenantId, setTenantId] = useState(initialTenantId);
  const [year, setYear] = useState(initialYear);
  const [month, setMonth] = useState(initialMonth);
  const [page, setPage] = useState(initialPage);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);

  const [createOpen, setCreateOpen] = useState(false);
  const [generateOpen, setGenerateOpen] = useState(false);
  const [markPaidTarget, setMarkPaidTarget] = useState<InvoiceRow | null>(null);
  const [voidTarget, setVoidTarget] = useState<InvoiceRow | null>(null);

  const defaultDates = useMemo(() => getDefaultPeriodDates(), []);
  const now = useMemo(() => new Date(), []);

  const createForm = useForm<CreateInvoiceFormValues>({
    resolver: zodResolver(createInvoiceFormSchema),
    defaultValues: {
      tenantId: "",
      planId: "",
      planName: "",
      priceMonthly: "",
      periodStart: defaultDates.start,
      periodEnd: defaultDates.end,
    },
  });

  const generateForm = useForm<GenerateFormValues>({
    resolver: zodResolver(generateFormSchema),
    defaultValues: {
      year: String(now.getFullYear()),
      month: String(now.getMonth() + 1),
    },
  });

  const fetchInvoices = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (status) qs.set("status", status);
      if (tenantId) qs.set("tenantId", tenantId);
      if (year) qs.set("year", year);
      if (month) qs.set("month", month);
      qs.set("page", String(page));
      qs.set("limit", String(pageSize));

      const res = await fetch(`/api/platform/invoices?${qs.toString()}`, {
        cache: "no-store",
      });
      const data = (await res.json().catch(() => null)) as {
        invoices?: InvoiceRow[];
        total?: number;
        error?: string;
      } | null;
      if (!res.ok) {
        throw new Error(data?.error ?? "Gagal memuat daftar invoice");
      }
      setRows(Array.isArray(data?.invoices) ? data.invoices : []);
      setTotal(Number(data?.total ?? 0));
      setLastUpdated(new Date());
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal memuat daftar invoice");
    } finally {
      setLoading(false);
    }
  }, [status, tenantId, year, month, page, pageSize]);

  useEffect(() => {
    const t = setTimeout(() => {
      void fetchInvoices();
    }, 0);
    return () => clearTimeout(t);
  }, [fetchInvoices]);

  useEffect(() => {
    const qs = new URLSearchParams();
    if (status) qs.set("status", status);
    if (tenantId) qs.set("tenantId", tenantId);
    if (year) qs.set("year", year);
    if (month) qs.set("month", month);
    if (page > 1) qs.set("page", String(page));
    const queryStr = qs.toString();
    router.replace(
      queryStr ? `/platform/invoices?${queryStr}` : "/platform/invoices",
      { scroll: false },
    );
  }, [status, tenantId, year, month, page, router]);

  const handleStatusChange = useCallback(
    (nextRaw: string) => {
      const next = VALID_STATUSES.has(nextRaw) ? nextRaw : "";
      if (next === status) return;
      setStatus(next);
      setPage(1);
    },
    [status],
  );

  const handleTenantChange = useCallback(
    (next: string) => {
      if (next === tenantId) return;
      setTenantId(next);
      setPage(1);
    },
    [tenantId],
  );

  const handleYearChange = useCallback(
    (next: string) => {
      const cleaned = next.replace(/\D/g, "").slice(0, 4);
      if (cleaned === year) return;
      setYear(cleaned);
      setPage(1);
    },
    [year],
  );

  const handleMonthChange = useCallback(
    (next: string) => {
      if (next === month) return;
      setMonth(next);
      setPage(1);
    },
    [month],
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
    const isAlreadyDefault =
      status === "" &&
      tenantId === "" &&
      year === "" &&
      month === "" &&
      page === 1;
    if (isAlreadyDefault) return;
    setStatus("");
    setTenantId("");
    setYear("");
    setMonth("");
    setPage(1);
  }, [status, tenantId, year, month, page]);

  function openCreateDialog() {
    const dates = getDefaultPeriodDates();
    createForm.reset({
      tenantId: "",
      planId: "",
      planName: "",
      priceMonthly: "",
      periodStart: dates.start,
      periodEnd: dates.end,
    });
    setCreateOpen(true);
  }

  function openGenerateDialog() {
    const cur = new Date();
    generateForm.reset({
      year: String(cur.getFullYear()),
      month: String(cur.getMonth() + 1),
    });
    setGenerateOpen(true);
  }

  async function handleCreateSubmit(values: CreateInvoiceFormValues) {
    try {
      const res = await fetch("/api/platform/invoices", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          tenantId: values.tenantId,
          planId: values.planId ? values.planId : null,
          planName: values.planName,
          priceMonthly:
            values.priceMonthly === "" ? null : Number(values.priceMonthly),
          periodStart: `${values.periodStart}T00:00:00.000Z`,
          periodEnd: `${values.periodEnd}T23:59:59.999Z`,
        }),
      });
      const d = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        throw new Error(d.error ?? "Gagal membuat invoice manual");
      }
      notify.success("Invoice manual berhasil dibuat.");
      setCreateOpen(false);
      await fetchInvoices();
    } catch (e) {
      const message =
        e instanceof Error ? e.message : "Gagal membuat invoice manual";
      createForm.setError("root.serverError", { message });
      notify.error(message);
    }
  }

  async function handleGenerateSubmit(values: GenerateFormValues) {
    try {
      const targetYear = Number(values.year);
      const targetMonth = Number(values.month);
      const res = await fetch("/api/platform/invoices/generate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ year: targetYear, month: targetMonth }),
      });
      const d = (await res.json().catch(() => ({}))) as {
        created?: number;
        skipped?: number;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(d.error ?? "Gagal generate invoice bulanan");
      }
      notify.success(
        `${d.created ?? 0} invoice dibuat, ${d.skipped ?? 0} dilewati (sudah ada / tanpa plan).`,
      );
      setGenerateOpen(false);
      const nextYear = String(targetYear);
      const nextMonth = String(targetMonth);
      if (year === nextYear && month === nextMonth && page === 1) {
        await fetchInvoices();
      } else {
        setYear(nextYear);
        setMonth(nextMonth);
        setPage(1);
      }
    } catch (e) {
      const message =
        e instanceof Error ? e.message : "Gagal generate invoice bulanan";
      generateForm.setError("root.serverError", { message });
      notify.error(message);
    }
  }

  async function handleConfirmMarkPaid() {
    if (!markPaidTarget) return;
    const inv = markPaidTarget;
    const res = await fetch(`/api/platform/invoices/${inv.id}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "mark_paid" }),
    });
    const d = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      throw new Error(d.error ?? "Gagal menandai invoice lunas");
    }
    notify.success(
      `Invoice ${inv.tenantName || inv.tenantId} (${fmtPeriodMonth(inv.periodStart)}) ditandai lunas.`,
    );
    setMarkPaidTarget(null);
    await fetchInvoices();
  }

  async function handleConfirmVoid() {
    if (!voidTarget) return;
    const inv = voidTarget;
    const res = await fetch(`/api/platform/invoices/${inv.id}`, {
      method: "DELETE",
    });
    const d = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      throw new Error(d.error ?? "Gagal membatalkan (void) invoice");
    }
    notify.success(
      `Invoice ${inv.tenantName || inv.tenantId} (${fmtPeriodMonth(inv.periodStart)}) dibatalkan.`,
    );
    setVoidTarget(null);
    await fetchInvoices();
  }

  const exportUrl = useMemo(() => {
    const qs = new URLSearchParams();
    if (status) qs.set("status", status);
    if (tenantId) qs.set("tenantId", tenantId);
    if (year) qs.set("year", year);
    if (month) qs.set("month", month);
    const queryStr = qs.toString();
    return queryStr
      ? `/api/platform/invoices/export?${queryStr}`
      : "/api/platform/invoices/export";
  }, [status, tenantId, year, month]);

  const columns = useMemo<DataTableColumnDef<InvoiceRow>[]>(
    () => [
      {
        id: "periodStart",
        accessorKey: "periodStart",
        enableSorting: false,
        meta: {
          sticky: true,
          exportHeader: "Periode",
          exportValue: (inv) => fmtPeriodMonth(inv.periodStart),
        },
        header: "Periode",
        cell: ({ row }) => (
          <span className="whitespace-nowrap font-medium text-fg">
            {fmtPeriodMonth(row.original.periodStart)}
          </span>
        ),
      },
      {
        id: "tenantName",
        accessorKey: "tenantName",
        enableSorting: false,
        meta: { exportHeader: "Tenant" },
        header: "Tenant",
        cell: ({ row }) => {
          const inv = row.original;
          return (
            <div className="min-w-[160px]">
              <p className="font-medium text-fg">{inv.tenantName || "—"}</p>
              <p className="font-mono text-[11px] text-fg-muted">{inv.tenantId}</p>
            </div>
          );
        },
      },
      {
        id: "planName",
        accessorKey: "planName",
        enableSorting: false,
        meta: { exportHeader: "Plan" },
        header: "Plan",
        cell: ({ row }) => (
          <span className="text-fg-muted">{row.original.planName}</span>
        ),
      },
      {
        id: "priceMonthly",
        accessorKey: "priceMonthly",
        enableSorting: false,
        meta: {
          numeric: true,
          align: "right",
          exportHeader: "Nominal (Rp)",
          exportValue: (inv) =>
            inv.priceMonthly === null ? "Gratis" : inv.priceMonthly,
        },
        header: "Nominal",
        cell: ({ row }) => (
          <span className="whitespace-nowrap font-medium text-fg bk-tabular">
            {row.original.priceMonthly === null
              ? "Gratis"
              : formatRupiah(row.original.priceMonthly)}
          </span>
        ),
      },
      {
        id: "status",
        accessorKey: "status",
        enableSorting: false,
        meta: { exportHeader: "Status" },
        header: "Status",
        cell: ({ row }) => (
          <StatusBadge domain="invoice" value={row.original.status} />
        ),
      },
      {
        id: "paidAt",
        accessorKey: "paidAt",
        enableSorting: false,
        meta: {
          exportHeader: "Tanggal Lunas",
          exportValue: (inv) => (inv.paidAt ? formatDate(inv.paidAt) : ""),
        },
        header: "Lunas",
        cell: ({ row }) => (
          <span className="whitespace-nowrap text-xs text-fg-muted">
            {row.original.paidAt ? formatDate(row.original.paidAt) : "—"}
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
          const inv = row.original;
          const canMarkPaid = inv.status === "issued";
          const canVoid = inv.status !== "paid" && inv.status !== "void";
          if (!canMarkPaid && !canVoid) {
            return <span className="text-xs text-fg-muted">—</span>;
          }
          return (
            <div className="inline-flex items-center justify-end gap-1.5">
              {canMarkPaid ? (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setMarkPaidTarget(inv)}
                >
                  <CheckCircle size={13} weight="bold" aria-hidden="true" />
                  Tandai Lunas
                </Button>
              ) : null}
              {canVoid ? (
                <Button
                  variant="danger"
                  size="sm"
                  onClick={() => setVoidTarget(inv)}
                >
                  <Prohibit size={13} weight="bold" aria-hidden="true" />
                  Void
                </Button>
              ) : null}
            </div>
          );
        },
      },
    ],
    [],
  );

  const hasActiveFilters =
    status !== "" || tenantId !== "" || year !== "" || month !== "";
  const createRootError = createForm.formState.errors.root?.serverError?.message;
  const generateRootError =
    generateForm.formState.errors.root?.serverError?.message;

  return (
    <>
      <DataTable<InvoiceRow>
        tableId="platform-invoices"
        mode="server"
        data={rows}
        columns={columns}
        getRowId={(inv) => inv.id}
        exportFilename="pintasend-invoices"
        exportSheetName="Invoices"
        loading={loading}
        error={error}
        onRetry={() => void fetchInvoices()}
        onRefresh={() => void fetchInvoices()}
        lastUpdated={lastUpdated}
        hasActiveFilters={hasActiveFilters}
        onResetFilters={handleResetFilters}
        page={page}
        pageSize={pageSize}
        totalCount={total}
        onPageChange={handlePageChange}
        onPageSizeChange={handlePageSizeChange}
        emptyTitle="Belum ada invoice"
        emptyDescription="Buat invoice manual atau klik Generate Bulanan untuk menerbitkan tagihan tenant ber-plan."
        filterControls={
          <div className="flex flex-wrap items-center gap-2">
            <Select
              aria-label="Filter status invoice"
              value={status}
              onChange={(e) => handleStatusChange(e.target.value)}
              className="w-auto min-w-[135px] py-2 text-xs sm:text-xs"
            >
              <option value="">Semua status</option>
              <option value="issued">Terbit</option>
              <option value="paid">Lunas</option>
              <option value="void">Dibatalkan</option>
            </Select>
            {tenants.length > 0 ? (
              <Select
                aria-label="Filter tenant"
                value={tenantId}
                onChange={(e) => handleTenantChange(e.target.value)}
                className="w-auto min-w-[155px] max-w-[220px] py-2 text-xs sm:text-xs"
              >
                <option value="">Semua tenant</option>
                {tenants.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </Select>
            ) : (
              <Input
                aria-label="Filter tenant ID"
                value={tenantId}
                onChange={(e) => handleTenantChange(e.target.value.trim())}
                placeholder="Tenant ID"
                className="w-36 py-2 text-xs sm:text-xs"
              />
            )}
            <Input
              aria-label="Filter tahun"
              value={year}
              onChange={(e) => handleYearChange(e.target.value)}
              placeholder="Tahun"
              inputMode="numeric"
              className="w-24 py-2 text-xs sm:text-xs"
            />
            <Select
              aria-label="Filter bulan"
              value={month}
              onChange={(e) => handleMonthChange(e.target.value)}
              className="w-auto min-w-[120px] py-2 text-xs sm:text-xs"
            >
              <option value="">Semua bulan</option>
              {MONTH_LABELS.map((label, idx) => (
                <option key={label} value={String(idx + 1)}>
                  {label}
                </option>
              ))}
            </Select>
            <a
              href={exportUrl}
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-line bg-surface px-3.5 text-xs font-semibold text-fg transition hover:border-fg-faint/40 hover:bg-surface-2"
            >
              <DownloadSimple size={14} weight="bold" aria-hidden="true" />
              Export CSV (Server)
            </a>
            <Button
              variant="outline"
              size="sm"
              onClick={openGenerateDialog}
            >
              <CalendarPlus size={14} weight="bold" aria-hidden="true" />
              Generate Bulanan
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={openCreateDialog}
            >
              <Plus size={14} weight="bold" aria-hidden="true" />
              Buat Invoice
            </Button>
          </div>
        }
        renderMobileCard={(inv) => {
          const canMarkPaid = inv.status === "issued";
          const canVoid = inv.status !== "paid" && inv.status !== "void";
          return (
            <div className="space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate font-medium text-fg">
                    {inv.tenantName || "—"}
                  </p>
                  <p className="text-xs text-fg-muted">
                    {fmtPeriodMonth(inv.periodStart)} · {inv.planName}
                  </p>
                </div>
                <StatusBadge domain="invoice" value={inv.status} />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-fg bk-tabular">
                  {inv.priceMonthly === null
                    ? "Gratis"
                    : formatRupiah(inv.priceMonthly)}
                </span>
                {inv.paidAt ? (
                  <span className="text-fg-muted">
                    Lunas: {formatDate(inv.paidAt)}
                  </span>
                ) : null}
              </div>
              {canMarkPaid || canVoid ? (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {canMarkPaid ? (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setMarkPaidTarget(inv)}
                    >
                      <CheckCircle size={13} weight="bold" aria-hidden="true" />
                      Tandai Lunas
                    </Button>
                  ) : null}
                  {canVoid ? (
                    <Button
                      variant="danger"
                      size="sm"
                      onClick={() => setVoidTarget(inv)}
                    >
                      <Prohibit size={13} weight="bold" aria-hidden="true" />
                      Void
                    </Button>
                  ) : null}
                </div>
              ) : null}
            </div>
          );
        }}
      />

      <FormDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        form={createForm}
        title="Buat Invoice Manual"
        description="Terbitkan tagihan manual untuk tenant dan periode tertentu."
        submitLabel="Buat Invoice"
        size="md"
        onSubmit={handleCreateSubmit}
      >
        {createRootError ? <ErrorBanner message={createRootError} /> : null}

        <FormField name="tenantId" label="Tenant" required>
          {tenants.length > 0 ? (
            <FormSelect name="tenantId">
              <option value="">Pilih tenant…</option>
              {tenants.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </FormSelect>
          ) : (
            <FormInput name="tenantId" placeholder="Masukkan Tenant ID" />
          )}
        </FormField>

        {plans.length > 0 ? (
          <FormField
            name="planId"
            label="Pilih Plan (opsional)"
            hint="Memilih plan akan mengisi otomatis nama plan & nominal."
          >
            <FormSelect
              name="planId"
              onChange={(e) => {
                const selectedId = e.target.value;
                createForm.setValue("planId", selectedId, { shouldDirty: true });
                const matched = plans.find((p) => p.id === selectedId);
                if (matched) {
                  createForm.setValue("planName", matched.name, {
                    shouldDirty: true,
                    shouldValidate: true,
                  });
                  createForm.setValue(
                    "priceMonthly",
                    matched.priceMonthly === null
                      ? ""
                      : String(matched.priceMonthly),
                    { shouldDirty: true, shouldValidate: true },
                  );
                }
              }}
            >
              <option value="">Manual / tanpa template plan</option>
              {plans.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                  {p.priceMonthly !== null
                    ? ` (${formatRupiah(p.priceMonthly)})`
                    : " (Gratis)"}
                </option>
              ))}
            </FormSelect>
          </FormField>
        ) : null}

        <div className="grid gap-4 sm:grid-cols-2">
          <FormField name="planName" label="Nama Plan / Tagihan" required>
            <FormInput name="planName" placeholder="Contoh: Pro Bulanan" />
          </FormField>
          <FormField
            name="priceMonthly"
            label="Nominal (Rp)"
            hint="Kosongkan bila gratis."
          >
            <FormInput
              name="priceMonthly"
              inputMode="numeric"
              placeholder="Contoh: 199000"
            />
          </FormField>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <FormField name="periodStart" label="Mulai Periode" required>
            <FormInput name="periodStart" type="date" />
          </FormField>
          <FormField name="periodEnd" label="Akhir Periode" required>
            <FormInput name="periodEnd" type="date" />
          </FormField>
        </div>
      </FormDialog>

      <FormDialog
        open={generateOpen}
        onOpenChange={setGenerateOpen}
        form={generateForm}
        title="Generate Invoice Bulanan"
        description="Buat tagihan otomatis secara idempoten untuk semua tenant aktif ber-plan pada bulan yang dipilih."
        submitLabel="Generate"
        size="sm"
        onSubmit={handleGenerateSubmit}
      >
        {generateRootError ? <ErrorBanner message={generateRootError} /> : null}

        <div className="grid gap-4 sm:grid-cols-2">
          <FormField name="year" label="Tahun" required>
            <FormInput name="year" type="number" min={2020} max={2100} />
          </FormField>
          <FormField name="month" label="Bulan" required>
            <FormSelect name="month">
              {MONTH_LABELS.map((label, idx) => (
                <option key={label} value={String(idx + 1)}>
                  {idx + 1} - {label}
                </option>
              ))}
            </FormSelect>
          </FormField>
        </div>
      </FormDialog>

      <ConfirmDialog
        open={Boolean(markPaidTarget)}
        onOpenChange={(open) => {
          if (!open) setMarkPaidTarget(null);
        }}
        title="Tandai Invoice Lunas?"
        description={
          markPaidTarget ? (
            <>
              Invoice <b>{markPaidTarget.tenantName || markPaidTarget.tenantId}</b>{" "}
              periode <b>{fmtPeriodMonth(markPaidTarget.periodStart)}</b> (
              {markPaidTarget.priceMonthly === null
                ? "Gratis"
                : formatRupiah(markPaidTarget.priceMonthly)}
              ) akan ditandai sebagai <b>Lunas</b>.
            </>
          ) : null
        }
        confirmLabel="Ya, Tandai Lunas"
        tone="default"
        onConfirm={handleConfirmMarkPaid}
      />

      <ConfirmDialog
        open={Boolean(voidTarget)}
        onOpenChange={(open) => {
          if (!open) setVoidTarget(null);
        }}
        title="Batalkan (Void) Invoice?"
        description={
          voidTarget ? (
            <>
              Invoice <b>{voidTarget.tenantName || voidTarget.tenantId}</b> periode{" "}
              <b>{fmtPeriodMonth(voidTarget.periodStart)}</b> akan diubah statusnya
              menjadi <b>void</b>. Invoice yang sudah lunas tidak dapat di-void.
            </>
          ) : null
        }
        confirmLabel="Ya, Void Invoice"
        tone="danger"
        onConfirm={handleConfirmVoid}
      />
    </>
  );
}
