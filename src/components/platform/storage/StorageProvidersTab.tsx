"use client";

import { useMemo, useState } from "react";
import {
  CheckCircle,
  PencilSimple,
  PlugsConnected,
  Plus,
  Power,
  Star,
  Trash,
  WarningCircle,
} from "@phosphor-icons/react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Dialog } from "@/components/ui/Dialog";
import { ErrorBanner } from "@/components/ui/ErrorBanner";
import { Field, Input, selectCls } from "@/components/ui/controls";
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

interface ProviderFormState {
  presetId: string;
  slug: string;
  name: string;
  endpoint: string;
  region: string;
  bucket: string;
  keyPrefix: string;
  forcePathStyle: boolean;
  accessKeyId: string;
  secretAccessKey: string;
  isActive: boolean;
}

const EMPTY_FORM: ProviderFormState = {
  presetId: "aws",
  slug: "",
  name: "",
  endpoint: S3_PRESETS[0].endpoint,
  region: S3_PRESETS[0].region,
  bucket: "",
  keyPrefix: "",
  forcePathStyle: S3_PRESETS[0].forcePathStyle,
  accessKeyId: "",
  secretAccessKey: "",
  isActive: true,
};

function slugifyName(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 64);
}

interface StorageProvidersTabProps {
  providers: StorageProviderItem[];
  loading: boolean;
  onRefresh: () => Promise<void>;
}

export function StorageProvidersTab({
  providers,
  loading,
  onRefresh,
}: StorageProvidersTabProps) {
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<StorageProviderItem | null>(null);
  const [form, setForm] = useState<ProviderFormState>(EMPTY_FORM);
  const [slugTouched, setSlugTouched] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [testingId, setTestingId] = useState<string | null>(null);
  const [defaultingId, setDefaultingId] = useState<string | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<StorageProviderItem | null>(null);

  const summary = useMemo(() => {
    const defaultProvider = providers.find((p) => p.isDefault) ?? null;
    const activeCount = providers.filter((p) => p.isActive).length;
    const totalAssets = providers.reduce((sum, p) => sum + (p.assetCount ?? 0), 0);
    const totalBytes = providers.reduce((sum, p) => sum + (p.totalBytes ?? 0), 0);
    return { defaultProvider, activeCount, totalAssets, totalBytes };
  }, [providers]);

  const activePreset = S3_PRESETS.find((p) => p.id === form.presetId) ?? S3_PRESETS[0];

  function openCreateModal() {
    setEditing(null);
    setForm(EMPTY_FORM);
    setSlugTouched(false);
    setFormError(null);
    setModalOpen(true);
  }

  function openEditModal(provider: StorageProviderItem) {
    setEditing(provider);
    setSlugTouched(true);
    setForm({
      presetId: "custom",
      slug: provider.slug,
      name: provider.name,
      endpoint: provider.endpoint ?? "",
      region: provider.region || "auto",
      bucket: provider.bucket ?? "",
      keyPrefix: provider.keyPrefix ?? "",
      forcePathStyle: provider.forcePathStyle,
      accessKeyId: "",
      secretAccessKey: "",
      isActive: provider.isActive,
    });
    setFormError(null);
    setModalOpen(true);
  }

  function applyPreset(presetId: string) {
    const preset = S3_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setForm((prev) => ({
      ...prev,
      presetId,
      endpoint: preset.id === "custom" ? prev.endpoint : preset.endpoint,
      region: preset.region,
      forcePathStyle: preset.forcePathStyle,
    }));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);

    const trimmedName = form.name.trim();
    const trimmedSlug = form.slug.trim().toLowerCase();
    const trimmedEndpoint = form.endpoint.trim();
    const trimmedBucket = form.bucket.trim();
    const trimmedRegion = form.region.trim() || "auto";
    const trimmedPrefix = form.keyPrefix.trim();
    const trimmedAccessKey = form.accessKeyId.trim();
    const trimmedSecretKey = form.secretAccessKey.trim();

    if (!trimmedName) {
      setFormError("Nama provider wajib diisi.");
      return;
    }

    if (!editing) {
      if (!/^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$/.test(trimmedSlug)) {
        setFormError("Slug harus 3-64 karakter (huruf kecil, angka, tanda hubung).");
        return;
      }
      if (!trimmedEndpoint || !trimmedBucket || !trimmedAccessKey || !trimmedSecretKey) {
        setFormError("Endpoint, bucket, Access Key ID, dan Secret Access Key wajib diisi.");
        return;
      }
    } else if (!trimmedEndpoint || !trimmedBucket) {
      setFormError("Endpoint dan bucket wajib diisi.");
      return;
    }

    setSaving(true);
    try {
      const url = editing
        ? `/api/platform/storage/providers/${editing.id}`
        : "/api/platform/storage/providers";
      const method = editing ? "PATCH" : "POST";

      const payload: Record<string, unknown> = {
        name: trimmedName,
        endpoint: trimmedEndpoint,
        region: trimmedRegion,
        bucket: trimmedBucket,
        keyPrefix: trimmedPrefix || null,
        forcePathStyle: form.forcePathStyle,
        isActive: form.isActive,
      };

      if (!editing) {
        payload.slug = trimmedSlug;
        payload.accessKeyId = trimmedAccessKey;
        payload.secretAccessKey = trimmedSecretKey;
      } else {
        if (trimmedAccessKey) payload.accessKeyId = trimmedAccessKey;
        if (trimmedSecretKey) payload.secretAccessKey = trimmedSecretKey;
      }

      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        throw new Error(data.error ?? "Gagal menyimpan provider storage.");
      }

      notify.success(
        editing ? "Provider storage diperbarui" : "Provider storage ditambahkan",
        trimmedName,
      );
      setModalOpen(false);
      await onRefresh();
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Gagal menyimpan provider storage.";
      setFormError(message);
    } finally {
      setSaving(false);
    }
  }

  async function handleTest(provider: StorageProviderItem) {
    setTestingId(provider.id);
    try {
      const res = await fetch(`/api/platform/storage/providers/${provider.id}/test`, {
        method: "POST",
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        latencyMs?: number;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error ?? "Gagal menguji koneksi provider.");
      }
      if (data.ok) {
        notify.success(
          `Koneksi ${provider.name} berhasil`,
          data.latencyMs != null ? `Latensi: ${data.latencyMs} ms` : undefined,
        );
      } else {
        notify.error(
          `Koneksi ${provider.name} gagal`,
          data.error ?? "Periksa endpoint, bucket, dan kredensial S3.",
        );
      }
      await onRefresh();
    } catch (err) {
      notify.error(
        err instanceof Error ? err.message : "Gagal menguji koneksi provider.",
      );
    } finally {
      setTestingId(null);
    }
  }

  async function handleSetDefault(provider: StorageProviderItem) {
    setDefaultingId(provider.id);
    try {
      const res = await fetch(
        `/api/platform/storage/providers/${provider.id}/set-default`,
        { method: "POST" },
      );
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        throw new Error(data.error ?? "Gagal menetapkan provider default.");
      }
      notify.success(`${provider.name} ditetapkan sebagai default`);
      await onRefresh();
    } catch (err) {
      notify.error(
        err instanceof Error ? err.message : "Gagal menetapkan provider default.",
      );
    } finally {
      setDefaultingId(null);
    }
  }

  async function handleToggleActive(provider: StorageProviderItem) {
    setTogglingId(provider.id);
    try {
      const nextActive = !provider.isActive;
      const res = await fetch(`/api/platform/storage/providers/${provider.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isActive: nextActive }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        throw new Error(data.error ?? "Gagal mengubah status provider.");
      }
      notify.success(
        nextActive
          ? `${provider.name} diaktifkan`
          : `${provider.name} dinonaktifkan`,
      );
      await onRefresh();
    } catch (err) {
      notify.error(
        err instanceof Error ? err.message : "Gagal mengubah status provider.",
      );
    } finally {
      setTogglingId(null);
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    const res = await fetch(`/api/platform/storage/providers/${deleteTarget.id}`, {
      method: "DELETE",
    });
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      throw new Error(data.error ?? "Gagal menghapus provider storage.");
    }
    notify.success(`Provider ${deleteTarget.name} dihapus`);
    setDeleteTarget(null);
    await onRefresh();
  }

  return (
    <div className="space-y-6">
      {/* Summary Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-line bg-surface p-5">
          <p className="font-mono text-[11px] uppercase tracking-[0.15em] text-fg-muted">
            Default Aktif
          </p>
          <p className="mt-2 truncate font-display text-lg font-semibold text-fg">
            {summary.defaultProvider ? summary.defaultProvider.name : "-"}
          </p>
          <p className="mt-1 truncate font-mono text-xs text-fg-muted">
            {summary.defaultProvider?.slug ?? "Belum ada default"}
          </p>
        </div>

        <div className="rounded-2xl border border-line bg-surface p-5">
          <p className="font-mono text-[11px] uppercase tracking-[0.15em] text-fg-muted">
            Provider Aktif
          </p>
          <p className="mt-2 font-display text-2xl font-semibold text-fg">
            {formatNumber(summary.activeCount)}
            <span className="ml-1.5 text-sm font-normal text-fg-muted">
              / {formatNumber(providers.length)} total
            </span>
          </p>
          <p className="mt-1 text-xs text-fg-muted">
            Termasuk R2 bawaan & S3 eksternal
          </p>
        </div>

        <div className="rounded-2xl border border-line bg-surface p-5">
          <p className="font-mono text-[11px] uppercase tracking-[0.15em] text-fg-muted">
            Total Aset Tersimpan
          </p>
          <p className="mt-2 font-display text-2xl font-semibold text-fg">
            {formatNumber(summary.totalAssets)}
          </p>
          <p className="mt-1 text-xs text-fg-muted">
            Akumulasi seluruh provider
          </p>
        </div>

        <div className="rounded-2xl border border-line bg-surface p-5">
          <p className="font-mono text-[11px] uppercase tracking-[0.15em] text-fg-muted">
            Total Pemakaian
          </p>
          <p className="mt-2 font-display text-2xl font-semibold text-fg">
            {formatBytes(summary.totalBytes)}
          </p>
          <p className="mt-1 text-xs text-fg-muted">
            Total ukuran objek terdaftar
          </p>
        </div>
      </div>

      {/* Header + Add CTA */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-semibold text-fg">
            Daftar Provider Storage
          </h2>
          <p className="text-sm text-fg-muted">
            Upload baru diarahkan ke provider bertanda <span className="font-medium text-fg">Default</span>.
          </p>
        </div>
        <Button onClick={openCreateModal} size="sm">
          <Plus size={15} weight="bold" />
          Tambah Provider S3
        </Button>
      </div>

      {/* Table */}
      <div className="overflow-x-auto rounded-2xl border border-line bg-surface">
        <table className="min-w-full divide-y divide-line text-left text-sm">
          <thead className="bg-surface-2/70">
            <tr className="text-[11px] font-semibold uppercase tracking-wider text-fg-muted">
              <th className="px-4 py-3">Provider</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Bucket / Region</th>
              <th className="px-4 py-3 text-right">Aset</th>
              <th className="px-4 py-3 text-right">Pemakaian</th>
              <th className="px-4 py-3">Tes Terakhir</th>
              <th className="px-4 py-3 text-right">Aksi</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {loading && providers.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-10 text-center text-sm text-fg-muted">
                  Memuat daftar provider storage...
                </td>
              </tr>
            ) : providers.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-10 text-center text-sm text-fg-muted">
                  Belum ada provider storage yang terdaftar.
                </td>
              </tr>
            ) : (
              providers.map((provider) => {
                const isTesting = testingId === provider.id;
                const isDefaulting = defaultingId === provider.id;
                const isToggling = togglingId === provider.id;

                return (
                  <tr key={provider.id} className="hover:bg-surface-2/40">
                    <td className="px-4 py-3.5 align-top">
                      <div className="font-semibold text-fg">{provider.name}</div>
                      <div className="mt-0.5 font-mono text-xs text-fg-muted">
                        {provider.slug}
                      </div>
                      {provider.endpoint ? (
                        <div className="mt-1 max-w-[260px] truncate text-[11px] text-fg-muted">
                          {provider.endpoint}
                        </div>
                      ) : null}
                      {provider.accessKeyIdMasked ? (
                        <div className="mt-0.5 font-mono text-[11px] text-fg-muted">
                          Key: {provider.accessKeyIdMasked}
                        </div>
                      ) : null}
                    </td>

                    <td className="px-4 py-3.5 align-top">
                      <div className="flex flex-wrap gap-1.5">
                        {provider.isDefault ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800 ring-1 ring-inset ring-emerald-200">
                            <Star size={11} weight="fill" />
                            Default
                          </span>
                        ) : null}
                        {provider.isSystem || provider.kind === "r2_binding" ? (
                          <Badge tone="info">System R2</Badge>
                        ) : (
                          <Badge tone="neutral">S3</Badge>
                        )}
                        {provider.isActive ? (
                          <span className="inline-flex items-center rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-medium text-emerald-800">
                            Aktif
                          </span>
                        ) : (
                          <span className="inline-flex items-center rounded-full bg-amber-50 px-2.5 py-0.5 text-[11px] font-medium text-amber-800">
                            Nonaktif
                          </span>
                        )}
                      </div>
                    </td>

                    <td className="px-4 py-3.5 align-top">
                      <div className="font-mono text-xs text-fg">
                        {provider.bucket ?? "(R2 binding)"}
                      </div>
                      <div className="mt-0.5 text-xs text-fg-muted">
                        region: {provider.region || "auto"}
                        {provider.keyPrefix ? ` · prefix: ${provider.keyPrefix}` : ""}
                      </div>
                    </td>

                    <td className="px-4 py-3.5 text-right align-top font-mono text-xs text-fg">
                      {formatNumber(provider.assetCount ?? 0)}
                    </td>

                    <td className="px-4 py-3.5 text-right align-top font-mono text-xs text-fg">
                      {formatBytes(provider.totalBytes ?? 0)}
                    </td>

                    <td className="px-4 py-3.5 align-top">
                      {provider.lastTestStatus === "ok" ? (
                        <div className="space-y-0.5">
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-800">
                            <CheckCircle size={12} weight="fill" />
                            OK
                          </span>
                          <div className="text-[11px] text-fg-muted">
                            {formatDateTime(provider.lastTestAt)}
                          </div>
                        </div>
                      ) : provider.lastTestStatus === "error" ? (
                        <div className="space-y-0.5">
                          <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-medium text-rose-800">
                            <WarningCircle size={12} weight="fill" />
                            Error
                          </span>
                          <div className="text-[11px] text-fg-muted">
                            {formatDateTime(provider.lastTestAt)}
                          </div>
                          {provider.lastTestError ? (
                            <p className="max-w-[200px] truncate text-[11px] text-rose-800" title={provider.lastTestError}>
                              {provider.lastTestError}
                            </p>
                          ) : null}
                        </div>
                      ) : (
                        <span className="text-xs text-fg-muted">Belum diuji</span>
                      )}
                    </td>

                    <td className="px-4 py-3.5 align-top">
                      <div className="flex flex-wrap justify-end gap-1.5">
                        <Button
                          variant="outline"
                          size="sm"
                          loading={isTesting}
                          onClick={() => handleTest(provider)}
                        >
                          <PlugsConnected size={13} />
                          Test
                        </Button>

                        {!provider.isDefault && provider.isActive ? (
                          <Button
                            variant="secondary"
                            size="sm"
                            loading={isDefaulting}
                            onClick={() => handleSetDefault(provider)}
                          >
                            <Star size={13} />
                            Jadikan Default
                          </Button>
                        ) : null}

                        {!provider.isSystem ? (
                          <>
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => openEditModal(provider)}
                            >
                              <PencilSimple size={13} />
                              Edit
                            </Button>

                            <Button
                              variant="ghost"
                              size="sm"
                              loading={isToggling}
                              disabled={provider.isDefault && provider.isActive}
                              title={
                                provider.isDefault && provider.isActive
                                  ? "Pindahkan default ke provider lain sebelum menonaktifkan"
                                  : undefined
                              }
                              onClick={() => handleToggleActive(provider)}
                            >
                              <Power size={13} />
                              {provider.isActive ? "Nonaktifkan" : "Aktifkan"}
                            </Button>

                            <Button
                              variant="ghost"
                              size="sm"
                              disabled={provider.isDefault}
                              className="text-rose-700 hover:bg-rose-50 hover:text-rose-800"
                              title={
                                provider.isDefault
                                  ? "Provider default tidak dapat dihapus"
                                  : "Hapus provider"
                              }
                              onClick={() => setDeleteTarget(provider)}
                            >
                              <Trash size={13} />
                              Hapus
                            </Button>
                          </>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Add / Edit S3 Modal */}
      <Dialog
        open={modalOpen}
        onOpenChange={(open) => {
          if (!open && saving) return;
          setModalOpen(open);
        }}
        title={editing ? `Edit Provider: ${editing.name}` : "Tambah Provider S3"}
        description={
          editing
            ? "Kosongkan kredensial jika tidak ingin mengganti Access Key atau Secret Key."
            : "Tambahkan objek storage S3-compatible eksternal untuk penyimpanan media platform."
        }
        size="lg"
        preventClose={saving}
        footer={
          <>
            <Button
              variant="outline"
              size="sm"
              disabled={saving}
              onClick={() => setModalOpen(false)}
            >
              Batal
            </Button>
            <Button
              type="submit"
              form="storage-provider-form"
              size="sm"
              loading={saving}
            >
              {editing ? "Simpan Perubahan" : "Tambah Provider"}
            </Button>
          </>
        }
      >
        <form id="storage-provider-form" onSubmit={handleSubmit} className="space-y-4">
          {formError ? <ErrorBanner message={formError} /> : null}

          {!editing ? (
            <Field label="Preset Cepat" htmlFor="provider-preset" hint={activePreset.hint}>
              <select
                id="provider-preset"
                value={form.presetId}
                onChange={(e) => applyPreset(e.target.value)}
                className={selectCls}
              >
                {S3_PRESETS.map((preset) => (
                  <option key={preset.id} value={preset.id}>
                    {preset.label}
                  </option>
                ))}
              </select>
            </Field>
          ) : null}

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Nama Provider" htmlFor="provider-name" required>
              <Input
                id="provider-name"
                value={form.name}
                onChange={(e) => {
                  const val = e.target.value;
                  setForm((prev) => ({
                    ...prev,
                    name: val,
                    slug: editing || slugTouched ? prev.slug : slugifyName(val),
                  }));
                }}
                placeholder="Misal: AWS S3 Singapura"
                disabled={saving}
              />
            </Field>

            <Field
              label="Slug"
              htmlFor="provider-slug"
              required={!editing}
              hint={
                editing
                  ? "Slug tidak dapat diubah setelah dibuat."
                  : "Huruf kecil, angka, tanda hubung (3-64 karakter)."
              }
            >
              <Input
                id="provider-slug"
                value={form.slug}
                onChange={(e) => {
                  setSlugTouched(true);
                  setForm((prev) => ({ ...prev, slug: e.target.value.toLowerCase() }));
                }}
                placeholder="aws-s3-sgp"
                className="font-mono"
                disabled={Boolean(editing) || saving}
              />
            </Field>
          </div>

          <Field label="Endpoint S3 (HTTPS)" htmlFor="provider-endpoint" required>
            <Input
              id="provider-endpoint"
              type="url"
              value={form.endpoint}
              onChange={(e) => setForm((prev) => ({ ...prev, endpoint: e.target.value }))}
              placeholder="https://s3.ap-southeast-1.amazonaws.com"
              className="font-mono"
              disabled={saving}
            />
          </Field>

          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Region" htmlFor="provider-region">
              <Input
                id="provider-region"
                value={form.region}
                onChange={(e) => setForm((prev) => ({ ...prev, region: e.target.value }))}
                placeholder="auto"
                className="font-mono"
                disabled={saving}
              />
            </Field>

            <Field label="Bucket" htmlFor="provider-bucket" required>
              <Input
                id="provider-bucket"
                value={form.bucket}
                onChange={(e) => setForm((prev) => ({ ...prev, bucket: e.target.value }))}
                placeholder="pintasend-media"
                className="font-mono"
                disabled={saving}
              />
            </Field>

            <Field
              label="Key Prefix (opsional)"
              htmlFor="provider-prefix"
              hint="Contoh: prod/media"
            >
              <Input
                id="provider-prefix"
                value={form.keyPrefix}
                onChange={(e) => setForm((prev) => ({ ...prev, keyPrefix: e.target.value }))}
                placeholder="opsional"
                className="font-mono"
                disabled={saving}
              />
            </Field>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label="Access Key ID"
              htmlFor="provider-access-key"
              required={!editing}
              hint={
                editing && editing.accessKeyIdMasked
                  ? `Saat ini: ${editing.accessKeyIdMasked}`
                  : undefined
              }
            >
              <Input
                id="provider-access-key"
                value={form.accessKeyId}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, accessKeyId: e.target.value }))
                }
                placeholder={editing ? "Biarkan kosong untuk tetap" : "AKIA..."}
                autoComplete="off"
                className="font-mono"
                disabled={saving}
              />
            </Field>

            <Field
              label="Secret Access Key"
              htmlFor="provider-secret-key"
              required={!editing}
              hint={
                editing
                  ? editing.hasSecret
                    ? "Tersimpan terenkripsi. Isi hanya jika ingin rotasi."
                    : "Belum ada secret tersimpan."
                  : "Akan disimpan terenkripsi (AES-256-GCM)."
              }
            >
              <Input
                id="provider-secret-key"
                type="password"
                value={form.secretAccessKey}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, secretAccessKey: e.target.value }))
                }
                placeholder={editing ? "•••••••• (opsional)" : "Masukkan secret key"}
                autoComplete="new-password"
                className="font-mono"
                disabled={saving}
              />
            </Field>
          </div>

          <div className="flex flex-wrap items-center gap-6 rounded-xl border border-line bg-surface-2/50 px-4 py-3">
            <label className="flex cursor-pointer items-center gap-2.5 text-sm text-fg">
              <input
                type="checkbox"
                checked={form.forcePathStyle}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, forcePathStyle: e.target.checked }))
                }
                disabled={saving}
                className="h-4 w-4 rounded border-line accent-emerald-600"
              />
              <span>
                Gunakan Path-Style (<code className="font-mono text-xs">forcePathStyle</code>)
              </span>
            </label>

            <label className="flex cursor-pointer items-center gap-2.5 text-sm text-fg">
              <input
                type="checkbox"
                checked={form.isActive}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, isActive: e.target.checked }))
                }
                disabled={saving || Boolean(editing?.isDefault)}
                className="h-4 w-4 rounded border-line accent-emerald-600"
              />
              <span>Provider aktif</span>
            </label>
          </div>
        </form>
      </Dialog>

      {/* Delete Confirmation */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        title="Hapus Provider Storage"
        description={
          deleteTarget
            ? `Provider "${deleteTarget.name}" (${deleteTarget.slug}) akan dihapus permanen. Pastikan tidak ada aset media atau job migrasi aktif yang masih merujuk ke provider ini.`
            : ""
        }
        confirmLabel="Hapus Provider"
        tone="danger"
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
}
