"use client";

import { useEffect, useState } from "react";
import { Robot, Sparkle, Plus, Trash, PencilSimple, Check, X } from "@phosphor-icons/react";
import { RefreshButton } from "@/components/ui/RefreshButton";

interface PersonaItem {
  id: string;
  name: string;
  systemPrompt: string;
  triggerKeywords: string[];
  kbCategories: string[];
  kbEntryIds: string[];
  isActive: boolean;
  escalationMessage: string;
  escalationKeywords: string[];
  fallbackMenuEnabled: boolean;
  fallbackMenuGreeting: string;
  fallbackMenuMediaUrl: string | null;
  fallbackMenuMediaType: string | null;
  fallbackButtons: { id: string; label: string; action: string; replyText?: string }[];
  fallbackWhatsappMode: "poll" | "text_menu";
}

interface KbOption {
  id: string;
  title: string;
  category: string;
  isActive: boolean;
}

interface KbResponse {
  categories: string[];
  entries: KbOption[];
}

interface PersonaForm {
  id: string | null;
  name: string;
  systemPrompt: string;
  triggerKeywordsText: string;
  kbCategories: string[];
  kbEntryIds: string[];
  escalationMessage: string;
  escalationKeywordsText: string;
  fallbackMenuEnabled: boolean;
  fallbackMenuGreeting: string;
  isActive: boolean;
}

const EMPTY_FORM: PersonaForm = {
  id: null,
  name: "",
  systemPrompt: "",
  triggerKeywordsText: "",
  kbCategories: [],
  kbEntryIds: [],
  escalationMessage: "",
  escalationKeywordsText: "cs, admin, operator, manusia, komplain",
  fallbackMenuEnabled: false,
  fallbackMenuGreeting: "",
  isActive: true,
};

function splitCsv(s: string): string[] {
  return s
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);
}

export function PersonaPanel({ canManage }: { canManage: boolean }) {
  const [personas, setPersonas] = useState<PersonaItem[]>([]);
  const [kb, setKb] = useState<KbResponse>({ categories: [], entries: [] });
  const [maxPersonas, setMaxPersonas] = useState(20);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");
  const [editing, setEditing] = useState<PersonaForm | null>(null);
  const [saving, setSaving] = useState(false);

  async function load() {
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/bot/personas");
      const json = (await res.json()) as {
        ok: boolean;
        data?: PersonaItem[];
        maxPersonas?: number;
        kb?: KbResponse;
        error?: string;
      };
      if (!res.ok || !json.ok) {
        throw new Error(json.error ?? "Gagal memuat persona");
      }
      setPersonas(json.data ?? []);
      setKb(json.kb ?? { categories: [], entries: [] });
      setMaxPersonas(json.maxPersonas ?? 20);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal memuat persona");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, []);

  function startNew() {
    setEditing({ ...EMPTY_FORM });
  }

  function startEdit(p: PersonaItem) {
    setEditing({
      id: p.id,
      name: p.name,
      systemPrompt: p.systemPrompt,
      triggerKeywordsText: p.triggerKeywords.join(", "),
      kbCategories: p.kbCategories,
      kbEntryIds: p.kbEntryIds,
      escalationMessage: p.escalationMessage,
      escalationKeywordsText: p.escalationKeywords.join(", "),
      fallbackMenuEnabled: p.fallbackMenuEnabled,
      fallbackMenuGreeting: p.fallbackMenuGreeting,
      isActive: p.isActive,
    });
  }

  function cancelEdit() {
    setEditing(null);
    setMsg("");
    setError("");
  }

  async function toggleCategory(cat: string) {
    setEditing((prev) => {
      if (!prev) return prev;
      const set = new Set(prev.kbCategories);
      if (set.has(cat)) set.delete(cat);
      else set.add(cat);
      return { ...prev, kbCategories: Array.from(set) };
    });
  }

  async function toggleEntry(id: string) {
    setEditing((prev) => {
      if (!prev) return prev;
      const set = new Set(prev.kbEntryIds);
      if (set.has(id)) set.delete(id);
      else set.add(id);
      return { ...prev, kbEntryIds: Array.from(set) };
    });
  }

  async function save() {
    if (!editing) return;
    setSaving(true);
    setError("");
    setMsg("");
    try {
      const body = {
        name: editing.name,
        systemPrompt: editing.systemPrompt,
        triggerKeywords: splitCsv(editing.triggerKeywordsText),
        kbCategories: editing.kbCategories,
        kbEntryIds: editing.kbEntryIds,
        escalationMessage: editing.escalationMessage,
        escalationKeywords: splitCsv(editing.escalationKeywordsText),
        fallbackMenuEnabled: editing.fallbackMenuEnabled,
        fallbackMenuGreeting: editing.fallbackMenuGreeting,
        isActive: editing.isActive,
      };
      const url = editing.id ? `/api/bot/personas/${editing.id}` : "/api/bot/personas";
      const method = editing.id ? "PATCH" : "POST";
      const res = await fetch(url, {
        method,
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      const json = (await res.json()) as { ok: boolean; error?: string };
      if (!res.ok || !json.ok) {
        throw new Error(json.error ?? "Gagal menyimpan persona");
      }
      setMsg(editing.id ? "Persona diperbarui." : "Persona dibuat.");
      setEditing(null);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal menyimpan persona");
    } finally {
      setSaving(false);
    }
  }

  async function toggleActive(p: PersonaItem) {
    if (!canManage) return;
    try {
      const res = await fetch(`/api/bot/personas/${p.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ isActive: !p.isActive }),
      });
      const json = (await res.json()) as { ok: boolean; error?: string };
      if (!res.ok || !json.ok) throw new Error(json.error ?? "Gagal mengubah status");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal mengubah status");
    }
  }

  async function remove(p: PersonaItem) {
    if (!canManage) return;
    if (!confirm(`Hapus persona "${p.name}"? Percakapan lama akan kembali ke persona global.`)) return;
    try {
      const res = await fetch(`/api/bot/personas/${p.id}`, { method: "DELETE" });
      const json = (await res.json()) as { ok: boolean; error?: string };
      if (!res.ok || !json.ok) throw new Error(json.error ?? "Gagal menghapus persona");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal menghapus persona");
    }
  }

  return (
    <section className="space-y-4 rounded-2xl border border-line bg-surface p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl border border-accent/25 bg-accent/10 text-accent-bright">
            <Robot size={18} weight="fill" />
          </span>
          <div>
            <h2 className="font-display text-lg font-semibold text-fg">Persona AI</h2>
            <p className="text-xs text-fg-muted">
              Persona tambahan dengan prompt dan Knowledge Base berbeda. Maksimal {maxPersonas} persona.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <RefreshButton size="sm" loading={loading} onRefresh={load} />
          {canManage && (
            <button
              type="button"
              onClick={startNew}
              disabled={personas.length >= maxPersonas}
              className="inline-flex items-center gap-1.5 rounded-full border border-accent/40 bg-accent/10 px-3 py-1.5 text-xs font-semibold text-accent-bright transition hover:border-accent hover:bg-accent/15 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Plus size={14} weight="bold" />
              Persona Baru
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">
          {error}
        </div>
      )}
      {msg && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-300">
          {msg}
        </div>
      )}

      {loading ? (
        <p className="text-sm text-fg-muted">Memuat persona…</p>
      ) : personas.length === 0 ? (
        <p className="text-sm text-fg-muted">
          Belum ada persona tambahan. Persona global memakai semua Knowledge Base aktif.
        </p>
      ) : (
        <ul className="space-y-2">
          {personas.map((p) => (
            <li
              key={p.id}
              className="flex flex-col gap-2 rounded-xl border border-line bg-bg/40 p-3 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="font-medium text-fg">{p.name}</span>
                  {!p.isActive && (
                    <span className="rounded-full bg-fg/10 px-2 py-0.5 text-[10px] text-fg-muted">
                      Nonaktif
                    </span>
                  )}
                </div>
                <p className="truncate text-xs text-fg-muted">
                  Kata kunci: {p.triggerKeywords.length ? p.triggerKeywords.join(", ") : "—"}
                </p>
              </div>
              {canManage && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => toggleActive(p)}
                    className="rounded-full border border-line px-3 py-1 text-xs text-fg-muted hover:border-fg/40"
                  >
                    {p.isActive ? "Nonaktifkan" : "Aktifkan"}
                  </button>
                  <button
                    type="button"
                    onClick={() => startEdit(p)}
                    className="inline-flex items-center gap-1 rounded-full border border-line px-3 py-1 text-xs text-fg-muted hover:border-fg/40"
                  >
                    <PencilSimple size={12} />
                    Ubah
                  </button>
                  <button
                    type="button"
                    onClick={() => remove(p)}
                    className="inline-flex items-center gap-1 rounded-full border border-red-500/30 px-3 py-1 text-xs text-red-300 hover:border-red-500/60"
                  >
                    <Trash size={12} />
                    Hapus
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {editing && (
        <div className="space-y-4 rounded-xl border border-accent/30 bg-bg/40 p-4">
          <div className="flex items-center justify-between">
            <h3 className="font-medium text-fg">
              {editing.id ? "Ubah Persona" : "Persona Baru"}
            </h3>
            <button
              type="button"
              onClick={cancelEdit}
              className="text-fg-muted hover:text-fg"
            >
              <X size={18} />
            </button>
          </div>

          <div className="space-y-3">
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-fg-muted">Nama persona</span>
              <input
                type="text"
                value={editing.name}
                onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                disabled={!canManage || saving}
                className="w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm text-fg"
                placeholder="Asisten Klinik"
              />
            </label>

            <label className="block">
              <span className="mb-1 block text-xs font-medium text-fg-muted">System prompt</span>
              <textarea
                value={editing.systemPrompt}
                onChange={(e) => setEditing({ ...editing, systemPrompt: e.target.value })}
                disabled={!canManage || saving}
                rows={4}
                className="w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm text-fg"
                placeholder="Anda adalah asisten klinik yang ramah..."
              />
            </label>

            <label className="block">
              <span className="mb-1 block text-xs font-medium text-fg-muted">
                Kata kunci pemicu (pisahkan dengan koma)
              </span>
              <input
                type="text"
                value={editing.triggerKeywordsText}
                onChange={(e) => setEditing({ ...editing, triggerKeywordsText: e.target.value })}
                disabled={!canManage || saving}
                className="w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm text-fg"
                placeholder="klinik, promo klinik"
              />
            </label>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="mb-1 block text-xs font-medium text-fg-muted">Kategori Knowledge Base</span>
                <div className="max-h-32 space-y-1 overflow-y-auto rounded-lg border border-line bg-bg p-2">
                  {kb.categories.length === 0 ? (
                    <p className="text-xs text-fg-muted">Belum ada kategori.</p>
                  ) : (
                    kb.categories.map((cat) => (
                      <label key={cat} className="flex items-center gap-2 text-xs text-fg">
                        <input
                          type="checkbox"
                          checked={editing.kbCategories.includes(cat)}
                          onChange={() => toggleCategory(cat)}
                          disabled={!canManage || saving}
                        />
                        {cat}
                      </label>
                    ))
                  )}
                </div>
              </label>

              <label className="block">
                <span className="mb-1 block text-xs font-medium text-fg-muted">Entri Knowledge Base tertentu</span>
                <div className="max-h-32 space-y-1 overflow-y-auto rounded-lg border border-line bg-bg p-2">
                  {kb.entries.length === 0 ? (
                    <p className="text-xs text-fg-muted">Belum ada entri.</p>
                  ) : (
                    kb.entries.map((e) => (
                      <label key={e.id} className="flex items-center gap-2 text-xs text-fg">
                        <input
                          type="checkbox"
                          checked={editing.kbEntryIds.includes(e.id)}
                          onChange={() => toggleEntry(e.id)}
                          disabled={!canManage || saving}
                        />
                        {e.title} ({e.category})
                      </label>
                    ))
                  )}
                </div>
              </label>
            </div>

            <p className="text-xs text-fg-muted">
              Jika kategori dan entri kosong, persona memakai semua Knowledge Base aktif.
            </p>

            <label className="block">
              <span className="mb-1 block text-xs font-medium text-fg-muted">Pesan eskalasi</span>
              <textarea
                value={editing.escalationMessage}
                onChange={(e) => setEditing({ ...editing, escalationMessage: e.target.value })}
                disabled={!canManage || saving}
                rows={2}
                className="w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm text-fg"
              />
            </label>

            <label className="block">
              <span className="mb-1 block text-xs font-medium text-fg-muted">
                Kata kunci eskalasi (pisahkan dengan koma)
              </span>
              <input
                type="text"
                value={editing.escalationKeywordsText}
                onChange={(e) => setEditing({ ...editing, escalationKeywordsText: e.target.value })}
                disabled={!canManage || saving}
                className="w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm text-fg"
              />
            </label>

            <label className="flex items-center gap-2 text-sm text-fg">
              <input
                type="checkbox"
                checked={editing.fallbackMenuEnabled}
                onChange={(e) => setEditing({ ...editing, fallbackMenuEnabled: e.target.checked })}
                disabled={!canManage || saving}
              />
              Aktifkan menu fallback
            </label>

            {editing.fallbackMenuEnabled && (
              <label className="block">
                <span className="mb-1 block text-xs font-medium text-fg-muted">Sapaan menu fallback</span>
                <input
                  type="text"
                  value={editing.fallbackMenuGreeting}
                  onChange={(e) => setEditing({ ...editing, fallbackMenuGreeting: e.target.value })}
                  disabled={!canManage || saving}
                  className="w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm text-fg"
                />
              </label>
            )}

            <label className="flex items-center gap-2 text-sm text-fg">
              <input
                type="checkbox"
                checked={editing.isActive}
                onChange={(e) => setEditing({ ...editing, isActive: e.target.checked })}
                disabled={!canManage || saving}
              />
              Persona aktif
            </label>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={save}
              disabled={!canManage || saving || !editing.name.trim() || !editing.systemPrompt.trim()}
              className="inline-flex items-center gap-1.5 rounded-full border border-accent/40 bg-accent/10 px-4 py-2 text-xs font-semibold text-accent-bright transition hover:border-accent hover:bg-accent/15 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Check size={14} weight="bold" />
              {saving ? "Menyimpan…" : "Simpan"}
            </button>
            <button
              type="button"
              onClick={cancelEdit}
              disabled={saving}
              className="rounded-full border border-line px-4 py-2 text-xs text-fg-muted"
            >
              Batal
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
