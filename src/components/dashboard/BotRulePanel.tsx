"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { z } from "zod";
import {
  Plus,
  Trash,
  Robot,
  PencilSimple,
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
  FormSwitch,
  FormTextarea,
  zodResolver,
} from "@/components/form";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { notify } from "@/lib/notify";
import type { BadgeTone } from "@/lib/statusMeta";

interface BotRule {
  id: string;
  name: string;
  keyword: string;
  matchType: "exact" | "contains" | "starts_with";
  response: string;
  action?: "reply" | "assign_team";
  teamId?: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

interface TeamOption {
  id: string;
  name: string;
}

const MATCH_TYPE_META: Record<string, { label: string; tone: BadgeTone }> = {
  exact: { label: "Cocok persis", tone: "info" },
  contains: { label: "Mengandung kata", tone: "warning" },
  starts_with: { label: "Diawali", tone: "accent" },
  startsWith: { label: "Diawali", tone: "accent" },
  regex: { label: "Pola Regex", tone: "neutral" },
};

function getMatchTypeMeta(matchType: string): { label: string; tone: BadgeTone } {
  return MATCH_TYPE_META[matchType] ?? { label: matchType, tone: "neutral" };
}

const botRuleSchema = z
  .object({
    name: z.string().trim().min(1, "Nama rule wajib diisi").max(120, "Nama maksimal 120 karakter"),
    keyword: z
      .string()
      .trim()
      .min(1, "Keyword wajib diisi")
      .max(200, "Keyword maksimal 200 karakter"),
    matchType: z.enum(["exact", "contains", "starts_with"]),
    action: z.enum(["reply", "assign_team"]),
    teamId: z.string(),
    response: z.string().max(4000, "Balasan maksimal 4.000 karakter"),
    isActive: z.boolean(),
  })
  .superRefine((val, ctx) => {
    if (val.action === "reply" && !val.response.trim()) {
      ctx.addIssue({
        code: "custom",
        path: ["response"],
        message: "Pesan balasan wajib diisi untuk aksi balas otomatis.",
      });
    }
    if (val.action === "assign_team" && !val.teamId.trim()) {
      ctx.addIssue({
        code: "custom",
        path: ["teamId"],
        message: "Pilih tim tujuan terlebih dahulu.",
      });
    }
  });

type BotRuleFormValues = z.infer<typeof botRuleSchema>;

const EMPTY_FORM_VALUES: BotRuleFormValues = {
  name: "",
  keyword: "",
  matchType: "exact",
  action: "reply",
  teamId: "",
  response: "",
  isActive: true,
};

export function BotRulePanel({ initialRules = [] }: { initialRules?: BotRule[] }) {
  const [rules, setRules] = useState<BotRule[]>(initialRules);
  const [teams, setTeams] = useState<TeamOption[]>([]);
  const [loading, setLoading] = useState(initialRules.length === 0);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingRule, setEditingRule] = useState<BotRule | null>(null);
  const [deletingRule, setDeletingRule] = useState<BotRule | null>(null);

  const form = useForm<BotRuleFormValues>({
    resolver: zodResolver(botRuleSchema),
    defaultValues: EMPTY_FORM_VALUES,
  });

  const watchedAction = useWatch({ control: form.control, name: "action" });

  const loadRules = useCallback(async () => {
    try {
      const res = await fetch("/api/bot/rules");
      const data = (await res.json().catch(() => ({}))) as {
        rules?: BotRule[];
        teams?: TeamOption[];
        error?: string;
      };
      if (!res.ok) throw new Error(data.error ?? "Gagal memuat daftar bot rules");
      setRules(Array.isArray(data.rules) ? data.rules : []);
      setTeams(Array.isArray(data.teams) ? data.teams : []);
      setError(null);
      setLastUpdated(new Date());
    } catch (e) {
      const message = e instanceof Error ? e.message : "Gagal memuat daftar bot rules";
      setError(message);
      notify.error(message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => {
      void loadRules();
    }, 0);
    return () => clearTimeout(t);
  }, [loadRules]);

  const openCreate = useCallback(() => {
    setEditingRule(null);
    form.reset(EMPTY_FORM_VALUES);
    setDialogOpen(true);
  }, [form]);

  const openEdit = useCallback(
    (rule: BotRule) => {
      setEditingRule(rule);
      form.reset({
        name: rule.name,
        keyword: rule.keyword,
        matchType: rule.matchType,
        action: rule.action === "assign_team" ? "assign_team" : "reply",
        teamId: rule.teamId ?? "",
        response: rule.response ?? "",
        isActive: rule.isActive,
      });
      setDialogOpen(true);
    },
    [form],
  );

  async function handleSubmit(values: BotRuleFormValues) {
    try {
      const payload = {
        name: values.name.trim(),
        keyword: values.keyword.trim(),
        matchType: values.matchType,
        response: values.response.trim(),
        action: values.action,
        teamId: values.action === "assign_team" ? values.teamId.trim() : null,
        isActive: values.isActive,
      };

      const url = editingRule ? `/api/bot/rules/${editingRule.id}` : "/api/bot/rules";
      const method = editingRule ? "PUT" : "POST";
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        throw new Error(
          data.error ?? (editingRule ? "Gagal memperbarui bot rule" : "Gagal membuat bot rule"),
        );
      }

      notify.success(editingRule ? "Bot rule diperbarui." : "Bot rule berhasil dibuat.");
      setDialogOpen(false);
      form.reset(EMPTY_FORM_VALUES);
      await loadRules();
    } catch (e) {
      notify.error(e instanceof Error ? e.message : "Gagal menyimpan bot rule");
    }
  }

  const toggleActive = useCallback(async (rule: BotRule) => {
    setTogglingId(rule.id);
    try {
      const res = await fetch(`/api/bot/rules/${rule.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isActive: !rule.isActive }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        throw new Error(data.error ?? "Gagal mengubah status rule");
      }
      setRules((prev) =>
        prev.map((r) => (r.id === rule.id ? { ...r, isActive: !r.isActive } : r)),
      );
      notify.success(rule.isActive ? "Bot rule dinonaktifkan." : "Bot rule diaktifkan.");
    } catch (e) {
      notify.error(e instanceof Error ? e.message : "Gagal mengubah status rule");
    } finally {
      setTogglingId(null);
    }
  }, []);

  async function confirmDelete() {
    if (!deletingRule) return;
    const res = await fetch(`/api/bot/rules/${deletingRule.id}`, { method: "DELETE" });
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      throw new Error(data.error ?? "Gagal menghapus bot rule");
    }
    setRules((prev) => prev.filter((r) => r.id !== deletingRule.id));
    setDeletingRule(null);
    notify.success("Bot rule berhasil dihapus.");
  }

  const teamNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const t of teams) map.set(t.id, t.name);
    return map;
  }, [teams]);

  const columns = useMemo<DataTableColumnDef<BotRule>[]>(
    () => [
      {
        id: "name",
        accessorKey: "name",
        header: ({ column }) => <DataTableColumnHeader column={column} title="Nama" />,
        meta: { exportHeader: "Nama Rule" },
        cell: ({ row }) => (
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent/10 text-accent-bright">
              <Robot size={16} weight="duotone" aria-hidden="true" />
            </div>
            <span className="max-w-[180px] truncate font-medium text-fg" title={row.original.name}>
              {row.original.name}
            </span>
          </div>
        ),
      },
      {
        id: "keyword",
        accessorKey: "keyword",
        header: ({ column }) => <DataTableColumnHeader column={column} title="Keyword" />,
        meta: { exportHeader: "Keyword" },
        cell: ({ row }) => (
          <span className="inline-flex items-center rounded-md border border-line bg-surface-2 px-2 py-0.5 font-mono text-xs text-fg">
            {row.original.keyword}
          </span>
        ),
      },
      {
        id: "matchType",
        accessorKey: "matchType",
        header: ({ column }) => <DataTableColumnHeader column={column} title="Tipe Cocok" />,
        meta: {
          exportHeader: "Tipe Cocok",
          exportValue: (row) => getMatchTypeMeta(row.matchType).label,
        },
        cell: ({ row }) => {
          const meta = getMatchTypeMeta(row.original.matchType);
          return <Badge tone={meta.tone}>{meta.label}</Badge>;
        },
      },
      {
        id: "response",
        accessorKey: "response",
        header: "Aksi & Balasan",
        enableSorting: false,
        meta: {
          exportHeader: "Aksi & Balasan",
          exportValue: (row) =>
            row.action === "assign_team"
              ? `Alihkan ke tim: ${teamNameById.get(row.teamId ?? "") ?? "(tim dihapus)"}${
                  row.response ? ` — ${row.response}` : ""
                }`
              : row.response,
        },
        cell: ({ row }) => {
          const rule = row.original;
          if (rule.action === "assign_team") {
            return (
              <div className="flex max-w-xs flex-col gap-1">
                <Badge tone="info" className="w-fit">
                  Alihkan ke tim: {teamNameById.get(rule.teamId ?? "") ?? "(tim dihapus)"}
                </Badge>
                {rule.response ? (
                  <span className="truncate text-xs text-fg-muted" title={rule.response}>
                    {rule.response}
                  </span>
                ) : null}
              </div>
            );
          }
          return (
            <span className="block max-w-xs truncate text-xs text-fg-muted" title={rule.response}>
              {rule.response || "—"}
            </span>
          );
        },
      },
      {
        id: "isActive",
        accessorKey: "isActive",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title="Status" align="center" />
        ),
        meta: {
          align: "center",
          exportHeader: "Status",
          exportValue: (row) => (row.isActive ? "Aktif" : "Nonaktif"),
        },
        cell: ({ row }) => {
          const rule = row.original;
          const busy = togglingId === rule.id;
          return (
            <button
              type="button"
              disabled={busy}
              onClick={() => void toggleActive(rule)}
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors disabled:opacity-50 ${
                rule.isActive
                  ? "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                  : "border-line bg-surface-2 text-fg-muted hover:bg-line/70"
              }`}
              title="Klik untuk ubah status aktif/nonaktif"
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  rule.isActive ? "bg-emerald-600" : "bg-fg-faint"
                }`}
              />
              <span>{rule.isActive ? "Aktif" : "Nonaktif"}</span>
            </button>
          );
        },
      },
      {
        id: "actions",
        header: "Aksi",
        enableSorting: false,
        enableHiding: false,
        meta: {
          align: "right",
          exportable: false,
        },
        cell: ({ row }) => {
          const rule = row.original;
          return (
            <div className="inline-flex items-center gap-1">
              <button
                type="button"
                onClick={() => openEdit(rule)}
                className="rounded-lg p-1.5 text-fg-muted transition-colors hover:bg-surface-2 hover:text-fg"
                title="Edit rule"
                aria-label={`Edit rule ${rule.name}`}
              >
                <PencilSimple size={16} aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => setDeletingRule(rule)}
                className="rounded-lg p-1.5 text-fg-muted transition-colors hover:bg-rose-50 hover:text-rose-600"
                title="Hapus rule"
                aria-label={`Hapus rule ${rule.name}`}
              >
                <Trash size={16} aria-hidden="true" />
              </button>
            </div>
          );
        },
      },
    ],
    [openEdit, teamNameById, toggleActive, togglingId],
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-surface p-5">
        <div>
          <h2 className="font-display text-base font-semibold tracking-tight text-fg">
            Rule Keyword Auto-Reply
          </h2>
          <p className="mt-0.5 text-xs text-fg-muted">
            Balas pesan otomatis atau alihkan percakapan ke tim berdasarkan kata kunci.
          </p>
        </div>
        <Button variant="primary" size="sm" onClick={openCreate}>
          <Plus size={14} weight="bold" aria-hidden="true" />
          Tambah Bot Rule
        </Button>
      </div>

      <DataTable
        tableId="bot-rules"
        mode="client"
        data={rules}
        columns={columns}
        getRowId={(row) => row.id}
        exportFilename="bot-rules"
        exportSheetName="Bot Rules"
        loading={loading}
        error={error}
        onRetry={() => void loadRules()}
        onRefresh={loadRules}
        lastUpdated={lastUpdated}
        searchPlaceholder="Cari nama, keyword, atau balasan..."
        emptyTitle="Belum ada aturan bot"
        emptyDescription="Buat aturan auto-reply pertama untuk merespons pesan masuk secara otomatis berdasarkan keyword."
        emptyAction={
          <Button variant="outline" size="sm" onClick={openCreate}>
            <Plus size={14} weight="bold" aria-hidden="true" />
            Buat Rule
          </Button>
        }
        renderMobileCard={(rule) => {
          const meta = getMatchTypeMeta(rule.matchType);
          return (
            <div className="space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate font-semibold text-fg">{rule.name}</p>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5">
                    <span className="inline-flex items-center rounded-md border border-line bg-surface-2 px-2 py-0.5 font-mono text-[11px] text-fg">
                      {rule.keyword}
                    </span>
                    <Badge tone={meta.tone}>{meta.label}</Badge>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={togglingId === rule.id}
                  onClick={() => void toggleActive(rule)}
                  className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium transition-colors disabled:opacity-50 ${
                    rule.isActive
                      ? "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                      : "border-line bg-surface-2 text-fg-muted hover:bg-line/70"
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      rule.isActive ? "bg-emerald-600" : "bg-fg-faint"
                    }`}
                  />
                  {rule.isActive ? "Aktif" : "Nonaktif"}
                </button>
              </div>
              {rule.action === "assign_team" ? (
                <Badge tone="info">
                  Alihkan ke tim: {teamNameById.get(rule.teamId ?? "") ?? "(tim dihapus)"}
                </Badge>
              ) : null}
              {rule.response ? (
                <p className="line-clamp-2 text-xs text-fg-muted">{rule.response}</p>
              ) : null}
              <div className="flex items-center justify-end gap-1.5 pt-1">
                <Button variant="outline" size="sm" onClick={() => openEdit(rule)}>
                  <PencilSimple size={13} aria-hidden="true" />
                  Edit
                </Button>
                <Button variant="ghost" size="sm" onClick={() => setDeletingRule(rule)}>
                  <Trash size={13} className="text-rose-600" aria-hidden="true" />
                  <span className="text-rose-600">Hapus</span>
                </Button>
              </div>
            </div>
          );
        }}
      />

      <FormDialog
        open={dialogOpen}
        onOpenChange={(open) => {
          setDialogOpen(open);
          if (!open) setEditingRule(null);
        }}
        form={form}
        title={editingRule ? "Edit Bot Rule" : "Tambah Bot Rule Baru"}
        description="Atur keyword otomatis dan pesan balasan untuk WhatsApp."
        size="lg"
        submitLabel={editingRule ? "Simpan Perubahan" : "Buat Rule"}
        onSubmit={handleSubmit}
      >
        <FormField name="name" label="Nama Rule" required htmlFor="bot-rule-name">
          <FormInput id="bot-rule-name" name="name" placeholder="Contoh: Info Jam Buka" />
        </FormField>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FormField name="keyword" label="Keyword / Kata Kunci" required htmlFor="bot-rule-keyword">
            <FormInput
              id="bot-rule-keyword"
              name="keyword"
              placeholder="Contoh: jam buka"
              className="font-mono"
            />
          </FormField>

          <FormField name="matchType" label="Tipe Cocok" required htmlFor="bot-rule-match-type">
            <FormSelect
              id="bot-rule-match-type"
              name="matchType"
              options={[
                { value: "exact", label: "Cocok persis" },
                { value: "contains", label: "Mengandung kata" },
                { value: "starts_with", label: "Diawali" },
              ]}
            />
          </FormField>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FormField name="action" label="Aksi" htmlFor="bot-rule-action">
            <FormSelect
              id="bot-rule-action"
              name="action"
              options={[
                { value: "reply", label: "Balas pesan otomatis" },
                { value: "assign_team", label: "Alihkan ke tim" },
              ]}
            />
          </FormField>

          {watchedAction === "assign_team" ? (
            <FormField
              name="teamId"
              label="Tim Tujuan"
              required
              htmlFor="bot-rule-team"
              hint={
                teams.length === 0 ? (
                  <span className="text-amber-800">
                    Belum ada tim. Buat tim di Pengaturan Inbox → Tim &amp; Routing.
                  </span>
                ) : undefined
              }
            >
              <FormSelect id="bot-rule-team" name="teamId">
                <option value="">Pilih tim...</option>
                {teams.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </FormSelect>
            </FormField>
          ) : null}
        </div>

        <FormField
          name="response"
          label="Response / Pesan Balasan"
          required={watchedAction === "reply"}
          htmlFor="bot-rule-response"
          hint={
            watchedAction === "assign_team"
              ? "Saat keyword cocok, percakapan dialihkan ke tim tujuan. Bila tim memakai round robin / least busy dan ada agen online, agen langsung ditugaskan dan bot dijeda."
              : undefined
          }
        >
          <FormTextarea
            id="bot-rule-response"
            name="response"
            rows={4}
            placeholder={
              watchedAction === "assign_team"
                ? "Opsional: pesan konfirmasi ke pelanggan sebelum dialihkan..."
                : "Tulis pesan balasan otomatis di sini..."
            }
          />
        </FormField>

        <div className="flex items-center gap-3 pt-1">
          <FormSwitch name="isActive" label="Aktifkan rule ini sekarang" size="sm" />
          <span className="text-sm font-medium text-fg">Aktifkan rule ini sekarang</span>
        </div>
      </FormDialog>

      <ConfirmDialog
        open={Boolean(deletingRule)}
        onOpenChange={(open) => {
          if (!open) setDeletingRule(null);
        }}
        title="Hapus aturan bot?"
        description={
          deletingRule
            ? `Aturan "${deletingRule.name}" dengan keyword "${deletingRule.keyword}" akan dihapus permanen.`
            : ""
        }
        confirmLabel="Hapus Rule"
        tone="danger"
        onConfirm={confirmDelete}
      />
    </div>
  );
}
