"use client";

import { useCallback, useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Archive, PencilSimple, Plus } from "@phosphor-icons/react";
import {
  DataTable,
  DataTableColumnHeader,
  DataTableRowActions,
  type DataTableColumnDef,
} from "@/components/data-table";
import { FormDialog } from "@/components/form/FormDialog";
import {
  FormField,
  FormInput,
  FormSelect,
  FormSwitch,
  FormTextarea,
} from "@/components/form/FormFields";
import { StatusBadge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { HoldToDeleteButton } from "@/components/ui/HoldToDeleteButton";
import { ErrorBanner } from "@/components/ui/ErrorBanner";
import { Select } from "@/components/ui/controls";
import { formatNumber, formatRupiah } from "@/lib/format";
import { notify } from "@/lib/notify";

export interface PlanRow {
  id: string;
  name: string;
  tagline: string;
  priceDisplay: string;
  priceMonthly: number | null;
  maxDevices: number;
  maxUsers: number;
  maxMessagesPerMonth: number | null;
  maxStorageMb: number;
  maxFaq: number | null;
  maxMonthlyActiveUsers: number | null;
  maxContacts: number | null;
  maxAiRepliesPerMonth: number | null;
  maxCampaignsPerMonth: number | null;
  maxBroadcastRecipients: number | null;
  includedInsightsStandardPerMonth?: number;
  includedInsightsDeepPerMonth?: number;
  includesDelay: boolean;
  isActive: boolean;
  kind: string;
  catalogScope?: "umkm" | "campus" | string;
  isPublic: boolean;
  sortOrder: number;
}

interface PlansTableProps {
  initial: PlanRow[];
}

const optionalNonNegIntString = z
  .string()
  .trim()
  .refine(
    (v) => v === "" || (/^\d+$/.test(v) && Number.isSafeInteger(Number(v))),
    "Masukkan bilangan bulat ≥ 0 atau kosongkan",
  );

const requiredNonNegIntString = z
  .string()
  .trim()
  .min(1, "Wajib diisi")
  .refine(
    (v) => /^\d+$/.test(v) && Number.isSafeInteger(Number(v)),
    "Masukkan bilangan bulat ≥ 0",
  );

const planFormSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Nama plan wajib diisi")
    .max(80, "Nama plan maksimal 80 karakter"),
  tagline: z.string().trim().max(240, "Tagline maksimal 240 karakter"),
  kind: z.enum(["subscription", "prepaid"]),
  priceDisplay: z.string().trim().max(80, "Teks harga maksimal 80 karakter"),
  priceMonthly: optionalNonNegIntString,
  maxDevices: requiredNonNegIntString,
  maxUsers: requiredNonNegIntString,
  maxMessagesPerMonth: optionalNonNegIntString,
  maxStorageMb: requiredNonNegIntString,
  maxFaq: optionalNonNegIntString,
  maxMonthlyActiveUsers: optionalNonNegIntString,
  maxContacts: optionalNonNegIntString,
  maxAiRepliesPerMonth: optionalNonNegIntString,
  maxCampaignsPerMonth: optionalNonNegIntString,
  maxBroadcastRecipients: optionalNonNegIntString,
  includedInsightsStandardPerMonth: requiredNonNegIntString,
  includedInsightsDeepPerMonth: requiredNonNegIntString,
  sortOrder: requiredNonNegIntString,
  catalogScope: z.enum(["umkm", "campus"]),
  includesDelay: z.boolean(),
  isPublic: z.boolean(),
  isActive: z.boolean(),
});

type PlanFormValues = z.infer<typeof planFormSchema>;

const EMPTY_FORM_VALUES: PlanFormValues = {
  name: "",
  tagline: "",
  kind: "subscription",
  priceDisplay: "",
  priceMonthly: "",
  maxDevices: "1",
  maxUsers: "1",
  maxMessagesPerMonth: "",
  maxStorageMb: "1024",
  maxFaq: "",
  maxMonthlyActiveUsers: "",
  maxContacts: "",
  maxAiRepliesPerMonth: "",
  maxCampaignsPerMonth: "",
  maxBroadcastRecipients: "",
  includedInsightsStandardPerMonth: "0",
  includedInsightsDeepPerMonth: "0",
  sortOrder: "0",
  catalogScope: "umkm",
  includesDelay: false,
  isPublic: true,
  isActive: true,
};

function toFormValues(plan: PlanRow): PlanFormValues {
  const opt = (v: number | null | undefined) => (v == null ? "" : String(v));
  return {
    name: plan.name,
    tagline: plan.tagline ?? "",
    kind: plan.kind === "prepaid" ? "prepaid" : "subscription",
    priceDisplay: plan.priceDisplay ?? "",
    priceMonthly: opt(plan.priceMonthly),
    maxDevices: String(plan.maxDevices ?? 1),
    maxUsers: String(plan.maxUsers ?? 1),
    maxMessagesPerMonth: opt(plan.maxMessagesPerMonth),
    maxStorageMb: String(plan.maxStorageMb ?? 1024),
    maxFaq: opt(plan.maxFaq),
    maxMonthlyActiveUsers: opt(plan.maxMonthlyActiveUsers),
    maxContacts: opt(plan.maxContacts),
    maxAiRepliesPerMonth: opt(plan.maxAiRepliesPerMonth),
    maxCampaignsPerMonth: opt(plan.maxCampaignsPerMonth),
    maxBroadcastRecipients: opt(plan.maxBroadcastRecipients),
    includedInsightsStandardPerMonth: String(plan.includedInsightsStandardPerMonth ?? 0),
    includedInsightsDeepPerMonth: String(plan.includedInsightsDeepPerMonth ?? 0),
    sortOrder: String(plan.sortOrder ?? 0),
    catalogScope: plan.catalogScope === "campus" ? "campus" : "umkm",
    includesDelay: Boolean(plan.includesDelay),
    isPublic: Boolean(plan.isPublic),
    isActive: Boolean(plan.isActive),
  };
}

function parseOptionalInt(v: string): number | null {
  const trimmed = v.trim();
  if (!trimmed) return null;
  const n = Number(trimmed);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : null;
}

function parseRequiredInt(v: string, fallback = 0): number {
  const n = Number(v.trim());
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : fallback;
}

function formatLimit(v: number | null | undefined): string {
  return v == null ? "∞" : formatNumber(v);
}

function PlanFormFields({ mode }: { mode: "create" | "edit" }) {
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <FormField name="name" label="Nama Plan" required>
          <FormInput name="name" placeholder="Contoh: Latte" />
        </FormField>
        <FormField name="kind" label="Skema Billing" required>
          <FormSelect
            name="kind"
            options={[
              { value: "subscription", label: "Langganan (bulanan)" },
              { value: "prepaid", label: "Prabayar (per pesan)" },
            ]}
          />
        </FormField>
        <FormField name="catalogScope" label="Segmen Katalog" required>
          <FormSelect
            name="catalogScope"
            options={[
              { value: "umkm", label: "UMKM / Umum" },
              { value: "campus", label: "Universitas / Kampus" },
            ]}
          />
        </FormField>
      </div>

      <FormField name="tagline" label="Tagline">
        <FormTextarea name="tagline" rows={2} placeholder="Ringkasan singkat untuk halaman harga" />
      </FormField>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <FormField name="priceDisplay" label="Teks Harga" hint="Contoh: Rp150rb/bln">
          <FormInput name="priceDisplay" placeholder="Rp150rb/bln" />
        </FormField>
        <FormField name="priceMonthly" label="Nominal (Rp/bulan)" hint="Kosongkan jika gratis">
          <FormInput
            name="priceMonthly"
            type="number"
            min={0}
            step={5000}
            placeholder="0"
            className="bk-tabular"
          />
        </FormField>
        <FormField name="sortOrder" label="Urutan Tampil" required>
          <FormInput name="sortOrder" type="number" min={0} className="bk-tabular" />
        </FormField>
      </div>

      <div className="rounded-xl border border-line-soft bg-ink-2/40 p-3.5">
        <p className="mb-3 text-xs font-semibold uppercase tracking-wider text-fg-muted">
          Kuota Utama
        </p>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <FormField name="maxDevices" label="Max Device" required>
            <FormInput name="maxDevices" type="number" min={0} className="bk-tabular" />
          </FormField>
          <FormField name="maxUsers" label="Max User" required>
            <FormInput name="maxUsers" type="number" min={0} className="bk-tabular" />
          </FormField>
          <FormField name="maxMessagesPerMonth" label="Pesan/bln" hint="Kosong = ∞">
            <FormInput
              name="maxMessagesPerMonth"
              type="number"
              min={0}
              placeholder="∞"
              className="bk-tabular"
            />
          </FormField>
          <FormField name="maxStorageMb" label="Storage (MB)" required>
            <FormInput name="maxStorageMb" type="number" min={0} className="bk-tabular" />
          </FormField>
        </div>
      </div>

      <div className="rounded-xl border border-line-soft bg-ink-2/40 p-3.5">
        <p className="mb-3 text-xs font-semibold uppercase tracking-wider text-fg-muted">
          Kuota Fitur (Kosong = Unlimited / ∞)
        </p>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <FormField name="maxFaq" label="Max FAQ">
            <FormInput name="maxFaq" type="number" min={0} placeholder="∞" className="bk-tabular" />
          </FormField>
          <FormField name="maxMonthlyActiveUsers" label="Max MAU">
            <FormInput
              name="maxMonthlyActiveUsers"
              type="number"
              min={0}
              placeholder="∞"
              className="bk-tabular"
            />
          </FormField>
          <FormField name="maxContacts" label="Max Kontak">
            <FormInput
              name="maxContacts"
              type="number"
              min={0}
              placeholder="∞"
              className="bk-tabular"
            />
          </FormField>
          <FormField name="maxAiRepliesPerMonth" label="Balasan AI/bln">
            <FormInput
              name="maxAiRepliesPerMonth"
              type="number"
              min={0}
              placeholder="∞"
              className="bk-tabular"
            />
          </FormField>
          <FormField name="maxCampaignsPerMonth" label="Kampanye/bln">
            <FormInput
              name="maxCampaignsPerMonth"
              type="number"
              min={0}
              placeholder="∞"
              className="bk-tabular"
            />
          </FormField>
          <FormField name="maxBroadcastRecipients" label="Penerima Broadcast">
            <FormInput
              name="maxBroadcastRecipients"
              type="number"
              min={0}
              placeholder="∞"
              className="bk-tabular"
            />
          </FormField>
          <FormField name="includedInsightsStandardPerMonth" label="AI Insight Standar/bln">
            <FormInput
              name="includedInsightsStandardPerMonth"
              type="number"
              min={0}
              className="bk-tabular"
            />
          </FormField>
          <FormField name="includedInsightsDeepPerMonth" label="AI Insight Mendalam/bln">
            <FormInput
              name="includedInsightsDeepPerMonth"
              type="number"
              min={0}
              className="bk-tabular"
            />
          </FormField>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <FormSwitch name="includesDelay" label="Random delay gratis" size="sm" />
        <FormSwitch name="isPublic" label="Tampil di katalog publik" size="sm" />
        {mode === "edit" ? (
          <FormSwitch name="isActive" label="Plan aktif" size="sm" />
        ) : null}
      </div>
    </div>
  );
}

export function PlansTable({ initial }: PlansTableProps) {
  const [plans, setPlans] = useState<PlanRow[]>(initial);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [searchInput, setSearchInput] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "archived">("all");
  const [kindFilter, setKindFilter] = useState<"all" | "subscription" | "prepaid">("all");

  // Create dialog
  const [createOpen, setCreateOpen] = useState(false);
  const createForm = useForm<PlanFormValues>({
    resolver: zodResolver(planFormSchema),
    defaultValues: EMPTY_FORM_VALUES,
  });

  // Edit dialog
  const [editing, setEditing] = useState<PlanRow | null>(null);
  const editForm = useForm<PlanFormValues>({
    resolver: zodResolver(planFormSchema),
    defaultValues: EMPTY_FORM_VALUES,
  });

  // Soft-archive confirm dialog

  const fetchPlans = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/platform/plans", { cache: "no-store" });
      const data = (await res.json().catch(() => null)) as {
        plans?: PlanRow[];
        error?: string;
      } | null;
      if (!res.ok) {
        throw new Error(data?.error ?? "Gagal memuat daftar plan");
      }
      setPlans(Array.isArray(data?.plans) ? data.plans : []);
      setLastUpdated(new Date());
    } catch (err) {
      const message = err instanceof Error ? err.message : "Gagal memuat daftar plan";
      setError(message);
      notify.error(message);
    } finally {
      setLoading(false);
    }
  }, []);

  const filteredPlans = useMemo(() => {
    const q = searchInput.trim().toLowerCase();
    return plans.filter((p) => {
      if (statusFilter === "active" && !p.isActive) return false;
      if (statusFilter === "archived" && p.isActive) return false;
      if (kindFilter !== "all" && p.kind !== kindFilter) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        (p.tagline ?? "").toLowerCase().includes(q) ||
        (p.priceDisplay ?? "").toLowerCase().includes(q) ||
        p.kind.toLowerCase().includes(q)
      );
    });
  }, [plans, searchInput, statusFilter, kindFilter]);

  const hasActiveFilters =
    searchInput.trim().length > 0 || statusFilter !== "all" || kindFilter !== "all";

  const handleResetFilters = useCallback(() => {
    if (!hasActiveFilters) return;
    setSearchInput("");
    setStatusFilter("all");
    setKindFilter("all");
  }, [hasActiveFilters]);

  const openCreateDialog = useCallback(() => {
    createForm.reset(EMPTY_FORM_VALUES);
    setCreateOpen(true);
  }, [createForm]);

  const openEditDialog = useCallback(
    (plan: PlanRow) => {
      editForm.reset(toFormValues(plan));
      setEditing(plan);
    },
    [editForm],
  );

  const handleCreateSubmit = useCallback(
    async (values: PlanFormValues) => {
      createForm.clearErrors("root.serverError");
      try {
        const res = await fetch("/api/platform/plans", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: values.name.trim(),
            tagline: values.tagline.trim(),
            priceDisplay: values.priceDisplay.trim(),
            priceMonthly: parseOptionalInt(values.priceMonthly),
            kind: values.kind,
            maxDevices: parseRequiredInt(values.maxDevices, 1),
            maxUsers: parseRequiredInt(values.maxUsers, 1),
            maxMessagesPerMonth: parseOptionalInt(values.maxMessagesPerMonth),
            maxStorageMb: parseRequiredInt(values.maxStorageMb, 1024),
            maxFaq: parseOptionalInt(values.maxFaq),
            maxMonthlyActiveUsers: parseOptionalInt(values.maxMonthlyActiveUsers),
            maxContacts: parseOptionalInt(values.maxContacts),
            maxAiRepliesPerMonth: parseOptionalInt(values.maxAiRepliesPerMonth),
            maxCampaignsPerMonth: parseOptionalInt(values.maxCampaignsPerMonth),
            maxBroadcastRecipients: parseOptionalInt(values.maxBroadcastRecipients),
            includedInsightsStandardPerMonth: parseRequiredInt(
              values.includedInsightsStandardPerMonth,
              0,
            ),
            includedInsightsDeepPerMonth: parseRequiredInt(
              values.includedInsightsDeepPerMonth,
              0,
            ),
            sortOrder: parseRequiredInt(values.sortOrder, 0),
            catalogScope: values.catalogScope,
            includesDelay: values.includesDelay,
            isPublic: values.isPublic,
          }),
        });
        const data = (await res.json().catch(() => null)) as {
          error?: string;
          plan?: PlanRow;
        } | null;
        if (!res.ok) {
          throw new Error(data?.error ?? "Gagal membuat plan");
        }
        createForm.reset(EMPTY_FORM_VALUES);
        setCreateOpen(false);
        notify.success(`Plan "${data?.plan?.name ?? values.name.trim()}" berhasil dibuat`);
        await fetchPlans();
      } catch (err) {
        const message = err instanceof Error ? err.message : "Gagal membuat plan";
        createForm.setError("root.serverError", { message });
        notify.error(message);
      }
    },
    [createForm, fetchPlans],
  );

  const handleEditSubmit = useCallback(
    async (values: PlanFormValues) => {
      if (!editing) return;
      editForm.clearErrors("root.serverError");
      try {
        const res = await fetch(`/api/platform/plans/${editing.id}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: values.name.trim(),
            tagline: values.tagline.trim(),
            priceDisplay: values.priceDisplay.trim(),
            priceMonthly: parseOptionalInt(values.priceMonthly),
            kind: values.kind,
            maxDevices: parseRequiredInt(values.maxDevices, 1),
            maxUsers: parseRequiredInt(values.maxUsers, 1),
            maxMessagesPerMonth: parseOptionalInt(values.maxMessagesPerMonth),
            maxStorageMb: parseRequiredInt(values.maxStorageMb, 1024),
            maxFaq: parseOptionalInt(values.maxFaq),
            maxMonthlyActiveUsers: parseOptionalInt(values.maxMonthlyActiveUsers),
            maxContacts: parseOptionalInt(values.maxContacts),
            maxAiRepliesPerMonth: parseOptionalInt(values.maxAiRepliesPerMonth),
            maxCampaignsPerMonth: parseOptionalInt(values.maxCampaignsPerMonth),
            maxBroadcastRecipients: parseOptionalInt(values.maxBroadcastRecipients),
            includedInsightsStandardPerMonth: parseRequiredInt(
              values.includedInsightsStandardPerMonth,
              0,
            ),
            includedInsightsDeepPerMonth: parseRequiredInt(
              values.includedInsightsDeepPerMonth,
              0,
            ),
            sortOrder: parseRequiredInt(values.sortOrder, 0),
            catalogScope: values.catalogScope,
            includesDelay: values.includesDelay,
            isPublic: values.isPublic,
            isActive: values.isActive,
          }),
        });
        const data = (await res.json().catch(() => null)) as { error?: string } | null;
        if (!res.ok) {
          throw new Error(data?.error ?? "Gagal memperbarui plan");
        }
        editForm.reset(EMPTY_FORM_VALUES);
        setEditing(null);
        notify.success(
          !editing.isActive && values.isActive
            ? `Plan "${values.name.trim()}" berhasil diaktifkan kembali`
            : `Plan "${values.name.trim()}" berhasil diperbarui`,
        );
        await fetchPlans();
      } catch (err) {
        const message = err instanceof Error ? err.message : "Gagal memperbarui plan";
        editForm.setError("root.serverError", { message });
        notify.error(message);
      }
    },
    [editing, editForm, fetchPlans],
  );

  const archivePlan = useCallback(
    async (target: PlanRow) => {
      const res = await fetch(`/api/platform/plans/${target.id}`, {
        method: "DELETE",
      });
      const data = (await res.json().catch(() => null)) as {
        error?: string;
        affectedTenants?: number;
      } | null;
      if (!res.ok) {
        throw new Error(data?.error ?? "Gagal mengarsipkan plan");
      }
      const affected =
        typeof data?.affectedTenants === "number" ? data.affectedTenants : null;
      const suffix =
        affected !== null && affected > 0
          ? ` (${formatNumber(affected)} tenant tetap memakai plan ini)`
          : "";
      notify.success(`Plan "${target.name}" diarsipkan${suffix}`);
      await fetchPlans();
    },
    [fetchPlans],
  );

  const columns = useMemo<DataTableColumnDef<PlanRow>[]>(
    () => [
      {
        accessorKey: "name",
        header: ({ column }) => <DataTableColumnHeader column={column} title="Plan" />,
        cell: ({ row }) => {
          const p = row.original;
          return (
            <div className="min-w-[160px] space-y-0.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium text-fg">{p.name}</span>
                <StatusBadge domain="planKind" value={p.kind} />
              </div>
              {p.tagline ? (
                <p className="line-clamp-1 text-xs text-fg-muted" title={p.tagline}>
                  {p.tagline}
                </p>
              ) : null}
            </div>
          );
        },
        meta: {
          exportHeader: "Nama Plan",
          exportValue: (row) => row.name,
        },
      },
      {
        id: "tagline",
        accessorKey: "tagline",
        header: "Tagline",
        cell: ({ row }) => (
          <span className="line-clamp-2 max-w-[200px] text-xs text-fg-muted">
            {row.original.tagline || "-"}
          </span>
        ),
        enableHiding: true,
        meta: { exportHeader: "Tagline" },
      },
      {
        accessorKey: "priceMonthly",
        header: ({ column }) => <DataTableColumnHeader column={column} title="Harga/bln" />,
        cell: ({ row }) => {
          const p = row.original;
          return (
            <div className="text-right">
              <div className="bk-tabular font-medium text-fg">
                {p.priceMonthly == null || p.priceMonthly === 0
                  ? "Gratis"
                  : formatRupiah(p.priceMonthly)}
              </div>
              {p.priceDisplay ? (
                <div className="text-xs text-fg-muted">{p.priceDisplay}</div>
              ) : null}
            </div>
          );
        },
        meta: {
          align: "right",
          numeric: true,
          exportHeader: "Harga Bulanan (Rp)",
          exportValue: (row) => row.priceMonthly ?? 0,
        },
      },
      {
        accessorKey: "maxDevices",
        header: ({ column }) => <DataTableColumnHeader column={column} title="Device" />,
        cell: ({ row }) => <span className="bk-tabular">{formatNumber(row.original.maxDevices)}</span>,
        meta: { align: "right", numeric: true, exportHeader: "Max Device" },
      },
      {
        accessorKey: "maxUsers",
        header: ({ column }) => <DataTableColumnHeader column={column} title="User" />,
        cell: ({ row }) => <span className="bk-tabular">{formatNumber(row.original.maxUsers)}</span>,
        meta: { align: "right", numeric: true, exportHeader: "Max User" },
      },
      {
        accessorKey: "maxMessagesPerMonth",
        header: ({ column }) => <DataTableColumnHeader column={column} title="Pesan/bln" />,
        cell: ({ row }) => (
          <span className="bk-tabular">{formatLimit(row.original.maxMessagesPerMonth)}</span>
        ),
        meta: {
          align: "right",
          numeric: true,
          exportHeader: "Pesan/Bulan",
          exportValue: (row) => row.maxMessagesPerMonth ?? "unlimited",
        },
      },
      {
        accessorKey: "maxStorageMb",
        header: "Storage",
        cell: ({ row }) => (
          <span className="bk-tabular">{formatNumber(row.original.maxStorageMb)} MB</span>
        ),
        meta: { align: "right", numeric: true, exportHeader: "Storage (MB)" },
      },
      {
        id: "quotas",
        accessorFn: (row) => row.maxContacts ?? -1,
        header: "Kuota Fitur",
        enableSorting: false,
        cell: ({ row }) => {
          const p = row.original;
          return (
            <div className="min-w-[170px] space-y-0.5 text-xs text-fg-muted">
              <div className="bk-tabular">
                FAQ: <span className="text-fg">{formatLimit(p.maxFaq)}</span> · MAU:{" "}
                <span className="text-fg">{formatLimit(p.maxMonthlyActiveUsers)}</span>
              </div>
              <div className="bk-tabular">
                Kontak: <span className="text-fg">{formatLimit(p.maxContacts)}</span> · AI:{" "}
                <span className="text-fg">{formatLimit(p.maxAiRepliesPerMonth)}</span>
              </div>
              <div className="bk-tabular">
                Kampanye: <span className="text-fg">{formatLimit(p.maxCampaignsPerMonth)}</span> ·
                Penerima: <span className="text-fg">{formatLimit(p.maxBroadcastRecipients)}</span>
              </div>
            </div>
          );
        },
        meta: {
          exportHeader: "Kuota Fitur",
          exportValue: (p) =>
            `FAQ=${formatLimit(p.maxFaq)}; MAU=${formatLimit(p.maxMonthlyActiveUsers)}; Kontak=${formatLimit(p.maxContacts)}; AI=${formatLimit(p.maxAiRepliesPerMonth)}; Kampanye=${formatLimit(p.maxCampaignsPerMonth)}; Penerima=${formatLimit(p.maxBroadcastRecipients)}`,
        },
      },
      {
        accessorKey: "sortOrder",
        header: ({ column }) => <DataTableColumnHeader column={column} title="Urutan" />,
        cell: ({ row }) => <span className="bk-tabular">{formatNumber(row.original.sortOrder)}</span>,
        meta: { align: "right", numeric: true, exportHeader: "Urutan" },
      },
      {
        id: "flags",
        accessorFn: (row) =>
          `${row.catalogScope === "campus" ? "kampus" : "umkm"} ${row.isPublic ? "publik" : "privat"} ${row.includesDelay ? "delay" : ""}`,
        header: "Atribut",
        enableSorting: false,
        cell: ({ row }) => {
          const p = row.original;
          return (
            <div className="flex flex-wrap gap-1">
              <span
                className={`rounded-full border px-2 py-0.5 text-[11px] ${
                  p.catalogScope === "campus"
                    ? "border-sky-200 bg-sky-50 text-sky-800"
                    : "border-line bg-surface-2 text-fg-muted"
                }`}
              >
                {p.catalogScope === "campus" ? "Kampus" : "UMKM"}
              </span>
              <span className="rounded-full border border-line bg-ink-2/60 px-2 py-0.5 text-[11px] text-fg-muted">
                {p.isPublic ? "Publik" : "Privat"}
              </span>
              {p.includesDelay ? (
                <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] text-emerald-800">
                  Delay
                </span>
              ) : null}
            </div>
          );
        },
        meta: {
          exportHeader: "Atribut",
          exportValue: (p) =>
            [
              p.catalogScope === "campus" ? "Kampus" : "UMKM",
              p.isPublic ? "Publik" : "Privat",
              p.includesDelay ? "Random Delay" : null,
            ]
              .filter(Boolean)
              .join(", "),
        },
      },
      {
        accessorKey: "isActive",
        header: ({ column }) => <DataTableColumnHeader column={column} title="Status" />,
        cell: ({ row }) => (
          <StatusBadge
            domain="tenantStatus"
            value={row.original.isActive ? "active" : "archived"}
            label={row.original.isActive ? "Aktif" : "Arsip"}
          />
        ),
        meta: {
          exportHeader: "Status",
          exportValue: (row) => (row.isActive ? "Aktif" : "Arsip"),
        },
      },
      {
        id: "actions",
        header: "Aksi",
        enableSorting: false,
        enableHiding: false,
        meta: { align: "right", exportable: false },
        cell: ({ row }) => {
          const p = row.original;
          return (
            <DataTableRowActions
              actions={[
                {
                  label: "Edit",
                  ariaLabel: `Edit plan ${p.name}`,
                  icon: <PencilSimple size={15} aria-hidden="true" />,
                  onClick: () => openEditDialog(p),
                },
                {
                  label: "Arsipkan",
                  ariaLabel: `Arsipkan plan ${p.name}`,
                  icon: <Archive size={15} aria-hidden="true" />,
                  tone: "danger",
                  holdToConfirm: true,
                  hidden: !p.isActive,
                  onClick: () => archivePlan(p),
                },
              ]}
            />
          );
        },
      },
    ],
    [archivePlan, openEditDialog],
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-fg-muted">
          Kuota pesan/fitur kosong (∞) berarti unlimited. Arsipkan plan untuk menyembunyikannya
          dari katalog tanpa menghapus tenant yang sudah menggunakannya.
        </p>
        <Button size="sm" onClick={openCreateDialog}>
          <Plus size={14} weight="bold" />
          Tambah Plan
        </Button>
      </div>

      <DataTable
        tableId="platform-plans"
        mode="client"
        data={filteredPlans}
        columns={columns}
        getRowId={(row) => row.id}
        exportFilename="platform-plans"
        exportSheetName="Plans"
        loading={loading}
        error={error}
        onRetry={fetchPlans}
        onRefresh={fetchPlans}
        lastUpdated={lastUpdated}
        searchValue={searchInput}
        onSearchChange={setSearchInput}
        searchPlaceholder="Cari nama plan, tagline, atau teks harga…"
        hasActiveFilters={hasActiveFilters}
        onResetFilters={handleResetFilters}
        filterControls={
          <>
            <Select
              aria-label="Filter status plan"
              value={statusFilter}
              onChange={(e) =>
                setStatusFilter(e.target.value as "all" | "active" | "archived")
              }
              className="w-[140px]"
            >
              <option value="all">Semua status</option>
              <option value="active">Aktif</option>
              <option value="archived">Arsip</option>
            </Select>
            <Select
              aria-label="Filter jenis billing plan"
              value={kindFilter}
              onChange={(e) =>
                setKindFilter(e.target.value as "all" | "subscription" | "prepaid")
              }
              className="w-[160px]"
            >
              <option value="all">Semua billing</option>
              <option value="subscription">Langganan</option>
              <option value="prepaid">Prabayar</option>
            </Select>
          </>
        }
        emptyTitle="Belum ada plan"
        emptyDescription="Tambahkan plan baru atau ubah filter pencarian untuk melihat hasil."
        emptyAction={
          !hasActiveFilters ? (
            <Button size="sm" onClick={openCreateDialog}>
              <Plus size={14} weight="bold" />
              Tambah Plan
            </Button>
          ) : undefined
        }
        renderMobileCard={(p) => (
          <div className="space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="truncate font-semibold text-fg">{p.name}</span>
                  <StatusBadge domain="planKind" value={p.kind} />
                </div>
                {p.tagline ? (
                  <p className="mt-0.5 line-clamp-2 text-xs text-fg-muted">{p.tagline}</p>
                ) : null}
              </div>
              <StatusBadge
                domain="tenantStatus"
                value={p.isActive ? "active" : "archived"}
                label={p.isActive ? "Aktif" : "Arsip"}
              />
            </div>

            <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
              <div>
                <span className="text-fg-muted">Harga/bln: </span>
                <span className="bk-tabular font-medium text-fg">
                  {p.priceMonthly == null || p.priceMonthly === 0
                    ? "Gratis"
                    : formatRupiah(p.priceMonthly)}
                </span>
              </div>
              <div>
                <span className="text-fg-muted">Urutan: </span>
                <span className="bk-tabular text-fg">{formatNumber(p.sortOrder)}</span>
              </div>
              <div>
                <span className="text-fg-muted">Device/User: </span>
                <span className="bk-tabular text-fg">
                  {formatNumber(p.maxDevices)} / {formatNumber(p.maxUsers)}
                </span>
              </div>
              <div>
                <span className="text-fg-muted">Pesan/bln: </span>
                <span className="bk-tabular text-fg">{formatLimit(p.maxMessagesPerMonth)}</span>
              </div>
              <div>
                <span className="text-fg-muted">Storage: </span>
                <span className="bk-tabular text-fg">{formatNumber(p.maxStorageMb)} MB</span>
              </div>
              <div>
                <span className="text-fg-muted">Katalog: </span>
                <span className="text-fg">
                  {p.catalogScope === "campus" ? "Kampus" : "UMKM"} ·{" "}
                  {p.isPublic ? "Publik" : "Privat"}
                </span>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-line-soft pt-2.5">
              <Button variant="outline" size="sm" onClick={() => openEditDialog(p)}>
                <PencilSimple size={14} />
                Edit
              </Button>
              {p.isActive ? (
                <HoldToDeleteButton
                  variant="ghost"
                  size="sm"
                  label={`Arsipkan plan ${p.name}`}
                  onDelete={() => archivePlan(p)}
                  className="text-rose-700 hover:bg-rose-50 hover:text-rose-800"
                >
                  <Archive size={14} />
                  Arsipkan
                </HoldToDeleteButton>
              ) : null}
            </div>
          </div>
        )}
      />

      <FormDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        form={createForm}
        title="Tambah Plan Baru"
        description="Atur nama, skema billing, harga, dan kuota fitur untuk plan baru."
        size="lg"
        submitLabel="Buat Plan"
        onSubmit={handleCreateSubmit}
      >
        {createForm.formState.errors.root?.serverError?.message ? (
          <ErrorBanner message={createForm.formState.errors.root.serverError.message} />
        ) : null}
        <PlanFormFields mode="create" />
      </FormDialog>

      <FormDialog
        open={Boolean(editing)}
        onOpenChange={(next) => {
          if (!next) setEditing(null);
        }}
        form={editForm}
        title={editing ? `Edit Plan: ${editing.name}` : "Edit Plan"}
        description="Perbarui kuota, harga, tampilan katalog, atau aktifkan kembali plan yang diarsipkan."
        size="lg"
        submitLabel="Simpan Perubahan"
        onSubmit={handleEditSubmit}
      >
        {editForm.formState.errors.root?.serverError?.message ? (
          <ErrorBanner message={editForm.formState.errors.root.serverError.message} />
        ) : null}
        <PlanFormFields mode="edit" />
      </FormDialog>

    </div>
  );
}
