"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import {
  CheckCircle,
  Copy,
  Key,
  PencilSimple,
  Plus,
  ShieldCheck,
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
import { Dialog } from "@/components/ui/Dialog";
import { ErrorBanner } from "@/components/ui/ErrorBanner";
import { formatDate, formatDateTime } from "@/lib/format";
import { notify } from "@/lib/notify";

export interface PublicApiKey {
  id: string;
  tenantId: string;
  label: string;
  prefix: string;
  createdAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
}

const createApiKeySchema = z.object({
  label: z
    .string()
    .trim()
    .min(1, "Label wajib diisi")
    .max(60, "Label maksimal 60 karakter"),
});

type CreateApiKeyValues = z.infer<typeof createApiKeySchema>;

const renameApiKeySchema = z.object({
  label: z
    .string()
    .trim()
    .min(1, "Label wajib diisi")
    .max(80, "Label maksimal 80 karakter"),
});

type RenameApiKeyValues = z.infer<typeof renameApiKeySchema>;

export function ApiKeysPanel() {
  const [keys, setKeys] = useState<PublicApiKey[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [created, setCreated] = useState<{ raw: string; label: string } | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [renameTarget, setRenameTarget] = useState<PublicApiKey | null>(null);
  const [revokeTarget, setRevokeTarget] = useState<PublicApiKey | null>(null);
  const [bulkRevokeTargets, setBulkRevokeTargets] = useState<PublicApiKey[] | null>(null);
  const [bulkClearFn, setBulkClearFn] = useState<(() => void) | null>(null);

  const createForm = useForm<CreateApiKeyValues>({
    resolver: zodResolver(createApiKeySchema),
    defaultValues: { label: "" },
  });

  const renameForm = useForm<RenameApiKeyValues>({
    resolver: zodResolver(renameApiKeySchema),
    defaultValues: { label: "" },
  });

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/api-keys");
      const data = (await res.json().catch(() => null)) as {
        keys?: PublicApiKey[];
        error?: string;
      } | null;
      if (!res.ok) throw new Error(data?.error ?? "Gagal memuat API key");
      setKeys(data?.keys ?? []);
      setLastUpdated(new Date());
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal memuat API key");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // setTimeout(0): setState di dalam load() berjalan di macrotask, bukan
    // synchronous dalam effect (rule react-hooks/set-state-in-effect).
    const t = setTimeout(() => {
      void load();
    }, 0);
    return () => clearTimeout(t);
  }, [load]);

  const openCreateDialog = useCallback(() => {
    createForm.reset({ label: "" });
    createForm.clearErrors();
    setCreateOpen(true);
  }, [createForm]);

  const handleCreateSubmit = useCallback(
    async (values: CreateApiKeyValues) => {
      createForm.clearErrors("root.serverError");
      try {
        const res = await fetch("/api/admin/api-keys", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ label: values.label }),
        });
        const data = (await res.json().catch(() => null)) as {
          key?: { raw: string; label?: string };
          error?: string;
        } | null;
        if (!res.ok || !data?.key?.raw) {
          throw new Error(data?.error ?? "Gagal membuat API key");
        }
        setCreated({ raw: data.key.raw, label: data.key.label ?? values.label });
        setCreateOpen(false);
        createForm.reset({ label: "" });
        notify.success("API key berhasil dibuat");
        await load();
      } catch (e) {
        const message = e instanceof Error ? e.message : "Gagal membuat API key";
        createForm.setError("root.serverError", { message });
        notify.error(message);
      }
    },
    [createForm, load],
  );

  const openRenameDialog = useCallback(
    (item: PublicApiKey) => {
      renameForm.reset({ label: item.label });
      renameForm.clearErrors();
      setRenameTarget(item);
    },
    [renameForm],
  );

  const handleRenameSubmit = useCallback(
    async (values: RenameApiKeyValues) => {
      if (!renameTarget) return;
      renameForm.clearErrors("root.serverError");
      try {
        const res = await fetch(`/api/admin/api-keys/${encodeURIComponent(renameTarget.id)}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ label: values.label }),
        });
        const data = (await res.json().catch(() => null)) as { error?: string } | null;
        if (!res.ok) {
          throw new Error(data?.error ?? "Gagal mengubah label API key");
        }
        setRenameTarget(null);
        renameForm.reset({ label: "" });
        notify.success("Label API key diperbarui");
        await load();
      } catch (e) {
        const message = e instanceof Error ? e.message : "Gagal mengubah label API key";
        renameForm.setError("root.serverError", { message });
        notify.error(message);
      }
    },
    [load, renameForm, renameTarget],
  );

  const handleConfirmRevoke = useCallback(async () => {
    if (!revokeTarget) return;
    const res = await fetch(`/api/admin/api-keys/${encodeURIComponent(revokeTarget.id)}`, {
      method: "DELETE",
    });
    const data = (await res.json().catch(() => null)) as { error?: string } | null;
    if (!res.ok) {
      throw new Error(data?.error ?? "Gagal mencabut API key");
    }
    notify.success(`API key "${revokeTarget.label}" berhasil dicabut`);
    setRevokeTarget(null);
    await load();
  }, [load, revokeTarget]);

  const handleConfirmBulkRevoke = useCallback(async () => {
    if (!bulkRevokeTargets || bulkRevokeTargets.length === 0) return;
    const results = await Promise.allSettled(
      bulkRevokeTargets.map(async (item) => {
        const res = await fetch(`/api/admin/api-keys/${encodeURIComponent(item.id)}`, {
          method: "DELETE",
        });
        const data = (await res.json().catch(() => null)) as { error?: string } | null;
        if (!res.ok) {
          throw new Error(data?.error ?? `Gagal mencabut "${item.label}"`);
        }
      }),
    );

    const failed = results.filter((r) => r.status === "rejected");
    const succeeded = results.length - failed.length;

    if (succeeded > 0) {
      notify.success(`${succeeded} API key berhasil dicabut`);
    }
    if (failed.length > 0) {
      const firstErr = failed[0].reason;
      const detail = firstErr instanceof Error ? firstErr.message : undefined;
      notify.error(`${failed.length} API key gagal dicabut`, detail);
      if (succeeded === 0) {
        throw new Error(detail ?? "Gagal mencabut API key terpilih");
      }
    }

    setBulkRevokeTargets(null);
    bulkClearFn?.();
    setBulkClearFn(null);
    await load();
  }, [bulkClearFn, bulkRevokeTargets, load]);

  const copyText = useCallback(async (text: string, id: string, successLabel: string) => {
    if (typeof navigator === "undefined" || !navigator.clipboard) {
      notify.error("Clipboard tidak tersedia di browser ini");
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      notify.success(successLabel);
      setTimeout(() => {
        setCopiedId((prev) => (prev === id ? null : prev));
      }, 2000);
    } catch {
      notify.error("Gagal menyalin ke clipboard");
    }
  }, []);

  const columns = useMemo<DataTableColumnDef<PublicApiKey>[]>(
    () => [
      {
        accessorKey: "label",
        header: ({ column }) => <DataTableColumnHeader column={column} title="Label" />,
        meta: {
          exportable: true,
          exportHeader: "Label",
        },
        cell: ({ row }) => (
          <div className="min-w-0">
            <p className="truncate font-medium text-fg">{row.original.label}</p>
            <p className="truncate font-mono text-[11px] text-fg-faint">{row.original.id}</p>
          </div>
        ),
      },
      {
        accessorKey: "prefix",
        header: ({ column }) => <DataTableColumnHeader column={column} title="Prefix" />,
        meta: {
          exportable: true,
          exportHeader: "Prefix",
          exportValue: (row) => `${row.prefix}…`,
        },
        cell: ({ row }) => (
          <span className="font-mono text-xs text-fg-muted">{row.original.prefix}…</span>
        ),
      },
      {
        id: "status",
        accessorFn: (row) => (row.revokedAt ? "Dicabut" : "Aktif"),
        header: ({ column }) => <DataTableColumnHeader column={column} title="Status" />,
        meta: {
          exportable: true,
          exportHeader: "Status",
          exportValue: (row) => (row.revokedAt ? "Dicabut" : "Aktif"),
        },
        cell: ({ row }) =>
          row.original.revokedAt ? (
            <Badge tone="danger">Dicabut</Badge>
          ) : (
            <Badge tone="success">Aktif</Badge>
          ),
      },
      {
        accessorKey: "createdAt",
        header: ({ column }) => <DataTableColumnHeader column={column} title="Dibuat" />,
        meta: {
          exportable: true,
          exportHeader: "Dibuat",
          exportValue: (row) => formatDateTime(row.createdAt),
        },
        cell: ({ row }) => (
          <span className="whitespace-nowrap text-xs text-fg-muted">
            {formatDate(row.original.createdAt)}
          </span>
        ),
      },
      {
        accessorKey: "lastUsedAt",
        header: ({ column }) => <DataTableColumnHeader column={column} title="Terakhir Dipakai" />,
        meta: {
          exportable: true,
          exportHeader: "Terakhir Dipakai",
          exportValue: (row) => (row.lastUsedAt ? formatDateTime(row.lastUsedAt) : "-"),
        },
        cell: ({ row }) => (
          <span className="whitespace-nowrap text-xs text-fg-muted">
            {row.original.lastUsedAt ? formatDateTime(row.original.lastUsedAt) : "-"}
          </span>
        ),
      },
      {
        id: "actions",
        enableSorting: false,
        enableHiding: false,
        header: () => <span className="sr-only">Aksi</span>,
        meta: {
          align: "right",
          exportable: false,
        },
        cell: ({ row }) => {
          const item = row.original;
          return (
            <div className="flex items-center justify-end gap-1">
              <Button
                variant="ghost"
                size="icon"
                aria-label={`Salin ID ${item.label}`}
                title="Salin ID API Key"
                onClick={() => void copyText(item.id, item.id, "ID API key disalin")}
              >
                {copiedId === item.id ? (
                  <CheckCircle size={15} weight="fill" className="text-emerald-500" />
                ) : (
                  <Copy size={15} />
                )}
              </Button>
              <Button
                variant="ghost"
                size="icon"
                aria-label={`Ubah label ${item.label}`}
                title="Ubah label"
                onClick={() => openRenameDialog(item)}
              >
                <PencilSimple size={15} />
              </Button>
              {!item.revokedAt ? (
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`Cabut ${item.label}`}
                  title="Cabut API key"
                  className="text-fg-muted hover:bg-red-500/10 hover:text-red-500"
                  onClick={() => setRevokeTarget(item)}
                >
                  <Trash size={15} />
                </Button>
              ) : null}
            </div>
          );
        },
      },
    ],
    [copiedId, copyText, openRenameDialog],
  );

  const createServerError = createForm.formState.errors.root?.serverError?.message;
  const renameServerError = renameForm.formState.errors.root?.serverError?.message;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="font-mono text-xs uppercase tracking-[0.2em] text-accent-bright">
            Pengaturan
          </p>
          <h1 className="mt-2 font-display text-3xl font-semibold leading-tight tracking-tight md:text-4xl">
            API Key
          </h1>
          <p className="mt-2 max-w-xl text-sm text-fg-muted">
            API key dipakai aplikasi pihak ketiga (mis. toko online, CRM) untuk mengirim pesan
            WhatsApp lewat <code className="font-mono text-accent-bright">POST /v1/messages</code>.
            Key disimpan sebagai hash SHA-256 dan hanya ditampilkan sekali saat dibuat.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex h-10 items-center gap-2 rounded-full border border-accent/25 bg-accent/10 px-4 text-xs font-medium text-accent-bright">
            <ShieldCheck size={16} weight="bold" />
            Owner / Admin
          </div>
          <Button variant="primary" size="md" onClick={openCreateDialog}>
            <Plus size={16} weight="bold" />
            Buat API Key
          </Button>
        </div>
      </div>

      <DataTable<PublicApiKey>
        tableId="api-keys"
        mode="client"
        data={keys}
        columns={columns}
        getRowId={(row) => row.id}
        loading={loading}
        error={error}
        onRetry={load}
        onRefresh={load}
        lastUpdated={lastUpdated}
        searchPlaceholder="Cari label atau prefix API key..."
        pageSizeOptions={[10, 20, 50, 100]}
        exportFilename="api-keys"
        exportSheetName="API Key"
        emptyTitle="Belum ada API key"
        emptyDescription="Buat API key pertama Anda untuk mulai mengintegrasikan aplikasi eksternal dengan PintaSend."
        emptyAction={
          <Button variant="primary" size="sm" onClick={openCreateDialog}>
            <Plus size={14} weight="bold" />
            Buat API Key
          </Button>
        }
        bulkActions={({ selectedRows, clearSelection }) => {
          const activeSelected = selectedRows.filter((k) => !k.revokedAt);
          if (activeSelected.length === 0) return null;
          return (
            <Button
              variant="danger"
              size="sm"
              onClick={() => {
                setBulkRevokeTargets(activeSelected);
                setBulkClearFn(() => clearSelection);
              }}
            >
              <Trash size={14} weight="bold" />
              Cabut ({activeSelected.length})
            </Button>
          );
        }}
        renderMobileCard={(item, { selected, toggle }) => (
          <div className="space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={selected}
                    onChange={toggle}
                    aria-label={`Pilih ${item.label}`}
                    className="h-4 w-4 rounded border-line accent-accent"
                  />
                  <p className="truncate text-sm font-semibold text-fg">{item.label}</p>
                </div>
                <p className="mt-1 truncate font-mono text-xs text-fg-muted">{item.prefix}…</p>
              </div>
              {item.revokedAt ? (
                <Badge tone="danger">Dicabut</Badge>
              ) : (
                <Badge tone="success">Aktif</Badge>
              )}
            </div>

            <dl className="grid grid-cols-2 gap-2 text-xs text-fg-muted">
              <div>
                <dt className="text-fg-faint">Dibuat</dt>
                <dd className="mt-0.5 text-fg">{formatDate(item.createdAt)}</dd>
              </div>
              <div>
                <dt className="text-fg-faint">Terakhir Dipakai</dt>
                <dd className="mt-0.5 text-fg">
                  {item.lastUsedAt ? formatDateTime(item.lastUsedAt) : "-"}
                </dd>
              </div>
            </dl>

            <div className="flex flex-wrap items-center justify-end gap-1.5 pt-1">
              <Button
                variant="outline"
                size="sm"
                onClick={() => void copyText(item.id, item.id, "ID API key disalin")}
              >
                {copiedId === item.id ? (
                  <CheckCircle size={14} weight="fill" className="text-emerald-500" />
                ) : (
                  <Copy size={14} />
                )}
                Salin ID
              </Button>
              <Button variant="outline" size="sm" onClick={() => openRenameDialog(item)}>
                <PencilSimple size={14} />
                Ubah Label
              </Button>
              {!item.revokedAt ? (
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-red-500 hover:bg-red-500/10 hover:text-red-600"
                  onClick={() => setRevokeTarget(item)}
                >
                  <Trash size={14} />
                  Cabut
                </Button>
              ) : null}
            </div>
          </div>
        )}
      />

      {/* Dialog: Buat API Key */}
      <FormDialog
        open={createOpen}
        onOpenChange={(next) => {
          setCreateOpen(next);
          if (!next) {
            createForm.reset({ label: "" });
          }
        }}
        form={createForm}
        title={
          <span className="inline-flex items-center gap-2">
            <Key size={18} weight="bold" className="text-accent-bright" />
            Buat API Key
          </span>
        }
        description="Key hanya ditampilkan sekali setelah dibuat. Simpan di tempat yang aman."
        size="sm"
        submitLabel="Buat API Key"
        onSubmit={handleCreateSubmit}
      >
        {createServerError ? <ErrorBanner message={createServerError} /> : null}
        <FormField
          name="label"
          label="Label"
          htmlFor="create-api-key-label"
          required
          hint="Contoh: NalaNiaga, Toko Online, Bot CS (maks. 60 karakter)."
        >
          <FormInput
            name="label"
            id="create-api-key-label"
            placeholder="mis. Toko Online"
            maxLength={60}
            autoFocus
          />
        </FormField>
      </FormDialog>

      {/* Dialog: Ubah Label API Key */}
      <FormDialog
        open={Boolean(renameTarget)}
        onOpenChange={(next) => {
          if (!next) {
            setRenameTarget(null);
            renameForm.reset({ label: "" });
          }
        }}
        form={renameForm}
        title="Ubah Label API Key"
        description={
          renameTarget
            ? `Perbarui label untuk key ${renameTarget.prefix}… agar mudah dikenali.`
            : undefined
        }
        size="sm"
        submitLabel="Simpan Label"
        onSubmit={handleRenameSubmit}
      >
        {renameServerError ? <ErrorBanner message={renameServerError} /> : null}
        <FormField
          name="label"
          label="Label Baru"
          htmlFor="rename-api-key-label"
          required
          hint="Maksimal 80 karakter."
        >
          <FormInput
            name="label"
            id="rename-api-key-label"
            placeholder="Masukkan label baru"
            maxLength={80}
            autoFocus
          />
        </FormField>
      </FormDialog>

      {/* Dialog: Konfirmasi Cabut 1 API Key */}
      <ConfirmDialog
        open={Boolean(revokeTarget)}
        onOpenChange={(next) => {
          if (!next) setRevokeTarget(null);
        }}
        tone="danger"
        title="Cabut API key ini?"
        description={
          revokeTarget
            ? `API key "${revokeTarget.label}" (${revokeTarget.prefix}…) akan langsung dinonaktifkan. Integrasi yang masih memakai key ini akan segera gagal.`
            : ""
        }
        confirmLabel="Cabut API Key"
        onConfirm={handleConfirmRevoke}
      />

      {/* Dialog: Konfirmasi Cabut Massal */}
      <ConfirmDialog
        open={Boolean(bulkRevokeTargets && bulkRevokeTargets.length > 0)}
        onOpenChange={(next) => {
          if (!next) {
            setBulkRevokeTargets(null);
            setBulkClearFn(null);
          }
        }}
        tone="danger"
        title={`Cabut ${bulkRevokeTargets?.length ?? 0} API key terpilih?`}
        description="Semua API key aktif yang dipilih akan langsung dinonaktifkan. Integrasi yang masih memakai key tersebut akan segera gagal."
        confirmLabel="Cabut Semua"
        onConfirm={handleConfirmBulkRevoke}
      />

      {/* Dialog: Key baru (sekali saja) */}
      <Dialog
        open={Boolean(created)}
        onOpenChange={(next) => {
          if (!next) setCreated(null);
        }}
        title={
          <span className="inline-flex items-center gap-2">
            <CheckCircle size={19} weight="fill" className="text-accent-bright" />
            API Key dibuat
          </span>
        }
        description="Salin sekarang — nilai lengkap key tidak akan ditampilkan lagi."
        size="md"
        footer={
          <Button variant="primary" size="sm" onClick={() => setCreated(null)}>
            Selesai
          </Button>
        }
      >
        {created ? (
          <div className="space-y-4">
            <p className="text-xs text-fg-muted">
              Label: <span className="font-semibold text-fg">{created.label}</span>
            </p>
            <div className="flex items-center gap-2 rounded-xl border border-accent/25 bg-ink-2 p-3">
              <code className="min-w-0 flex-1 break-all font-mono text-sm text-accent-bright">
                {created.raw}
              </code>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => void copyText(created.raw, "new", "API key disalin")}
              >
                {copiedId === "new" ? (
                  <CheckCircle size={14} weight="fill" className="text-emerald-500" />
                ) : (
                  <Copy size={14} />
                )}
                {copiedId === "new" ? "Tersalin" : "Salin"}
              </Button>
            </div>
            <div className="rounded-xl border border-line-soft bg-surface-2/60 p-4 font-mono text-xs leading-relaxed text-fg-muted">
              <p className="text-fg-faint">Contoh penggunaan:</p>
              <pre className="mt-2 overflow-x-auto">
                {`curl -X POST https://api.pintasend.id/v1/messages \\
  -H "Authorization: Bearer ${created.raw.slice(0, 14)}…" \\
  -H "Content-Type: application/json" \\
  -d '{"to":"6281234567890","text":"Halo!"}'`}
              </pre>
            </div>
          </div>
        ) : null}
      </Dialog>
    </div>
  );
}
