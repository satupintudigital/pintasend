"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { PencilSimple, SpinnerGap, Trash } from "@phosphor-icons/react";
import {
  DataTable,
  DataTableColumnHeader,
  type DataTableColumnDef,
} from "@/components/data-table";
import { FormDialog, FormField, FormInput, zodResolver } from "@/components/form";
import { StatusBadge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { ErrorBanner } from "@/components/ui/ErrorBanner";
import { Checkbox } from "@/components/ui/controls";
import { notify } from "@/lib/notify";

interface AgentItem {
  id: string;
  name: string | null;
  email: string;
  role: string;
  inboxScope?: string | null;
}

interface TeamMemberItem {
  userId: string;
  name: string | null;
  email: string;
  role: string;
  availability: string;
}

interface TeamItem {
  id: string;
  name: string;
  routingStrategy: string;
  lastAssignedUserId: string | null;
  members: TeamMemberItem[];
}

interface ChannelItem {
  id: string;
  type: string;
  name: string;
}

interface DaySchedule {
  enabled: boolean;
  open: string;
  close: string;
}

type Weekday = "1" | "2" | "3" | "4" | "5" | "6" | "7";

const DAY_KEYS: Weekday[] = ["1", "2", "3", "4", "5", "6", "7"];
const DAY_LABELS: Record<Weekday, string> = {
  "1": "Senin",
  "2": "Selasa",
  "3": "Rabu",
  "4": "Kamis",
  "5": "Jumat",
  "6": "Sabtu",
  "7": "Minggu",
};

const ROUTING_STRATEGY_LABELS: Record<string, string> = {
  manual: "Manual",
  round_robin: "Round robin",
  least_busy: "Least busy",
};

const renameTeamSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Nama tim wajib diisi")
    .max(100, "Nama tim maksimal 100 karakter"),
});

type RenameTeamValues = z.infer<typeof renameTeamSchema>;

type TabId = "teams" | "hours" | "sla";

interface ApiEnvelope<T> {
  ok?: boolean;
  error?: string;
  data?: T;
}

async function readJson<T>(res: Response): Promise<T> {
  const text = await res.text();
  if (!text) return {} as T;
  try {
    return JSON.parse(text) as T;
  } catch {
    return {} as T;
  }
}

export function InboxSettingsPanel() {
  const [tab, setTab] = useState<TabId>("teams");

  return (
    <div className="space-y-6">
      <div className="flex gap-1 rounded-xl bg-surface-2 p-1">
        {(
          [
            { id: "teams", label: "Tim & Routing" },
            { id: "hours", label: "Jam Kerja" },
            { id: "sla", label: "SLA" },
          ] as Array<{ id: TabId; label: string }>
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`flex-1 rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
              tab === t.id ? "bg-surface text-fg shadow-xs" : "text-fg-muted hover:text-fg"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>
      {tab === "teams" && <TeamsTab />}
      {tab === "hours" && <BusinessHoursTab />}
      {tab === "sla" && <SlaTab />}
    </div>
  );
}

function TeamsTab() {
  const [teams, setTeams] = useState<TeamItem[]>([]);
  const [channels, setChannels] = useState<ChannelItem[]>([]);
  const [mappings, setMappings] = useState<Record<string, string>>({});
  const [agents, setAgents] = useState<AgentItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [newName, setNewName] = useState("");
  const [newStrategy, setNewStrategy] = useState("manual");
  const [creating, setCreating] = useState(false);
  const [busyTeamId, setBusyTeamId] = useState<string | null>(null);
  const [busyAgentId, setBusyAgentId] = useState<string | null>(null);
  const [renamingTeam, setRenamingTeam] = useState<TeamItem | null>(null);
  const [renameError, setRenameError] = useState<string | null>(null);
  const [deletingTeam, setDeletingTeam] = useState<TeamItem | null>(null);

  const renameForm = useForm<RenameTeamValues>({
    resolver: zodResolver(renameTeamSchema),
    defaultValues: { name: "" },
  });

  const whatsappChannels = useMemo(
    () => channels.filter((c) => c.type !== "livechat"),
    [channels],
  );

  const fetchTeamsData = useCallback(async () => {
    const res = await fetch("/api/inbox/teams");
    const json = await readJson<
      ApiEnvelope<{
        teams: TeamItem[];
        mappings: Record<string, string>;
        channels: ChannelItem[];
        agents: AgentItem[];
      }>
    >(res);
    if (!res.ok || !json.ok || !json.data) {
      throw new Error(json.error ?? "Gagal memuat tim");
    }
    return json.data;
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await fetchTeamsData();
      setTeams(data.teams);
      setMappings(data.mappings ?? {});
      setChannels(data.channels ?? []);
      setAgents(data.agents ?? []);
      setLoadError(null);
      setLastUpdated(new Date());
    } catch (e) {
      const message = e instanceof Error ? e.message : "Gagal memuat tim";
      setLoadError(message);
      notify.error(message);
    } finally {
      setLoading(false);
    }
  }, [fetchTeamsData]);

  useEffect(() => {
    let cancelled = false;
    void fetchTeamsData()
      .then((data) => {
        if (cancelled) return;
        setTeams(data.teams);
        setMappings(data.mappings ?? {});
        setChannels(data.channels ?? []);
        setAgents(data.agents ?? []);
        setLoadError(null);
        setLastUpdated(new Date());
      })
      .catch((e: unknown) => {
        if (cancelled) return;
        const message = e instanceof Error ? e.message : "Gagal memuat tim";
        setLoadError(message);
        notify.error(message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [fetchTeamsData]);

  const handleCreate = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      if (!newName.trim() || creating) return;
      setCreating(true);
      try {
        const res = await fetch("/api/inbox/teams", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: newName.trim(), routingStrategy: newStrategy }),
        });
        const json = await readJson<ApiEnvelope<TeamItem>>(res);
        if (!res.ok || !json.ok) {
          throw new Error(json.error ?? "Gagal membuat tim");
        }
        setNewName("");
        setNewStrategy("manual");
        notify.success("Tim berhasil dibuat");
        await load();
      } catch (err) {
        notify.error(err instanceof Error ? err.message : "Gagal membuat tim");
      } finally {
        setCreating(false);
      }
    },
    [creating, load, newName, newStrategy],
  );

  const patchTeam = useCallback(
    async (teamId: string, body: Record<string, unknown>, successMsg?: string) => {
      setBusyTeamId(teamId);
      try {
        const res = await fetch(`/api/inbox/teams/${encodeURIComponent(teamId)}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });
        const json = await readJson<ApiEnvelope<TeamItem>>(res);
        if (!res.ok || !json.ok) {
          throw new Error(json.error ?? "Gagal memperbarui tim");
        }
        if (successMsg) notify.success(successMsg);
        await load();
      } catch (err) {
        notify.error(err instanceof Error ? err.message : "Gagal memperbarui tim");
      } finally {
        setBusyTeamId((prev) => (prev === teamId ? null : prev));
      }
    },
    [load],
  );

  const openRenameDialog = useCallback(
    (team: TeamItem) => {
      setRenameError(null);
      renameForm.reset({ name: team.name });
      setRenamingTeam(team);
    },
    [renameForm],
  );

  const handleRenameSubmit = useCallback(
    async (values: RenameTeamValues) => {
      if (!renamingTeam) return;
      setRenameError(null);
      try {
        const res = await fetch(`/api/inbox/teams/${encodeURIComponent(renamingTeam.id)}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: values.name }),
        });
        const json = await readJson<ApiEnvelope<TeamItem>>(res);
        if (!res.ok || !json.ok) {
          const message = json.error ?? "Gagal mengubah nama tim";
          setRenameError(message);
          if (res.status === 409) {
            renameForm.setError("name", { message });
          }
          notify.error(message);
          return;
        }
        renameForm.reset({ name: values.name });
        setRenamingTeam(null);
        notify.success("Nama tim berhasil diperbarui");
        await load();
      } catch (err) {
        const message = err instanceof Error ? err.message : "Gagal mengubah nama tim";
        setRenameError(message);
        notify.error(message);
      }
    },
    [load, renameForm, renamingTeam],
  );

  const handleConfirmDelete = useCallback(async () => {
    if (!deletingTeam) return;
    const res = await fetch(`/api/inbox/teams/${encodeURIComponent(deletingTeam.id)}`, {
      method: "DELETE",
    });
    const json = await readJson<ApiEnvelope<null>>(res);
    if (!res.ok || !json.ok) {
      throw new Error(json.error ?? "Gagal menghapus tim");
    }
    notify.success(`Tim "${deletingTeam.name}" berhasil dihapus`);
    setDeletingTeam(null);
    await load();
  }, [deletingTeam, load]);

  const patchAgentScope = useCallback(
    async (agentId: string, inboxScope: string) => {
      setBusyAgentId(agentId);
      try {
        const res = await fetch(`/api/inbox/agents/${encodeURIComponent(agentId)}/scope`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ inboxScope }),
        });
        const json = await readJson<ApiEnvelope<null>>(res);
        if (!res.ok || !json.ok) {
          throw new Error(json.error ?? "Gagal menyimpan visibilitas agen");
        }
        notify.success("Visibilitas agen berhasil diperbarui");
        await load();
      } catch (err) {
        notify.error(err instanceof Error ? err.message : "Gagal menyimpan visibilitas agen");
      } finally {
        setBusyAgentId((prev) => (prev === agentId ? null : prev));
      }
    },
    [load],
  );

  const toggleId = useCallback((list: string[], id: string, checked: boolean): string[] => {
    return checked ? [...new Set([...list, id])] : list.filter((x) => x !== id);
  }, []);

  const renderMemberToggles = useCallback(
    (team: TeamItem) => {
      const memberMap = new Map(team.members.map((m) => [m.userId, m]));
      const memberIds = team.members.map((m) => m.userId);
      const isBusy = busyTeamId === team.id;

      if (agents.length === 0) {
        return <p className="text-xs text-fg-faint">Tidak ada pengguna.</p>;
      }

      return (
        <div className="flex flex-wrap gap-1.5">
          {agents.map((a) => {
            const member = memberMap.get(a.id);
            const checked = Boolean(member);
            return (
              <label
                key={a.id}
                className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition-colors ${
                  checked
                    ? "border-accent/40 bg-accent/10 text-fg"
                    : "border-line bg-ink-2 text-fg-muted hover:border-fg-faint/40"
                } ${isBusy ? "cursor-not-allowed opacity-60" : ""}`}
              >
                <Checkbox
                  checked={checked}
                  disabled={isBusy}
                  onChange={(e) =>
                    void patchTeam(
                      team.id,
                      { memberIds: toggleId(memberIds, a.id, e.target.checked) },
                      "Anggota tim diperbarui",
                    )
                  }
                  className="h-3.5 w-3.5"
                />
                <span className="max-w-[140px] truncate">{a.name || a.email}</span>
                {member ? (
                  <StatusBadge domain="agentAvailability" value={member.availability} />
                ) : null}
              </label>
            );
          })}
        </div>
      );
    },
    [agents, busyTeamId, patchTeam, toggleId],
  );

  const renderChannelToggles = useCallback(
    (team: TeamItem) => {
      const mappedChannels = Object.entries(mappings)
        .filter(([, teamId]) => teamId === team.id)
        .map(([channelId]) => channelId);
      const isBusy = busyTeamId === team.id;

      if (whatsappChannels.length === 0) {
        return <p className="text-xs text-fg-faint">Belum ada channel WhatsApp.</p>;
      }

      return (
        <div className="flex flex-wrap gap-1.5">
          {whatsappChannels.map((c) => {
            const checked = mappedChannels.includes(c.id);
            return (
              <label
                key={c.id}
                className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition-colors ${
                  checked
                    ? "border-accent/40 bg-accent/10 text-fg"
                    : "border-line bg-ink-2 text-fg-muted hover:border-fg-faint/40"
                } ${isBusy ? "cursor-not-allowed opacity-60" : ""}`}
              >
                <Checkbox
                  checked={checked}
                  disabled={isBusy}
                  onChange={(e) =>
                    void patchTeam(
                      team.id,
                      { channelAccountIds: toggleId(mappedChannels, c.id, e.target.checked) },
                      "Channel tim diperbarui",
                    )
                  }
                  className="h-3.5 w-3.5"
                />
                <span className="max-w-[140px] truncate">{c.name}</span>
                <StatusBadge domain="channelType" value={c.type} />
              </label>
            );
          })}
        </div>
      );
    },
    [busyTeamId, mappings, patchTeam, toggleId, whatsappChannels],
  );

  const columns = useMemo<DataTableColumnDef<TeamItem>[]>(
    () => [
      {
        id: "name",
        accessorKey: "name",
        header: ({ column }) => <DataTableColumnHeader column={column} title="Tim" />,
        meta: {
          exportHeader: "Nama Tim",
          exportValue: (row) => row.name,
          cellClassName: "align-top min-w-[160px]",
        },
        cell: ({ row }) => (
          <div>
            <p className="font-semibold text-fg">{row.original.name}</p>
            <p className="mt-0.5 text-[11px] text-fg-faint">
              {row.original.members.length} anggota
            </p>
          </div>
        ),
      },
      {
        id: "routingStrategy",
        accessorKey: "routingStrategy",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title="Strategi Routing" />
        ),
        meta: {
          exportHeader: "Strategi Routing",
          exportValue: (row) =>
            ROUTING_STRATEGY_LABELS[row.routingStrategy] ?? row.routingStrategy,
          cellClassName: "align-top min-w-[155px]",
        },
        cell: ({ row }) => {
          const team = row.original;
          return (
            <select
              aria-label={`Strategi ${team.name}`}
              value={team.routingStrategy}
              disabled={busyTeamId === team.id}
              onChange={(e) =>
                void patchTeam(
                  team.id,
                  { routingStrategy: e.target.value },
                  "Strategi routing diperbarui",
                )
              }
              className="w-full rounded-lg border border-line bg-ink-2 px-2.5 py-1.5 text-xs text-fg focus:border-accent focus:outline-none disabled:opacity-50"
            >
              <option value="manual">Manual</option>
              <option value="round_robin">Round robin</option>
              <option value="least_busy">Least busy</option>
            </select>
          );
        },
      },
      {
        id: "members",
        accessorFn: (row) => row.members.map((m) => m.name || m.email).join(", "),
        enableSorting: false,
        header: "Anggota Tim",
        meta: {
          exportHeader: "Anggota Tim",
          exportValue: (row) => row.members.map((m) => m.name || m.email).join(", "),
          cellClassName: "align-top min-w-[260px]",
        },
        cell: ({ row }) => renderMemberToggles(row.original),
      },
      {
        id: "channels",
        accessorFn: (row) =>
          whatsappChannels
            .filter((c) => mappings[c.id] === row.id)
            .map((c) => c.name)
            .join(", "),
        enableSorting: false,
        header: "Channel Default",
        meta: {
          exportHeader: "Channel Default",
          exportValue: (row) =>
            whatsappChannels
              .filter((c) => mappings[c.id] === row.id)
              .map((c) => c.name)
              .join(", "),
          cellClassName: "align-top min-w-[230px]",
        },
        cell: ({ row }) => renderChannelToggles(row.original),
      },
      {
        id: "actions",
        enableSorting: false,
        enableHiding: false,
        header: "Aksi",
        meta: {
          exportable: false,
          align: "right",
          cellClassName: "align-top whitespace-nowrap",
        },
        cell: ({ row }) => {
          const team = row.original;
          const isBusy = busyTeamId === team.id;
          return (
            <div className="flex items-center justify-end gap-1.5">
              <Button
                variant="outline"
                size="sm"
                disabled={isBusy}
                onClick={() => openRenameDialog(team)}
                aria-label={`Ubah nama tim ${team.name}`}
              >
                <PencilSimple size={13} weight="bold" aria-hidden="true" />
                Ubah Nama
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={isBusy}
                onClick={() => setDeletingTeam(team)}
                aria-label={`Hapus tim ${team.name}`}
                className="border-rose-200 text-rose-700 hover:border-rose-300 hover:bg-rose-50 hover:text-rose-800"
              >
                <Trash size={13} weight="bold" aria-hidden="true" />
                Hapus
              </Button>
            </div>
          );
        },
      },
    ],
    [
      busyTeamId,
      mappings,
      openRenameDialog,
      patchTeam,
      renderChannelToggles,
      renderMemberToggles,
      whatsappChannels,
    ],
  );

  return (
    <div className="space-y-5">
      <form onSubmit={handleCreate} className="rounded-2xl border border-line bg-surface p-4">
        <p className="text-sm font-semibold text-fg">Tambah Tim</p>
        <p className="mt-1 text-xs text-fg-muted">
          Tim menentukan siapa yang menerima percakapan baru secara otomatis. Mapping channel ke tim default
          berlaku untuk percakapan baru.
        </p>
        <div className="mt-3 flex flex-wrap items-end gap-2">
          <div className="min-w-[200px] flex-1">
            <label htmlFor="new-team-name" className="mb-1 block text-xs font-medium text-fg-muted">
              Nama tim
            </label>
            <input
              id="new-team-name"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="mis. Customer Care"
              className="w-full rounded-xl border border-line bg-ink-2 px-3 py-2 text-sm text-fg focus:border-accent focus:outline-none"
            />
          </div>
          <div>
            <label
              htmlFor="new-team-strategy"
              className="mb-1 block text-xs font-medium text-fg-muted"
            >
              Strategi routing
            </label>
            <select
              id="new-team-strategy"
              value={newStrategy}
              onChange={(e) => setNewStrategy(e.target.value)}
              className="rounded-xl border border-line bg-ink-2 px-3 py-2 text-sm text-fg focus:border-accent focus:outline-none"
            >
              <option value="manual">Manual</option>
              <option value="round_robin">Round robin</option>
              <option value="least_busy">Least busy</option>
            </select>
          </div>
          <Button type="submit" size="md" loading={creating} disabled={!newName.trim()}>
            Buat Tim
          </Button>
        </div>
      </form>

      {agents.length > 0 && (
        <div className="rounded-2xl border border-line bg-surface p-4">
          <p className="text-sm font-semibold text-fg">Visibilitas Percakapan Agen</p>
          <p className="mt-1 text-xs text-fg-muted">
            Atur seberapa luas operator (role Operator/Member) melihat percakapan di Inbox. Pilih
            “Hanya percakapan saya” agar operator hanya melihat chat yang ditugaskan kepadanya.
          </p>
          <div className="mt-3 space-y-2">
            {agents.map((a) => {
              const current = a.inboxScope ?? (a.role === "member" ? "assigned_only" : "all");
              return (
                <div
                  key={a.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line-soft bg-ink-2 px-3 py-2"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="truncate text-xs font-medium text-fg">{a.name || a.email}</p>
                      <StatusBadge domain="agentRole" value={a.role} />
                    </div>
                    <p className="truncate text-[11px] text-fg-faint">
                      {a.email}
                      {a.role !== "member" ? " · tidak dibatasi" : ""}
                    </p>
                  </div>
                  <select
                    aria-label={`Visibilitas ${a.name || a.email}`}
                    value={current}
                    disabled={a.role !== "member" || busyAgentId === a.id}
                    onChange={(e) => void patchAgentScope(a.id, e.target.value)}
                    className="rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs text-fg focus:border-accent focus:outline-none disabled:opacity-50"
                  >
                    <option value="mine_only">Hanya percakapan saya</option>
                    <option value="assigned_only">Belum ditugaskan + milik saya</option>
                    <option value="team">Percakapan tim saya</option>
                    <option value="all">Semua percakapan</option>
                  </select>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <DataTable<TeamItem>
        tableId="inbox-teams"
        mode="client"
        data={teams}
        columns={columns}
        getRowId={(row) => row.id}
        loading={loading && teams.length === 0}
        error={loadError}
        onRetry={() => void load()}
        onRefresh={load}
        lastUpdated={lastUpdated}
        searchPlaceholder="Cari nama tim, anggota, atau channel..."
        exportFilename="inbox-teams"
        exportSheetName="Tim Inbox"
        emptyTitle="Belum ada tim"
        emptyDescription="Buat tim pertama di atas untuk mengaktifkan auto-routing percakapan."
        renderMobileCard={(team) => {
          const isBusy = busyTeamId === team.id;
          return (
            <div className="space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold text-fg">{team.name}</p>
                  <p className="text-[11px] text-fg-faint">{team.members.length} anggota</p>
                </div>
                <select
                  aria-label={`Strategi ${team.name}`}
                  value={team.routingStrategy}
                  disabled={isBusy}
                  onChange={(e) =>
                    void patchTeam(
                      team.id,
                      { routingStrategy: e.target.value },
                      "Strategi routing diperbarui",
                    )
                  }
                  className="rounded-lg border border-line bg-ink-2 px-2.5 py-1.5 text-xs text-fg focus:border-accent focus:outline-none disabled:opacity-50"
                >
                  <option value="manual">Manual</option>
                  <option value="round_robin">Round robin</option>
                  <option value="least_busy">Least busy</option>
                </select>
              </div>

              <div>
                <p className="mb-1.5 text-xs font-medium text-fg-muted">Anggota tim</p>
                {renderMemberToggles(team)}
              </div>

              <div>
                <p className="mb-1.5 text-xs font-medium text-fg-muted">
                  Channel default untuk tim ini
                </p>
                {renderChannelToggles(team)}
              </div>

              <div className="flex flex-wrap justify-end gap-2 border-t border-line-soft pt-2.5">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={isBusy}
                  onClick={() => openRenameDialog(team)}
                >
                  <PencilSimple size={13} weight="bold" aria-hidden="true" />
                  Ubah Nama
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={isBusy}
                  onClick={() => setDeletingTeam(team)}
                  className="border-rose-200 text-rose-700 hover:border-rose-300 hover:bg-rose-50 hover:text-rose-800"
                >
                  <Trash size={13} weight="bold" aria-hidden="true" />
                  Hapus
                </Button>
              </div>
            </div>
          );
        }}
      />

      <FormDialog<RenameTeamValues>
        open={Boolean(renamingTeam)}
        onOpenChange={(next) => {
          if (!next) {
            setRenamingTeam(null);
            setRenameError(null);
          }
        }}
        form={renameForm}
        title="Ubah Nama Tim"
        description={
          renamingTeam
            ? `Perbarui nama tim "${renamingTeam.name}" untuk routing percakapan inbox.`
            : undefined
        }
        size="sm"
        submitLabel="Simpan Nama"
        onSubmit={handleRenameSubmit}
      >
        {renameError ? <ErrorBanner message={renameError} /> : null}
        <FormField name="name" label="Nama tim" htmlFor="rename-team-name" required>
          <FormInput
            id="rename-team-name"
            name="name"
            placeholder="mis. Customer Care"
            autoComplete="off"
          />
        </FormField>
      </FormDialog>

      <ConfirmDialog
        open={Boolean(deletingTeam)}
        onOpenChange={(next) => {
          if (!next) setDeletingTeam(null);
        }}
        title="Hapus tim ini?"
        description={
          deletingTeam
            ? `Tim "${deletingTeam.name}" akan dihapus permanen beserta keanggotaan dan pemetaan channel default-nya.`
            : ""
        }
        confirmLabel="Hapus Tim"
        cancelLabel="Batal"
        tone="danger"
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
}

function BusinessHoursTab() {
  const [schedule, setSchedule] = useState<Record<Weekday, DaySchedule> | null>(null);
  const [timezone, setTimezone] = useState("Asia/Jakarta");
  const [isEnabled, setIsEnabled] = useState(false);
  const [greetingMessage, setGreetingMessage] = useState("");
  const [offHoursMessage, setOffHoursMessage] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const fetchHoursData = useCallback(async () => {
    const r = await fetch("/api/inbox/business-hours");
    const json = await readJson<
      ApiEnvelope<{
        schedule: Record<Weekday, DaySchedule>;
        timezone?: string;
        isEnabled?: boolean;
        greetingMessage?: string;
        offHoursMessage?: string;
      }>
    >(r);
    if (!r.ok || !json.ok || !json.data) {
      throw new Error(json.error ?? "Gagal memuat jam kerja");
    }
    return json.data;
  }, []);

  const loadHours = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const data = await fetchHoursData();
      setSchedule(data.schedule);
      setTimezone(data.timezone ?? "Asia/Jakarta");
      setIsEnabled(Boolean(data.isEnabled));
      setGreetingMessage(data.greetingMessage ?? "");
      setOffHoursMessage(data.offHoursMessage ?? "");
    } catch (e) {
      const message = e instanceof Error ? e.message : "Gagal memuat jam kerja";
      setError(message);
      notify.error(message);
    } finally {
      setLoading(false);
    }
  }, [fetchHoursData]);

  useEffect(() => {
    let cancelled = false;
    void fetchHoursData()
      .then((data) => {
        if (cancelled) return;
        setSchedule(data.schedule);
        setTimezone(data.timezone ?? "Asia/Jakarta");
        setIsEnabled(Boolean(data.isEnabled));
        setGreetingMessage(data.greetingMessage ?? "");
        setOffHoursMessage(data.offHoursMessage ?? "");
        setError("");
      })
      .catch((e: unknown) => {
        if (cancelled) return;
        const message = e instanceof Error ? e.message : "Gagal memuat jam kerja";
        setError(message);
        notify.error(message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [fetchHoursData]);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (saving || !schedule) return;
    setSaving(true);
    setError("");
    try {
      const res = await fetch("/api/inbox/business-hours", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          timezone,
          schedule,
          isEnabled,
          greetingMessage,
          offHoursMessage,
        }),
      });
      const json = await readJson<ApiEnvelope<unknown>>(res);
      if (!res.ok || !json.ok) {
        throw new Error(json.error ?? "Gagal menyimpan jam kerja");
      }
      notify.success("Jam kerja tersimpan.");
    } catch (err) {
      const message = err instanceof Error ? err.message : "Gagal menyimpan jam kerja";
      setError(message);
      notify.error(message);
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <div className="flex items-center gap-2 py-8 text-xs text-fg-muted">
        <SpinnerGap size={16} className="animate-spin text-accent" /> Memuat jam kerja...
      </div>
    );
  }

  if (!schedule) {
    return (
      <ErrorBanner
        message={error || "Gagal memuat jam kerja."}
        onRetry={() => void loadHours()}
      />
    );
  }

  return (
    <form onSubmit={handleSave} className="space-y-4 rounded-2xl border border-line bg-surface p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-sm font-semibold text-fg">Jam Kerja & Auto-Greeting</p>
          <p className="mt-1 text-xs text-fg-muted">
            Pesan sambutan dikirim saat jam kerja; pesan di luar jam dikirim di luar jam operasional. Masing-masing
            maksimal 1x per sesi (cooldown 6 jam).
          </p>
        </div>
        <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-fg">
          <Checkbox checked={isEnabled} onChange={(e) => setIsEnabled(e.target.checked)} />
          Aktifkan
        </label>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label
            htmlFor="business-hours-tz"
            className="mb-1 block text-xs font-medium text-fg-muted"
          >
            Zona waktu
          </label>
          <select
            id="business-hours-tz"
            value={timezone}
            onChange={(e) => setTimezone(e.target.value)}
            className="w-full rounded-xl border border-line bg-ink-2 px-3 py-2 text-sm text-fg focus:border-accent focus:outline-none"
          >
            <option value="Asia/Jakarta">Asia/Jakarta (WIB)</option>
            <option value="Asia/Makassar">Asia/Makassar (WITA)</option>
            <option value="Asia/Jayapura">Asia/Jayapura (WIT)</option>
            <option value="Asia/Singapore">Asia/Singapore</option>
            <option value="UTC">UTC</option>
          </select>
        </div>
      </div>

      <div className="space-y-2">
        {DAY_KEYS.map((d) => {
          const day = schedule[d];
          return (
            <div key={d} className="grid grid-cols-[90px_1fr_1fr_auto] items-center gap-2">
              <span className="text-xs font-medium text-fg">{DAY_LABELS[d]}</span>
              <input
                type="time"
                aria-label={`Jam buka ${DAY_LABELS[d]}`}
                disabled={!day.enabled}
                value={day.open}
                onChange={(e) =>
                  setSchedule((prev) =>
                    prev ? { ...prev, [d]: { ...prev[d], open: e.target.value } } : prev,
                  )
                }
                className="rounded-lg border border-line bg-ink-2 px-2 py-1.5 text-xs text-fg disabled:opacity-40"
              />
              <input
                type="time"
                aria-label={`Jam tutup ${DAY_LABELS[d]}`}
                disabled={!day.enabled}
                value={day.close}
                onChange={(e) =>
                  setSchedule((prev) =>
                    prev ? { ...prev, [d]: { ...prev[d], close: e.target.value } } : prev,
                  )
                }
                className="rounded-lg border border-line bg-ink-2 px-2 py-1.5 text-xs text-fg disabled:opacity-40"
              />
              <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-fg-muted">
                <Checkbox
                  checked={day.enabled}
                  onChange={(e) =>
                    setSchedule((prev) =>
                      prev ? { ...prev, [d]: { ...prev[d], enabled: e.target.checked } } : prev,
                    )
                  }
                  className="h-3.5 w-3.5"
                />
                Buka
              </label>
            </div>
          );
        })}
      </div>

      <div>
        <label
          htmlFor="business-hours-greeting"
          className="mb-1 block text-xs font-medium text-fg-muted"
        >
          Pesan sambutan (jam kerja)
        </label>
        <textarea
          id="business-hours-greeting"
          rows={2}
          value={greetingMessage}
          onChange={(e) => setGreetingMessage(e.target.value)}
          placeholder="Halo! Terima kasih sudah menghubungi kami."
          className="w-full rounded-xl border border-line bg-ink-2 px-3 py-2 text-sm text-fg focus:border-accent focus:outline-none"
        />
      </div>
      <div>
        <label
          htmlFor="business-hours-off"
          className="mb-1 block text-xs font-medium text-fg-muted"
        >
          Pesan di luar jam kerja
        </label>
        <textarea
          id="business-hours-off"
          rows={2}
          value={offHoursMessage}
          onChange={(e) => setOffHoursMessage(e.target.value)}
          placeholder="Kami sedang offline. Tim kami akan membalas pada jam kerja."
          className="w-full rounded-xl border border-line bg-ink-2 px-3 py-2 text-sm text-fg focus:border-accent focus:outline-none"
        />
      </div>

      {error ? <ErrorBanner message={error} /> : null}
      <Button type="submit" size="md" loading={saving}>
        {saving ? "Menyimpan..." : "Simpan Jam Kerja"}
      </Button>
    </form>
  );
}

function SlaTab() {
  const [name, setName] = useState("Default SLA");
  const [frt, setFrt] = useState(5);
  const [resolution, setResolution] = useState(60);
  const [isActive, setIsActive] = useState(true);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [loadFailed, setLoadFailed] = useState(false);

  const fetchSlaData = useCallback(async () => {
    const r = await fetch("/api/inbox/sla");
    const json = await readJson<
      ApiEnvelope<{
        name?: string;
        firstResponseTargetMin?: number;
        resolutionTargetMin?: number;
        isActive?: boolean;
      }>
    >(r);
    if (!r.ok || !json.ok || !json.data) {
      throw new Error(json.error ?? "Gagal memuat SLA");
    }
    return json.data;
  }, []);

  const loadSla = useCallback(async () => {
    setLoading(true);
    setError("");
    setLoadFailed(false);
    try {
      const data = await fetchSlaData();
      setName(data.name ?? "Default SLA");
      setFrt(Number(data.firstResponseTargetMin) || 5);
      setResolution(Number(data.resolutionTargetMin) || 60);
      setIsActive(data.isActive !== false);
    } catch (e) {
      const message = e instanceof Error ? e.message : "Gagal memuat SLA";
      setError(message);
      setLoadFailed(true);
      notify.error(message);
    } finally {
      setLoading(false);
    }
  }, [fetchSlaData]);

  useEffect(() => {
    let cancelled = false;
    void fetchSlaData()
      .then((data) => {
        if (cancelled) return;
        setName(data.name ?? "Default SLA");
        setFrt(Number(data.firstResponseTargetMin) || 5);
        setResolution(Number(data.resolutionTargetMin) || 60);
        setIsActive(data.isActive !== false);
        setError("");
        setLoadFailed(false);
      })
      .catch((e: unknown) => {
        if (cancelled) return;
        const message = e instanceof Error ? e.message : "Gagal memuat SLA";
        setError(message);
        setLoadFailed(true);
        notify.error(message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [fetchSlaData]);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setError("");
    try {
      const res = await fetch("/api/inbox/sla", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          firstResponseTargetMin: frt,
          resolutionTargetMin: resolution,
          isActive,
        }),
      });
      const json = await readJson<ApiEnvelope<unknown>>(res);
      if (!res.ok || !json.ok) {
        throw new Error(json.error ?? "Gagal menyimpan SLA");
      }
      notify.success("Kebijakan SLA tersimpan.");
    } catch (err) {
      const message = err instanceof Error ? err.message : "Gagal menyimpan SLA";
      setError(message);
      notify.error(message);
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <div className="flex items-center gap-2 py-8 text-xs text-fg-muted">
        <SpinnerGap size={16} className="animate-spin text-accent" /> Memuat SLA...
      </div>
    );
  }

  if (loadFailed) {
    return (
      <ErrorBanner
        message={error || "Gagal memuat SLA."}
        onRetry={() => void loadSla()}
      />
    );
  }

  return (
    <form onSubmit={handleSave} className="space-y-4 rounded-2xl border border-line bg-surface p-4">
      <div>
        <p className="text-sm font-semibold text-fg">Kebijakan SLA</p>
        <p className="mt-1 text-xs text-fg-muted">
          Dua hitungan: respons pertama AI dan penanganan operator (mulai operator membalas hingga selesai). Bonus 75% target terpakai; merah saat
          terlampaui.
        </p>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <div>
          <label htmlFor="sla-name" className="mb-1 block text-xs font-medium text-fg-muted">
            Nama kebijakan
          </label>
          <input
            id="sla-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="w-full rounded-xl border border-line bg-ink-2 px-3 py-2 text-sm text-fg focus:border-accent focus:outline-none"
          />
        </div>
        <div>
          <label htmlFor="sla-frt" className="mb-1 block text-xs font-medium text-fg-muted">
            Target respons AI (menit)
          </label>
          <input
            id="sla-frt"
            type="number"
            min={1}
            max={1440}
            value={frt}
            onChange={(e) => setFrt(Number(e.target.value))}
            className="w-full rounded-xl border border-line bg-ink-2 px-3 py-2 text-sm text-fg focus:border-accent focus:outline-none"
          />
        </div>
        <div>
          <label htmlFor="sla-resolution" className="mb-1 block text-xs font-medium text-fg-muted">
            Target penanganan operator (menit)
          </label>
          <input
            id="sla-resolution"
            type="number"
            min={1}
            max={10080}
            value={resolution}
            onChange={(e) => setResolution(Number(e.target.value))}
            className="w-full rounded-xl border border-line bg-ink-2 px-3 py-2 text-sm text-fg focus:border-accent focus:outline-none"
          />
        </div>
      </div>
      <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-fg">
        <Checkbox checked={isActive} onChange={(e) => setIsActive(e.target.checked)} />
        SLA aktif
      </label>
      {error ? <ErrorBanner message={error} /> : null}
      <Button type="submit" size="md" loading={saving}>
        {saving ? "Menyimpan..." : "Simpan SLA"}
      </Button>
    </form>
  );
}
