"use client";

import { useCallback, useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Archive, PencilSimple, Plus } from "@phosphor-icons/react";
import {
  DataTable,
  DataTableColumnHeader,
  type DataTableColumnDef,
} from "@/components/data-table";
import { FormDialog } from "@/components/form/FormDialog";
import {
  FormField,
  FormInput,
  FormSwitch,
  FormTextarea,
} from "@/components/form/FormFields";
import { StatusBadge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { ErrorBanner } from "@/components/ui/ErrorBanner";
import { Select } from "@/components/ui/controls";
import { formatDateTime, formatRupiah } from "@/lib/format";
import { notify } from "@/lib/notify";

export interface AddonRow {
  key: string;
  name: string;
  tagline: string;
  priceMonthly: number | null;
  isActive: boolean;
  createdAt: string;
}

interface AddonsTableProps {
  initial: AddonRow[];
}

const ADDON_KEY_REGEX = /^[a-z0-9_]{2,64}$/;

const optionalPriceString = z
  .string()
  .trim()
  .refine(
    (v) => v === "" || (/^\d+$/.test(v) && Number.isSafeInteger(Number(v))),
    "Masukkan nominal Rp ≥ 0 atau kosongkan",
  );

const createAddonSchema = z.object({
  key: z
    .string()
    .trim()
    .regex(
      ADDON_KEY_REGEX,
      "Key harus huruf kecil, angka, atau underscore (2–64 karakter), contoh: remove_watermark",
    ),
  name: z
    .string()
    .trim()
    .min(1, "Nama addon wajib diisi")
    .max(80, "Nama addon maksimal 80 karakter"),
  tagline: z.string().trim().max(240, "Tagline maksimal 240 karakter"),
  priceMonthly: optionalPriceString,
});

const editAddonSchema = z.object({
  key: z.string(),
  name: z
    .string()
    .trim()
    .min(1, "Nama addon wajib diisi")
    .max(80, "Nama addon maksimal 80 karakter"),
  tagline: z.string().trim().max(240, "Tagline maksimal 240 karakter"),
  priceMonthly: optionalPriceString,
  isActive: z.boolean(),
});

type CreateAddonValues = z.infer<typeof createAddonSchema>;
type EditAddonValues = z.infer<typeof editAddonSchema>;

const EMPTY_CREATE_VALUES: CreateAddonValues = {
  key: "",
  name: "",
  tagline: "",
  priceMonthly: "",
};

const EMPTY_EDIT_VALUES: EditAddonValues = {
  key: "",
  name: "",
  tagline: "",
  priceMonthly: "",
  isActive: true,
};

function oneLine(v: string): string {
  return v.replace(/\s+/g, " ").trim();
}

function parseOptionalInt(v: string): number | null {
  const trimmed = v.trim();
  if (!trimmed) return null;
  const n = Number(trimmed);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : null;
}

export function AddonsTable({ initial }: AddonsTableProps) {
  const [addons, setAddons] = useState<AddonRow[]>(initial);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [searchInput, setSearchInput] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "archived">("all");

  // Create dialog
  const [createOpen, setCreateOpen] = useState(false);
  const createForm = useForm<CreateAddonValues>({
    resolver: zodResolver(createAddonSchema),
    defaultValues: EMPTY_CREATE_VALUES,
  });

  // Edit dialog
  const [editing, setEditing] = useState<AddonRow | null>(null);
  const editForm = useForm<EditAddonValues>({
    resolver: zodResolver(editAddonSchema),
    defaultValues: EMPTY_EDIT_VALUES,
  });

  // Soft-archive confirm dialog
  const [archiveTarget, setArchiveTarget] = useState<AddonRow | null>(null);

  const fetchAddons = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/platform/addons", { cache: "no-store" });
      const data = (await res.json().catch(() => null)) as {
        addons?: AddonRow[];
        error?: string;
      } | null;
      if (!res.ok) {
        throw new Error(data?.error ?? "Gagal memuat daftar addon");
      }
      setAddons(Array.isArray(data?.addons) ? data.addons : []);
      setLastUpdated(new Date());
    } catch (err) {
      const message = err instanceof Error ? err.message : "Gagal memuat daftar addon";
      setError(message);
      notify.error(message);
    } finally {
      setLoading(false);
    }
  }, []);

  const filteredAddons = useMemo(() => {
    const q = searchInput.trim().toLowerCase();
    return addons.filter((a) => {
      if (statusFilter === "active" && !a.isActive) return false;
      if (statusFilter === "archived" && a.isActive) return false;
      if (!q) return true;
      return (
        a.key.toLowerCase().includes(q) ||
        a.name.toLowerCase().includes(q) ||
        (a.tagline ?? "").toLowerCase().includes(q)
      );
    });
  }, [addons, searchInput, statusFilter]);

  const hasActiveFilters = searchInput.trim().length > 0 || statusFilter !== "all";

  const handleResetFilters = useCallback(() => {
    if (!hasActiveFilters) return;
    setSearchInput("");
    setStatusFilter("all");
  }, [hasActiveFilters]);

  const openCreateDialog = useCallback(() => {
    createForm.reset(EMPTY_CREATE_VALUES);
    setCreateOpen(true);
  }, [createForm]);

  const openEditDialog = useCallback(
    (addon: AddonRow) => {
      editForm.reset({
        key: addon.key,
        name: addon.name,
        tagline: addon.tagline ?? "",
        priceMonthly: addon.priceMonthly == null ? "" : String(addon.priceMonthly),
        isActive: Boolean(addon.isActive),
      });
      setEditing(addon);
    },
    [editForm],
  );

  const handleCreateSubmit = useCallback(
    async (values: CreateAddonValues) => {
      createForm.clearErrors("root.serverError");
      try {
        const res = await fetch("/api/platform/addons", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            key: values.key.trim(),
            name: values.name.trim(),
            tagline: oneLine(values.tagline),
            priceMonthly: parseOptionalInt(values.priceMonthly),
          }),
        });
        const data = (await res.json().catch(() => null)) as {
          error?: string;
          addon?: AddonRow;
        } | null;
        if (!res.ok) {
          throw new Error(data?.error ?? "Gagal membuat addon");
        }
        createForm.reset(EMPTY_CREATE_VALUES);
        setCreateOpen(false);
        notify.success(`Addon "${data?.addon?.name ?? values.name.trim()}" berhasil dibuat`);
        await fetchAddons();
      } catch (err) {
        const message = err instanceof Error ? err.message : "Gagal membuat addon";
        createForm.setError("root.serverError", { message });
        notify.error(message);
      }
    },
    [createForm, fetchAddons],
  );

  const handleEditSubmit = useCallback(
    async (values: EditAddonValues) => {
      if (!editing) return;
      editForm.clearErrors("root.serverError");
      try {
        const res = await fetch(`/api/platform/addons/${editing.key}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: values.name.trim(),
            tagline: oneLine(values.tagline),
            priceMonthly: parseOptionalInt(values.priceMonthly),
            isActive: values.isActive,
          }),
        });
        const data = (await res.json().catch(() => null)) as { error?: string } | null;
        if (!res.ok) {
          throw new Error(data?.error ?? "Gagal memperbarui addon");
        }
        editForm.reset(EMPTY_EDIT_VALUES);
        setEditing(null);
        notify.success(
          !editing.isActive && values.isActive
            ? `Addon "${values.name.trim()}" berhasil diaktifkan kembali`
            : `Addon "${values.name.trim()}" berhasil diperbarui`,
        );
        await fetchAddons();
      } catch (err) {
        const message = err instanceof Error ? err.message : "Gagal memperbarui addon";
        editForm.setError("root.serverError", { message });
        notify.error(message);
      }
    },
    [editing, editForm, fetchAddons],
  );

  const handleConfirmArchive = useCallback(async () => {
    if (!archiveTarget) return;
    const res = await fetch(`/api/platform/addons/${archiveTarget.key}`, {
      method: "DELETE",
    });
    const data = (await res.json().catch(() => null)) as { error?: string } | null;
    if (!res.ok) {
      throw new Error(data?.error ?? "Gagal mengarsipkan addon");
    }
    notify.success(`Addon "${archiveTarget.name}" diarsipkan`);
    setArchiveTarget(null);
    await fetchAddons();
  }, [archiveTarget, fetchAddons]);

  const columns = useMemo<DataTableColumnDef<AddonRow>[]>(
    () => [
      {
        accessorKey: "key",
        header: ({ column }) => <DataTableColumnHeader column={column} title="Key" />,
        cell: ({ row }) => (
          <code className="rounded bg-ink-2 px-1.5 py-0.5 font-mono text-xs text-fg">
            {row.original.key}
          </code>
        ),
        meta: { exportHeader: "Key" },
      },
      {
        accessorKey: "name",
        header: ({ column }) => <DataTableColumnHeader column={column} title="Nama Addon" />,
        cell: ({ row }) => <span className="font-medium text-fg">{row.original.name}</span>,
        meta: { exportHeader: "Nama Addon" },
      },
      {
        accessorKey: "tagline",
        header: "Tagline",
        cell: ({ row }) => (
          <p className="max-w-[360px] text-xs leading-relaxed text-fg-muted">
            {row.original.tagline || "-"}
          </p>
        ),
        meta: { exportHeader: "Tagline" },
      },
      {
        accessorKey: "priceMonthly",
        header: ({ column }) => <DataTableColumnHeader column={column} title="Rp/bulan" />,
        cell: ({ row }) => {
          const price = row.original.priceMonthly;
          return (
            <span className="bk-tabular font-medium text-fg">
              {price == null ? "Grant manual" : price === 0 ? "Gratis" : formatRupiah(price)}
            </span>
          );
        },
        meta: {
          align: "right",
          numeric: true,
          exportHeader: "Harga Bulanan (Rp)",
          exportValue: (row) => row.priceMonthly ?? "",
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
        accessorKey: "createdAt",
        header: ({ column }) => <DataTableColumnHeader column={column} title="Dibuat" />,
        cell: ({ row }) => (
          <span className="whitespace-nowrap text-xs text-fg-muted">
            {formatDateTime(row.original.createdAt)}
          </span>
        ),
        meta: {
          exportHeader: "Dibuat",
          exportValue: (row) => formatDateTime(row.createdAt),
        },
      },
      {
        id: "actions",
        header: "Aksi",
        enableSorting: false,
        enableHiding: false,
        meta: { align: "right", exportable: false },
        cell: ({ row }) => {
          const a = row.original;
          return (
            <div className="flex items-center justify-end gap-1.5">
              <Button
                variant="outline"
                size="sm"
                onClick={() => openEditDialog(a)}
                title={`Edit addon ${a.name}`}
              >
                <PencilSimple size={14} />
                Edit
              </Button>
              {a.isActive ? (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setArchiveTarget(a)}
                  title={`Arsipkan addon ${a.name}`}
                  className="text-rose-700 hover:bg-rose-50 hover:text-rose-800"
                >
                  <Archive size={14} />
                  Arsipkan
                </Button>
              ) : null}
            </div>
          );
        },
      },
    ],
    [openEditDialog],
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-fg-muted">
          Harga kosong berarti grant manual platform. Addon non-aktif disembunyikan dari halaman
          harga & checkout tanpa mencabut tenant yang sudah membeli.
        </p>
        <Button size="sm" onClick={openCreateDialog}>
          <Plus size={14} weight="bold" />
          Tambah Addon
        </Button>
      </div>

      <DataTable
        tableId="platform-addons"
        mode="client"
        data={filteredAddons}
        columns={columns}
        getRowId={(row) => row.key}
        exportFilename="platform-addons"
        exportSheetName="Addons"
        loading={loading}
        error={error}
        onRetry={fetchAddons}
        onRefresh={fetchAddons}
        lastUpdated={lastUpdated}
        searchValue={searchInput}
        onSearchChange={setSearchInput}
        searchPlaceholder="Cari key, nama addon, atau tagline…"
        hasActiveFilters={hasActiveFilters}
        onResetFilters={handleResetFilters}
        filterControls={
          <Select
            aria-label="Filter status addon"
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
        }
        emptyTitle="Belum ada addon"
        emptyDescription="Tambahkan addon baru ke katalog atau ubah filter pencarian."
        emptyAction={
          !hasActiveFilters ? (
            <Button size="sm" onClick={openCreateDialog}>
              <Plus size={14} weight="bold" />
              Tambah Addon
            </Button>
          ) : undefined
        }
        renderMobileCard={(a) => (
          <div className="space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="font-semibold text-fg">{a.name}</div>
                <code className="mt-0.5 inline-block rounded bg-ink-2 px-1.5 py-0.5 font-mono text-[11px] text-fg-muted">
                  {a.key}
                </code>
              </div>
              <StatusBadge
                domain="tenantStatus"
                value={a.isActive ? "active" : "archived"}
                label={a.isActive ? "Aktif" : "Arsip"}
              />
            </div>

            {a.tagline ? <p className="text-xs leading-relaxed text-fg-muted">{a.tagline}</p> : null}

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div>
                <span className="text-fg-muted">Harga: </span>
                <span className="bk-tabular font-medium text-fg">
                  {a.priceMonthly == null
                    ? "Grant manual"
                    : a.priceMonthly === 0
                      ? "Gratis"
                      : formatRupiah(a.priceMonthly)}
                </span>
              </div>
              <span className="text-fg-muted">{formatDateTime(a.createdAt)}</span>
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-line-soft pt-2.5">
              <Button variant="outline" size="sm" onClick={() => openEditDialog(a)}>
                <PencilSimple size={14} />
                Edit
              </Button>
              {a.isActive ? (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setArchiveTarget(a)}
                  className="text-rose-700 hover:bg-rose-50 hover:text-rose-800"
                >
                  <Archive size={14} />
                  Arsipkan
                </Button>
              ) : null}
            </div>
          </div>
        )}
      />

      <FormDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        form={createForm}
        title="Tambah Addon Baru"
        description="Buat addon baru untuk katalog platform. Key tidak dapat diubah setelah dibuat."
        size="md"
        submitLabel="Buat Addon"
        onSubmit={handleCreateSubmit}
      >
        {createForm.formState.errors.root?.serverError?.message ? (
          <ErrorBanner message={createForm.formState.errors.root.serverError.message} />
        ) : null}
        <FormField
          name="key"
          label="Key Addon"
          hint="Format: ^[a-z0-9_]{2,64}$ (contoh: remove_watermark)"
          required
        >
          <FormInput name="key" placeholder="remove_watermark" className="font-mono" />
        </FormField>
        <FormField name="name" label="Nama Addon" required>
          <FormInput name="name" placeholder="Hapus Watermark" />
        </FormField>
        <FormField name="tagline" label="Tagline">
          <FormTextarea
            name="tagline"
            rows={2}
            placeholder="Deskripsi singkat manfaat addon ini"
          />
        </FormField>
        <FormField
          name="priceMonthly"
          label="Harga (Rp/bulan)"
          hint="Kosongkan jika tidak dijual mandiri (grant manual)"
        >
          <FormInput
            name="priceMonthly"
            type="number"
            min={0}
            step={5000}
            placeholder="50000"
            className="bk-tabular"
          />
        </FormField>
      </FormDialog>

      <FormDialog
        open={Boolean(editing)}
        onOpenChange={(next) => {
          if (!next) setEditing(null);
        }}
        form={editForm}
        title={editing ? `Edit Addon: ${editing.name}` : "Edit Addon"}
        description="Perbarui nama, tagline, harga bulanan, atau status aktif addon."
        size="md"
        submitLabel="Simpan Perubahan"
        onSubmit={handleEditSubmit}
      >
        {editForm.formState.errors.root?.serverError?.message ? (
          <ErrorBanner message={editForm.formState.errors.root.serverError.message} />
        ) : null}
        <FormField
          name="key"
          label="Key Addon"
          hint="Format: ^[a-z0-9_]{2,64}$ (tidak dapat diubah)"
        >
          <FormInput name="key" disabled className="font-mono" />
        </FormField>
        <FormField name="name" label="Nama Addon" required>
          <FormInput name="name" placeholder="Hapus Watermark" />
        </FormField>
        <FormField name="tagline" label="Tagline">
          <FormTextarea
            name="tagline"
            rows={2}
            placeholder="Deskripsi singkat manfaat addon ini"
          />
        </FormField>
        <FormField
          name="priceMonthly"
          label="Harga (Rp/bulan)"
          hint="Kosongkan jika tidak dijual mandiri (grant manual)"
        >
          <FormInput
            name="priceMonthly"
            type="number"
            min={0}
            step={5000}
            placeholder="50000"
            className="bk-tabular"
          />
        </FormField>
        <FormSwitch name="isActive" label="Addon aktif di katalog" size="sm" />
      </FormDialog>

      <ConfirmDialog
        open={Boolean(archiveTarget)}
        onOpenChange={(next) => {
          if (!next) setArchiveTarget(null);
        }}
        title={archiveTarget ? `Arsipkan addon "${archiveTarget.name}"?` : "Arsipkan addon?"}
        description="Addon yang diarsipkan akan disembunyikan dari halaman harga & checkout tanpa mencabut tenant yang sudah membelinya. Anda dapat mengaktifkannya kembali lewat tombol Edit."
        confirmLabel="Arsipkan"
        tone="danger"
        onConfirm={handleConfirmArchive}
      />
    </div>
  );
}
