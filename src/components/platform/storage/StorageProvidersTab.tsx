"use client";

import { useCallback, useMemo, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import {
  CheckCircle,
  Copy,
  Eye,
  PencilSimple,
  PlugsConnected,
  Plus,
  Power,
  Star,
  Trash,
  WarningCircle,
} from "@phosphor-icons/react";
import {
  DataTable,
  DataTableColumnHeader,
  type DataTableColumnDef,
} from "@/components/data-table";
import { FormDialog } from "@/components/form/FormDialog";
import {
  FormField,
  FormInput,
  FormSelect,
  FormSwitch,
} from "@/components/form/FormFields";
import { Badge, StatusBadge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Dialog } from "@/components/ui/Dialog";
import { ErrorBanner } from "@/components/ui/ErrorBanner";
import { Select } from "@/components/ui/controls";
import { formatBytes, formatDateTime, formatNumber } from "@/lib/format";
import { notify } from "@/lib/notify";

export interface StorageProviderItem {
  id: string;
  slug: string;
  name: string;
  kind: "r2_binding" | "s3_compatible";
  isSystem: boolean;
  isDefault: boolean;
  isActive: boolean;
  endpoint: string | null;
  region: string;
  bucket: string | null;
  keyPrefix: string | null;
  forcePathStyle: boolean;
  accessKeyIdMasked: string | null;
  hasSecret: boolean;
  lastTestStatus: "ok" | "error" | null;
  lastTestAt: string | null;
  lastTestError: string | null;
  assetCount?: number;
  totalBytes?: number;
  createdAt: string;
  updatedAt: string;
}

interface S3Preset {
  id: string;
  label: string;
  endpoint: string;
  region: string;
  forcePathStyle: boolean;
  hint: string;
}

const S3_PRESETS: S3Preset[] = [
  {
    id: "aws",
    label: "AWS S3",
    endpoint: "https://s3.ap-southeast-1.amazonaws.com",
    region: "ap-southeast-1",
    forcePathStyle: false,
    hint: "Contoh AWS region Jakarta/Singapura: ap-southeast-3 atau ap-southeast-1.",
  },
  {
    id: "r2",
    label: "Cloudflare R2 S3 API",
    endpoint: "https://<ACCOUNT_ID>.r2.cloudflarestorage.com",
    region: "auto",
    forcePathStyle: true,
    hint: "Ganti <ACCOUNT_ID> dengan Cloudflare Account ID Anda.",
  },
  {
    id: "minio",
    label: "MinIO",
    endpoint: "https://s3.domain-anda.com",
    region: "us-east-1",
    forcePathStyle: true,
    hint: "MinIO umumnya memerlukan forcePathStyle aktif dan endpoint HTTPS.",
  },
  {
    id: "wasabi",
    label: "Wasabi",
    endpoint: "https://s3.ap-southeast-1.wasabisys.com",
    region: "ap-southeast-1",
    forcePathStyle: true,
    hint: "Sesuaikan endpoint dengan region bucket Wasabi Anda.",
  },
  {
    id: "b2",
    label: "Backblaze B2",
    endpoint: "https://s3.us-west-004.backblazeb2.com",
    region: "us-west-004",
    forcePathStyle: true,
    hint: "Gunakan S3-compatible endpoint dari halaman Buckets Backblaze B2.",
  },
  {
    id: "do",
    label: "DigitalOcean Spaces",
    endpoint: "https://sgp1.digitaloceanspaces.com",
    region: "sgp1",
    forcePathStyle: false,
    hint: "Gunakan endpoint region Spaces tanpa nama bucket di depan.",
  },
  {
    id: "custom",
    label: "Custom",
    endpoint: "",
    region: "auto",
    forcePathStyle: true,
    hint: "Masukkan endpoint HTTPS S3-compatible kustom Anda.",
  },
];

const SLUG_REGEX = /^[a-z0-9][a-z0-9_-]{1,62}[a-z0-9]$/;
const BUCKET_GENERAL_REGEX = /^[a-zA-Z0-9][a-zA-Z0-9._-]{1,126}[a-zA-Z0-9]$/;
const BUCKET_VIRTUAL_HOST_REGEX = /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/;

const createProviderSchema = z
  .object({
    presetId: z.string(),
    name: z.string().trim().min(2, "Nama provider minimal 2 karakter").max(120),
    slug: z
      .string()
      .trim()
      .regex(
        SLUG_REGEX,
        "Slug 3–64 karakter (huruf kecil, angka, tanda hubung, underscore)",
      ),
    endpoint: z
      .string()
      .trim()
      .url("Endpoint harus URL HTTPS yang valid")
      .refine((v) => v.startsWith("https://"), "Endpoint wajib menggunakan HTTPS"),
    region: z.string().trim().min(1, "Region wajib diisi").max(64),
    bucket: z.string().trim().min(3, "Nama bucket minimal 3 karakter").max(128),
    keyPrefix: z.string().trim().max(128),
    forcePathStyle: z.boolean(),
    accessKeyId: z.string().trim().min(1, "Access Key ID wajib diisi").max(256),
    secretAccessKey: z.string().min(1, "Secret Access Key wajib diisi").max(512),
    isActive: z.boolean(),
  })
  .superRefine((data, ctx) => {
    if (data.bucket.includes("..")) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["bucket"],
        message: "Nama bucket tidak boleh mengandung '..'",
      });
    } else if (data.forcePathStyle) {
      if (!BUCKET_GENERAL_REGEX.test(data.bucket)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["bucket"],
          message: "Nama bucket hanya boleh huruf, angka, titik, -, _",
        });
      }
    } else if (!BUCKET_VIRTUAL_HOST_REGEX.test(data.bucket)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["bucket"],
        message:
          "Virtual-hosted style hanya boleh huruf kecil, angka, titik, dan tanda hubung (3–63 karakter)",
      });
    }
  });

const editProviderSchema = z
  .object({
    presetId: z.string(),
    name: z.string().trim().min(2, "Nama provider minimal 2 karakter").max(120),
    slug: z.string(),
    endpoint: z.string().trim(),
    region: z.string().trim().max(64),
    bucket: z.string().trim().max(128),
    keyPrefix: z.string().trim().max(128),
    forcePathStyle: z.boolean(),
    accessKeyId: z.string().trim().max(256),
    secretAccessKey: z.string().max(512),
    isActive: z.boolean(),
    isSystem: z.boolean(),
  })
  .superRefine((data, ctx) => {
    if (data.isSystem) return;
    if (!data.endpoint.startsWith("https://")) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["endpoint"],
        message: "Endpoint wajib menggunakan HTTPS",
      });
    }
    if (!data.region) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["region"],
        message: "Region wajib diisi",
      });
    }
    if (!data.bucket || data.bucket.includes("..")) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["bucket"],
        message: "Nama bucket tidak valid",
      });
    } else if (data.forcePathStyle) {
      if (!BUCKET_GENERAL_REGEX.test(data.bucket)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["bucket"],
          message: "Nama bucket hanya boleh huruf, angka, titik, -, _",
        });
      }
    } else if (!BUCKET_VIRTUAL_HOST_REGEX.test(data.bucket)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["bucket"],
        message:
          "Virtual-hosted style hanya boleh huruf kecil, angka, titik, dan tanda hubung (3–63 karakter)",
      });
    }
  });

type CreateProviderValues = z.infer<typeof createProviderSchema>;
type EditProviderValues = z.infer<typeof editProviderSchema>;

const EMPTY_CREATE_VALUES: CreateProviderValues = {
  presetId: "r2",
  name: "",
  slug: "",
  endpoint: "",
  region: "auto",
  bucket: "",
  keyPrefix: "",
  forcePathStyle: true,
  accessKeyId: "",
  secretAccessKey: "",
  isActive: true,
};

const EMPTY_EDIT_VALUES: EditProviderValues = {
  presetId: "custom",
  name: "",
  slug: "",
  endpoint: "",
  region: "auto",
  bucket: "",
  keyPrefix: "",
  forcePathStyle: true,
  accessKeyId: "",
  secretAccessKey: "",
  isActive: true,
  isSystem: false,
};

function slugifyName(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
}

interface StorageProvidersTabProps {
  providers: StorageProviderItem[];
  loading: boolean;
  lastUpdated: Date | null;
  onRefresh: () => Promise<void>;
}

export function StorageProvidersTab({
  providers,
  loading,
  lastUpdated,
  onRefresh,
}: StorageProvidersTabProps) {
  const [searchInput, setSearchInput] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "inactive">("all");
  const [kindFilter, setKindFilter] = useState<"all" | "r2_binding" | "s3_compatible">("all");

  const [createOpen, setCreateOpen] = useState(false);
  const [slugTouched, setSlugTouched] = useState(false);
  const [editing, setEditing] = useState<StorageProviderItem | null>(null);
  const [detailTarget, setDetailTarget] = useState<StorageProviderItem | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<StorageProviderItem | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const createForm = useForm<CreateProviderValues>({
    resolver: zodResolver(createProviderSchema),
    defaultValues: EMPTY_CREATE_VALUES,
  });

  const editForm = useForm<EditProviderValues>({
    resolver: zodResolver(editProviderSchema),
    defaultValues: EMPTY_EDIT_VALUES,
  });

  const createPresetId = useWatch({ control: createForm.control, name: "presetId" });
  const createPreset = useMemo(
    () => S3_PRESETS.find((p) => p.id === createPresetId) ?? S3_PRESETS[6],
    [createPresetId],
  );

  const filteredProviders = useMemo(() => {
    const q = searchInput.trim().toLowerCase();
    return providers.filter((p) => {
      if (statusFilter === "active" && !p.isActive) return false;
      if (statusFilter === "inactive" && p.isActive) return false;
      if (kindFilter !== "all" && p.kind !== kindFilter) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.slug.toLowerCase().includes(q) ||
        (p.bucket ?? "").toLowerCase().includes(q) ||
        (p.endpoint ?? "").toLowerCase().includes(q) ||
        p.id.toLowerCase().includes(q)
      );
    });
  }, [providers, searchInput, statusFilter, kindFilter]);

  const hasActiveFilters =
    searchInput.trim() !== "" || statusFilter !== "all" || kindFilter !== "all";

  const handleResetFilters = useCallback(() => {
    setSearchInput("");
    setStatusFilter("all");
    setKindFilter("all");
  }, []);

  const openCreateDialog = useCallback(() => {
    setSlugTouched(false);
    createForm.reset(EMPTY_CREATE_VALUES);
    setCreateOpen(true);
  }, [createForm]);

  const openEditDialog = useCallback(
    (provider: StorageProviderItem) => {
      setEditing(provider);
      editForm.reset({
        presetId: "custom",
        name: provider.name,
        slug: provider.slug,
        endpoint: provider.endpoint ?? "",
        region: provider.region || "auto",
        bucket: provider.bucket ?? "",
        keyPrefix: provider.keyPrefix ?? "",
        forcePathStyle: provider.forcePathStyle,
        accessKeyId: "",
        secretAccessKey: "",
        isActive: provider.isActive,
        isSystem: provider.isSystem,
      });
    },
    [editForm],
  );

  const applyPresetToCreate = useCallback(
    (presetId: string) => {
      const preset = S3_PRESETS.find((p) => p.id === presetId);
      createForm.setValue("presetId", presetId, { shouldDirty: true });
      if (preset && preset.id !== "custom") {
        createForm.setValue("endpoint", preset.endpoint, { shouldDirty: true });
        createForm.setValue("region", preset.region, { shouldDirty: true });
        createForm.setValue("forcePathStyle", preset.forcePathStyle, {
          shouldDirty: true,
        });
      }
    },
    [createForm],
  );

  const handleCreateSubmit = useCallback(
    async (values: CreateProviderValues) => {
      createForm.clearErrors("root.serverError");
      try {
        const res = await fetch("/api/platform/storage/providers", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: values.name.trim(),
            slug: values.slug.trim(),
            endpoint: values.endpoint.trim(),
            region: values.region.trim() || "auto",
            bucket: values.bucket.trim(),
            keyPrefix: values.keyPrefix.trim() || null,
            forcePathStyle: values.forcePathStyle,
            accessKeyId: values.accessKeyId.trim(),
            secretAccessKey: values.secretAccessKey,
            isActive: values.isActive,
          }),
        });
        const data = (await res.json().catch(() => null)) as { error?: string } | null;
        if (!res.ok) {
          throw new Error(data?.error ?? "Gagal menambahkan provider storage.");
        }
        createForm.reset(EMPTY_CREATE_VALUES);
        setCreateOpen(false);
        notify.success(`Provider "${values.name.trim()}" berhasil ditambahkan`);
        await onRefresh();
      } catch (err) {
        const message =
          err instanceof Error ? err.message : "Gagal menambahkan provider storage.";
        createForm.setError("root.serverError", { message });
        notify.error(message);
      }
    },
    [createForm, onRefresh],
  );

  const handleEditSubmit = useCallback(
    async (values: EditProviderValues) => {
      if (!editing) return;
      editForm.clearErrors("root.serverError");
      try {
        const payload: Record<string, unknown> = {
          name: values.name.trim(),
          isActive: values.isActive,
        };
        if (!editing.isSystem) {
          payload.endpoint = values.endpoint.trim();
          payload.region = values.region.trim() || "auto";
          payload.bucket = values.bucket.trim();
          payload.keyPrefix = values.keyPrefix.trim() || null;
          payload.forcePathStyle = values.forcePathStyle;
          if (values.accessKeyId.trim()) {
            payload.accessKeyId = values.accessKeyId.trim();
          }
          if (values.secretAccessKey.trim()) {
            payload.secretAccessKey = values.secretAccessKey;
          }
        }
        const res = await fetch(`/api/platform/storage/providers/${editing.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        const data = (await res.json().catch(() => null)) as { error?: string } | null;
        if (!res.ok) {
          throw new Error(data?.error ?? "Gagal memperbarui provider storage.");
        }
        editForm.reset(EMPTY_EDIT_VALUES);
        setEditing(null);
        notify.success(`Provider "${values.name.trim()}" berhasil diperbarui`);
        await onRefresh();
      } catch (err) {
        const message =
          err instanceof Error ? err.message : "Gagal memperbarui provider storage.";
        editForm.setError("root.serverError", { message });
        notify.error(message);
      }
    },
    [editing, editForm, onRefresh],
  );

  const handleTestConnection = useCallback(
    async (provider: StorageProviderItem) => {
      setBusyId(`test:${provider.id}`);
      try {
        const res = await fetch(`/api/platform/storage/providers/${provider.id}/test`, {
          method: "POST",
        });
        const data = (await res.json().catch(() => null)) as {
          ok?: boolean;
          latencyMs?: number;
          error?: string;
        } | null;
        if (res.ok && data?.ok) {
          notify.success(`Koneksi "${provider.name}" OK (${data.latencyMs ?? 0} ms)`);
        } else {
          notify.error(data?.error ?? `Tes koneksi "${provider.name}" gagal.`);
        }
        await onRefresh();
      } catch (err) {
        notify.error(err instanceof Error ? err.message : "Gagal mengetes koneksi.");
      } finally {
        setBusyId(null);
      }
    },
    [onRefresh],
  );

  const handleSetDefault = useCallback(
    async (provider: StorageProviderItem) => {
      setBusyId(`default:${provider.id}`);
      try {
        const res = await fetch(
          `/api/platform/storage/providers/${provider.id}/set-default`,
          { method: "POST" },
        );
        const data = (await res.json().catch(() => null)) as { error?: string } | null;
        if (!res.ok) {
          throw new Error(data?.error ?? "Gagal mengubah default provider.");
        }
        notify.success(`"${provider.name}" sekarang menjadi storage default aktif.`);
        await onRefresh();
      } catch (err) {
        notify.error(
          err instanceof Error ? err.message : "Gagal mengubah default provider.",
        );
      } finally {
        setBusyId(null);
      }
    },
    [onRefresh],
  );

  const handleToggleActive = useCallback(
    async (provider: StorageProviderItem) => {
      setBusyId(`toggle:${provider.id}`);
      try {
        const res = await fetch(`/api/platform/storage/providers/${provider.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ isActive: !provider.isActive }),
        });
        const data = (await res.json().catch(() => null)) as { error?: string } | null;
        if (!res.ok) {
          throw new Error(data?.error ?? "Gagal mengubah status provider.");
        }
        notify.success(
          !provider.isActive
            ? `Provider "${provider.name}" diaktifkan.`
            : `Provider "${provider.name}" dinonaktifkan.`,
        );
        await onRefresh();
      } catch (err) {
        notify.error(
          err instanceof Error ? err.message : "Gagal mengubah status provider.",
        );
      } finally {
        setBusyId(null);
      }
    },
    [onRefresh],
  );

  const handleConfirmDelete = useCallback(async () => {
    if (!deleteTarget) return;
    const res = await fetch(`/api/platform/storage/providers/${deleteTarget.id}`, {
      method: "DELETE",
    });
    const data = (await res.json().catch(() => null)) as { error?: string } | null;
    if (!res.ok) {
      throw new Error(data?.error ?? "Gagal menghapus provider storage.");
    }
    notify.success(`Provider "${deleteTarget.name}" berhasil dihapus.`);
    setDeleteTarget(null);
    await onRefresh();
  }, [deleteTarget, onRefresh]);

  const handleCopy = useCallback(async (label: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      notify.success(`${label} disalin.`);
    } catch {
      notify.error("Gagal menyalin ke clipboard.");
    }
  }, []);

  const columns = useMemo<DataTableColumnDef<StorageProviderItem>[]>(
    () => [
      {
        accessorKey: "name",
        header: ({ column }) => <DataTableColumnHeader column={column} title="Provider" />,
        cell: ({ row }) => {
          const p = row.original;
          return (
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-medium text-fg">{p.name}</span>
                {p.isDefault ? <Badge tone="success">Default</Badge> : null}
                {p.isSystem ? <Badge tone="info">System R2</Badge> : null}
              </div>
              <code className="mt-0.5 inline-block rounded bg-ink-2 px-1.5 py-0.5 font-mono text-[11px] text-fg-muted">
                {p.slug}
              </code>
            </div>
          );
        },
        meta: { exportHeader: "Nama Provider", exportValue: (r) => r.name },
      },
      {
        accessorKey: "kind",
        header: ({ column }) => <DataTableColumnHeader column={column} title="Tipe" />,
        cell: ({ row }) => (
          <span className="whitespace-nowrap text-xs text-fg-muted">
            {row.original.kind === "r2_binding" ? "R2 Binding" : "S3-Compatible"}
          </span>
        ),
        meta: {
          exportHeader: "Tipe",
          exportValue: (r) =>
            r.kind === "r2_binding" ? "R2 Binding" : "S3-Compatible",
        },
      },
      {
        accessorKey: "bucket",
        header: "Bucket / Region",
        cell: ({ row }) => {
          const p = row.original;
          return (
            <div className="text-xs">
              <div className="font-mono text-fg">
                {p.bucket || (p.isSystem ? "PINTSEND_MEDIA" : "-")}
              </div>
              <div className="text-fg-muted">
                {p.region || "auto"}
                {p.keyPrefix ? ` · prefix: ${p.keyPrefix}` : ""}
              </div>
            </div>
          );
        },
        meta: {
          exportHeader: "Bucket",
          exportValue: (r) => r.bucket ?? (r.isSystem ? "PINTSEND_MEDIA" : ""),
        },
      },
      {
        accessorKey: "assetCount",
        header: ({ column }) => <DataTableColumnHeader column={column} title="Aset" />,
        cell: ({ row }) => (
          <div className="text-right text-xs">
            <div className="bk-tabular font-medium text-fg">
              {formatNumber(row.original.assetCount ?? 0)}
            </div>
            <div className="bk-tabular text-fg-muted">
              {formatBytes(row.original.totalBytes ?? 0)}
            </div>
          </div>
        ),
        meta: {
          align: "right",
          numeric: true,
          exportHeader: "Jumlah Aset",
          exportValue: (r) => r.assetCount ?? 0,
        },
      },
      {
        accessorKey: "isActive",
        header: ({ column }) => <DataTableColumnHeader column={column} title="Status" />,
        cell: ({ row }) => (
          <StatusBadge
            domain="tenantStatus"
            value={row.original.isActive ? "active" : "archived"}
            label={row.original.isActive ? "Aktif" : "Nonaktif"}
          />
        ),
        meta: {
          exportHeader: "Status",
          exportValue: (r) => (r.isActive ? "Aktif" : "Nonaktif"),
        },
      },
      {
        accessorKey: "lastTestStatus",
        header: "Tes Koneksi",
        cell: ({ row }) => {
          const p = row.original;
          if (!p.lastTestStatus) {
            return <span className="text-xs text-fg-muted">Belum dites</span>;
          }
          return (
            <div className="text-xs" title={p.lastTestError ?? undefined}>
              {p.lastTestStatus === "ok" ? (
                <span className="inline-flex items-center gap-1 font-medium text-emerald-700">
                  <CheckCircle size={14} weight="fill" />
                  OK
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 font-medium text-rose-700">
                  <WarningCircle size={14} weight="fill" />
                  Gagal
                </span>
              )}
              {p.lastTestAt ? (
                <div className="text-[11px] text-fg-muted">
                  {formatDateTime(p.lastTestAt)}
                </div>
              ) : null}
            </div>
          );
        },
        meta: {
          exportHeader: "Tes Terakhir",
          exportValue: (r) => r.lastTestStatus ?? "belum",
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
          const isBusy = busyId !== null && busyId.endsWith(`:${p.id}`);
          return (
            <div className="flex flex-wrap items-center justify-end gap-1">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setDetailTarget(p)}
                title={`Detail ${p.name}`}
              >
                <Eye size={14} />
              </Button>
              <Button
                variant="outline"
                size="sm"
                loading={busyId === `test:${p.id}`}
                disabled={isBusy}
                onClick={() => void handleTestConnection(p)}
                title="Test koneksi"
              >
                <PlugsConnected size={14} />
                Test
              </Button>
              {!p.isDefault && p.isActive ? (
                <Button
                  variant="outline"
                  size="sm"
                  loading={busyId === `default:${p.id}`}
                  disabled={isBusy}
                  onClick={() => void handleSetDefault(p)}
                  title="Jadikan Default"
                >
                  <Star size={14} />
                  Default
                </Button>
              ) : null}
              <Button
                variant="outline"
                size="sm"
                onClick={() => openEditDialog(p)}
                title={`Edit ${p.name}`}
              >
                <PencilSimple size={14} />
                Edit
              </Button>
              {!p.isDefault ? (
                <Button
                  variant="ghost"
                  size="sm"
                  loading={busyId === `toggle:${p.id}`}
                  disabled={isBusy}
                  onClick={() => void handleToggleActive(p)}
                  title={p.isActive ? "Nonaktifkan provider" : "Aktifkan provider"}
                >
                  <Power size={14} />
                </Button>
              ) : null}
              {!p.isSystem && !p.isDefault ? (
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={isBusy}
                  onClick={() => setDeleteTarget(p)}
                  title={`Hapus ${p.name}`}
                  className="text-rose-700 hover:bg-rose-50 hover:text-rose-800"
                >
                  <Trash size={14} />
                </Button>
              ) : null}
            </div>
          );
        },
      },
    ],
    [busyId, handleSetDefault, handleTestConnection, handleToggleActive, openEditDialog],
  );

  const createServerError = createForm.formState.errors.root?.serverError?.message;
  const editServerError = editForm.formState.errors.root?.serverError?.message;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-fg-muted">
          Upload baru selalu disimpan ke provider <strong>Default Aktif</strong>. File
          lama tetap dapat diakses dari provider asalnya lewat{" "}
          <code className="rounded bg-ink-2 px-1 py-0.5 font-mono text-[11px]">
            storageId
          </code>
          .
        </p>
        <Button size="sm" onClick={openCreateDialog}>
          <Plus size={14} weight="bold" />
          Tambah Provider S3
        </Button>
      </div>

      <DataTable
        tableId="platform-storage-providers"
        mode="client"
        data={filteredProviders}
        columns={columns}
        getRowId={(row) => row.id}
        exportFilename="platform-storage-providers"
        exportSheetName="StorageProviders"
        loading={loading}
        onRetry={() => void onRefresh()}
        onRefresh={() => void onRefresh()}
        lastUpdated={lastUpdated}
        searchValue={searchInput}
        onSearchChange={setSearchInput}
        searchPlaceholder="Cari nama, slug, bucket, atau endpoint…"
        hasActiveFilters={hasActiveFilters}
        onResetFilters={handleResetFilters}
        filterControls={
          <div className="flex flex-wrap items-center gap-2">
            <Select
              aria-label="Filter status provider"
              value={statusFilter}
              onChange={(e) =>
                setStatusFilter(e.target.value as "all" | "active" | "inactive")
              }
              className="w-[140px]"
            >
              <option value="all">Semua status</option>
              <option value="active">Aktif</option>
              <option value="inactive">Nonaktif</option>
            </Select>
            <Select
              aria-label="Filter tipe provider"
              value={kindFilter}
              onChange={(e) =>
                setKindFilter(
                  e.target.value as "all" | "r2_binding" | "s3_compatible",
                )
              }
              className="w-[155px]"
            >
              <option value="all">Semua tipe</option>
              <option value="r2_binding">R2 Binding</option>
              <option value="s3_compatible">S3-Compatible</option>
            </Select>
          </div>
        }
        emptyTitle="Belum ada provider storage"
        emptyDescription="Tambahkan provider S3-compatible baru atau ubah filter pencarian."
        emptyAction={
          !hasActiveFilters ? (
            <Button size="sm" onClick={openCreateDialog}>
              <Plus size={14} weight="bold" />
              Tambah Provider S3
            </Button>
          ) : undefined
        }
        renderMobileCard={(p) => (
          <div className="space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-semibold text-fg">{p.name}</span>
                  {p.isDefault ? <Badge tone="success">Default</Badge> : null}
                  {p.isSystem ? <Badge tone="info">System R2</Badge> : null}
                </div>
                <code className="mt-0.5 inline-block rounded bg-ink-2 px-1.5 py-0.5 font-mono text-[11px] text-fg-muted">
                  {p.slug}
                </code>
              </div>
              <StatusBadge
                domain="tenantStatus"
                value={p.isActive ? "active" : "archived"}
                label={p.isActive ? "Aktif" : "Nonaktif"}
              />
            </div>

            <div className="grid grid-cols-2 gap-2 text-xs">
              <div>
                <span className="text-fg-muted">Bucket: </span>
                <span className="font-mono text-fg">
                  {p.bucket || (p.isSystem ? "PINTSEND_MEDIA" : "-")}
                </span>
              </div>
              <div className="text-right">
                <span className="bk-tabular font-medium text-fg">
                  {formatNumber(p.assetCount ?? 0)} aset
                </span>
                <span className="text-fg-muted">
                  {" "}
                  · {formatBytes(p.totalBytes ?? 0)}
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 border-t border-line-soft pt-2.5">
              <Button variant="ghost" size="sm" onClick={() => setDetailTarget(p)}>
                <Eye size={14} />
                Detail
              </Button>
              <Button
                variant="outline"
                size="sm"
                loading={busyId === `test:${p.id}`}
                onClick={() => void handleTestConnection(p)}
              >
                <PlugsConnected size={14} />
                Test
              </Button>
              {!p.isDefault && p.isActive ? (
                <Button
                  variant="outline"
                  size="sm"
                  loading={busyId === `default:${p.id}`}
                  onClick={() => void handleSetDefault(p)}
                >
                  <Star size={14} />
                  Default
                </Button>
              ) : null}
              <Button variant="outline" size="sm" onClick={() => openEditDialog(p)}>
                <PencilSimple size={14} />
                Edit
              </Button>
              {!p.isSystem && !p.isDefault ? (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setDeleteTarget(p)}
                  className="text-rose-700 hover:bg-rose-50 hover:text-rose-800"
                >
                  <Trash size={14} />
                  Hapus
                </Button>
              ) : null}
            </div>
          </div>
        )}
      />

      {/* CREATE DIALOG */}
      <FormDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        form={createForm}
        title="Tambah Provider S3-Compatible"
        description="Kredensial secret akan dienkripsi dengan AES-256-GCM sebelum disimpan."
        size="lg"
        submitLabel="Simpan Provider"
        onSubmit={handleCreateSubmit}
      >
        {createServerError ? <ErrorBanner message={createServerError} /> : null}

        <FormField name="presetId" label="Preset Provider" hint={createPreset.hint}>
          <FormSelect
            name="presetId"
            onChange={(e) => applyPresetToCreate(e.target.value)}
          >
            {S3_PRESETS.map((preset) => (
              <option key={preset.id} value={preset.id}>
                {preset.label}
              </option>
            ))}
          </FormSelect>
        </FormField>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FormField name="name" label="Nama Provider" required>
            <FormInput
              name="name"
              placeholder="Contoh: Wasabi Jakarta"
              onChange={(e) => {
                const val = e.target.value;
                createForm.setValue("name", val, { shouldDirty: true, shouldValidate: true });
                if (!slugTouched) {
                  createForm.setValue("slug", slugifyName(val), { shouldDirty: true });
                }
              }}
            />
          </FormField>

          <FormField name="slug" label="Slug Unik" required>
            <FormInput
              name="slug"
              placeholder="contoh: wasabi-jakarta"
              className="font-mono text-xs"
              onChange={(e) => {
                setSlugTouched(true);
                createForm.setValue("slug", e.target.value, {
                  shouldDirty: true,
                  shouldValidate: true,
                });
              }}
            />
          </FormField>
        </div>

        <FormField name="endpoint" label="Endpoint HTTPS" required>
          <FormInput
            name="endpoint"
            placeholder="https://s3.ap-southeast-1.amazonaws.com"
            className="font-mono text-xs"
          />
        </FormField>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <FormField name="region" label="Region" required>
            <FormInput name="region" placeholder="auto" className="font-mono text-xs" />
          </FormField>
          <FormField name="bucket" label="Nama Bucket" required>
            <FormInput
              name="bucket"
              placeholder="pintasend-media"
              className="font-mono text-xs"
            />
          </FormField>
          <FormField name="keyPrefix" label="Key Prefix (Opsional)">
            <FormInput
              name="keyPrefix"
              placeholder="pintasend-prod"
              className="font-mono text-xs"
            />
          </FormField>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FormField name="accessKeyId" label="Access Key ID" required>
            <FormInput
              name="accessKeyId"
              autoComplete="off"
              className="font-mono text-xs"
            />
          </FormField>
          <FormField name="secretAccessKey" label="Secret Access Key" required>
            <FormInput
              name="secretAccessKey"
              type="password"
              autoComplete="new-password"
              className="font-mono text-xs"
            />
          </FormField>
        </div>

        <div className="flex flex-wrap gap-6 pt-1">
          <FormSwitch
            name="forcePathStyle"
            label="Gunakan Path-Style (forcePathStyle)"
          />
          <FormSwitch name="isActive" label="Aktifkan provider" />
        </div>
      </FormDialog>

      {/* EDIT DIALOG */}
      <FormDialog
        open={editing !== null}
        onOpenChange={(open) => {
          if (!open) setEditing(null);
        }}
        form={editForm}
        title={editing ? `Edit Provider — ${editing.name}` : "Edit Provider"}
        description={
          editing?.isSystem
            ? "Provider bawaan R2 binding hanya dapat diubah namanya."
            : "Kosongkan Access Key / Secret bila tidak ingin mengganti kredensial lama."
        }
        size="lg"
        submitLabel="Simpan Perubahan"
        onSubmit={handleEditSubmit}
      >
        {editServerError ? <ErrorBanner message={editServerError} /> : null}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FormField name="name" label="Nama Provider" required>
            <FormInput name="name" />
          </FormField>
          <FormField name="slug" label="Slug (Tetap)">
            <FormInput name="slug" disabled className="font-mono text-xs opacity-70" />
          </FormField>
        </div>

        {!editing?.isSystem ? (
          <>
            <FormField name="endpoint" label="Endpoint HTTPS" required>
              <FormInput name="endpoint" className="font-mono text-xs" />
            </FormField>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <FormField name="region" label="Region" required>
                <FormInput name="region" className="font-mono text-xs" />
              </FormField>
              <FormField name="bucket" label="Nama Bucket" required>
                <FormInput name="bucket" className="font-mono text-xs" />
              </FormField>
              <FormField name="keyPrefix" label="Key Prefix (Opsional)">
                <FormInput name="keyPrefix" className="font-mono text-xs" />
              </FormField>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <FormField
                name="accessKeyId"
                label="Access Key ID Baru (Opsional)"
                hint={
                  editing?.accessKeyIdMasked
                    ? `Saat ini: ${editing.accessKeyIdMasked}`
                    : undefined
                }
              >
                <FormInput
                  name="accessKeyId"
                  autoComplete="off"
                  placeholder="Biarkan kosong jika tetap"
                  className="font-mono text-xs"
                />
              </FormField>
              <FormField
                name="secretAccessKey"
                label="Secret Access Key Baru (Opsional)"
                hint={
                  editing?.hasSecret ? "Secret tersimpan terenkripsi." : undefined
                }
              >
                <FormInput
                  name="secretAccessKey"
                  type="password"
                  autoComplete="new-password"
                  placeholder="Biarkan kosong jika tetap"
                  className="font-mono text-xs"
                />
              </FormField>
            </div>

            <div className="flex flex-wrap gap-6 pt-1">
              <FormSwitch
                name="forcePathStyle"
                label="Gunakan Path-Style (forcePathStyle)"
              />
              {!editing?.isDefault ? (
                <FormSwitch name="isActive" label="Provider aktif" />
              ) : null}
            </div>
          </>
        ) : null}
      </FormDialog>

      {/* DETAIL DIALOG */}
      <Dialog
        open={detailTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDetailTarget(null);
        }}
        title={detailTarget?.name ?? "Detail Provider"}
        description="Metadata konfigurasi tersanitasi (secret tidak pernah ditampilkan)."
        size="md"
        footer={
          detailTarget ? (
            <div className="flex flex-wrap items-center justify-end gap-2">
              <Button
                variant="outline"
                size="sm"
                loading={busyId === `test:${detailTarget.id}`}
                onClick={() => void handleTestConnection(detailTarget)}
              >
                <PlugsConnected size={14} />
                Test Koneksi
              </Button>
              <Button
                size="sm"
                onClick={() => {
                  const p = detailTarget;
                  setDetailTarget(null);
                  openEditDialog(p);
                }}
              >
                <PencilSimple size={14} />
                Edit Provider
              </Button>
            </div>
          ) : null
        }
      >
        {detailTarget ? (
          <dl className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
            <div className="sm:col-span-2">
              <dt className="text-fg-muted">Storage ID (UUIDv7)</dt>
              <dd className="mt-0.5 flex items-center gap-2">
                <code className="rounded bg-ink-2 px-1.5 py-0.5 font-mono text-[11px] text-fg">
                  {detailTarget.id}
                </code>
                <button
                  type="button"
                  onClick={() => void handleCopy("Storage ID", detailTarget.id)}
                  className="text-fg-muted hover:text-fg"
                  title="Salin Storage ID"
                >
                  <Copy size={14} />
                </button>
              </dd>
            </div>
            <div>
              <dt className="text-fg-muted">Slug</dt>
              <dd className="mt-0.5 font-mono text-fg">{detailTarget.slug}</dd>
            </div>
            <div>
              <dt className="text-fg-muted">Tipe</dt>
              <dd className="mt-0.5 text-fg">
                {detailTarget.kind === "r2_binding" ? "R2 Binding" : "S3-Compatible"}
              </dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-fg-muted">Endpoint</dt>
              <dd className="mt-0.5 break-all font-mono text-fg">
                {detailTarget.endpoint || "(Binding Cloudflare Workers)"}
              </dd>
            </div>
            <div>
              <dt className="text-fg-muted">Bucket</dt>
              <dd className="mt-0.5 font-mono text-fg">
                {detailTarget.bucket || "PINTSEND_MEDIA"}
              </dd>
            </div>
            <div>
              <dt className="text-fg-muted">Region</dt>
              <dd className="mt-0.5 font-mono text-fg">{detailTarget.region}</dd>
            </div>
            <div>
              <dt className="text-fg-muted">Key Prefix</dt>
              <dd className="mt-0.5 font-mono text-fg">
                {detailTarget.keyPrefix || "-"}
              </dd>
            </div>
            <div>
              <dt className="text-fg-muted">Path-Style</dt>
              <dd className="mt-0.5 text-fg">
                {detailTarget.forcePathStyle ? "Ya (path-style)" : "Tidak (virtual-host)"}
              </dd>
            </div>
            <div>
              <dt className="text-fg-muted">Access Key</dt>
              <dd className="mt-0.5 font-mono text-fg">
                {detailTarget.accessKeyIdMasked || "-"}
              </dd>
            </div>
            <div>
              <dt className="text-fg-muted">Secret Tersimpan</dt>
              <dd className="mt-0.5 text-fg">
                {detailTarget.hasSecret ? "Ya (AES-256-GCM)" : "Tidak / Binding"}
              </dd>
            </div>
            <div>
              <dt className="text-fg-muted">Total Aset</dt>
              <dd className="mt-0.5 bk-tabular font-medium text-fg">
                {formatNumber(detailTarget.assetCount ?? 0)} ({formatBytes(detailTarget.totalBytes ?? 0)})
              </dd>
            </div>
            <div>
              <dt className="text-fg-muted">Terakhir Diperbarui</dt>
              <dd className="mt-0.5 text-fg">{formatDateTime(detailTarget.updatedAt)}</dd>
            </div>
            {detailTarget.lastTestError ? (
              <div className="sm:col-span-2">
                <dt className="text-fg-muted">Error Tes Terakhir</dt>
                <dd className="mt-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-2 font-mono text-[11px] text-rose-800">
                  {detailTarget.lastTestError}
                </dd>
              </div>
            ) : null}
          </dl>
        ) : null}
      </Dialog>

      {/* DELETE CONFIRM */}
      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        title="Hapus Provider Storage?"
        description={
          deleteTarget
            ? `Provider "${deleteTarget.name}" (${deleteTarget.slug}) akan dihapus permanen. Aksi ini hanya diizinkan bila provider tidak default, bukan sistem, dan tidak memiliki aset media maupun job migrasi terkait.`
            : ""
        }
        confirmLabel="Hapus Provider"
        cancelLabel="Batal"
        tone="danger"
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
}
