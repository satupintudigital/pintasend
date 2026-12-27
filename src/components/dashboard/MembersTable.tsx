"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import {
  Key,
  PencilSimple,
  Trash,
  UserPlus,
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
  FormSelect,
  zodResolver,
} from "@/components/form";
import { Badge, StatusBadge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { ErrorBanner } from "@/components/ui/ErrorBanner";
import { formatDate, formatDateTime } from "@/lib/format";
import { notify } from "@/lib/notify";

export interface Member {
  id: string;
  tenantId: string;
  email: string;
  name: string;
  role: "owner" | "tenant_admin" | "supervisor" | "member" | "platform_admin";
  createdAt: string;
}

type ManageableRole = "member" | "supervisor" | "tenant_admin";

const ROLE_LABEL: Record<Member["role"], string> = {
  owner: "Owner",
  tenant_admin: "Tenant Admin",
  supervisor: "Supervisor",
  member: "Member",
  platform_admin: "Platform Admin",
};

const ROLE_FILTER_OPTIONS: Array<{ value: "all" | Member["role"]; label: string }> = [
  { value: "all", label: "Semua peran" },
  { value: "owner", label: "Owner" },
  { value: "tenant_admin", label: "Tenant Admin" },
  { value: "supervisor", label: "Supervisor" },
  { value: "member", label: "Member" },
  { value: "platform_admin", label: "Platform Admin" },
];

function roleStatusValue(role: Member["role"]): string {
  return role === "tenant_admin" ? "admin" : role;
}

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

const inviteMemberSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Nama wajib diisi")
    .max(60, "Nama maksimal 60 karakter"),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .min(1, "Email wajib diisi")
    .max(120, "Email maksimal 120 karakter")
    .pipe(z.email("Email tidak valid")),
  password: z
    .string()
    .min(8, "Password minimal 8 karakter")
    .max(128, "Password maksimal 128 karakter"),
  role: z.enum(["member", "supervisor", "tenant_admin"]),
});

type InviteMemberValues = z.infer<typeof inviteMemberSchema>;

const EMPTY_INVITE_VALUES: InviteMemberValues = {
  name: "",
  email: "",
  password: "",
  role: "member",
};

const editMemberSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Nama wajib diisi")
    .max(60, "Nama maksimal 60 karakter"),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .min(1, "Email wajib diisi")
    .max(120, "Email maksimal 120 karakter")
    .pipe(z.email("Email tidak valid")),
  role: z.enum(["member", "supervisor", "tenant_admin"]),
});

type EditMemberValues = z.infer<typeof editMemberSchema>;

const EMPTY_EDIT_VALUES: EditMemberValues = {
  name: "",
  email: "",
  role: "member",
};

const resetPasswordSchema = z
  .object({
    password: z
      .string()
      .min(8, "Password minimal 8 karakter")
      .max(128, "Password maksimal 128 karakter"),
    confirmPassword: z.string().min(1, "Konfirmasi password wajib diisi"),
  })
  .refine((v) => v.password === v.confirmPassword, {
    path: ["confirmPassword"],
    message: "Konfirmasi password tidak cocok",
  });

type ResetPasswordValues = z.infer<typeof resetPasswordSchema>;

const EMPTY_PASSWORD_VALUES: ResetPasswordValues = {
  password: "",
  confirmPassword: "",
};

interface Props {
  initial: Member[];
  currentUserId: string;
  currentRole: Member["role"];
}

export function MembersTable({ initial, currentUserId, currentRole }: Props) {
  const [members, setMembers] = useState<Member[]>(initial);
  const [loading, setLoading] = useState(initial.length === 0);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [roleFilter, setRoleFilter] = useState<"all" | Member["role"]>("all");

  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteError, setInviteError] = useState<string | null>(null);

  const [editingMember, setEditingMember] = useState<Member | null>(null);
  const [editError, setEditError] = useState<string | null>(null);

  const [passwordMember, setPasswordMember] = useState<Member | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);

  const [deletingMember, setDeletingMember] = useState<Member | null>(null);

  const canEdit =
    currentRole === "owner" ||
    currentRole === "tenant_admin" ||
    currentRole === "platform_admin";
  const canAssignTenantAdmin =
    currentRole === "owner" || currentRole === "platform_admin";

  const inviteForm = useForm<InviteMemberValues>({
    resolver: zodResolver(inviteMemberSchema),
    defaultValues: EMPTY_INVITE_VALUES,
  });

  const editForm = useForm<EditMemberValues>({
    resolver: zodResolver(editMemberSchema),
    defaultValues: EMPTY_EDIT_VALUES,
  });

  const passwordForm = useForm<ResetPasswordValues>({
    resolver: zodResolver(resetPasswordSchema),
    defaultValues: EMPTY_PASSWORD_VALUES,
  });

  const refresh = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/users?page=1&limit=100");
      const data = await readJson<{ users: Member[] }>(res);
      if (!res.ok) {
        throw new Error(data.error ?? "Gagal memuat daftar member");
      }
      setMembers(Array.isArray(data.users) ? data.users : []);
      setError(null);
      setLastUpdated(new Date());
    } catch (e) {
      const message =
        e instanceof Error && e.message.trim()
          ? e.message
          : "Gagal memuat daftar member";
      setError(message);
      notify.error(message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (initial.length > 0) return;
    const t = setTimeout(() => {
      void refresh();
    }, 0);
    return () => clearTimeout(t);
  }, [initial.length, refresh]);

  const openInvite = useCallback(() => {
    setInviteError(null);
    inviteForm.reset(EMPTY_INVITE_VALUES);
    setInviteOpen(true);
  }, [inviteForm]);

  const openEdit = useCallback(
    (m: Member) => {
      setEditError(null);
      setEditingMember(m);
      const editableRole: ManageableRole =
        m.role === "supervisor" || m.role === "tenant_admin" ? m.role : "member";
      editForm.reset({
        name: m.name,
        email: m.email,
        role: editableRole,
      });
    },
    [editForm],
  );

  const openResetPassword = useCallback(
    (m: Member) => {
      setPasswordError(null);
      setPasswordMember(m);
      passwordForm.reset(EMPTY_PASSWORD_VALUES);
    },
    [passwordForm],
  );

  const canModifyMember = useCallback(
    (m: Member) =>
      canEdit &&
      m.id !== currentUserId &&
      m.role !== "owner" &&
      m.role !== "platform_admin",
    [canEdit, currentUserId],
  );

  async function handleInviteSubmit(values: InviteMemberValues) {
    setInviteError(null);
    try {
      const res = await fetch("/api/admin/users", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: values.name.trim(),
          email: values.email.trim().toLowerCase(),
          password: values.password,
          role: values.role,
        }),
      });
      const data = await readJson<{ id: string }>(res);
      if (!res.ok) {
        const message = data.error ?? "Gagal mengundang member";
        if (res.status === 409 && message.toLowerCase().includes("email")) {
          inviteForm.setError("email", { message });
        }
        throw new Error(message);
      }

      setInviteOpen(false);
      inviteForm.reset(EMPTY_INVITE_VALUES);
      notify.success("Member berhasil diundang.");
      await refresh();
    } catch (e) {
      const message =
        e instanceof Error && e.message.trim()
          ? e.message
          : "Gagal mengundang member";
      setInviteError(message);
      notify.error(message);
    }
  }

  async function handleEditSubmit(values: EditMemberValues) {
    if (!editingMember) return;
    setEditError(null);

    const nextName = values.name.trim();
    const nextEmail = values.email.trim().toLowerCase();
    const nextRole = values.role;

    const payload: { name?: string; email?: string; role?: ManageableRole } = {};
    if (nextName !== editingMember.name) payload.name = nextName;
    if (nextEmail !== editingMember.email.toLowerCase()) payload.email = nextEmail;
    if (nextRole !== editingMember.role) payload.role = nextRole;

    if (Object.keys(payload).length === 0) {
      setEditingMember(null);
      editForm.reset(EMPTY_EDIT_VALUES);
      notify.info("Tidak ada perubahan untuk disimpan.");
      return;
    }

    try {
      const res = await fetch(`/api/admin/users/${editingMember.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await readJson<{ ok: boolean; user?: Member }>(res);
      if (!res.ok) {
        const message = data.error ?? "Gagal memperbarui member";
        if (res.status === 409) {
          const lower = message.toLowerCase();
          if (lower.includes("email")) {
            editForm.setError("email", { message });
          } else if (lower.includes("admin")) {
            editForm.setError("role", { message });
          }
        }
        throw new Error(message);
      }

      const displayName = payload.name ?? editingMember.name;
      setEditingMember(null);
      editForm.reset(EMPTY_EDIT_VALUES);
      notify.success(`Profil ${displayName} berhasil diperbarui.`);
      await refresh();
    } catch (e) {
      const message =
        e instanceof Error && e.message.trim()
          ? e.message
          : "Gagal memperbarui member";
      setEditError(message);
      notify.error(message);
    }
  }

  async function handlePasswordSubmit(values: ResetPasswordValues) {
    if (!passwordMember) return;
    setPasswordError(null);
    try {
      const res = await fetch(`/api/admin/users/${passwordMember.id}/password`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ password: values.password }),
      });
      const data = await readJson<{ ok: boolean }>(res);
      if (!res.ok) {
        throw new Error(data.error ?? "Gagal mereset password");
      }

      const targetEmail = passwordMember.email;
      setPasswordMember(null);
      passwordForm.reset(EMPTY_PASSWORD_VALUES);
      notify.success(`Password ${targetEmail} berhasil direset.`);
    } catch (e) {
      const message =
        e instanceof Error && e.message.trim()
          ? e.message
          : "Gagal mereset password";
      setPasswordError(message);
      notify.error(message);
    }
  }

  async function confirmDelete() {
    if (!deletingMember) return;
    const target = deletingMember;
    const res = await fetch(`/api/admin/users/${target.id}`, { method: "DELETE" });
    const data = await readJson<{ ok: boolean }>(res);
    if (!res.ok) {
      throw new Error(data.error ?? "Gagal menghapus member");
    }
    setDeletingMember(null);
    notify.success(`${target.name} dihapus dari tenant.`);
    await refresh();
  }

  const filteredMembers = useMemo(() => {
    if (roleFilter === "all") return members;
    return members.filter((m) => m.role === roleFilter);
  }, [members, roleFilter]);

  const inviteRoleOptions = useMemo(
    () => [
      { value: "member", label: "Member" },
      { value: "supervisor", label: "Supervisor" },
      ...(canAssignTenantAdmin
        ? [{ value: "tenant_admin", label: "Tenant Admin" }]
        : []),
    ],
    [canAssignTenantAdmin],
  );

  const editRoleOptions = useMemo(
    () => [
      { value: "member", label: "Member" },
      { value: "supervisor", label: "Supervisor" },
      ...(canAssignTenantAdmin || editingMember?.role === "tenant_admin"
        ? [{ value: "tenant_admin", label: "Tenant Admin" }]
        : []),
    ],
    [canAssignTenantAdmin, editingMember?.role],
  );

  const columns = useMemo<DataTableColumnDef<Member>[]>(
    () => [
      {
        id: "name",
        accessorKey: "name",
        header: ({ column }) => <DataTableColumnHeader column={column} title="Nama" />,
        meta: { exportHeader: "Nama" },
        cell: ({ row }) => {
          const m = row.original;
          const isSelf = m.id === currentUserId;
          return (
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium text-fg">{m.name}</span>
              {isSelf ? <Badge tone="accent">Anda</Badge> : null}
            </div>
          );
        },
      },
      {
        id: "email",
        accessorKey: "email",
        header: ({ column }) => <DataTableColumnHeader column={column} title="Email" />,
        meta: { exportHeader: "Email" },
        cell: ({ row }) => (
          <span className="break-all text-fg-muted">{row.original.email}</span>
        ),
      },
      {
        id: "role",
        accessorKey: "role",
        header: ({ column }) => <DataTableColumnHeader column={column} title="Peran" />,
        meta: {
          exportHeader: "Peran",
          exportValue: (m) => ROLE_LABEL[m.role] ?? m.role,
        },
        cell: ({ row }) => (
          <StatusBadge
            domain="agentRole"
            value={roleStatusValue(row.original.role)}
            label={ROLE_LABEL[row.original.role]}
          />
        ),
      },
      {
        id: "createdAt",
        accessorKey: "createdAt",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title="Bergabung" />
        ),
        meta: {
          exportHeader: "Bergabung",
          exportValue: (m) => formatDateTime(m.createdAt),
        },
        cell: ({ row }) => (
          <span
            className="whitespace-nowrap text-xs text-fg-muted"
            title={formatDateTime(row.original.createdAt)}
          >
            {formatDate(row.original.createdAt)}
          </span>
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
          headerClassName: "w-32 text-right",
          cellClassName: "whitespace-nowrap text-right",
        },
        cell: ({ row }) => {
          const m = row.original;
          if (!canModifyMember(m)) {
            return <span className="text-xs text-fg-faint">—</span>;
          }
          return (
            <div className="flex items-center justify-end gap-1">
              <Button
                variant="ghost"
                size="icon"
                title="Edit member"
                aria-label={`Edit ${m.email}`}
                onClick={() => openEdit(m)}
              >
                <PencilSimple size={15} />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                title="Reset password"
                aria-label={`Reset password ${m.email}`}
                onClick={() => openResetPassword(m)}
              >
                <Key size={15} />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                title="Hapus member"
                aria-label={`Hapus ${m.email}`}
                onClick={() => setDeletingMember(m)}
                className="hover:bg-rose-50 hover:text-rose-600"
              >
                <Trash size={15} />
              </Button>
            </div>
          );
        },
      },
    ],
    [canModifyMember, currentUserId, openEdit, openResetPassword],
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-fg-muted">
          {members.length} pengguna di tenant ini.
        </p>
        {canEdit ? (
          <Button onClick={openInvite}>
            <UserPlus size={15} weight="bold" aria-hidden="true" />
            Undang Member
          </Button>
        ) : null}
      </div>

      <DataTable<Member>
        tableId="members"
        mode="client"
        data={filteredMembers}
        columns={columns}
        getRowId={(m) => m.id}
        exportFilename="members"
        exportSheetName="Members"
        loading={loading}
        error={error}
        onRetry={refresh}
        onRefresh={refresh}
        lastUpdated={lastUpdated}
        searchPlaceholder="Cari nama atau email member..."
        filterControls={
          <select
            aria-label="Filter peran member"
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value as "all" | Member["role"])}
            className="h-9 min-w-[150px] rounded-xl border border-fg-faint/30 bg-ink-2 px-3 pr-8 text-xs text-fg transition-colors focus:border-accent focus:bg-surface focus:outline-none focus:ring-2 focus:ring-accent/20"
          >
            {ROLE_FILTER_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        }
        hasActiveFilters={roleFilter !== "all"}
        onResetFilters={() => setRoleFilter("all")}
        emptyTitle="Belum ada member lain di tenant ini"
        emptyDescription="Undang anggota tim untuk membantu mengelola inbox dan operasional tenant."
        emptyAction={
          canEdit ? (
            <Button size="sm" onClick={openInvite}>
              <UserPlus size={14} weight="bold" aria-hidden="true" />
              Undang Member
            </Button>
          ) : undefined
        }
        renderMobileCard={(m) => {
          const isSelf = m.id === currentUserId;
          const editable = canModifyMember(m);
          return (
            <div className="space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <p className="truncate font-medium text-fg">{m.name}</p>
                    {isSelf ? <Badge tone="accent">Anda</Badge> : null}
                  </div>
                  <p className="break-all text-xs text-fg-muted">{m.email}</p>
                </div>
                <StatusBadge
                  domain="agentRole"
                  value={roleStatusValue(m.role)}
                  label={ROLE_LABEL[m.role]}
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line-soft pt-2.5">
                <span
                  className="text-xs text-fg-faint"
                  title={formatDateTime(m.createdAt)}
                >
                  Bergabung {formatDate(m.createdAt)}
                </span>
                {editable ? (
                  <div className="flex items-center gap-1">
                    <Button
                      variant="ghost"
                      size="icon"
                      title="Edit member"
                      aria-label={`Edit ${m.email}`}
                      onClick={() => openEdit(m)}
                    >
                      <PencilSimple size={15} />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      title="Reset password"
                      aria-label={`Reset password ${m.email}`}
                      onClick={() => openResetPassword(m)}
                    >
                      <Key size={15} />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      title="Hapus member"
                      aria-label={`Hapus ${m.email}`}
                      onClick={() => setDeletingMember(m)}
                      className="hover:bg-rose-50 hover:text-rose-600"
                    >
                      <Trash size={15} />
                    </Button>
                  </div>
                ) : null}
              </div>
            </div>
          );
        }}
      />

      <FormDialog
        open={inviteOpen}
        onOpenChange={(next) => {
          setInviteOpen(next);
          if (!next) {
            setInviteError(null);
            inviteForm.reset(EMPTY_INVITE_VALUES);
          }
        }}
        form={inviteForm}
        title="Undang Member Baru"
        description="Tambahkan pengguna baru ke tenant ini dengan peran dan password awal."
        submitLabel="Undang"
        onSubmit={handleInviteSubmit}
      >
        {inviteError ? <ErrorBanner message={inviteError} /> : null}
        <FormField name="name" label="Nama lengkap" htmlFor="invite-name" required>
          <FormInput
            id="invite-name"
            name="name"
            placeholder="Contoh: Budi Santoso"
            maxLength={60}
            autoComplete="name"
          />
        </FormField>
        <FormField name="email" label="Email" htmlFor="invite-email" required>
          <FormInput
            id="invite-email"
            name="email"
            type="email"
            placeholder="budi@perusahaan.co.id"
            maxLength={120}
            autoComplete="email"
          />
        </FormField>
        <FormField
          name="password"
          label="Password awal"
          htmlFor="invite-password"
          hint="Minimal 8 karakter, maksimal 128 karakter."
          required
        >
          <FormInput
            id="invite-password"
            name="password"
            type="password"
            placeholder="Masukkan password awal"
            maxLength={128}
            autoComplete="new-password"
          />
        </FormField>
        <FormField name="role" label="Peran" htmlFor="invite-role" required>
          <FormSelect
            id="invite-role"
            name="role"
            options={inviteRoleOptions}
          />
        </FormField>
      </FormDialog>

      <FormDialog
        open={Boolean(editingMember)}
        onOpenChange={(next) => {
          if (!next) {
            setEditingMember(null);
            setEditError(null);
            editForm.reset(EMPTY_EDIT_VALUES);
          }
        }}
        form={editForm}
        title="Edit Member"
        description={
          editingMember
            ? `Perbarui nama, email, atau peran untuk ${editingMember.name}.`
            : undefined
        }
        submitLabel="Simpan Perubahan"
        onSubmit={handleEditSubmit}
      >
        {editError ? <ErrorBanner message={editError} /> : null}
        <FormField name="name" label="Nama lengkap" htmlFor="edit-name" required>
          <FormInput
            id="edit-name"
            name="name"
            placeholder="Nama lengkap"
            maxLength={60}
            autoComplete="name"
          />
        </FormField>
        <FormField name="email" label="Email" htmlFor="edit-email" required>
          <FormInput
            id="edit-email"
            name="email"
            type="email"
            placeholder="nama@perusahaan.co.id"
            maxLength={120}
            autoComplete="email"
          />
        </FormField>
        <FormField name="role" label="Peran" htmlFor="edit-role" required>
          <FormSelect
            id="edit-role"
            name="role"
            options={editRoleOptions}
          />
        </FormField>
      </FormDialog>

      <FormDialog
        open={Boolean(passwordMember)}
        onOpenChange={(next) => {
          if (!next) {
            setPasswordMember(null);
            setPasswordError(null);
            passwordForm.reset(EMPTY_PASSWORD_VALUES);
          }
        }}
        form={passwordForm}
        title="Reset Password Member"
        description={
          passwordMember
            ? `Tetapkan password baru untuk ${passwordMember.email}.`
            : undefined
        }
        submitLabel="Reset Password"
        onSubmit={handlePasswordSubmit}
      >
        {passwordError ? <ErrorBanner message={passwordError} /> : null}
        <FormField
          name="password"
          label="Password baru"
          htmlFor="reset-password"
          hint="Minimal 8 karakter, maksimal 128 karakter."
          required
        >
          <FormInput
            id="reset-password"
            name="password"
            type="password"
            placeholder="Masukkan password baru"
            maxLength={128}
            autoComplete="new-password"
          />
        </FormField>
        <FormField
          name="confirmPassword"
          label="Konfirmasi password baru"
          htmlFor="reset-password-confirm"
          required
        >
          <FormInput
            id="reset-password-confirm"
            name="confirmPassword"
            type="password"
            placeholder="Ulangi password baru"
            maxLength={128}
            autoComplete="new-password"
          />
        </FormField>
      </FormDialog>

      <ConfirmDialog
        open={Boolean(deletingMember)}
        onOpenChange={(next) => {
          if (!next) setDeletingMember(null);
        }}
        title="Hapus member?"
        description={
          deletingMember
            ? `Hapus ${deletingMember.name} (${deletingMember.email}) dari tenant ini? Tindakan ini tidak dapat dibatalkan.`
            : ""
        }
        confirmLabel="Hapus Member"
        tone="danger"
        onConfirm={confirmDelete}
      />
    </div>
  );
}
