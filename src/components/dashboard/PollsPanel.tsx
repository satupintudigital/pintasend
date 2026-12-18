"use client";

import { useCallback, useEffect, useState } from "react";
import {
  ArrowClockwise,
  CalendarCheck,
  ChartBar,
  DownloadSimple,
  PaperPlaneTilt,
  Plus,
  SpinnerGap,
  Trash,
  X,
} from "@phosphor-icons/react";

interface PollTemplateItem {
  id: string;
  title: string;
  question: string;
  options: string[];
  allowMultipleAnswers: boolean;
  isActive: boolean;
  autoSendOnResolve: boolean;
  autoSendDelayMin: number;
  scheduledAt: string | null;
  scheduleTargetGroupId: string | null;
  scheduleStatus: string;
  sentCount?: number;
  voterCount?: number;
  responseRate?: number;
}

interface PollDetailResult {
  template: PollTemplateItem;
  tally: {
    sentCount: number;
    voterCount: number;
    responseRate: number;
    options: Array<{ option: string; count: number; percent: number }>;
  };
  voters: Array<{
    id: string;
    voterId: string;
    chatId: string;
    selectedOptions: string[];
    votedAt: string;
  }>;
}

interface ContactGroupOption {
  id: string;
  name: string;
  memberCount?: number;
}

export function PollsPanel() {
  const [polls, setPolls] = useState<PollTemplateItem[]>([]);
  const [groups, setGroups] = useState<ContactGroupOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  // Create form
  const [showCreate, setShowCreate] = useState(false);
  const [title, setTitle] = useState("");
  const [question, setQuestion] = useState("");
  const [optionsText, setOptionsText] = useState("Sangat Puas\nPuas\nKurang Puas");
  const [allowMultiple, setAllowMultiple] = useState(false);
  const [autoSendOnResolve, setAutoSendOnResolve] = useState(false);
  const [autoSendDelayMin, setAutoSendDelayMin] = useState("0");
  const [saving, setSaving] = useState(false);

  // Schedule modal
  const [scheduleTarget, setScheduleTarget] = useState<PollTemplateItem | null>(null);
  const [selectedGroupId, setSelectedGroupId] = useState("");
  const [scheduledAt, setScheduledAt] = useState("");
  const [sendNow, setSendNow] = useState(true);
  const [dispatching, setDispatching] = useState(false);

  // Results modal
  const [detail, setDetail] = useState<PollDetailResult | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [pollRes, grpRes] = await Promise.all([
        fetch("/api/polls").then((r) => r.json()),
        fetch("/api/campaigns/contacts?tab=tags")
          .then((r) => r.json())
          .catch(() => ({})),
      ]);
      if (pollRes?.ok && Array.isArray(pollRes.data)) {
        setPolls(pollRes.data);
      }
      if (grpRes?.ok && Array.isArray(grpRes.data)) {
        setGroups(grpRes.data);
      } else if (Array.isArray(grpRes?.groups)) {
        setGroups(grpRes.groups);
      }
    } catch {
      setError("Gagal memuat daftar polling");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const options = optionsText
        .split("\n")
        .map((s) => s.trim())
        .filter(Boolean);
      const res = await fetch("/api/polls", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title,
          question,
          options,
          allowMultipleAnswers: allowMultiple,
          autoSendOnResolve,
          autoSendDelayMin: Number(autoSendDelayMin) || 0,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) throw new Error(json.error ?? "Gagal membuat polling");
      setNotice("Template polling berhasil disimpan.");
      setTitle("");
      setQuestion("");
      setShowCreate(false);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal membuat polling");
    } finally {
      setSaving(false);
    }
  }

  async function openResults(id: string) {
    setLoadingDetail(true);
    setError("");
    try {
      const res = await fetch(`/api/polls/${encodeURIComponent(id)}`);
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        data?: PollDetailResult;
      };
      if (!res.ok || !json.ok || !json.data) throw new Error(json.error ?? "Gagal memuat rekapan");
      setDetail(json.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal memuat rekapan");
    } finally {
      setLoadingDetail(false);
    }
  }

  async function handleScheduleDispatch(e: React.FormEvent) {
    e.preventDefault();
    if (!scheduleTarget || dispatching) return;
    setDispatching(true);
    setError("");
    setNotice("");
    try {
      const res = await fetch(`/api/polls/${encodeURIComponent(scheduleTarget.id)}/dispatch`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          groupId: selectedGroupId,
          scheduledAt: sendNow ? null : scheduledAt || null,
          sendNow,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        data?: { queued: number };
      };
      if (!res.ok || !json.ok) throw new Error(json.error ?? "Gagal menjadwalkan polling");
      setNotice(`Berhasil menjadwalkan ${json.data?.queued ?? 0} penerima polling.`);
      setScheduleTarget(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal menjadwalkan polling");
    } finally {
      setDispatching(false);
    }
  }

  async function toggleAutoResolve(p: PollTemplateItem) {
    try {
      const res = await fetch(`/api/polls/${encodeURIComponent(p.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ autoSendOnResolve: !p.autoSendOnResolve }),
      });
      if (res.ok) await load();
    } catch {}
  }

  async function handleDelete(p: PollTemplateItem) {
    if (!window.confirm(`Hapus polling "${p.title}" beserta seluruh rekapannya?`)) return;
    try {
      const res = await fetch(`/api/polls/${encodeURIComponent(p.id)}`, { method: "DELETE" });
      if (res.ok) {
        setNotice(`Polling "${p.title}" dihapus.`);
        await load();
      }
    } catch {}
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-fg">
            Polling Terpusat &amp; Rekapan
          </h1>
          <p className="mt-1 text-sm text-fg-muted">
            Buat template polling sekali, kirim cepat dari Inbox atau jadwalkan otomatis, dan pantau rekapan suara pelanggan.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void load()}
            className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-3.5 py-2 text-xs font-medium text-fg hover:bg-surface-2"
          >
            <ArrowClockwise size={14} /> Refresh
          </button>
          <button
            type="button"
            onClick={() => setShowCreate((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-full bg-accent px-4 py-2 text-xs font-semibold text-accent-ink hover:opacity-90"
          >
            <Plus size={14} weight="bold" /> Buat Polling Baru
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs text-rose-700">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-800">
          {notice}
        </div>
      )}

      {showCreate && (
        <form
          onSubmit={(e) => void handleCreate(e)}
          className="space-y-4 rounded-2xl border border-line bg-surface p-5"
        >
          <h2 className="font-display text-base font-semibold text-fg">Template Polling Baru</h2>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-fg-muted">
                Nama Template (Internal)
              </label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="mis. Survei Kepuasan Layanan"
                className="w-full rounded-xl border border-line bg-ink-2 px-3 py-2 text-sm text-fg focus:border-accent focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-fg-muted">
                Pertanyaan Poll (Tampil di WhatsApp)
              </label>
              <input
                type="text"
                required
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder="Bagaimana pengalaman Anda bersama kami?"
                className="w-full rounded-xl border border-line bg-ink-2 px-3 py-2 text-sm text-fg focus:border-accent focus:outline-none"
              />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-fg-muted">
              Opsi Pilihan (1 baris per opsi, 2–12 opsi)
            </label>
            <textarea
              rows={4}
              required
              value={optionsText}
              onChange={(e) => setOptionsText(e.target.value)}
              className="w-full rounded-xl border border-line bg-ink-2 p-3 text-xs text-fg focus:border-accent focus:outline-none"
            />
          </div>
          <div className="flex flex-wrap items-center gap-5 text-xs text-fg">
            <label className="inline-flex cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                checked={allowMultiple}
                onChange={(e) => setAllowMultiple(e.target.checked)}
                className="h-4 w-4 accent-emerald-600"
              />
              Izinkan pilih lebih dari 1 opsi
            </label>
            <label className="inline-flex cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                checked={autoSendOnResolve}
                onChange={(e) => setAutoSendOnResolve(e.target.checked)}
                className="h-4 w-4 accent-emerald-600"
              />
              Kirim otomatis saat percakapan di-Resolve
            </label>
            {autoSendOnResolve && (
              <label className="inline-flex items-center gap-1.5">
                Delay (menit):
                <input
                  type="number"
                  min={0}
                  max={10080}
                  value={autoSendDelayMin}
                  onChange={(e) => setAutoSendDelayMin(e.target.value)}
                  className="w-20 rounded-lg border border-line bg-ink-2 px-2 py-1 font-mono text-xs"
                />
              </label>
            )}
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowCreate(false)}
              className="rounded-full border border-line px-4 py-2 text-xs font-medium text-fg-muted"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-full bg-accent px-5 py-2 text-xs font-semibold text-accent-ink disabled:opacity-50"
            >
              {saving && <SpinnerGap size={13} className="animate-spin" />}
              Simpan Polling
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <div className="flex items-center justify-center gap-2 py-16 text-xs text-fg-muted">
          <SpinnerGap size={16} className="animate-spin text-accent" /> Memuat polling...
        </div>
      ) : polls.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-line bg-surface p-12 text-center text-xs text-fg-muted">
          Belum ada template polling. Klik <strong>Buat Polling Baru</strong> untuk memulai.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {polls.map((p) => (
            <div
              key={p.id}
              className="flex flex-col justify-between space-y-4 rounded-2xl border border-line bg-surface p-5"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="font-display text-base font-semibold text-fg">{p.title}</h3>
                    <p className="mt-0.5 text-xs text-fg-muted">{p.question}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void toggleAutoResolve(p)}
                    className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[10px] font-semibold ${
                      p.autoSendOnResolve
                        ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                        : "border-line bg-ink-2 text-fg-muted"
                    }`}
                  >
                    {p.autoSendOnResolve
                      ? `Auto-Resolve (${p.autoSendDelayMin}m)`
                      : "Manual / Schedule"}
                  </button>
                </div>

                <div className="mt-3 flex flex-wrap gap-1.5">
                  {p.options.map((o, i) => (
                    <span
                      key={i}
                      className="rounded-full border border-line bg-ink-2 px-2.5 py-0.5 text-[11px] text-fg"
                    >
                      {i + 1}. {o}
                    </span>
                  ))}
                </div>

                <div className="mt-4 grid grid-cols-3 gap-2 rounded-xl border border-line bg-ink-2 p-3 text-center">
                  <div>
                    <div className="font-mono text-base font-bold text-fg tabular-nums">
                      {p.sentCount ?? 0}
                    </div>
                    <div className="text-[10px] text-fg-faint">Terkirim</div>
                  </div>
                  <div>
                    <div className="font-mono text-base font-bold text-fg tabular-nums">
                      {p.voterCount ?? 0}
                    </div>
                    <div className="text-[10px] text-fg-faint">Pemilih</div>
                  </div>
                  <div>
                    <div className="font-mono text-base font-bold text-emerald-600 tabular-nums">
                      {p.responseRate ?? 0}%
                    </div>
                    <div className="text-[10px] text-fg-faint">Response Rate</div>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void openResults(p.id)}
                    className="inline-flex items-center gap-1 rounded-lg border border-line bg-ink-2 px-2.5 py-1.5 text-xs font-semibold text-fg hover:border-accent hover:text-accent-bright"
                  >
                    <ChartBar size={13} /> Rekapan
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setScheduleTarget(p);
                      setSelectedGroupId(groups[0]?.id ?? "");
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-line bg-ink-2 px-2.5 py-1.5 text-xs font-semibold text-fg hover:border-accent hover:text-accent-bright"
                  >
                    <CalendarCheck size={13} /> Jadwalkan / Kirim Tag
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => void handleDelete(p)}
                  aria-label="Hapus polling"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-rose-600 hover:bg-rose-50"
                >
                  <Trash size={14} />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Modal Schedule Group Dispatch */}
      {scheduleTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
          onClick={() => setScheduleTarget(null)}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={(e) => void handleScheduleDispatch(e)}
            className="w-full max-w-md space-y-4 rounded-2xl border border-line bg-surface p-5 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-semibold text-fg">
                Jadwalkan Polling: {scheduleTarget.title}
              </h3>
              <button type="button" onClick={() => setScheduleTarget(null)}>
                <X size={16} />
              </button>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-fg-muted">
                Tag Kontak Target
              </label>
              <select
                required
                value={selectedGroupId}
                onChange={(e) => setSelectedGroupId(e.target.value)}
                className="w-full rounded-xl border border-line bg-ink-2 px-3 py-2 text-xs text-fg focus:border-accent focus:outline-none"
              >
                <option value="">-- Pilih Tag Kontak --</option>
                {groups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name} ({g.memberCount ?? 0})
                  </option>
                ))}
              </select>
              {groups.length === 0 && (
                <p className="mt-1.5 text-[11px] text-amber-600">
                  Belum ada tag kontak. Tandai kontak dengan tag terlebih dahulu di halaman Kontak.
                </p>
              )}
            </div>

            <label className="flex cursor-pointer items-center gap-2 text-xs text-fg">
              <input
                type="checkbox"
                checked={sendNow}
                onChange={(e) => setSendNow(e.target.checked)}
                className="h-4 w-4 accent-emerald-600"
              />
              Kirim sekarang juga (tanpa menunggu jadwal)
            </label>

            {!sendNow && (
              <div>
                <label className="mb-1 block text-xs font-medium text-fg-muted">
                  Jadwal Kirim
                </label>
                <input
                  type="datetime-local"
                  required
                  value={scheduledAt}
                  onChange={(e) => setScheduledAt(e.target.value)}
                  className="w-full rounded-xl border border-line bg-ink-2 px-3 py-2 text-xs text-fg"
                />
              </div>
            )}

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setScheduleTarget(null)}
                className="rounded-full border border-line px-4 py-2 text-xs font-medium text-fg-muted"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={dispatching || !selectedGroupId}
                className="inline-flex items-center gap-1.5 rounded-full bg-accent px-5 py-2 text-xs font-semibold text-accent-ink disabled:opacity-50"
              >
                {dispatching ? (
                  <SpinnerGap size={13} className="animate-spin" />
                ) : (
                  <PaperPlaneTilt size={13} weight="fill" />
                )}
                {sendNow ? "Kirim ke Tag" : "Simpan Jadwal"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal Rekapan & Export CSV */}
      {(detail || loadingDetail) && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
          onClick={() => setDetail(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="max-h-[85vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-line bg-surface p-5 shadow-xl"
          >
            {loadingDetail || !detail ? (
              <div className="flex items-center justify-center gap-2 py-12 text-xs text-fg-muted">
                <SpinnerGap size={16} className="animate-spin text-accent" /> Memuat rekapan...
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="font-display text-lg font-bold text-fg">
                      {detail.template.title}
                    </h3>
                    <p className="text-xs text-fg-muted">{detail.template.question}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <a
                      href={`/api/polls/${encodeURIComponent(detail.template.id)}/export`}
                      className="inline-flex items-center gap-1 rounded-full border border-line bg-ink-2 px-3 py-1.5 text-xs font-semibold text-fg hover:border-accent"
                    >
                      <DownloadSimple size={13} /> Export CSV
                    </a>
                    <button type="button" onClick={() => setDetail(null)}>
                      <X size={16} />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-3 rounded-xl border border-line bg-ink-2 p-3 text-center">
                  <div>
                    <div className="font-mono text-lg font-bold text-fg">
                      {detail.tally.sentCount}
                    </div>
                    <div className="text-[11px] text-fg-muted">Total Penerima</div>
                  </div>
                  <div>
                    <div className="font-mono text-lg font-bold text-fg">
                      {detail.tally.voterCount}
                    </div>
                    <div className="text-[11px] text-fg-muted">Total Memilih</div>
                  </div>
                  <div>
                    <div className="font-mono text-lg font-bold text-emerald-600">
                      {detail.tally.responseRate}%
                    </div>
                    <div className="text-[11px] text-fg-muted">Response Rate</div>
                  </div>
                </div>

                <div className="space-y-2.5">
                  {detail.tally.options.map((opt) => (
                    <div key={opt.option} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-fg">{opt.option}</span>
                        <span className="font-mono text-fg-muted">
                          {opt.count} suara ({opt.percent}%)
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-surface-2">
                        <div
                          className="h-full rounded-full bg-accent transition-all"
                          style={{ width: `${opt.percent}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>

                <div className="border-t border-line pt-3">
                  <p className="mb-2 text-xs font-semibold text-fg">
                    Responden ({detail.voters.length})
                  </p>
                  {detail.voters.length === 0 ? (
                    <p className="text-xs text-fg-muted">Belum ada suara yang masuk.</p>
                  ) : (
                    <div className="max-h-56 overflow-y-auto rounded-xl border border-line">
                      <table className="w-full text-left text-xs">
                        <thead className="border-b border-line bg-ink-2 font-mono text-[10px] uppercase text-fg-faint">
                          <tr>
                            <th className="px-3 py-2">Pemilih</th>
                            <th className="px-3 py-2">Pilihan</th>
                            <th className="px-3 py-2">Waktu</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-line-soft">
                          {detail.voters.map((v) => (
                            <tr key={v.id}>
                              <td className="px-3 py-2 font-mono text-[11px] text-fg">
                                {v.voterId.replace(/@.*/, "")}
                              </td>
                              <td className="px-3 py-2 text-fg">
                                {v.selectedOptions.join(", ") || "— (Dibatalkan)"}
                              </td>
                              <td className="px-3 py-2 font-mono text-[11px] text-fg-muted">
                                {v.votedAt ? new Date(v.votedAt).toLocaleString("id-ID") : "—"}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
