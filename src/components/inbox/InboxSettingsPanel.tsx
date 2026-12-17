"use client";

import { useCallback, useEffect, useState } from "react";
import { SpinnerGap } from "@phosphor-icons/react";

interface AgentItem {
  id: string;
  name: string | null;
  email: string;
  role: string;
}
interface TeamItem {
  id: string;
  name: string;
  routingStrategy: string;
  lastAssignedUserId: string | null;
  members: Array<{ userId: string; name: string | null; email: string; role: string; availability: string }>;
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

type TabId = "teams" | "hours" | "sla";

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
  const [error, setError] = useState("");
  const [newName, setNewName] = useState("");
  const [newStrategy, setNewStrategy] = useState("manual");
  const [creating, setCreating] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/inbox/teams");
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        data?: { teams: TeamItem[]; mappings: Record<string, string>; channels: ChannelItem[]; agents: AgentItem[] };
      };
      if (!res.ok || !json.ok || !json.data) throw new Error(json.error ?? "Gagal memuat tim");
      setTeams(json.data.teams);
      setMappings(json.data.mappings ?? {});
      setChannels(json.data.channels ?? []);
      setAgents(json.data.agents ?? []);
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal memuat tim");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!newName.trim() || creating) return;
    setCreating(true);
    setError("");
    try {
      const res = await fetch("/api/inbox/teams", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: newName.trim(), routingStrategy: newStrategy }),
      });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) throw new Error(json.error ?? "Gagal membuat tim");
      setNewName("");
      setNewStrategy("manual");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal membuat tim");
    } finally {
      setCreating(false);
    }
  }

  async function patchTeam(teamId: string, body: Record<string, unknown>) {
    setError("");
    try {
      const res = await fetch(`/api/inbox/teams/${teamId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) throw new Error(json.error ?? "Gagal memperbarui tim");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal memperbarui tim");
    }
  }

  async function removeTeam(teamId: string) {
    setError("");
    try {
      const res = await fetch(`/api/inbox/teams/${teamId}`, { method: "DELETE" });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) throw new Error(json.error ?? "Gagal menghapus tim");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal menghapus tim");
    }
  }

  function toggleId(list: string[], id: string, checked: boolean): string[] {
    return checked ? [...new Set([...list, id])] : list.filter((x) => x !== id);
  }

  if (loading && teams.length === 0) {
    return (
      <div className="flex items-center gap-2 py-8 text-xs text-fg-muted">
        <SpinnerGap size={16} className="animate-spin text-accent" /> Memuat tim...
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {error && <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">{error}</p>}

      <form onSubmit={handleCreate} className="rounded-2xl border border-line bg-surface p-4">
        <p className="text-sm font-semibold text-fg">Tambah Tim</p>
        <p className="mt-1 text-xs text-fg-muted">
          Tim menentukan siapa yang menerima percakapan baru secara otomatis. Mapping channel ke tim default
          berlaku untuk percakapan baru.
        </p>
        <div className="mt-3 flex flex-wrap items-end gap-2">
          <div className="min-w-[200px] flex-1">
            <label className="mb-1 block text-xs font-medium text-fg-muted">Nama tim</label>
            <input
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="mis. Customer Care"
              className="w-full rounded-xl border border-line bg-ink-2 px-3 py-2 text-sm text-fg focus:border-accent focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-fg-muted">Strategi routing</label>
            <select
              value={newStrategy}
              onChange={(e) => setNewStrategy(e.target.value)}
              className="rounded-xl border border-line bg-ink-2 px-3 py-2 text-sm text-fg focus:border-accent focus:outline-none"
            >
              <option value="manual">Manual</option>
              <option value="round_robin">Round robin</option>
              <option value="least_busy">Least busy</option>
            </select>
          </div>
          <button
            type="submit"
            disabled={creating || !newName.trim()}
            className="rounded-xl bg-accent px-4 py-2 text-xs font-semibold text-accent-ink hover:opacity-90 disabled:opacity-50"
          >
            {creating ? "Membuat..." : "Buat Tim"}
          </button>
        </div>
      </form>

      {teams.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-line p-6 text-center text-xs text-fg-muted">
          Belum ada tim. Buat tim pertama untuk mengaktifkan auto-routing.
        </div>
      ) : (
        teams.map((team) => {
          const memberIds = team.members.map((m) => m.userId);
          const mappedChannels = Object.entries(mappings)
            .filter(([, teamId]) => teamId === team.id)
            .map(([channelId]) => channelId);
          return (
            <div key={team.id} className="space-y-4 rounded-2xl border border-line bg-surface p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-semibold text-fg">{team.name}</p>
                <div className="flex items-center gap-2">
                  <select
                    aria-label={`Strategi ${team.name}`}
                    value={team.routingStrategy}
                    onChange={(e) => void patchTeam(team.id, { routingStrategy: e.target.value })}
                    className="rounded-lg border border-line bg-ink-2 px-2.5 py-1.5 text-xs text-fg focus:border-accent focus:outline-none"
                  >
                    <option value="manual">Manual</option>
                    <option value="round_robin">Round robin</option>
                    <option value="least_busy">Least busy</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => void removeTeam(team.id)}
                    className="rounded-lg border border-rose-200 px-2.5 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50"
                  >
                    Hapus
                  </button>
                </div>
              </div>

              <div>
                <p className="mb-1.5 text-xs font-medium text-fg-muted">Anggota tim</p>
                {agents.length === 0 ? (
                  <p className="text-xs text-fg-faint">Tidak ada pengguna.</p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {agents.map((a) => {
                      const checked = memberIds.includes(a.id);
                      return (
                        <label
                          key={a.id}
                          className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs ${
                            checked
                              ? "border-accent/40 bg-accent/10 text-fg"
                              : "border-line bg-ink-2 text-fg-muted"
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) =>
                              void patchTeam(team.id, {
                                memberIds: toggleId(memberIds, a.id, e.target.checked),
                              })
                            }
                            className="accent-accent"
                          />
                          {a.name || a.email}
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>

              <div>
                <p className="mb-1.5 text-xs font-medium text-fg-muted">Channel default untuk tim ini</p>
                <div className="flex flex-wrap gap-2">
                  {channels.filter((c) => c.type !== "livechat").length === 0 ? (
                    <p className="text-xs text-fg-faint">Belum ada channel WhatsApp.</p>
                  ) : (
                    channels
                      .filter((c) => c.type !== "livechat")
                      .map((c) => {
                        const checked = mappedChannels.includes(c.id);
                        return (
                          <label
                            key={c.id}
                            className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs ${
                              checked
                                ? "border-accent/40 bg-accent/10 text-fg"
                                : "border-line bg-ink-2 text-fg-muted"
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) =>
                                void patchTeam(team.id, {
                                  channelAccountIds: toggleId(mappedChannels, c.id, e.target.checked),
                                })
                              }
                              className="accent-accent"
                            />
                            {c.name} ({c.type})
                          </label>
                        );
                      })
                  )}
                </div>
              </div>
            </div>
          );
        })
      )}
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
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    fetch("/api/inbox/business-hours")
      .then(async (r) => ({ ok: r.ok, json: (await r.json().catch(() => ({}))) as any }))
      .then(({ ok, json }) => {
        if (!ok || !json?.ok) throw new Error(json?.error ?? "Gagal memuat jam kerja");
        setSchedule(json.data.schedule);
        setTimezone(json.data.timezone ?? "Asia/Jakarta");
        setIsEnabled(Boolean(json.data.isEnabled));
        setGreetingMessage(json.data.greetingMessage ?? "");
        setOffHoursMessage(json.data.offHoursMessage ?? "");
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Gagal memuat jam kerja"))
      .finally(() => setLoading(false));
  }, []);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (saving || !schedule) return;
    setSaving(true);
    setNotice("");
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
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) throw new Error(json.error ?? "Gagal menyimpan jam kerja");
      setNotice("Jam kerja tersimpan.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal menyimpan jam kerja");
    } finally {
      setSaving(false);
    }
  }

  if (loading || !schedule) {
    return (
      <div className="flex items-center gap-2 py-8 text-xs text-fg-muted">
        <SpinnerGap size={16} className="animate-spin text-accent" /> Memuat jam kerja...
      </div>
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
          <input
            type="checkbox"
            checked={isEnabled}
            onChange={(e) => setIsEnabled(e.target.checked)}
            className="accent-accent"
          />
          Aktifkan
        </label>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className="mb-1 block text-xs font-medium text-fg-muted">Zona waktu</label>
          <select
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
                disabled={!day.enabled}
                value={day.close}
                onChange={(e) =>
                  setSchedule((prev) =>
                    prev ? { ...prev, [d]: { ...prev[d], close: e.target.value } } : prev,
                  )
                }
                className="rounded-lg border border-line bg-ink-2 px-2 py-1.5 text-xs text-fg disabled:opacity-40"
              />
              <label className="inline-flex items-center gap-1.5 text-xs text-fg-muted">
                <input
                  type="checkbox"
                  checked={day.enabled}
                  onChange={(e) =>
                    setSchedule((prev) =>
                      prev ? { ...prev, [d]: { ...prev[d], enabled: e.target.checked } } : prev,
                    )
                  }
                  className="accent-accent"
                />
                Buka
              </label>
            </div>
          );
        })}
      </div>

      <div>
        <label className="mb-1 block text-xs font-medium text-fg-muted">
          Pesan sambutan (jam kerja)
        </label>
        <textarea
          rows={2}
          value={greetingMessage}
          onChange={(e) => setGreetingMessage(e.target.value)}
          placeholder="Halo! Terima kasih sudah menghubungi kami."
          className="w-full rounded-xl border border-line bg-ink-2 px-3 py-2 text-sm text-fg focus:border-accent focus:outline-none"
        />
      </div>
      <div>
        <label className="mb-1 block text-xs font-medium text-fg-muted">
          Pesan di luar jam kerja
        </label>
        <textarea
          rows={2}
          value={offHoursMessage}
          onChange={(e) => setOffHoursMessage(e.target.value)}
          placeholder="Kami sedang offline. Tim kami akan membalas pada jam kerja."
          className="w-full rounded-xl border border-line bg-ink-2 px-3 py-2 text-sm text-fg focus:border-accent focus:outline-none"
        />
      </div>

      {error && <p className="text-xs text-rose-600">{error}</p>}
      {notice && <p className="text-xs text-emerald-700">{notice}</p>}
      <button
        type="submit"
        disabled={saving}
        className="rounded-xl bg-accent px-4 py-2 text-xs font-semibold text-accent-ink hover:opacity-90 disabled:opacity-50"
      >
        {saving ? "Menyimpan..." : "Simpan Jam Kerja"}
      </button>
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
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    fetch("/api/inbox/sla")
      .then(async (r) => ({ ok: r.ok, json: (await r.json().catch(() => ({}))) as any }))
      .then(({ ok, json }) => {
        if (!ok || !json?.ok) throw new Error(json?.error ?? "Gagal memuat SLA");
        setName(json.data.name ?? "Default SLA");
        setFrt(Number(json.data.firstResponseTargetMin) || 5);
        setResolution(Number(json.data.resolutionTargetMin) || 60);
        setIsActive(json.data.isActive !== false);
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Gagal memuat SLA"))
      .finally(() => setLoading(false));
  }, []);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setNotice("");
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
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) throw new Error(json.error ?? "Gagal menyimpan SLA");
      setNotice("Kebijakan SLA tersimpan.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal menyimpan SLA");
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
          <label className="mb-1 block text-xs font-medium text-fg-muted">Nama kebijakan</label>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="w-full rounded-xl border border-line bg-ink-2 px-3 py-2 text-sm text-fg focus:border-accent focus:outline-none"
          />
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-fg-muted">Target respons AI (menit)</label>
          <input
            type="number"
            min={1}
            max={1440}
            value={frt}
            onChange={(e) => setFrt(Number(e.target.value))}
            className="w-full rounded-xl border border-line bg-ink-2 px-3 py-2 text-sm text-fg focus:border-accent focus:outline-none"
          />
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-fg-muted">Target penanganan operator (menit)</label>
          <input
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
        <input
          type="checkbox"
          checked={isActive}
          onChange={(e) => setIsActive(e.target.checked)}
          className="accent-accent"
        />
        SLA aktif
      </label>
      {error && <p className="text-xs text-rose-600">{error}</p>}
      {notice && <p className="text-xs text-emerald-700">{notice}</p>}
      <button
        type="submit"
        disabled={saving}
        className="rounded-xl bg-accent px-4 py-2 text-xs font-semibold text-accent-ink hover:opacity-90 disabled:opacity-50"
      >
        {saving ? "Menyimpan..." : "Simpan SLA"}
      </button>
    </form>
  );
}
