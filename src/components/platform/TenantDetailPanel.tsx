"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { z } from "zod";
import {
  Archive,
  CalendarPlus,
  CheckCircle,
  Coins,
  Key,
  PencilSimple,
  Plus,
  Trash,
  UserSwitch,
  XCircle,
} from "@phosphor-icons/react";
import { DemoPersonaSwitcherCard } from "@/components/bot/DemoPersonaSwitcherCard";
import {
  DataTable,
  DataTableColumnHeader,
  DataTableRowActions,
  type DataTableColumnDef,
} from "@/components/data-table";
import {
  FormDialog,
  FormField,
  FormInput,
  FormSelect,
  zodResolver,
} from "@/components/form";
import { StatusBadge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { HoldToDeleteButton } from "@/components/ui/HoldToDeleteButton";
import { ErrorBanner } from "@/components/ui/ErrorBanner";
import { Field, Input, Select, Switch, Textarea } from "@/components/ui/controls";
import { formatDate, formatNumber, formatRupiah } from "@/lib/format";
import { notify } from "@/lib/notify";

interface TenantDetail {
  id: string;
  name: string;
  catalogScope?: string;
  createdAt: string;
  suspendedAt: string | null;
  archivedAt?: string | null;
  planId: string | null;
  planName: string | null;
  delayEnabled: boolean;
  delayAddonActive: boolean;
  watermarkAddonActive: boolean;
  messageRetentionDays: number;
  devices: number;
  users: number;
  messages: number;
}

interface RetentionRequestRow {
  id: string;
  requestedBy: string;
  reason: string;
  retentionDays: number;
  status: string;
  approvedBy: string | null;
  approvedAt: string | null;
  createdAt: string;
}

interface RetentionInfo {
  tenantId: string;
  retentionDays: number;
  defaultRetentionDays: number;
  maxRetentionDays: number;
  requests: RetentionRequestRow[];
}

interface UserRow {
  id: string;
  email: string;
  name: string;
  role: string;
}

interface PlanRow {
  id: string;
  name: string;
  tagline: string;
  priceDisplay: string;
  maxDevices: number;
  maxUsers: number;
  maxMessagesPerMonth: number | null;
  includesDelay: boolean;
  isActive: boolean;
}

interface TenantDetailPanelProps {
  tenantId: string;
  initial: {
    tenant: TenantDetail;
    plans: PlanRow[];
    users: UserRow[];
    userTotal: number;
  };
}

// --- Zod Schemas ---

const editTenantSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Nama tenant wajib diisi")
    .max(120, "Nama tenant maksimal 120 karakter"),
  catalogScope: z.enum(["umkm", "campus"]),
});
type EditTenantValues = z.infer<typeof editTenantSchema>;

const adjustCreditSchema = z.object({
  amount: z.coerce
    .number()
    .int("Nominal harus bilangan bulat")
    .positive("Nominal harus lebih dari 0"),
  reason: z
    .string()
    .trim()
    .min(3, "Alasan minimal 3 karakter")
    .max(200, "Alasan maksimal 200 karakter"),
});
type AdjustCreditValues = z.infer<typeof adjustCreditSchema>;

const extendPeriodSchema = z.object({
  days: z.coerce
    .number()
    .int("Jumlah hari harus bilangan bulat")
    .min(1, "Minimal 1 hari")
    .max(3650, "Maksimal 3650 hari"),
});
type ExtendPeriodValues = z.infer<typeof extendPeriodSchema>;

const addUserSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Nama wajib diisi")
    .max(60, "Nama maksimal 60 karakter"),
  email: z
    .string()
    .trim()
    .min(1, "Email wajib diisi")
    .email("Format email tidak valid")
    .max(120, "Email maksimal 120 karakter"),
  password: z.string().min(8, "Password minimal 8 karakter"),
  role: z.enum(["member", "tenant_admin", "owner"]),
});
type AddUserValues = z.infer<typeof addUserSchema>;

const editUserSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Nama wajib diisi")
    .max(60, "Nama maksimal 60 karakter"),
  role: z.enum(["member", "tenant_admin", "owner"]),
});
type EditUserValues = z.infer<typeof editUserSchema>;

const resetPasswordSchema = z.object({
  password: z.string().min(8, "Password minimal 8 karakter"),
});
type ResetPasswordValues = z.infer<typeof resetPasswordSchema>;

export function TenantDetailPanel({ tenantId, initial }: TenantDetailPanelProps) {
  const router = useRouter();
  const [tenant, setTenant] = useState(initial.tenant);
  const [users, setUsers] = useState(initial.users);
  const [planLoading, setPlanLoading] = useState(false);
  const [delayLoading, setDelayLoading] = useState(false);
  const [watermarkLoading, setWatermarkLoading] = useState(false);
  const [impersonateLoading, setImpersonateLoading] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  // Dialog states
  const [editTenantOpen, setEditTenantOpen] = useState(false);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [statusConfirmOpen, setStatusConfirmOpen] = useState(false);
  const [creditOpen, setCreditOpen] = useState(false);
  const [extendOpen, setExtendOpen] = useState(false);

  // User dialog states
  const [addUserOpen, setAddUserOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<UserRow | null>(null);
  const [resetPwUser, setResetPwUser] = useState<UserRow | null>(null);

  // Retention states (auto-load on mount)
  const [retention, setRetention] = useState<RetentionInfo | null>(null);
  const [retentionLoading, setRetentionLoading] = useState(true);
  const [retentionError, setRetentionError] = useState<string | null>(null);
  const [retentionLastUpdated, setRetentionLastUpdated] = useState<Date | null>(null);
  const [rRequestedBy, setRRequestedBy] = useState("");
  const [rReason, setRReason] = useState("");
  const [rDays, setRDays] = useState("60");
  const [rSubmitLoading, setRSubmitLoading] = useState(false);
  const [retentionDecision, setRetentionDecision] = useState<{
    row: RetentionRequestRow;
    action: "approve" | "reject";
  } | null>(null);

  // Forms
  const editTenantForm = useForm<EditTenantValues>({
    resolver: zodResolver(editTenantSchema),
    defaultValues: {
      name: tenant.name,
      catalogScope: tenant.catalogScope === "campus" ? "campus" : "umkm",
    },
  });

  const adjustCreditForm = useForm<AdjustCreditValues>({
    resolver: zodResolver(adjustCreditSchema),
    defaultValues: { amount: 50000, reason: "Topup manual superadmin" },
  });

  const extendPeriodForm = useForm<ExtendPeriodValues>({
    resolver: zodResolver(extendPeriodSchema),
    defaultValues: { days: 30 },
  });

  const addUserForm = useForm<AddUserValues>({
    resolver: zodResolver(addUserSchema),
    defaultValues: { name: "", email: "", password: "", role: "member" },
  });

  const editUserForm = useForm<EditUserValues>({
    resolver: zodResolver(editUserSchema),
    defaultValues: { name: "", role: "member" },
  });

  const resetPwForm = useForm<ResetPasswordValues>({
    resolver: zodResolver(resetPasswordSchema),
    defaultValues: { password: "" },
  });

  // Retention auto-load
  const loadRetention = useCallback(async () => {
    setRetentionLoading(true);
    setRetentionError(null);
    try {
      const res = await fetch(`/api/platform/tenants/${tenantId}/retention`, {
        cache: "no-store",
      });
      const data = (await res.json().catch(() => ({}))) as RetentionInfo & { error?: string };
      if (!res.ok) throw new Error(data.error ?? "Gagal memuat data retensi");
      setRetention(data);
      setRetentionLastUpdated(new Date());
    } catch (e) {
      setRetentionError(e instanceof Error ? e.message : "Terjadi kesalahan");
    } finally {
      setRetentionLoading(false);
    }
  }, [tenantId]);

  useEffect(() => {
    const t = setTimeout(() => {
      void loadRetention();
    }, 0);
    return () => clearTimeout(t);
  }, [loadRetention]);

  // --- Handlers ---

  async function handleEditTenant(values: EditTenantValues) {
    try {
      const res = await fetch(`/api/platform/tenants/${tenantId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: values.name.trim(),
          catalogScope: values.catalogScope,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        tenant?: TenantDetail;
        error?: string;
      };
      if (!res.ok) {
        const msg = data.error ?? "Gagal memperbarui profil tenant";
        editTenantForm.setError("root.serverError", { message: msg });
        notify.error(msg);
        return;
      }
      setTenant((prev) => ({
        ...prev,
        name: data.tenant?.name ?? values.name.trim(),
        catalogScope: data.tenant?.catalogScope ?? values.catalogScope,
      }));
      setEditTenantOpen(false);
      notify.success("Profil tenant berhasil diperbarui");
      router.refresh();
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Terjadi kesalahan jaringan";
      editTenantForm.setError("root.serverError", { message: msg });
      notify.error(msg);
    }
  }

  async function handleArchiveTenant() {
    const res = await fetch(`/api/platform/tenants/${tenantId}`, {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ confirmName: tenant.name }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      archivedAt?: string;
      error?: string;
    };
    if (!res.ok) {
      throw new Error(data.error ?? "Gagal mengarsipkan tenant");
    }
    setTenant((prev) => ({
      ...prev,
      archivedAt: data.archivedAt ?? new Date().toISOString(),
    }));
    setArchiveOpen(false);
    notify.success(`Tenant "${tenant.name}" berhasil diarsipkan`);
    router.refresh();
  }

  async function handleToggleStatus() {
    const suspended = Boolean(tenant.suspendedAt);
    const res = await fetch(`/api/platform/tenants/${tenantId}/status`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: suspended ? "activate" : "suspend" }),
    });
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) throw new Error(data.error ?? "Gagal mengubah status");
    setTenant((t) => ({
      ...t,
      suspendedAt: suspended ? null : new Date().toISOString(),
    }));
    setStatusConfirmOpen(false);
    notify.success(suspended ? "Tenant berhasil diaktifkan" : "Tenant berhasil ditangguhkan");
    router.refresh();
  }

  async function handleImpersonate() {
    setImpersonateLoading(true);
    setActionError(null);
    try {
      const res = await fetch(`/api/platform/tenants/${tenantId}/impersonate`, {
        method: "POST",
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        redirectTo?: string;
      };
      if (!res.ok) throw new Error(data.error || "Gagal impersonasi tenant");
      notify.info(`Masuk sebagai tenant ${tenant.name}`);
      router.push(data.redirectTo || "/home");
      router.refresh();
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Terjadi kesalahan";
      setActionError(msg);
      notify.error(msg);
    } finally {
      setImpersonateLoading(false);
    }
  }

  async function handleAdjustCredit(values: AdjustCreditValues) {
    try {
      const res = await fetch(`/api/platform/tenants/${tenantId}/adjust-credit`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          amount: Number(values.amount),
          reason: values.reason.trim(),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        const msg = data.error ?? "Gagal menambah saldo";
        adjustCreditForm.setError("root.serverError", { message: msg });
        notify.error(msg);
        return;
      }
      setCreditOpen(false);
      notify.success(`Saldo berhasil ditambah ${formatRupiah(values.amount)}`);
      router.refresh();
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Terjadi kesalahan jaringan";
      adjustCreditForm.setError("root.serverError", { message: msg });
      notify.error(msg);
    }
  }

  async function handleExtendPeriod(values: ExtendPeriodValues) {
    try {
      const res = await fetch(`/api/platform/tenants/${tenantId}/extend-period`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ days: Number(values.days) }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        const msg = data.error ?? "Gagal memperpanjang masa aktif";
        extendPeriodForm.setError("root.serverError", { message: msg });
        notify.error(msg);
        return;
      }
      setExtendOpen(false);
      notify.success(`Masa aktif diperpanjang ${values.days} hari`);
      router.refresh();
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Terjadi kesalahan jaringan";
      extendPeriodForm.setError("root.serverError", { message: msg });
      notify.error(msg);
    }
  }

  async function assignPlan(planId: string) {
    setPlanLoading(true);
    setActionError(null);
    try {
      const res = await fetch(`/api/platform/tenants/${tenantId}/plan`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ planId: planId || null }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error ?? "Gagal assign plan");
      const plan = planId ? initial.plans.find((p) => p.id === planId) : null;
      setTenant((t) => ({ ...t, planId: planId || null, planName: plan?.name ?? null }));
      notify.success(plan ? `Plan diubah ke ${plan.name}` : "Plan tenant dilepas");
      router.refresh();
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Terjadi kesalahan";
      setActionError(msg);
      notify.error(msg);
    } finally {
      setPlanLoading(false);
    }
  }

  async function setDelayEnabled(enabled: boolean) {
    setDelayLoading(true);
    setActionError(null);
    try {
      const res = await fetch(`/api/platform/tenants/${tenantId}/delay`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error ?? "Gagal mengubah config delay");
      setTenant((t) => ({ ...t, delayEnabled: enabled }));
      notify.success(enabled ? "Random delay diaktifkan" : "Random delay dinonaktifkan");
      router.refresh();
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Terjadi kesalahan";
      setActionError(msg);
      notify.error(msg);
    } finally {
      setDelayLoading(false);
    }
  }

  async function toggleAddon(
    key: "random_delay" | "remove_watermark",
    field: "delayAddonActive" | "watermarkAddonActive",
    active: boolean,
  ) {
    const setLoading = key === "random_delay" ? setDelayLoading : setWatermarkLoading;
    setLoading(true);
    setActionError(null);
    try {
      const res = await fetch(`/api/platform/tenants/${tenantId}/addons`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ key, active }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error ?? "Gagal mengubah addon");
      setTenant((t) => ({ ...t, [field]: active }));
      notify.success(active ? "Addon berhasil diaktifkan" : "Addon berhasil dicabut");
      router.refresh();
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Terjadi kesalahan";
      setActionError(msg);
      notify.error(msg);
    } finally {
      setLoading(false);
    }
  }

  async function handleAddUser(values: AddUserValues) {
    try {
      const res = await fetch(`/api/platform/tenants/${tenantId}/users`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: values.name.trim(),
          email: values.email.trim(),
          password: values.password,
          role: values.role,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { id?: string; error?: string };
      if (!res.ok) {
        const msg = data.error ?? "Gagal membuat user";
        addUserForm.setError("root.serverError", { message: msg });
        notify.error(msg);
        return;
      }
      setUsers((prev) => [
        ...prev,
        {
          id: String(data.id ?? ""),
          email: values.email.trim(),
          name: values.name.trim(),
          role: values.role,
        },
      ]);
      setTenant((t) => ({ ...t, users: t.users + 1 }));
      addUserForm.reset({ name: "", email: "", password: "", role: "member" });
      setAddUserOpen(false);
      notify.success(`Akun ${values.email.trim()} berhasil dibuat`);
      router.refresh();
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Terjadi kesalahan jaringan";
      addUserForm.setError("root.serverError", { message: msg });
      notify.error(msg);
    }
  }

  async function handleEditUser(values: EditUserValues) {
    if (!editingUser) return;
    try {
      const res = await fetch(`/api/platform/tenants/${tenantId}/users/${editingUser.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: values.name.trim(),
          role: values.role,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        user?: UserRow;
        error?: string;
      };
      if (!res.ok) {
        const msg = data.error ?? "Gagal memperbarui user";
        editUserForm.setError("root.serverError", { message: msg });
        notify.error(msg);
        return;
      }
      setUsers((prev) =>
        prev.map((u) =>
          u.id === editingUser.id
            ? {
                ...u,
                name: data.user?.name ?? values.name.trim(),
                role: data.user?.role ?? values.role,
              }
            : u,
        ),
      );
      setEditingUser(null);
      notify.success("User berhasil diperbarui");
      router.refresh();
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Terjadi kesalahan jaringan";
      editUserForm.setError("root.serverError", { message: msg });
      notify.error(msg);
    }
  }

  async function handleResetPassword(values: ResetPasswordValues) {
    if (!resetPwUser) return;
    try {
      const res = await fetch(`/api/platform/users/${resetPwUser.id}/password`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: values.password }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        const msg = data.error ?? "Gagal reset password";
        resetPwForm.setError("root.serverError", { message: msg });
        notify.error(msg);
        return;
      }
      resetPwForm.reset({ password: "" });
      setResetPwUser(null);
      notify.success(`Password ${resetPwUser.email} berhasil direset`);
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Terjadi kesalahan jaringan";
      resetPwForm.setError("root.serverError", { message: msg });
      notify.error(msg);
    }
  }

  const handleDeleteUser = useCallback(
    async (target: UserRow) => {
      const res = await fetch(`/api/platform/tenants/${tenantId}/users/${target.id}`, {
        method: "DELETE",
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        throw new Error(data.error ?? "Gagal menghapus user");
      }
      setUsers((prev) => prev.filter((u) => u.id !== target.id));
      setTenant((t) => ({ ...t, users: Math.max(0, t.users - 1) }));
      notify.success(`User ${target.email} berhasil dihapus`);
      router.refresh();
    },
    [router, tenantId],
  );

  async function createRetentionRequest(e: React.FormEvent) {
    e.preventDefault();
    setRetentionError(null);
    setRSubmitLoading(true);
    try {
      const res = await fetch(`/api/platform/tenants/${tenantId}/retention`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          requestedBy: rRequestedBy.trim(),
          reason: rReason.trim(),
          retentionDays: Number(rDays),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error ?? "Gagal mencatat permintaan");
      notify.success("Permintaan tercatat (status menunggu persetujuan)");
      setRRequestedBy("");
      setRReason("");
      setRDays("60");
      await loadRetention();
      router.refresh();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Terjadi kesalahan";
      setRetentionError(msg);
      notify.error(msg);
    } finally {
      setRSubmitLoading(false);
    }
  }

  async function handleRetentionDecision() {
    if (!retentionDecision) return;
    const { row, action } = retentionDecision;
    const res = await fetch(`/api/platform/tenants/${tenantId}/retention/${row.id}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action }),
    });
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) throw new Error(data.error ?? "Gagal memproses permintaan");
    notify.success(
      action === "approve"
        ? "Permintaan disetujui — retensi tenant diperbarui"
        : "Permintaan ditolak — retensi tenant tidak berubah",
    );
    setRetentionDecision(null);
    await loadRetention();
    router.refresh();
  }

  // --- Columns ---

  const retentionColumns = useMemo<DataTableColumnDef<RetentionRequestRow>[]>(
    () => [
      {
        id: "requestedBy",
        accessorKey: "requestedBy",
        meta: { exportHeader: "Pemohon" },
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title="Pemohon" />
        ),
        cell: ({ row }) => (
          <div>
            <p className="font-medium text-fg">{row.original.requestedBy}</p>
            <p className="font-mono text-xs text-fg-muted">
              {formatDate(row.original.createdAt)}
            </p>
          </div>
        ),
      },
      {
        id: "reason",
        accessorKey: "reason",
        meta: { exportHeader: "Alasan" },
        header: "Alasan",
        cell: ({ row }) => (
          <span className="line-clamp-2 max-w-[28ch] text-fg-muted">
            {row.original.reason}
          </span>
        ),
      },
      {
        id: "retentionDays",
        accessorKey: "retentionDays",
        meta: { numeric: true, align: "right", exportHeader: "Hari" },
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title="Hari" align="right" />
        ),
        cell: ({ row }) => (
          <span className="text-fg">{formatNumber(row.original.retentionDays)}</span>
        ),
      },
      {
        id: "status",
        accessorKey: "status",
        meta: { exportHeader: "Status" },
        header: "Status",
        cell: ({ row }) => (
          <div className="flex flex-wrap items-center gap-1.5">
            <StatusBadge domain="retentionStatus" value={row.original.status} />
            {row.original.approvedBy ? (
              <span className="text-[11px] text-fg-muted">{row.original.approvedBy}</span>
            ) : null}
          </div>
        ),
      },
      {
        id: "actions",
        enableSorting: false,
        enableHiding: false,
        meta: { exportable: false, align: "right" },
        header: () => <span className="sr-only">Aksi</span>,
        cell: ({ row }) =>
          row.original.status === "pending" ? (
            <DataTableRowActions
              actions={[
                {
                  label: "Setujui",
                  icon: <CheckCircle size={15} weight="bold" aria-hidden="true" />,
                  tone: "accent",
                  onClick: () =>
                    setRetentionDecision({ row: row.original, action: "approve" }),
                },
                {
                  label: "Tolak",
                  icon: <XCircle size={15} weight="bold" aria-hidden="true" />,
                  tone: "danger",
                  onClick: () =>
                    setRetentionDecision({ row: row.original, action: "reject" }),
                },
              ]}
            />
          ) : null,
      },
    ],
    [],
  );

  const userColumns = useMemo<DataTableColumnDef<UserRow>[]>(
    () => [
      {
        id: "name",
        accessorKey: "name",
        meta: { sticky: true, exportHeader: "Nama" },
        header: ({ column }) => <DataTableColumnHeader column={column} title="Nama" />,
        cell: ({ row }) => <span className="font-medium text-fg">{row.original.name}</span>,
      },
      {
        id: "email",
        accessorKey: "email",
        meta: { exportHeader: "Email" },
        header: ({ column }) => <DataTableColumnHeader column={column} title="Email" />,
        cell: ({ row }) => (
          <span className="font-mono text-xs text-fg-muted">{row.original.email}</span>
        ),
      },
      {
        id: "role",
        accessorKey: "role",
        meta: { exportHeader: "Role" },
        header: ({ column }) => <DataTableColumnHeader column={column} title="Role" />,
        cell: ({ row }) => <StatusBadge domain="agentRole" value={row.original.role} />,
      },
      {
        id: "actions",
        enableSorting: false,
        enableHiding: false,
        meta: { exportable: false, align: "right" },
        header: () => <span className="sr-only">Aksi</span>,
        cell: ({ row }) => {
          const u = row.original;
          return (
            <DataTableRowActions
              actions={[
                {
                  label: "Edit",
                  ariaLabel: `Edit user ${u.email}`,
                  icon: <PencilSimple size={15} weight="bold" aria-hidden="true" />,
                  onClick: () => {
                    editUserForm.reset({
                      name: u.name,
                      role:
                        u.role === "owner" || u.role === "tenant_admin"
                          ? u.role
                          : "member",
                    });
                    setEditingUser(u);
                  },
                },
                {
                  label: "Reset PW",
                  ariaLabel: `Reset password ${u.email}`,
                  icon: <Key size={15} weight="bold" aria-hidden="true" />,
                  onClick: () => {
                    resetPwForm.reset({ password: "" });
                    setResetPwUser(u);
                  },
                },
                {
                  label: "Hapus user",
                  ariaLabel: `Hapus user ${u.email}`,
                  icon: <Trash size={15} weight="bold" aria-hidden="true" />,
                  tone: "danger",
                  holdToConfirm: true,
                  overflowOnly: true,
                  onClick: () => handleDeleteUser(u),
                },
              ]}
            />
          );
        },
      },
    ],
    [editUserForm, handleDeleteUser, resetPwForm],
  );

  // Derived states
  const archived = Boolean(tenant.archivedAt);
  const suspended = Boolean(tenant.suspendedAt);
  const tenantStatus: "archived" | "suspended" | "active" = archived
    ? "archived"
    : suspended
      ? "suspended"
      : "active";

  const quota = tenant.planId ? initial.plans.find((p) => p.id === tenant.planId) : null;
  const delayIncludedByPlan = Boolean(quota?.includesDelay);
  const delayEntitled = delayIncludedByPlan || tenant.delayAddonActive;

  return (
    <div className="mt-6 space-y-6">
      {/* Header + status + actions */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="font-mono text-xs uppercase tracking-[0.2em] text-emerald-700">
            Tenant
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <h1 className="font-display text-3xl font-semibold leading-tight tracking-tight md:text-4xl">
              {tenant.name}
            </h1>
            <StatusBadge domain="tenantStatus" value={tenantStatus} />
            <span
              className={`rounded-full border px-2.5 py-0.5 text-xs font-medium ${
                tenant.catalogScope === "campus"
                  ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                  : "border-line bg-surface-2 text-fg-muted"
              }`}
            >
              {tenant.catalogScope === "campus" ? "Universitas / Kampus" : "UMKM / Umum"}
            </span>
          </div>
          <p className="mt-1 text-sm text-fg-muted">
            Dibuat {formatDate(tenant.createdAt)}
            {tenant.archivedAt ? ` · Diarsipkan ${formatDate(tenant.archivedAt)}` : ""}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              editTenantForm.reset({
                name: tenant.name,
                catalogScope: tenant.catalogScope === "campus" ? "campus" : "umkm",
              });
              setEditTenantOpen(true);
            }}
          >
            <PencilSimple size={14} weight="bold" aria-hidden="true" />
            Edit Profil
          </Button>
          <Button
            variant="outline"
            size="sm"
            loading={impersonateLoading}
            onClick={() => void handleImpersonate()}
            className="border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100"
          >
            <UserSwitch size={15} weight="bold" aria-hidden="true" />
            Impersonate
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              adjustCreditForm.reset({ amount: 50000, reason: "Topup manual superadmin" });
              setCreditOpen(true);
            }}
          >
            <Coins size={15} weight="bold" aria-hidden="true" />
            Tambah Saldo
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              extendPeriodForm.reset({ days: 30 });
              setExtendOpen(true);
            }}
          >
            <CalendarPlus size={15} weight="bold" aria-hidden="true" />
            Perpanjang Aktif
          </Button>
          <Button
            variant={suspended ? "primary" : "danger"}
            size="sm"
            disabled={archived}
            onClick={() => setStatusConfirmOpen(true)}
          >
            {suspended ? "Aktifkan" : "Suspend"}
          </Button>
          {!archived ? (
            <Button
              variant="outline"
              size="sm"
              className="border-rose-200 text-rose-700 hover:bg-rose-50 hover:text-rose-800"
              onClick={() => setArchiveOpen(true)}
            >
              <Archive size={14} weight="bold" aria-hidden="true" />
              Arsipkan
            </Button>
          ) : null}
        </div>
      </div>

      {actionError ? <ErrorBanner message={actionError} /> : null}

      {/* Statistik */}
      <div className="grid gap-4 sm:grid-cols-3">
        {[
          { label: "Device", value: tenant.devices },
          { label: "User", value: tenant.users },
          { label: "Pesan", value: tenant.messages },
        ].map((s) => (
          <div key={s.label} className="rounded-2xl border border-line bg-surface p-5">
            <p className="text-sm font-medium text-fg-muted">{s.label}</p>
            <p className="bk-tabular mt-1 font-display text-3xl font-semibold tracking-tight">
              {formatNumber(s.value)}
            </p>
          </div>
        ))}
      </div>

      {/* Plan */}
      <div className="rounded-2xl border border-line bg-surface p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="font-mono text-xs uppercase tracking-[0.2em] text-emerald-700">Plan</p>
            <p className="mt-1 text-sm text-fg">
              {tenant.planName ?? "Tanpa plan (tanpa kuota)"}
              {quota ? (
                <span className="ml-2 font-mono text-xs text-fg-muted">
                  {formatNumber(quota.maxDevices)} device · {formatNumber(quota.maxUsers)} user ·{" "}
                  {quota.maxMessagesPerMonth === null
                    ? "pesan unlimited"
                    : `${formatNumber(quota.maxMessagesPerMonth)} pesan/bulan`}
                </span>
              ) : null}
            </p>
          </div>
          <Select
            aria-label="Pilih plan tenant"
            value={tenant.planId ?? ""}
            disabled={planLoading}
            onChange={(e) => void assignPlan(e.target.value)}
            className="w-auto min-w-[220px]"
          >
            <option value="">Tanpa plan</option>
            {initial.plans.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} — {p.priceDisplay}
              </option>
            ))}
          </Select>
        </div>
      </div>

      {/* Random Delay (Anti-Spam) */}
      <div className="rounded-2xl border border-line bg-surface p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="font-mono text-xs uppercase tracking-[0.2em] text-emerald-700">
              Random Delay (Anti-Spam)
            </p>
            <p className="mt-1 max-w-[52ch] text-sm leading-relaxed text-fg-muted">
              Delay acak 3–10 detik sebelum kirim pesan keluar — mencegah deteksi spam. Waktu
              trigger &amp; kirim tercatat di riwayat pesan untuk analitik.
            </p>
          </div>
          <span
            className={`rounded-full border px-3 py-1 text-xs font-medium ${
              delayEntitled
                ? "border-accent/25 bg-accent/10 text-emerald-700"
                : "border-line-soft bg-surface-2 text-fg-muted"
            }`}
          >
            {delayIncludedByPlan
              ? `Termasuk plan ${quota?.name ?? ""}`
              : tenant.delayAddonActive
                ? "Addon aktif"
                : "Belum tersedia"}
          </span>
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-4">
          <Switch
            checked={tenant.delayEnabled}
            onChange={(next) => void setDelayEnabled(next)}
            label="Aktifkan random delay"
            disabled={!delayEntitled || delayLoading}
          />
          <span className="text-sm text-fg-muted">
            {tenant.delayEnabled ? "Delay aktif (3–10 dtk acak)" : "Delay nonaktif"}
          </span>
          {!delayEntitled ? (
            <span className="text-xs text-fg-muted">
              Tenant belum berhak — berikan addon di bawah.
            </span>
          ) : null}
          <Button
            variant={tenant.delayAddonActive ? "danger" : "outline"}
            size="sm"
            loading={delayLoading}
            className="ml-auto"
            onClick={() =>
              void toggleAddon("random_delay", "delayAddonActive", !tenant.delayAddonActive)
            }
          >
            {tenant.delayAddonActive ? "Cabut addon" : "Berikan addon (random delay)"}
          </Button>
        </div>
      </div>

      {/* Hapus Watermark */}
      <div className="rounded-2xl border border-line bg-surface p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="font-mono text-xs uppercase tracking-[0.2em] text-emerald-700">
              Hapus Watermark
            </p>
            <p className="mt-1 max-w-[52ch] text-sm leading-relaxed text-fg-muted">
              Footnote iklan platform otomatis ditambahkan di akhir setiap pesan keluar melalui
              PintaSend (teks maupun caption media). Dengan addon ini, footnote dihapus dari
              semua pesan tenant.
            </p>
          </div>
          <span
            className={`rounded-full border px-3 py-1 text-xs font-medium ${
              tenant.watermarkAddonActive
                ? "border-accent/25 bg-accent/10 text-emerald-700"
                : "border-line-soft bg-surface-2 text-fg-muted"
            }`}
          >
            {tenant.watermarkAddonActive
              ? "Addon aktif — tanpa footnote"
              : "Watermark aktif di tiap pesan"}
          </span>
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-4">
          <Button
            variant={tenant.watermarkAddonActive ? "danger" : "outline"}
            size="sm"
            loading={watermarkLoading}
            onClick={() =>
              void toggleAddon(
                "remove_watermark",
                "watermarkAddonActive",
                !tenant.watermarkAddonActive,
              )
            }
          >
            {tenant.watermarkAddonActive ? "Cabut addon" : "Berikan addon (hapus watermark)"}
          </Button>
        </div>
      </div>

      {/* Retensi Pesan (auto-load on mount) */}
      <div className="rounded-2xl border border-line bg-surface p-6 space-y-5">
        <div>
          <p className="font-mono text-xs uppercase tracking-[0.2em] text-emerald-700">
            Retensi Pesan
          </p>
          <p className="mt-1 max-w-[60ch] text-sm leading-relaxed text-fg-muted">
            Pesan &amp; log pengiriman dihapus otomatis setelah jangka waktu ini (kebijakan
            default 30 hari). Tenant dapat meminta penyimpanan lebih lama secara tertulis —
            permintaan harus disetujui di sini.
          </p>
        </div>

        {retention ? (
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="rounded-xl border border-line-soft bg-surface-2 p-4">
              <p className="text-xs font-medium text-fg-muted">Retensi efektif</p>
              <p className="bk-tabular mt-1 font-display text-2xl font-semibold">
                {formatNumber(retention.retentionDays)} hari
              </p>
            </div>
            <div className="rounded-xl border border-line-soft bg-surface-2 p-4">
              <p className="text-xs font-medium text-fg-muted">Default kebijakan</p>
              <p className="bk-tabular mt-1 font-display text-2xl font-semibold">
                {formatNumber(retention.defaultRetentionDays)} hari
              </p>
            </div>
            <div className="rounded-xl border border-line-soft bg-surface-2 p-4">
              <p className="text-xs font-medium text-fg-muted">Maks. perpanjangan</p>
              <p className="bk-tabular mt-1 font-display text-2xl font-semibold">
                {formatNumber(retention.maxRetentionDays)} hari
              </p>
            </div>
          </div>
        ) : null}

        {retention ? (
          <form
            onSubmit={(e) => void createRetentionRequest(e)}
            className="grid gap-3 rounded-xl border border-line-soft bg-surface-2 p-4 md:grid-cols-[1fr_140px_auto]"
          >
            <Field label="Pemohon (nama/email tenant)" htmlFor="r-requested-by" required>
              <Input
                id="r-requested-by"
                value={rRequestedBy}
                onChange={(e) => setRRequestedBy(e.target.value)}
                placeholder="mis. owner@toko.example.com"
                required
              />
            </Field>
            <Field label="Hari" htmlFor="r-days" required>
              <Input
                id="r-days"
                type="number"
                min={retention.defaultRetentionDays}
                max={retention.maxRetentionDays}
                value={rDays}
                onChange={(e) => setRDays(e.target.value)}
                required
              />
            </Field>
            <div className="flex items-end">
              <Button type="submit" loading={rSubmitLoading}>
                Catat permintaan
              </Button>
            </div>
            <div className="md:col-span-3">
              <Field
                label="Instruksi tertulis / alasan (referensi surat, email, atau kontrak)"
                htmlFor="r-reason"
                required
              >
                <Textarea
                  id="r-reason"
                  value={rReason}
                  onChange={(e) => setRReason(e.target.value)}
                  rows={2}
                  placeholder="mis. Arsip layanan pelanggan 6 bulan sesuai kontrak No. …"
                  required
                />
              </Field>
            </div>
          </form>
        ) : null}

        <DataTable<RetentionRequestRow>
          tableId="platform-tenant-retention"
          mode="client"
          data={retention?.requests ?? []}
          columns={retentionColumns}
          getRowId={(r) => r.id}
          exportFilename={`pintasend-retention-${tenantId}`}
          loading={retentionLoading}
          error={retentionError}
          onRetry={() => void loadRetention()}
          onRefresh={() => void loadRetention()}
          lastUpdated={retentionLastUpdated}
          searchPlaceholder="Cari pemohon atau alasan…"
          emptyTitle="Belum ada permintaan retensi"
          emptyDescription="Permintaan perpanjangan retensi tertulis tenant akan muncul di sini."
          pageSizeOptions={[5, 10, 20]}
        />
      </div>

      {/* Users */}
      <div className="rounded-2xl border border-line bg-surface p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="font-mono text-xs uppercase tracking-[0.2em] text-emerald-700">
              Pengguna
            </p>
            <p className="mt-1 text-sm text-fg-muted">
              Kelola akun pengguna dan hak akses untuk tenant ini.
              {initial.userTotal > 100 ? " (Menampilkan 100 user pertama.)" : ""}
            </p>
          </div>
          <Button
            variant="primary"
            size="sm"
            onClick={() => {
              addUserForm.reset({ name: "", email: "", password: "", role: "member" });
              setAddUserOpen(true);
            }}
          >
            <Plus size={14} weight="bold" aria-hidden="true" />
            Tambah User
          </Button>
        </div>

        <DataTable<UserRow>
          tableId="platform-tenant-users"
          mode="client"
          data={users}
          columns={userColumns}
          getRowId={(u) => u.id}
          exportFilename={`pintasend-tenant-users-${tenantId}`}
          searchPlaceholder="Cari nama atau email user…"
          emptyTitle="Belum ada pengguna"
          emptyDescription="Tambahkan pengguna baru untuk tenant ini."
          pageSizeOptions={[10, 20, 50]}
          renderMobileCard={(u) => (
            <div className="space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-medium text-fg">{u.name}</p>
                  <p className="truncate font-mono text-xs text-fg-muted">{u.email}</p>
                </div>
                <StatusBadge domain="agentRole" value={u.role} />
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    editUserForm.reset({
                      name: u.name,
                      role:
                        u.role === "owner" || u.role === "tenant_admin"
                          ? u.role
                          : "member",
                    });
                    setEditingUser(u);
                  }}
                >
                  Edit
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    resetPwForm.reset({ password: "" });
                    setResetPwUser(u);
                  }}
                >
                  Reset PW
                </Button>
                <HoldToDeleteButton
                  variant="danger"
                  size="sm"
                  label={`Hapus user ${u.email}`}
                  onDelete={() => handleDeleteUser(u)}
                >
                  Hapus
                </HoldToDeleteButton>
              </div>
            </div>
          )}
        />
      </div>

      {/* Demo Persona Switcher + Platform-scoped NalaNiaga integration */}
      <DemoPersonaSwitcherCard
        apiBasePath={`/api/platform/tenants/${tenantId}/demo-persona`}
        switchPath={`/api/platform/tenants/${tenantId}/demo-persona`}
        nalaniagaBasePath={`/api/platform/tenants/${tenantId}/integrations/nalaniaga`}
      />

      {/* --- Dialogs --- */}

      <FormDialog
        open={editTenantOpen}
        onOpenChange={setEditTenantOpen}
        form={editTenantForm}
        title="Edit Profil Tenant"
        description="Perubahan nama dan tipe instansi menentukan katalog paket yang tampil di halaman /langganan tenant."
        submitLabel="Simpan Perubahan"
        onSubmit={handleEditTenant}
      >
        <FormField name="name" label="Nama Tenant" htmlFor="edit-tenant-name" required>
          <FormInput name="name" id="edit-tenant-name" placeholder="Nama tenant" />
        </FormField>
        <FormField name="catalogScope" label="Tipe Instansi / Katalog" htmlFor="edit-tenant-scope" required>
          <FormSelect
            name="catalogScope"
            id="edit-tenant-scope"
            options={[
              { value: "umkm", label: "UMKM / Bisnis Umum" },
              { value: "campus", label: "Universitas / Kampus" },
            ]}
          />
        </FormField>
        {editTenantForm.formState.errors.root?.serverError?.message ? (
          <ErrorBanner message={editTenantForm.formState.errors.root.serverError.message} />
        ) : null}
      </FormDialog>

      <ConfirmDialog
        open={archiveOpen}
        onOpenChange={setArchiveOpen}
        title="Arsipkan Tenant?"
        description={`Tenant "${tenant.name}" akan diarsipkan secara lunak (soft-archive). Data tetap tersimpan, namun ditandai sebagai diarsipkan.`}
        confirmLabel="Arsipkan Tenant"
        tone="danger"
        requireConfirmText={tenant.name}
        onConfirm={handleArchiveTenant}
      />

      <ConfirmDialog
        open={statusConfirmOpen}
        onOpenChange={setStatusConfirmOpen}
        title={suspended ? "Aktifkan kembali tenant?" : "Tangguhkan (Suspend) tenant?"}
        description={
          suspended
            ? `Tenant "${tenant.name}" akan diaktifkan kembali dan dapat login serta mengakses API.`
            : `Yakin suspend tenant "${tenant.name}"? Login dan API key langsung diblokir.`
        }
        confirmLabel={suspended ? "Aktifkan" : "Suspend"}
        tone={suspended ? "default" : "danger"}
        onConfirm={handleToggleStatus}
      />

      <FormDialog
        open={creditOpen}
        onOpenChange={setCreditOpen}
        form={adjustCreditForm}
        title="Tambah Saldo Tenant"
        description={`Tambahkan saldo kredit manual ke "${tenant.name}".`}
        submitLabel="Tambah Saldo"
        onSubmit={handleAdjustCredit}
      >
        <FormField name="amount" label="Nominal (Rp)" htmlFor="credit-amount" required>
          <FormInput
            name="amount"
            id="credit-amount"
            type="number"
            min={1}
            step={1}
            placeholder="50000"
          />
        </FormField>
        <FormField name="reason" label="Alasan Penyesuaian" htmlFor="credit-reason" required>
          <FormInput
            name="reason"
            id="credit-reason"
            placeholder="Topup manual superadmin"
          />
        </FormField>
        {adjustCreditForm.formState.errors.root?.serverError?.message ? (
          <ErrorBanner message={adjustCreditForm.formState.errors.root.serverError.message} />
        ) : null}
      </FormDialog>

      <FormDialog
        open={extendOpen}
        onOpenChange={setExtendOpen}
        form={extendPeriodForm}
        title="Perpanjang Masa Aktif"
        description={`Perpanjang masa aktif langganan untuk "${tenant.name}".`}
        submitLabel="Perpanjang"
        onSubmit={handleExtendPeriod}
      >
        <FormField name="days" label="Jumlah Hari" htmlFor="extend-days" required>
          <FormInput
            name="days"
            id="extend-days"
            type="number"
            min={1}
            max={3650}
            step={1}
            placeholder="30"
          />
        </FormField>
        {extendPeriodForm.formState.errors.root?.serverError?.message ? (
          <ErrorBanner message={extendPeriodForm.formState.errors.root.serverError.message} />
        ) : null}
      </FormDialog>

      <FormDialog
        open={addUserOpen}
        onOpenChange={setAddUserOpen}
        form={addUserForm}
        title="Tambah Pengguna"
        description={`Buat akun pengguna baru di dalam tenant "${tenant.name}".`}
        submitLabel="Buat User"
        onSubmit={handleAddUser}
      >
        <FormField name="name" label="Nama" htmlFor="add-user-name" required>
          <FormInput name="name" id="add-user-name" placeholder="mis. Kasir Toko" />
        </FormField>
        <FormField name="email" label="Email" htmlFor="add-user-email" required>
          <FormInput
            name="email"
            id="add-user-email"
            type="email"
            placeholder="nama@email.com"
          />
        </FormField>
        <FormField
          name="password"
          label="Password"
          htmlFor="add-user-password"
          required
          hint="Minimal 8 karakter."
        >
          <FormInput
            name="password"
            id="add-user-password"
            type="password"
            placeholder="Min. 8 karakter"
          />
        </FormField>
        <FormField name="role" label="Role" htmlFor="add-user-role" required>
          <FormSelect
            name="role"
            id="add-user-role"
            options={[
              { value: "member", label: "Anggota (member)" },
              { value: "tenant_admin", label: "Admin Tenant (tenant_admin)" },
              { value: "owner", label: "Owner (owner)" },
            ]}
          />
        </FormField>
        {addUserForm.formState.errors.root?.serverError?.message ? (
          <ErrorBanner message={addUserForm.formState.errors.root.serverError.message} />
        ) : null}
      </FormDialog>

      <FormDialog
        open={Boolean(editingUser)}
        onOpenChange={(open) => {
          if (!open) setEditingUser(null);
        }}
        form={editUserForm}
        title="Edit Pengguna"
        description={editingUser ? `Perbarui profil dan role untuk ${editingUser.email}.` : ""}
        submitLabel="Simpan Perubahan"
        onSubmit={handleEditUser}
      >
        <FormField name="name" label="Nama" htmlFor="edit-user-name" required>
          <FormInput name="name" id="edit-user-name" placeholder="Nama user" />
        </FormField>
        <FormField name="role" label="Role" htmlFor="edit-user-role" required>
          <FormSelect
            name="role"
            id="edit-user-role"
            options={[
              { value: "member", label: "Anggota (member)" },
              { value: "tenant_admin", label: "Admin Tenant (tenant_admin)" },
              { value: "owner", label: "Owner (owner)" },
            ]}
          />
        </FormField>
        {editUserForm.formState.errors.root?.serverError?.message ? (
          <ErrorBanner message={editUserForm.formState.errors.root.serverError.message} />
        ) : null}
      </FormDialog>

      <FormDialog
        open={Boolean(resetPwUser)}
        onOpenChange={(open) => {
          if (!open) setResetPwUser(null);
        }}
        form={resetPwForm}
        title="Reset Password"
        description={
          resetPwUser ? `Masukkan password baru untuk ${resetPwUser.email}.` : ""
        }
        submitLabel="Simpan Password"
        onSubmit={handleResetPassword}
      >
        <FormField
          name="password"
          label="Password Baru"
          htmlFor="reset-pw-input"
          required
          hint="Minimal 8 karakter."
        >
          <FormInput
            name="password"
            id="reset-pw-input"
            type="password"
            placeholder="Min. 8 karakter"
            autoComplete="new-password"
          />
        </FormField>
        {resetPwForm.formState.errors.root?.serverError?.message ? (
          <ErrorBanner message={resetPwForm.formState.errors.root.serverError.message} />
        ) : null}
      </FormDialog>


      <ConfirmDialog
        open={Boolean(retentionDecision)}
        onOpenChange={(open) => {
          if (!open) setRetentionDecision(null);
        }}
        title={
          retentionDecision?.action === "approve"
            ? "Setujui perpanjangan retensi?"
            : "Tolak perpanjangan retensi?"
        }
        description={
          retentionDecision
            ? retentionDecision.action === "approve"
              ? `Nilai retensi tenant akan langsung diperbarui menjadi ${retentionDecision.row.retentionDays} hari sesuai permintaan ${retentionDecision.row.requestedBy}.`
              : `Permintaan dari ${retentionDecision.row.requestedBy} akan ditolak dan retensi tenant tidak berubah.`
            : ""
        }
        confirmLabel={retentionDecision?.action === "approve" ? "Setujui" : "Tolak"}
        tone={retentionDecision?.action === "approve" ? "default" : "danger"}
        onConfirm={handleRetentionDecision}
      />
    </div>
  );
}
