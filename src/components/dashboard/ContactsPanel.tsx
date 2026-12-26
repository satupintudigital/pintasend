"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowClockwise,
  CaretLeft,
  CaretRight,
  Check,
  CheckCircle,
  Copy,
  DownloadSimple,
  FileCsv,
  MagnifyingGlass,
  NotePencil,
  PencilSimple,
  Plus,
  Prohibit,
  SpinnerGap,
  Tag as TagIcon,
  Trash,
  UploadSimple,
  UsersThree,
  WarningCircle,
  WhatsappLogo,
  X,
} from "@phosphor-icons/react";
import { displayPhoneFromChatId, isLidJid } from "@/lib/whatsappJid";

export interface ContactView {
  id: string;
  chatId: string | null;
  name: string | null;
  tags: string;
  optedOut: boolean;
  notes: string | null;
  createdAt: string;
}

interface ContactStats {
  total: number;
  active: number;
  optedOut: number;
}

interface ContactTagSummary {
  id: string;
  name: string;
  memberCount: number;
}

const PAGE_SIZE = 20;

const AVATAR_TONES = [
  "bg-emerald-50 text-emerald-700 border-emerald-200/80",
  "bg-sky-50 text-sky-700 border-sky-200/80",
  "bg-amber-50 text-amber-800 border-amber-200/80",
  "bg-indigo-50 text-indigo-700 border-indigo-200/80",
  "bg-teal-50 text-teal-700 border-teal-200/80",
  "bg-slate-100 text-slate-700 border-slate-200",
];

const fieldClass =
  "min-h-10 w-full rounded-xl border border-line bg-surface px-3.5 py-2 text-sm text-fg placeholder:text-fg-faint transition-colors focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20";
const btnPrimary =
  "inline-flex min-h-10 items-center justify-center gap-2 rounded-full bg-accent px-4 py-2 text-sm font-semibold text-accent-ink transition hover:bg-accent-bright disabled:cursor-not-allowed disabled:opacity-50";
const btnGhost =
  "inline-flex min-h-10 items-center justify-center gap-2 rounded-full border border-line bg-surface px-3.5 py-2 text-sm font-medium text-fg-muted transition-colors hover:bg-surface-2 hover:text-fg disabled:cursor-not-allowed disabled:opacity-50";
const btnIcon =
  "inline-flex h-8 w-8 items-center justify-center rounded-lg text-fg-faint transition-colors hover:bg-surface-2 hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 disabled:opacity-40";

function parseTags(raw: string): string[] {
  return Array.from(
    new Set(
      raw
        .split(/[;,|]/)
        .map((t) => t.trim())
        .filter(Boolean),
    ),
  );
}

function cleanPhoneOf(contact: ContactView): string {
  return displayPhoneFromChatId(contact.chatId);
}

function isLidContact(contact: ContactView): boolean {
  return isLidJid(contact.chatId);
}

function formatPhoneDisplay(digits: string): string {
  if (!digits) return "";
  if (digits.startsWith("62") && digits.length >= 10) {
    const rest = digits.slice(2);
    const p1 = rest.slice(0, 3);
    const p2 = rest.slice(3, 7);
    const p3 = rest.slice(7);
    return `+62 ${p1}${p2 ? `-${p2}` : ""}${p3 ? `-${p3}` : ""}`;
  }
  return `+${digits}`;
}

function formatShortDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "-";
  return d.toLocaleDateString("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function initialsOf(name: string | null, phone: string): string {
  const source = (name ?? "").trim();
  if (source) {
    const cleaned = source.replace(/[^\p{L}\p{N}\s]/gu, "").trim();
    const parts = cleaned.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  }
  return phone ? phone.slice(-2) : "WA";
}

function avatarToneFor(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  }
  return AVATAR_TONES[Math.abs(hash) % AVATAR_TONES.length];
}

function tagsOf(contact: ContactView): string[] {
  try {
    const p = typeof contact.tags === "string" ? JSON.parse(contact.tags) : contact.tags;
    return Array.isArray(p) ? p.filter((t): t is string => typeof t === "string" && t.trim().length > 0) : [];
  } catch {
    return [];
  }
}

function downloadSampleContactsCsv() {
  const sample = [
    ["nomor", "nama", "tag"],
    ["6281234567890", "Budi Santoso", "vip;pelanggan"],
    ["085212345678", "Siti Rahmawati", "lead;promo"],
    ["628119876543", "Andi Pratama", "pelanggan"],
  ]
    .map((r) => r.join(","))
    .join("\r\n");
  const blob = new Blob([`\uFEFF${sample}\r\n`], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "template-kontak-pintasend.csv";
  a.click();
  URL.revokeObjectURL(url);
}

export function ContactsPanel({ hasAddon }: { hasAddon: boolean }) {
  const [contacts, setContacts] = useState<ContactView[]>([]);
  const [total, setTotal] = useState(0);
  const [stats, setStats] = useState<ContactStats | null>(null);
  const [allTags, setAllTags] = useState<ContactTagSummary[]>([]);
  const [page, setPage] = useState(1);
  const [query, setQuery] = useState("");
  const [debouncedQ, setDebouncedQ] = useState("");
  const [selectedTag, setSelectedTag] = useState("");
  const [optedOutFilter, setOptedOutFilter] = useState<"all" | "active" | "opted_out">("all");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Bulk selection
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkBusy, setBulkBusy] = useState(false);

  // Form tambah tunggal
  const [showAdd, setShowAdd] = useState(false);
  const [nomor, setNomor] = useState("");
  const [nama, setNama] = useState("");
  const [tags, setTags] = useState("");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);

  // Modal edit
  const [editingContact, setEditingContact] = useState<ContactView | null>(null);
  const [editName, setEditName] = useState("");
  const [editTags, setEditTags] = useState("");
  const [editNotes, setEditNotes] = useState("");
  const [editOptedOut, setEditOptedOut] = useState(false);
  const [updating, setUpdating] = useState(false);

  // Modal hapus konfirmasi (menggantikan window.confirm)
  const [deletingTarget, setDeletingTarget] = useState<{ ids: string[]; label: string } | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Import/Export CSV
  const fileRef = useRef<HTMLInputElement>(null);
  const [showImportHint, setShowImportHint] = useState(false);
  const [importing, setImporting] = useState(false);
  const [exporting, setExporting] = useState(false);

  const loadStats = useCallback(async () => {
    try {
      const res = await fetch("/api/campaigns/contacts?tab=stats");
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) return;
      if (data.stats) setStats(data.stats);
      if (Array.isArray(data.tags)) setAllTags(data.tags);
    } catch {
      /* best-effort stats refresh */
    }
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const p = new URLSearchParams({ page: String(page), limit: String(PAGE_SIZE) });
      if (debouncedQ) p.set("q", debouncedQ);
      if (selectedTag) p.set("tag", selectedTag);
      if (optedOutFilter === "active") p.set("optedOut", "false");
      if (optedOutFilter === "opted_out") p.set("optedOut", "true");

      const res = await fetch(`/api/campaigns/contacts?${p.toString()}`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Gagal memuat kontak");
      setContacts(data.contacts ?? []);
      setTotal(data.total ?? 0);
      setSelectedIds(new Set());
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal memuat kontak");
    } finally {
      setLoading(false);
    }
  }, [page, debouncedQ, selectedTag, optedOutFilter]);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedQ(query.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [query]);

  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  useEffect(() => {
    const t = setTimeout(() => void loadStats(), 0);
    return () => clearTimeout(t);
  }, [loadStats]);

  // Tutup modal dengan Escape
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        if (editingContact && !updating) setEditingContact(null);
        if (deletingTarget && !deleting) setDeletingTarget(null);
      }
    }
    if (editingContact || deletingTarget) {
      window.addEventListener("keydown", onKeyDown);
      return () => window.removeEventListener("keydown", onKeyDown);
    }
  }, [editingContact, updating, deletingTarget, deleting]);

  // Auto-hide notice setelah 4 detik
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(""), 4000);
    return () => clearTimeout(t);
  }, [notice]);

  async function refreshAll() {
    await Promise.all([load(), loadStats()]);
  }

  async function copyPhone(id: string, digits: string) {
    try {
      await navigator.clipboard.writeText(digits);
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
    } catch {
      setError("Tidak dapat menyalin nomor ke clipboard.");
    }
  }

  async function addContact(e?: React.FormEvent) {
    if (e) e.preventDefault();
    if (!nomor.trim() || saving) return;
    setSaving(true);
    setError("");
    try {
      const res = await fetch("/api/campaigns/contacts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          nomor: nomor.trim(),
          name: nama.trim() || undefined,
          tags: parseTags(tags),
          notes: notes.trim() || undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Gagal menyimpan kontak");
      setShowAdd(false);
      setNomor("");
      setNama("");
      setTags("");
      setNotes("");
      setNotice("Kontak berhasil ditambahkan.");
      setPage(1);
      await refreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal menyimpan kontak");
    } finally {
      setSaving(false);
    }
  }

  function openEdit(c: ContactView) {
    setEditingContact(c);
    setEditName(c.name ?? "");
    setEditTags(tagsOf(c).join(", "));
    setEditNotes(c.notes ?? "");
    setEditOptedOut(c.optedOut);
  }

  async function updateContact(e?: React.FormEvent) {
    if (e) e.preventDefault();
    if (!editingContact || updating) return;
    setUpdating(true);
    setError("");
    try {
      const res = await fetch(`/api/campaigns/contacts/${editingContact.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: editName.trim() || null,
          tags: parseTags(editTags),
          notes: editNotes.trim() || null,
          optedOut: editOptedOut,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Gagal mengupdate kontak");
      setEditingContact(null);
      setNotice("Perubahan kontak berhasil disimpan.");
      await refreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal mengupdate kontak");
    } finally {
      setUpdating(false);
    }
  }

  async function importCsv(file: File) {
    setImporting(true);
    setError("");
    try {
      const csv = await file.text();
      const res = await fetch("/api/campaigns/contacts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ csv }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Gagal mengimpor CSV");
      setNotice(
        `Impor selesai: ${data.inserted ?? 0} baru, ${data.updated ?? 0} diperbarui${
          data.invalid ? `, ${data.invalid} baris dilewati` : ""
        }.`,
      );
      setShowImportHint(false);
      setPage(1);
      await refreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal mengimpor CSV");
    } finally {
      setImporting(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  async function exportCsv() {
    setExporting(true);
    setError("");
    try {
      const p = new URLSearchParams({ page: "1", limit: "10000" });
      if (debouncedQ) p.set("q", debouncedQ);
      if (selectedTag) p.set("tag", selectedTag);
      if (optedOutFilter === "active") p.set("optedOut", "false");
      if (optedOutFilter === "opted_out") p.set("optedOut", "true");

      const res = await fetch(`/api/campaigns/contacts?${p.toString()}`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Gagal mengekspor kontak");
      const list = (data.contacts ?? []) as ContactView[];

      const rows = [["Nomor", "Nama", "Tags", "OptOut", "Catatan", "Dibuat"]];
      for (const c of list) {
        rows.push([
          cleanPhoneOf(c),
          c.name ?? "",
          tagsOf(c).join(";"),
          c.optedOut ? "Ya" : "Tidak",
          c.notes ?? "",
          c.createdAt,
        ]);
      }

      const csvContent = `\uFEFF${rows
        .map((r) => r.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(","))
        .join("\r\n")}`;

      const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `kontak-pintasend-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      setNotice(`Berhasil mengekspor ${list.length} kontak ke CSV.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal mengekspor kontak");
    } finally {
      setExporting(false);
    }
  }

  async function toggleOptOut(c: ContactView) {
    setError("");
    try {
      const res = await fetch(`/api/campaigns/contacts/${c.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ optedOut: !c.optedOut }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Gagal mengubah status kontak");
      setNotice(
        !c.optedOut
          ? "Kontak ditandai Opt-Out (tidak akan menerima broadcast)."
          : "Kontak kembali diaktifkan.",
      );
      await refreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal mengubah status kontak");
    }
  }

  async function applyBulkOptOut(optedOut: boolean) {
    const ids = Array.from(selectedIds);
    if (ids.length === 0 || bulkBusy) return;
    setBulkBusy(true);
    setError("");
    const results = await Promise.allSettled(
      ids.map(async (id) => {
        const res = await fetch(`/api/campaigns/contacts/${id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ optedOut }),
        });
        if (!res.ok) throw new Error("fail");
      }),
    );
    const ok = results.filter((r) => r.status === "fulfilled").length;
    const failed = results.length - ok;
    setBulkBusy(false);
    if (ok > 0) {
      setNotice(
        `${ok} kontak berhasil ${optedOut ? "ditandai Opt-Out" : "diaktifkan"}${
          failed > 0 ? ` (${failed} gagal)` : ""
        }.`,
      );
    } else {
      setError("Gagal memperbarui kontak terpilih.");
    }
    await refreshAll();
  }

  async function confirmDelete() {
    if (!deletingTarget || deleting) return;
    setDeleting(true);
    setError("");
    const results = await Promise.allSettled(
      deletingTarget.ids.map(async (id) => {
        const res = await fetch(`/api/campaigns/contacts/${id}`, { method: "DELETE" });
        if (!res.ok) throw new Error("fail");
      }),
    );
    const ok = results.filter((r) => r.status === "fulfilled").length;
    const failed = results.length - ok;
    setDeleting(false);
    setDeletingTarget(null);
    if (ok > 0) {
      setNotice(`${ok} kontak berhasil dihapus${failed > 0 ? ` (${failed} gagal)` : ""}.`);
    } else {
      setError("Gagal menghapus kontak.");
    }
    await refreshAll();
  }

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const hasFilters = Boolean(debouncedQ || selectedTag || optedOutFilter !== "all");
  const allVisibleSelected =
    contacts.length > 0 && contacts.every((c) => selectedIds.has(c.id));
  const showingFrom = total === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
  const showingTo = Math.min(total, page * PAGE_SIZE);
  const topTags = useMemo(() => allTags.slice(0, 10), [allTags]);

  function toggleSelectAll() {
    if (allVisibleSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(contacts.map((c) => c.id)));
    }
  }

  function toggleSelectOne(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function resetFilters() {
    setQuery("");
    setDebouncedQ("");
    setSelectedTag("");
    setOptedOutFilter("all");
    setPage(1);
  }

  return (
    <div className="space-y-5">
      {/* Header */}
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-fg sm:text-[26px]">
            Kontak
          </h1>
          <p className="mt-1 text-sm text-fg-muted">
            {hasAddon
              ? "Buku kontak & audiens siap dipakai untuk broadcast campaign dan inbox."
              : "Buku kontak terpusat dari WhatsApp & impor CSV."}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className={btnGhost}
            onClick={() => void refreshAll()}
            disabled={loading}
            aria-label="Muat ulang daftar kontak"
          >
            <ArrowClockwise size={15} className={loading ? "animate-spin" : ""} />
            <span className="hidden sm:inline">Muat ulang</span>
          </button>
          <button
            type="button"
            className={btnGhost}
            onClick={() => setShowImportHint((v) => !v)}
            disabled={importing}
          >
            <UploadSimple size={15} />
            {importing ? "Mengimpor…" : "Impor CSV"}
          </button>
          <button
            type="button"
            className={btnGhost}
            onClick={() => void exportCsv()}
            disabled={exporting || loading || total === 0}
          >
            <DownloadSimple size={15} />
            {exporting ? "Mengekspor…" : "Ekspor"}
          </button>
          <button
            type="button"
            className={btnPrimary}
            onClick={() => {
              setShowAdd((v) => !v);
              setShowImportHint(false);
            }}
          >
            <Plus size={15} weight="bold" /> Tambah Kontak
          </button>
        </div>
      </header>

      {/* Metrics Strip (hairline, matching dashboard language) */}
      <section
        aria-label="Ringkasan kontak"
        className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-line bg-line lg:grid-cols-4"
      >
        <button
          type="button"
          onClick={() => {
            setOptedOutFilter("all");
            setPage(1);
          }}
          className="bg-surface p-4 text-left transition-colors hover:bg-surface-2/60 sm:p-5"
        >
          <div className="flex items-center gap-2 text-fg-faint">
            <UsersThree size={15} className="text-accent-bright" />
            <span className="text-[11px] font-semibold uppercase tracking-wide">Total Kontak</span>
          </div>
          <p className="bk-tabular mt-2.5 font-display text-2xl font-semibold tracking-tight text-fg">
            {stats ? stats.total.toLocaleString("id-ID") : loading ? "—" : total.toLocaleString("id-ID")}
          </p>
        </button>

        <button
          type="button"
          onClick={() => {
            setOptedOutFilter("active");
            setPage(1);
          }}
          className="bg-surface p-4 text-left transition-colors hover:bg-surface-2/60 sm:p-5"
        >
          <div className="flex items-center gap-2 text-fg-faint">
            <CheckCircle size={15} className="text-emerald-600" />
            <span className="text-[11px] font-semibold uppercase tracking-wide">Aktif</span>
          </div>
          <p className="bk-tabular mt-2.5 font-display text-2xl font-semibold tracking-tight text-fg">
            {stats ? stats.active.toLocaleString("id-ID") : "—"}
          </p>
        </button>

        <button
          type="button"
          onClick={() => {
            setOptedOutFilter("opted_out");
            setPage(1);
          }}
          className="bg-surface p-4 text-left transition-colors hover:bg-surface-2/60 sm:p-5"
        >
          <div className="flex items-center gap-2 text-fg-faint">
            <Prohibit size={15} className="text-rose-600" />
            <span className="text-[11px] font-semibold uppercase tracking-wide">Opt-Out</span>
          </div>
          <p className="bk-tabular mt-2.5 font-display text-2xl font-semibold tracking-tight text-fg">
            {stats ? stats.optedOut.toLocaleString("id-ID") : "—"}
          </p>
        </button>

        <div className="bg-surface p-4 sm:p-5">
          <div className="flex items-center gap-2 text-fg-faint">
            <TagIcon size={15} className="text-sky-600" />
            <span className="text-[11px] font-semibold uppercase tracking-wide">Tag Unik</span>
          </div>
          <p className="bk-tabular mt-2.5 font-display text-2xl font-semibold tracking-tight text-fg">
            {allTags.length.toLocaleString("id-ID")}
          </p>
        </div>
      </section>

      {/* Banners */}
      {error && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700"
        >
          <span className="flex items-center gap-2">
            <WarningCircle size={16} weight="fill" className="shrink-0" />
            <span>{error}</span>
          </span>
          <button
            type="button"
            onClick={() => setError("")}
            aria-label="Tutup pesan error"
            className="rounded-lg p-1 text-rose-500 hover:bg-rose-100 hover:text-rose-700"
          >
            <X size={15} />
          </button>
        </div>
      )}
      {notice && !error && (
        <div
          role="status"
          className="flex items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
        >
          <span className="flex items-center gap-2">
            <CheckCircle size={16} weight="fill" className="shrink-0 text-emerald-600" />
            <span>{notice}</span>
          </span>
          <button
            type="button"
            onClick={() => setNotice("")}
            aria-label="Tutup notifikasi"
            className="rounded-lg p-1 text-emerald-600 hover:bg-emerald-100 hover:text-emerald-800"
          >
            <X size={15} />
          </button>
        </div>
      )}

      {/* Panel Impor CSV + Download Template */}
      {showImportHint && (
        <section className="rounded-2xl border border-line bg-surface p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-accent/25 bg-accent/10 text-accent-bright">
                <FileCsv size={20} weight="fill" />
              </span>
              <div>
                <h2 className="text-sm font-semibold text-fg">Impor Kontak dari CSV</h2>
                <p className="mt-0.5 text-xs leading-relaxed text-fg-muted">
                  Gunakan header <code className="rounded bg-surface-2 px-1 py-0.5 font-mono text-[11px] text-fg">nomor</code>,{" "}
                  <code className="rounded bg-surface-2 px-1 py-0.5 font-mono text-[11px] text-fg">nama</code>, dan{" "}
                  <code className="rounded bg-surface-2 px-1 py-0.5 font-mono text-[11px] text-fg">tag</code> (pisahkan tag dengan <code className="font-mono">;</code>). Nomor duplikat otomatis diperbarui.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowImportHint(false)}
              aria-label="Tutup panel impor CSV"
              className="rounded-lg p-1.5 text-fg-faint hover:bg-surface-2 hover:text-fg"
            >
              <X size={16} />
            </button>
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-2.5">
            <button type="button" className={btnGhost} onClick={downloadSampleContactsCsv}>
              <DownloadSimple size={15} /> Unduh Contoh CSV
            </button>
            <label className={`${btnPrimary} cursor-pointer`}>
              {importing ? <SpinnerGap size={15} className="animate-spin" /> : <UploadSimple size={15} weight="bold" />}
              {importing ? "Mengimpor…" : "Pilih File CSV"}
              <input
                ref={fileRef}
                type="file"
                accept=".csv,text/csv"
                className="hidden"
                disabled={importing}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void importCsv(f);
                }}
              />
            </label>
          </div>
        </section>
      )}

      {/* Panel Tambah Kontak Baru */}
      {showAdd && (
        <form onSubmit={(e) => void addContact(e)} className="rounded-2xl border border-line bg-surface p-5">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-fg">Tambah Kontak Baru</h2>
            <button
              type="button"
              onClick={() => setShowAdd(false)}
              aria-label="Tutup form tambah kontak"
              className="rounded-lg p-1 text-fg-faint hover:bg-surface-2 hover:text-fg"
            >
              <X size={16} />
            </button>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label htmlFor="add-nomor" className="mb-1 block text-xs font-medium text-fg-muted">
                Nomor WhatsApp *
              </label>
              <input
                id="add-nomor"
                required
                className={fieldClass}
                placeholder="081234567890"
                value={nomor}
                onChange={(e) => setNomor(e.target.value)}
              />
            </div>
            <div>
              <label htmlFor="add-nama" className="mb-1 block text-xs font-medium text-fg-muted">
                Nama Kontak
              </label>
              <input
                id="add-nama"
                className={fieldClass}
                placeholder="Opsional"
                value={nama}
                onChange={(e) => setNama(e.target.value)}
              />
            </div>
            <div>
              <label htmlFor="add-tags" className="mb-1 block text-xs font-medium text-fg-muted">
                Tags
              </label>
              <input
                id="add-tags"
                className={fieldClass}
                placeholder="vip, lead, pelanggan"
                value={tags}
                onChange={(e) => setTags(e.target.value)}
              />
            </div>
            <div>
              <label htmlFor="add-notes" className="mb-1 block text-xs font-medium text-fg-muted">
                Catatan
              </label>
              <input
                id="add-notes"
                className={fieldClass}
                placeholder="Opsional"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            </div>
          </div>
          <div className="mt-4 flex justify-end gap-2">
            <button type="button" className={btnGhost} onClick={() => setShowAdd(false)}>
              Batal
            </button>
            <button type="submit" className={btnPrimary} disabled={saving || !nomor.trim()}>
              {saving ? <SpinnerGap size={15} className="animate-spin" /> : <Plus size={15} weight="bold" />}
              {saving ? "Menyimpan…" : "Simpan Kontak"}
            </button>
          </div>
        </form>
      )}

      {/* Filter Toolbar */}
      <div className="space-y-3">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <MagnifyingGlass
              size={16}
              className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-fg-faint"
            />
            <input
              type="search"
              aria-label="Cari kontak"
              className={`${fieldClass} rounded-full pl-10 pr-9`}
              placeholder="Cari nama atau nomor WhatsApp…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            {query && (
              <button
                type="button"
                aria-label="Bersihkan pencarian"
                onClick={() => setQuery("")}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-1 text-fg-faint hover:bg-surface-2 hover:text-fg"
              >
                <X size={13} />
              </button>
            )}
          </div>

          <div
            role="tablist"
            aria-label="Filter status kontak"
            className="inline-flex shrink-0 items-center rounded-full border border-line bg-surface p-1"
          >
            {(
              [
                { id: "all", label: "Semua", count: stats?.total },
                { id: "active", label: "Aktif", count: stats?.active },
                { id: "opted_out", label: "Opt-Out", count: stats?.optedOut },
              ] as const
            ).map((tab) => {
              const active = optedOutFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => {
                    setOptedOutFilter(tab.id);
                    setPage(1);
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition-colors ${
                    active
                      ? "bg-accent text-accent-ink"
                      : "text-fg-muted hover:bg-surface-2 hover:text-fg"
                  }`}
                >
                  <span>{tab.label}</span>
                  {typeof tab.count === "number" && (
                    <span
                      className={`bk-tabular font-mono text-[11px] ${
                        active ? "text-accent-ink/85" : "text-fg-faint"
                      }`}
                    >
                      {tab.count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Tag Filter Chips */}
        {topTags.length > 0 && (
          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-fg-faint">
              <TagIcon size={12} /> Tag:
            </span>
            {topTags.map((t) => {
              const isSelected = selectedTag === t.name;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    setSelectedTag(isSelected ? "" : t.name);
                    setPage(1);
                  }}
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors ${
                    isSelected
                      ? "border-accent bg-accent/10 text-accent-bright"
                      : "border-line bg-surface text-fg-muted hover:bg-surface-2 hover:text-fg"
                  }`}
                >
                  <span>{t.name}</span>
                  <span className="bk-tabular font-mono text-[10px] text-fg-faint">
                    {t.memberCount}
                  </span>
                </button>
              );
            })}
            {selectedTag && (
              <button
                type="button"
                onClick={() => {
                  setSelectedTag("");
                  setPage(1);
                }}
                className="inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-1 text-xs font-medium text-fg-faint hover:text-fg"
              >
                Reset <X size={12} />
              </button>
            )}
          </div>
        )}
      </div>

      {/* Bulk Action Bar */}
      {selectedIds.size > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-accent/30 bg-emerald-50/70 px-4 py-3">
          <p className="bk-tabular text-sm font-semibold text-emerald-900">
            {selectedIds.size} kontak dipilih
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={bulkBusy}
              onClick={() => void applyBulkOptOut(false)}
              className="inline-flex items-center gap-1.5 rounded-full border border-emerald-300 bg-surface px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-50 disabled:opacity-50"
            >
              <CheckCircle size={14} /> Aktifkan
            </button>
            <button
              type="button"
              disabled={bulkBusy}
              onClick={() => void applyBulkOptOut(true)}
              className="inline-flex items-center gap-1.5 rounded-full border border-amber-300 bg-surface px-3 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-50 disabled:opacity-50"
            >
              <Prohibit size={14} /> Opt-Out
            </button>
            <button
              type="button"
              disabled={bulkBusy}
              onClick={() =>
                setDeletingTarget({
                  ids: Array.from(selectedIds),
                  label: `${selectedIds.size} kontak terpilih`,
                })
              }
              className="inline-flex items-center gap-1.5 rounded-full border border-rose-300 bg-surface px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50"
            >
              <Trash size={14} /> Hapus
            </button>
            <button
              type="button"
              disabled={bulkBusy}
              onClick={() => setSelectedIds(new Set())}
              className="rounded-full px-2.5 py-1.5 text-xs font-medium text-emerald-800/80 hover:text-emerald-950"
            >
              Batal
            </button>
          </div>
        </div>
      )}

      {/* Main Content Container */}
      <div className="overflow-hidden rounded-2xl border border-line bg-surface">
        {loading && contacts.length === 0 ? (
          <div className="divide-y divide-line-soft p-2">
            {Array.from({ length: 6 }).map((_, idx) => (
              <div key={idx} className="flex items-center gap-3 px-4 py-3.5">
                <div className="h-4 w-4 animate-pulse rounded bg-surface-2" />
                <div className="h-9 w-9 animate-pulse rounded-full bg-surface-2" />
                <div className="flex-1 space-y-2">
                  <div className="h-3.5 w-40 animate-pulse rounded bg-surface-2" />
                  <div className="h-3 w-28 animate-pulse rounded bg-surface-2" />
                </div>
                <div className="hidden h-5 w-16 animate-pulse rounded-full bg-surface-2 sm:block" />
              </div>
            ))}
          </div>
        ) : contacts.length === 0 ? (
          <div className="flex flex-col items-center px-6 py-14 text-center">
            <span className="flex h-12 w-12 items-center justify-center rounded-2xl border border-line bg-surface-2 text-fg-faint">
              <UsersThree size={24} />
            </span>
            <p className="mt-4 text-sm font-semibold text-fg">
              {hasFilters ? "Tidak ada kontak yang cocok" : "Belum ada kontak tersimpan"}
            </p>
            <p className="mt-1 max-w-[40ch] text-xs leading-relaxed text-fg-muted">
              {hasFilters
                ? "Coba ubah kata kunci pencarian, status, atau tag yang dipilih."
                : "Tambahkan kontak secara manual, impor dari CSV, atau tunggu pesan masuk dari WhatsApp."}
            </p>
            <div className="mt-5 flex flex-wrap justify-center gap-2">
              {hasFilters ? (
                <button type="button" className={btnGhost} onClick={resetFilters}>
                  Reset Filter
                </button>
              ) : (
                <>
                  <button type="button" className={btnGhost} onClick={() => setShowImportHint(true)}>
                    <UploadSimple size={15} /> Impor CSV
                  </button>
                  <button type="button" className={btnPrimary} onClick={() => setShowAdd(true)}>
                    <Plus size={15} weight="bold" /> Tambah Kontak
                  </button>
                </>
              )}
            </div>
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-line bg-surface-2/70 text-[11px] font-semibold uppercase tracking-wide text-fg-muted">
                  <tr>
                    <th className="w-11 px-4 py-3">
                      <input
                        type="checkbox"
                        checked={allVisibleSelected}
                        onChange={toggleSelectAll}
                        aria-label="Pilih semua kontak di halaman ini"
                        className="h-4 w-4 rounded border-line text-accent focus:ring-accent/30"
                      />
                    </th>
                    <th className="px-4 py-3">Kontak</th>
                    <th className="px-4 py-3">Tags</th>
                    <th className="px-4 py-3">Catatan</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Terdaftar</th>
                    <th className="px-4 py-3 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line-soft">
                  {contacts.map((c) => {
                    const tagList = tagsOf(c);
                    const cleanPhone = cleanPhoneOf(c);
                    const formattedPhone = formatPhoneDisplay(cleanPhone);
                    const isLid = isLidContact(c);
                    const checked = selectedIds.has(c.id);
                    const labelName = c.name || formattedPhone || (isLid ? "Kontak WhatsApp" : "Tanpa nomor");
                    const tone = avatarToneFor(c.name || cleanPhone || c.id);

                    return (
                      <tr
                        key={c.id}
                        className={`transition-colors ${
                          checked ? "bg-emerald-50/40" : "hover:bg-surface-2/40"
                        }`}
                      >
                        <td className="px-4 py-3.5 align-middle">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleSelectOne(c.id)}
                            aria-label={`Pilih ${labelName}`}
                            className="h-4 w-4 rounded border-line text-accent focus:ring-accent/30"
                          />
                        </td>
                        <td className="px-4 py-3.5 align-middle">
                          <div className="flex items-center gap-3">
                            <span
                              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full border text-xs font-semibold ${tone}`}
                              aria-hidden="true"
                            >
                              {initialsOf(c.name, cleanPhone)}
                            </span>
                            <div className="min-w-0">
                              <div className="truncate font-semibold text-fg">{labelName}</div>
                              <div className="mt-0.5 flex items-center gap-1.5 text-xs text-fg-faint">
                                {cleanPhone ? (
                                  <>
                                    <span className="bk-tabular font-mono">{formattedPhone}</span>
                                    <button
                                      type="button"
                                      onClick={() => void copyPhone(c.id, cleanPhone)}
                                      aria-label={`Salin nomor ${formattedPhone}`}
                                      title="Salin nomor"
                                      className="rounded p-0.5 text-fg-faint transition hover:bg-surface-2 hover:text-fg"
                                    >
                                      {copiedId === c.id ? (
                                        <Check size={12} weight="bold" className="text-emerald-600" />
                                      ) : (
                                        <Copy size={12} />
                                      )}
                                    </button>
                                  </>
                                ) : (
                                  <span>
                                    {isLid
                                      ? "ID Privasi WA · nomor belum tersedia"
                                      : "Tanpa nomor WhatsApp"}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-3.5 align-middle">
                          <div className="flex flex-wrap gap-1.5">
                            {tagList.length > 0 ? (
                              tagList.map((t) => (
                                <button
                                  key={t}
                                  type="button"
                                  onClick={() => {
                                    setSelectedTag(t);
                                    setPage(1);
                                  }}
                                  className="rounded-full border border-line bg-surface-2 px-2.5 py-0.5 text-[11px] font-medium text-fg-muted transition-colors hover:border-accent/40 hover:text-accent-bright"
                                >
                                  {t}
                                </button>
                              ))
                            ) : (
                              <span className="text-xs text-fg-faint">—</span>
                            )}
                          </div>
                        </td>
                        <td
                          className="max-w-[210px] truncate px-4 py-3.5 align-middle text-xs text-fg-muted"
                          title={c.notes ?? undefined}
                        >
                          {c.notes || <span className="text-fg-faint">—</span>}
                        </td>
                        <td className="px-4 py-3.5 align-middle">
                          {c.optedOut ? (
                            <span className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-2.5 py-0.5 text-[11px] font-semibold text-rose-700">
                              Opt-Out
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
                              Aktif
                            </span>
                          )}
                        </td>
                        <td className="bk-tabular whitespace-nowrap px-4 py-3.5 align-middle text-xs text-fg-faint">
                          {formatShortDate(c.createdAt)}
                        </td>
                        <td className="px-4 py-3.5 text-right align-middle">
                          <div className="inline-flex items-center justify-end gap-0.5">
                            {cleanPhone && (
                              <a
                                href={`https://wa.me/${cleanPhone}`}
                                target="_blank"
                                rel="noreferrer"
                                aria-label={`Chat ${labelName} di WhatsApp`}
                                title="Chat di WhatsApp"
                                className={`${btnIcon} hover:text-emerald-600`}
                              >
                                <WhatsappLogo size={16} weight="bold" />
                              </a>
                            )}
                            <button
                              type="button"
                              onClick={() => openEdit(c)}
                              aria-label={`Edit ${labelName}`}
                              title="Edit kontak"
                              className={btnIcon}
                            >
                              <PencilSimple size={15} />
                            </button>
                            <button
                              type="button"
                              onClick={() => void toggleOptOut(c)}
                              aria-label={c.optedOut ? `Aktifkan ${labelName}` : `Opt-out ${labelName}`}
                              title={c.optedOut ? "Aktifkan kontak" : "Tandai Opt-Out"}
                              className="rounded-lg px-2 py-1 text-xs font-medium text-fg-muted transition-colors hover:bg-surface-2 hover:text-fg"
                            >
                              {c.optedOut ? "Aktifkan" : "Opt-out"}
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeletingTarget({ ids: [c.id], label: labelName })}
                              aria-label={`Hapus ${labelName}`}
                              title="Hapus kontak"
                              className={`${btnIcon} hover:bg-rose-50 hover:text-rose-600`}
                            >
                              <Trash size={15} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Card Stack */}
            <div className="divide-y divide-line-soft md:hidden">
              <div className="flex items-center justify-between bg-surface-2/60 px-4 py-2.5 text-xs text-fg-muted">
                <label className="inline-flex items-center gap-2 font-medium">
                  <input
                    type="checkbox"
                    checked={allVisibleSelected}
                    onChange={toggleSelectAll}
                    className="h-4 w-4 rounded border-line text-accent focus:ring-accent/30"
                  />
                  Pilih semua ({contacts.length})
                </label>
                <span className="bk-tabular text-[11px] text-fg-faint">
                  {showingFrom}–{showingTo} / {total}
                </span>
              </div>
              {contacts.map((c) => {
                const tagList = tagsOf(c);
                const cleanPhone = cleanPhoneOf(c);
                const formattedPhone = formatPhoneDisplay(cleanPhone);
                const isLid = isLidContact(c);
                const checked = selectedIds.has(c.id);
                const labelName = c.name || formattedPhone || (isLid ? "Kontak WhatsApp" : "Tanpa nomor");
                const tone = avatarToneFor(c.name || cleanPhone || c.id);

                return (
                  <div
                    key={c.id}
                    className={`space-y-3 p-4 transition-colors ${checked ? "bg-emerald-50/40" : ""}`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex min-w-0 items-start gap-2.5">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleSelectOne(c.id)}
                          aria-label={`Pilih ${labelName}`}
                          className="mt-2 h-4 w-4 shrink-0 rounded border-line text-accent focus:ring-accent/30"
                        />
                        <span
                          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full border text-xs font-semibold ${tone}`}
                          aria-hidden="true"
                        >
                          {initialsOf(c.name, cleanPhone)}
                        </span>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-fg">{labelName}</p>
                          <div className="mt-0.5 flex items-center gap-1.5 text-xs text-fg-faint">
                            {cleanPhone ? (
                              <>
                                <span className="bk-tabular font-mono">{formattedPhone}</span>
                                <button
                                  type="button"
                                  onClick={() => void copyPhone(c.id, cleanPhone)}
                                  aria-label={`Salin nomor ${formattedPhone}`}
                                  className="rounded p-0.5 hover:bg-surface-2 hover:text-fg"
                                >
                                  {copiedId === c.id ? (
                                    <Check size={12} weight="bold" className="text-emerald-600" />
                                  ) : (
                                    <Copy size={12} />
                                  )}
                                </button>
                              </>
                            ) : (
                              <span>
                                {isLid ? "ID Privasi WA · belum tersedia" : "Tanpa nomor WhatsApp"}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                      {c.optedOut ? (
                        <span className="shrink-0 rounded-full border border-rose-200 bg-rose-50 px-2.5 py-0.5 text-[11px] font-semibold text-rose-700">
                          Opt-Out
                        </span>
                      ) : (
                        <span className="shrink-0 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
                          Aktif
                        </span>
                      )}
                    </div>

                    {(tagList.length > 0 || c.notes) && (
                      <div className="space-y-1.5 pl-6">
                        {tagList.length > 0 && (
                          <div className="flex flex-wrap gap-1.5">
                            {tagList.map((t) => (
                              <button
                                key={t}
                                type="button"
                                onClick={() => {
                                  setSelectedTag(t);
                                  setPage(1);
                                }}
                                className="rounded-full border border-line bg-surface-2 px-2 py-0.5 text-[11px] font-medium text-fg-muted"
                              >
                                {t}
                              </button>
                            ))}
                          </div>
                        )}
                        {c.notes && (
                          <p className="flex items-start gap-1.5 text-xs text-fg-muted">
                            <NotePencil size={13} className="mt-0.5 shrink-0 text-fg-faint" />
                            <span className="line-clamp-2">{c.notes}</span>
                          </p>
                        )}
                      </div>
                    )}

                    <div className="flex items-center justify-between gap-2 pl-6 pt-1">
                      <span className="bk-tabular text-[11px] text-fg-faint">
                        {formatShortDate(c.createdAt)}
                      </span>
                      <div className="flex items-center gap-1">
                        {cleanPhone && (
                          <a
                            href={`https://wa.me/${cleanPhone}`}
                            target="_blank"
                            rel="noreferrer"
                            aria-label={`Chat ${labelName} di WhatsApp`}
                            className="inline-flex h-8 items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 text-xs font-semibold text-emerald-700"
                          >
                            <WhatsappLogo size={14} weight="bold" /> Chat
                          </a>
                        )}
                        <button
                          type="button"
                          onClick={() => openEdit(c)}
                          aria-label={`Edit ${labelName}`}
                          className={`${btnIcon} border border-line`}
                        >
                          <PencilSimple size={14} />
                        </button>
                        <button
                          type="button"
                          onClick={() => void toggleOptOut(c)}
                          className="inline-flex h-8 items-center rounded-lg border border-line px-2 text-[11px] font-medium text-fg-muted"
                        >
                          {c.optedOut ? "Aktifkan" : "Opt-out"}
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeletingTarget({ ids: [c.id], label: labelName })}
                          aria-label={`Hapus ${labelName}`}
                          className={`${btnIcon} border border-line text-rose-600`}
                        >
                          <Trash size={14} />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}

        {/* Pagination */}
        {total > 0 && (
          <div className="flex flex-col gap-3 border-t border-line px-4 py-3 text-xs text-fg-muted sm:flex-row sm:items-center sm:justify-between">
            <span className="bk-tabular">
              Menampilkan <strong className="font-semibold text-fg">{showingFrom}–{showingTo}</strong> dari{" "}
              <strong className="font-semibold text-fg">{total.toLocaleString("id-ID")}</strong> kontak
            </span>
            {totalPages > 1 && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  className={btnGhost}
                  disabled={page <= 1 || loading}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  <CaretLeft size={14} /> Sebelumnya
                </button>
                <span className="bk-tabular px-1 font-medium text-fg">
                  {page} / {totalPages}
                </span>
                <button
                  type="button"
                  className={btnGhost}
                  disabled={page >= totalPages || loading}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                >
                  Berikutnya <CaretRight size={14} />
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Modal Edit Kontak */}
      {editingContact && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-[2px]"
          onClick={() => {
            if (!updating) setEditingContact(null);
          }}
        >
          <form
            role="dialog"
            aria-modal="true"
            aria-labelledby="edit-contact-title"
            onSubmit={(e) => void updateContact(e)}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-2xl border border-line bg-surface p-6 shadow-xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 id="edit-contact-title" className="font-display text-lg font-semibold text-fg">
                  Edit Kontak
                </h2>
                <p className="bk-tabular mt-0.5 font-mono text-xs text-fg-faint">
                  {formatPhoneDisplay(cleanPhoneOf(editingContact)) ||
                    (isLidContact(editingContact)
                      ? "ID Privasi WA · nomor belum tersedia"
                      : "Tanpa nomor WhatsApp")}
                </p>
              </div>
              <button
                type="button"
                aria-label="Tutup dialog edit"
                onClick={() => setEditingContact(null)}
                disabled={updating}
                className="rounded-lg p-1.5 text-fg-faint hover:bg-surface-2 hover:text-fg"
              >
                <X size={18} />
              </button>
            </div>

            <div className="mt-5 space-y-4">
              <div>
                <label htmlFor="edit-name" className="mb-1 block text-xs font-medium text-fg-muted">
                  Nama Kontak
                </label>
                <input
                  id="edit-name"
                  className={fieldClass}
                  placeholder="Nama kontak"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                />
              </div>
              <div>
                <label htmlFor="edit-tags" className="mb-1 block text-xs font-medium text-fg-muted">
                  Tags (pisahkan dengan koma)
                </label>
                <input
                  id="edit-tags"
                  className={fieldClass}
                  placeholder="vip, pelanggan, jabodetabek"
                  value={editTags}
                  onChange={(e) => setEditTags(e.target.value)}
                />
              </div>
              <div>
                <label htmlFor="edit-notes" className="mb-1 block text-xs font-medium text-fg-muted">
                  Catatan Internal
                </label>
                <textarea
                  id="edit-notes"
                  className={`${fieldClass} min-h-[88px] resize-y py-2.5`}
                  placeholder="Catatan mengenai kontak ini…"
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                />
              </div>
              <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-line bg-surface-2/60 px-3.5 py-2.5 text-sm text-fg">
                <input
                  type="checkbox"
                  checked={editOptedOut}
                  onChange={(e) => setEditOptedOut(e.target.checked)}
                  className="h-4 w-4 rounded border-line text-accent focus:ring-accent/30"
                />
                <span>Tandai Opt-Out (jangan kirim blast campaign)</span>
              </label>
            </div>

            <div className="mt-6 flex justify-end gap-2">
              <button
                type="button"
                className={btnGhost}
                onClick={() => setEditingContact(null)}
                disabled={updating}
              >
                Batal
              </button>
              <button type="submit" className={btnPrimary} disabled={updating}>
                {updating && <SpinnerGap size={15} className="animate-spin" />}
                {updating ? "Menyimpan…" : "Simpan Perubahan"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal Konfirmasi Hapus */}
      {deletingTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-[2px]"
          onClick={() => {
            if (!deleting) setDeletingTarget(null);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-contact-title"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl border border-line bg-surface p-6 shadow-xl"
          >
            <div className="flex items-start gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-rose-200 bg-rose-50 text-rose-600">
                <Trash size={18} weight="bold" />
              </span>
              <div>
                <h2 id="delete-contact-title" className="font-display text-base font-semibold text-fg">
                  Hapus kontak?
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-fg-muted">
                  Tindakan ini akan menghapus <strong className="text-fg">{deletingTarget.label}</strong> secara permanen dari buku kontak.
                </p>
              </div>
            </div>
            <div className="mt-6 flex justify-end gap-2">
              <button
                type="button"
                className={btnGhost}
                onClick={() => setDeletingTarget(null)}
                disabled={deleting}
              >
                Batal
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => void confirmDelete()}
                className="inline-flex min-h-10 items-center justify-center gap-2 rounded-full bg-rose-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-rose-700 disabled:opacity-50"
              >
                {deleting && <SpinnerGap size={15} className="animate-spin" />}
                {deleting ? "Menghapus…" : "Ya, Hapus"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
