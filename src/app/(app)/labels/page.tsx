"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Controller, useForm } from "react-hook-form";
import { z } from "zod";
import {
  ArrowRight,
  PencilSimple,
  Plus,
  Tag,
  Trash,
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
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { ErrorBanner } from "@/components/ui/ErrorBanner";
import { formatNumber } from "@/lib/format";
import { notify } from "@/lib/notify";

interface LabelItem {
  id: string;
  name: string;
  color: string;
  contactCount: number;
  synced: boolean;
}

const PRESET_COLORS = [
  "#6366f1",
  "#8b5cf6",
  "#ec4899",
  "#ef4444",
  "#f97316",
  "#eab308",
  "#22c55e",
  "#14b8a6",
  "#06b6d4",
  "#3b82f6",
  "#64748b",
  "#78716c",
] as const;

const labelFormSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Nama label wajib diisi")
    .max(50, "Nama label maksimal 50 karakter"),
  color: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/, "Pilih warna label yang valid"),
});

type LabelFormValues = z.infer<typeof labelFormSchema>;

const EMPTY_LABEL_VALUES: LabelFormValues = {
  name: "",
  color: "#6366f1",
};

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

export default function LabelsPage() {
  const [labels, setLabels] = useState<LabelItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingLabel, setEditingLabel] = useState<LabelItem | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const [deletingLabel, setDeletingLabel] = useState<LabelItem | null>(null);

  const form = useForm<LabelFormValues>({
    resolver: zodResolver(labelFormSchema),
    defaultValues: EMPTY_LABEL_VALUES,
  });

  const loadLabels = useCallback(async () => {
    try {
      const res = await fetch("/api/labels");
      const data = await readJson<{ labels: LabelItem[] }>(res);
      if (!res.ok) {
        throw new Error(data.error ?? `Gagal memuat label (${res.status})`);
      }
      setLabels(Array.isArray(data.labels) ? data.labels : []);
      setError(null);
      setLastUpdated(new Date());
    } catch (e) {
      const message =
        e instanceof Error && e.message.trim()
          ? e.message
          : "Gagal memuat label";
      setError(message);
      notify.error(message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => {
      void loadLabels();
    }, 0);
    return () => clearTimeout(t);
  }, [loadLabels]);

  const openCreate = useCallback(() => {
    setFormError(null);
    setEditingLabel(null);
    form.reset(EMPTY_LABEL_VALUES);
    setModalOpen(true);
  }, [form]);

  const openEdit = useCallback(
    (label: LabelItem) => {
      setFormError(null);
      setEditingLabel(label);
      form.reset({ name: label.name, color: label.color });
      setModalOpen(true);
    },
    [form],
  );

  async function handleSubmit(values: LabelFormValues) {
    setFormError(null);
    const name = values.name.trim();
    const color = values.color;

    try {
      if (editingLabel) {
        if (name === editingLabel.name && color === editingLabel.color) {
          form.reset(EMPTY_LABEL_VALUES);
          setModalOpen(false);
          setEditingLabel(null);
          notify.info("Tidak ada perubahan untuk disimpan.");
          return;
        }
        const res = await fetch(`/api/labels/${editingLabel.id}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name, color }),
        });
        const data = await readJson<Record<string, unknown>>(res);
        if (!res.ok) {
          const message = data.error ?? "Gagal memperbarui label";
          if (res.status === 409) {
            form.setError("name", { message });
          }
          throw new Error(message);
        }
        notify.success(`Label "${name}" berhasil diperbarui.`);
      } else {
        const res = await fetch("/api/labels", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name, color }),
        });
        const data = await readJson<{ label: LabelItem }>(res);
        if (!res.ok) {
          const message = data.error ?? "Gagal membuat label";
          if (res.status === 409) {
            form.setError("name", { message });
          }
          throw new Error(message);
        }
        notify.success(`Label "${name}" berhasil dibuat.`);
      }

      form.reset(EMPTY_LABEL_VALUES);
      setModalOpen(false);
      setEditingLabel(null);
      await loadLabels();
    } catch (e) {
      const message =
        e instanceof Error && e.message.trim()
          ? e.message
          : "Gagal menyimpan label";
      setFormError(message);
      notify.error(message);
    }
  }

  async function confirmDelete() {
    if (!deletingLabel) return;
    const target = deletingLabel;
    const res = await fetch(`/api/labels/${target.id}`, { method: "DELETE" });
    const data = await readJson<Record<string, unknown>>(res);
    if (!res.ok) {
      throw new Error(data.error ?? "Gagal menghapus label");
    }
    setDeletingLabel(null);
    notify.success(`Label "${target.name}" berhasil dihapus.`);
    await loadLabels();
  }

  const columns = useMemo<DataTableColumnDef<LabelItem>[]>(
    () => [
      {
        id: "name",
        accessorKey: "name",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title="Label" />
        ),
        meta: { exportHeader: "Nama Label" },
        cell: ({ row }) => {
          const label = row.original;
          return (
            <Link
              href={`/labels/${label.id}`}
              className="group inline-flex min-w-0 items-center gap-3"
            >
              <span
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-line"
                style={{
                  backgroundColor: `${label.color}1A`,
                  color: label.color,
                }}
              >
                <Tag size={16} weight="duotone" />
              </span>
              <span className="truncate font-semibold text-fg transition-colors group-hover:text-accent-bright">
                {label.name}
              </span>
            </Link>
          );
        },
      },
      {
        id: "color",
        accessorKey: "color",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title="Warna" />
        ),
        meta: { exportHeader: "Kode Warna" },
        cell: ({ row }) => (
          <span className="inline-flex items-center gap-2 font-mono text-xs text-fg-muted">
            <span
              className="h-3 w-3 shrink-0 rounded-full border border-slate-300/60"
              style={{ backgroundColor: row.original.color }}
              aria-hidden="true"
            />
            {row.original.color}
          </span>
        ),
      },
      {
        id: "contactCount",
        accessorKey: "contactCount",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title="Kontak" />
        ),
        meta: {
          exportHeader: "Jumlah Kontak",
          numeric: true,
          align: "right",
        },
        cell: ({ row }) => (
          <span className="bk-tabular font-mono text-xs font-medium text-fg">
            {formatNumber(row.original.contactCount)}
          </span>
        ),
      },
      {
        id: "synced",
        accessorKey: "synced",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title="Sinkronisasi" />
        ),
        meta: {
          exportHeader: "Sinkronisasi",
          exportValue: (row) => (row.synced ? "Tersinkron" : "Lokal"),
        },
        cell: ({ row }) => (
          <Badge tone={row.original.synced ? "success" : "neutral"}>
            {row.original.synced ? "Tersinkron" : "Lokal"}
          </Badge>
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
          headerClassName: "w-44 text-right",
          cellClassName: "whitespace-nowrap text-right",
        },
        cell: ({ row }) => {
          const label = row.original;
          return (
            <div className="flex items-center justify-end gap-1">
              <Link
                href={`/labels/${label.id}`}
                className="inline-flex min-h-8 items-center gap-1 rounded-full border border-line bg-surface px-3 py-1.5 text-xs font-semibold text-fg transition hover:border-fg-faint/40 hover:bg-surface-2"
              >
                Kelola
                <ArrowRight size={12} />
              </Link>
              <Button
                variant="ghost"
                size="icon"
                title={`Edit ${label.name}`}
                aria-label={`Edit ${label.name}`}
                onClick={() => openEdit(label)}
              >
                <PencilSimple size={15} />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                title={`Hapus ${label.name}`}
                aria-label={`Hapus ${label.name}`}
                onClick={() => setDeletingLabel(label)}
                className="text-fg-faint hover:bg-rose-50 hover:text-rose-700"
              >
                <Trash size={15} />
              </Button>
            </div>
          );
        },
      },
    ],
    [openEdit],
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-700">
            <Tag size={20} weight="bold" />
          </span>
          <div>
            <h1 className="font-display text-2xl font-semibold leading-tight tracking-tight text-fg md:text-3xl">
              Label Kontak
            </h1>
            <p className="text-xs text-fg-muted">
              Organisir kontak dengan label untuk segmentasi dan campaign.
            </p>
          </div>
        </div>
        <Button variant="primary" size="md" onClick={openCreate}>
          <Plus size={15} weight="bold" />
          Tambah Label
        </Button>
      </div>

      <DataTable
        tableId="labels"
        mode="client"
        data={labels}
        columns={columns}
        getRowId={(row) => row.id}
        exportFilename="labels"
        exportSheetName="Label Kontak"
        loading={loading}
        error={error}
        onRetry={() => void loadLabels()}
        onRefresh={loadLabels}
        lastUpdated={lastUpdated}
        searchPlaceholder="Cari nama label…"
        emptyTitle="Belum ada label"
        emptyDescription="Label membantu mengorganisir kontak untuk campaign dan segmentasi."
        emptyAction={
          <Button variant="primary" size="sm" onClick={openCreate}>
            <Plus size={14} weight="bold" />
            Tambah Label
          </Button>
        }
        renderMobileCard={(label) => (
          <div className="space-y-3 rounded-2xl border border-line bg-surface p-4">
            <div className="flex items-start justify-between gap-3">
              <Link
                href={`/labels/${label.id}`}
                className="flex min-w-0 items-center gap-3"
              >
                <span
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-line"
                  style={{
                    backgroundColor: `${label.color}1A`,
                    color: label.color,
                  }}
                >
                  <Tag size={18} weight="duotone" />
                </span>
                <div className="min-w-0">
                  <p className="truncate font-semibold text-fg">{label.name}</p>
                  <p className="bk-tabular font-mono text-xs text-fg-muted">
                    {formatNumber(label.contactCount)} kontak
                  </p>
                </div>
              </Link>
              <Badge tone={label.synced ? "success" : "neutral"}>
                {label.synced ? "Tersinkron" : "Lokal"}
              </Badge>
            </div>

            <div className="flex items-center justify-between border-t border-line-soft pt-3">
              <Link
                href={`/labels/${label.id}`}
                className="inline-flex min-h-8 items-center gap-1 rounded-full border border-line bg-surface px-3 py-1.5 text-xs font-semibold text-fg transition hover:bg-surface-2"
              >
                Kelola Chat
                <ArrowRight size={12} />
              </Link>
              <div className="flex items-center gap-1">
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`Edit ${label.name}`}
                  onClick={() => openEdit(label)}
                >
                  <PencilSimple size={15} />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`Hapus ${label.name}`}
                  onClick={() => setDeletingLabel(label)}
                  className="text-fg-faint hover:bg-rose-50 hover:text-rose-700"
                >
                  <Trash size={15} />
                </Button>
              </div>
            </div>
          </div>
        )}
      />

      {/* Create / Edit FormDialog */}
      <FormDialog
        open={modalOpen}
        onOpenChange={(next) => {
          setModalOpen(next);
          if (!next) {
            setEditingLabel(null);
            setFormError(null);
            form.reset(EMPTY_LABEL_VALUES);
          }
        }}
        form={form}
        title={editingLabel ? "Edit Label" : "Tambah Label"}
        description={
          editingLabel
            ? "Perbarui nama atau warna label kontak."
            : "Buat label baru untuk mengelompokkan chat dan kontak."
        }
        size="sm"
        submitLabel={editingLabel ? "Simpan Perubahan" : "Buat Label"}
        onSubmit={handleSubmit}
      >
        {formError ? <ErrorBanner message={formError} /> : null}

        <FormField
          name="name"
          label="Nama Label"
          htmlFor="label-name"
          required
        >
          <FormInput
            id="label-name"
            name="name"
            placeholder="mis. VIP Customer, New Lead"
            maxLength={50}
            autoFocus
          />
        </FormField>

        <FormField name="color" label="Warna Label" required>
          <Controller
            name="color"
            control={form.control}
            render={({ field }) => (
              <div className="space-y-2">
                <div className="flex flex-wrap gap-2">
                  {PRESET_COLORS.map((hex) => {
                    const selected = field.value.toLowerCase() === hex;
                    return (
                      <button
                        key={hex}
                        type="button"
                        aria-label={`Pilih warna ${hex}`}
                        aria-pressed={selected}
                        onClick={() => field.onChange(hex)}
                        className={`h-8 w-8 rounded-lg transition-transform ${
                          selected
                            ? "scale-110 ring-2 ring-fg ring-offset-2 ring-offset-surface"
                            : "hover:scale-105"
                        }`}
                        style={{ backgroundColor: hex }}
                      />
                    );
                  })}
                </div>
                <p className="font-mono text-[11px] text-fg-faint">
                  Terpilih: {field.value}
                </p>
              </div>
            )}
          />
        </FormField>
      </FormDialog>

      {/* Delete Confirmation */}
      <ConfirmDialog
        open={deletingLabel !== null}
        onOpenChange={(next) => {
          if (!next) setDeletingLabel(null);
        }}
        title={`Hapus label "${deletingLabel?.name ?? ""}"?`}
        description="Label akan dinonaktifkan dari daftar. Kontak terkait tidak akan terhapus."
        confirmLabel="Hapus Label"
        tone="danger"
        onConfirm={confirmDelete}
      />
    </div>
  );
}
