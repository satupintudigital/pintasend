"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import {
  ArrowCounterClockwise,
  CaretDown,
  Check,
  CheckCircle,
  Copy,
  DownloadSimple,
  Eye,
  FileCsv,
  NotePencil,
  PencilSimple,
  Plus,
  Prohibit,
  SpinnerGap,
  Tag as TagIcon,
  Trash,
  UploadSimple,
  UsersThree,
  WhatsappLogo,
  X,
} from "@phosphor-icons/react";
import { DataTable, type DataTableColumnDef } from "@/components/data-table";
import {
  FormDialog,
  FormField,
  FormInput,
  FormSwitch,
  FormTextarea,
  zodResolver,
} from "@/components/form";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Checkbox, Select } from "@/components/ui/controls";
import { Dialog, Drawer } from "@/components/ui/Dialog";
import { ErrorBanner } from "@/components/ui/ErrorBanner";
import { formatDate, formatDateTime, formatNumber, formatPhoneId } from "@/lib/format";
import { notify } from "@/lib/notify";
import { displayPhoneFromChatId, isLidJid } from "@/lib/whatsappJid";

export type OutreachStatus = "active" | "warning" | "paused";

export interface ContactView {
  id: string;
  chatId: string | null;
  name: string | null;
  tags: string;
  optedOut: boolean;
  notes: string | null;
  createdAt: string;
  outreachStatus?: OutreachStatus;
  noResponseCount?: number;
  outreachPausedUntil?: string | null;
  lastFlagReason?: string | null;
  lastOutreachSentAt?: string | null;
  lastContactResponseAt?: string | null;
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

type OptedOutFilter = "all" | "active" | "opted_out";
type OutreachStatusFilter = "all" | OutreachStatus;
type BulkContactAction =
  | "opt_out"
  | "opt_in"
  | "delete"
  | "add_tag"
  | "remove_tag"
  | "reset_outreach";

const DEFAULT_PAGE_SIZE = 20;
const PAGE_SIZE_OPTIONS = [10, 20, 50, 100];
const MAX_VISIBLE_TAGS = 10;
const BULK_CHUNK_SIZE = 200;
const EXPORT_PAGE_SIZE = 100;
const EXPORT_MAX_PAGES = 100;

const AVATAR_TONES = [
  "bg-emerald-50 text-emerald-700 border-emerald-200/80",
  "bg-sky-50 text-sky-700 border-sky-200/80",
  "bg-amber-50 text-amber-800 border-amber-200/80",
  "bg-indigo-50 text-indigo-700 border-indigo-200/80",
  "bg-teal-50 text-teal-700 border-teal-200/80",
  "bg-slate-100 text-slate-700 border-slate-200",
];

const iconBtnCls =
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

const createContactSchema = z.object({
  nomor: z
    .string()
    .trim()
    .min(1, "Nomor WhatsApp wajib diisi.")
    .max(60, "Nomor WhatsApp terlalu panjang.")
    .refine(
      (val) => val.replace(/\D/g, "").length >= 8,
      "Masukkan nomor WhatsApp yang valid (mis. 081234567890).",
    ),
  name: z.string().trim().max(100, "Nama maksimal 100 karakter."),
  tags: z
    .string()
    .max(300, "Tags terlalu panjang.")
    .refine((val) => parseTags(val).length <= 10, "Maksimal 10 tag per kontak."),
  notes: z.string().max(500, "Catatan maksimal 500 karakter."),
});

const editContactSchema = z.object({
  name: z.string().trim().max(100, "Nama maksimal 100 karakter."),
  tags: z
    .string()
    .max(300, "Tags terlalu panjang.")
    .refine((val) => parseTags(val).length <= 10, "Maksimal 10 tag per kontak."),
  notes: z.string().max(500, "Catatan maksimal 500 karakter."),
  optedOut: z.boolean(),
});

const bulkTagSchema = z.object({
  tag: z
    .string()
    .trim()
    .min(1, "Nama tag wajib diisi.")
    .max(60, "Tag maksimal 60 karakter."),
});

type CreateContactValues = z.infer<typeof createContactSchema>;
type EditContactValues = z.infer<typeof editContactSchema>;
type BulkTagValues = z.infer<typeof bulkTagSchema>;

interface DeleteTarget {
  mode: "single" | "bulk";
  contactId?: string;
  chatIds?: string[];
  skippedCount?: number;
  label: string;
  clearSelection?: () => void;
}

interface BulkTagTarget {
  rows: ContactView[];
  clearSelection: () => void;
}

async function safeReadJson<T>(res: Response): Promise<Partial<T>> {
  try {
    const parsed: unknown = await res.json();
    if (parsed && typeof parsed === "object") {
      return parsed as Partial<T>;
    }
    return {};
  } catch {
    return {};
  }
}

function cleanPhoneOf(contact: ContactView): string {
  return displayPhoneFromChatId(contact.chatId);
}

function isLidContact(contact: ContactView): boolean {
  return isLidJid(contact.chatId);
}

function formatContactPhone(contact: ContactView): string {
  const digits = cleanPhoneOf(contact);
  if (!digits) return "";
  return formatPhoneId(digits);
}

function contactLabelOf(contact: ContactView): string {
  const formattedPhone = formatContactPhone(contact);
  if (contact.name?.trim()) return contact.name.trim();
  if (formattedPhone) return formattedPhone;
  return isLidContact(contact) ? "Kontak WhatsApp" : "Tanpa nomor";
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
    const parsed: unknown =
      typeof contact.tags === "string" ? JSON.parse(contact.tags) : contact.tags;
    return Array.isArray(parsed)
      ? parsed.filter((t): t is string => typeof t === "string" && t.trim().length > 0)
      : [];
  } catch {
    return [];
  }
}

function outreachStatusOf(contact: ContactView): OutreachStatus {
  if (contact.outreachStatus === "warning" || contact.outreachStatus === "paused") {
    return contact.outreachStatus;
  }
  return "active";
}

function outreachTone(status: OutreachStatus): "neutral" | "warning" | "danger" {
  if (status === "paused") return "danger";
  if (status === "warning") return "warning";
  return "neutral";
}

function outreachLabelOf(contact: ContactView, maxNoResponse: number): string {
  const status = outreachStatusOf(contact);
  if (status === "paused") return "Di-skip • Tanpa Respons";
  if (status === "warning") {
    return `Menunggu Respons (${contact.noResponseCount ?? 0}/${maxNoResponse})`;
  }
  return "Aktif";
}

function outreachExportValue(contact: ContactView, maxNoResponse: number): string {
  const status = outreachStatusOf(contact);
  if (status === "paused") {
    return contact.outreachPausedUntil
      ? `Di-skip • Tanpa Respons (hingga ${formatDate(contact.outreachPausedUntil)})`
      : "Di-skip • Tanpa Respons";
  }
  if (status === "warning") {
    return `Menunggu Respons (${contact.noResponseCount ?? 0}/${maxNoResponse})`;
  }
  return "Aktif";
}

function outreachTooltipOf(contact: ContactView): string | undefined {
  const status = outreachStatusOf(contact);
  const parts: string[] = [];
  if (status === "paused" && contact.outreachPausedUntil) {
    parts.push(`Cooldown hingga ${formatDateTime(contact.outreachPausedUntil)}`);
  }
  if (contact.lastFlagReason) {
    parts.push(contact.lastFlagReason);
  }
  return parts.length > 0 ? parts.join(" · ") : undefined;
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

async function runBulkContactsRequest(
  chatIds: string[],
  action: BulkContactAction,
  tag?: string,
): Promise<number> {
  const uniqueIds = Array.from(new Set(chatIds.map((id) => id.trim()).filter(Boolean)));
  let totalAffected = 0;
  for (let i = 0; i < uniqueIds.length; i += BULK_CHUNK_SIZE) {
    const chunk = uniqueIds.slice(i, i + BULK_CHUNK_SIZE);
    const res = await fetch("/api/campaigns/contacts/bulk", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chatIds: chunk,
        action,
        ...(tag ? { tag } : {}),
      }),
    });
    const data = await safeReadJson<{ ok?: boolean; affected?: number; error?: string }>(res);
    if (!res.ok) {
      throw new Error(data.error ?? "Gagal menjalankan aksi massal kontak.");
    }
    totalAffected += Number(data.affected ?? 0);
  }
  return totalAffected;
}

function TagOverflowDropdown({
  tags,
  selectedTag,
  onSelectTag,
}: {
  tags: ContactTagSummary[];
  selectedTag: string;
  onSelectTag: (tag: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const containerRef = useRef<HTMLDivElement | null>(null);

  const selectedInOverflow = useMemo(
    () => tags.some((t) => t.name === selectedTag),
    [tags, selectedTag],
  );

  const filteredTags = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return tags;
    return tags.filter((t) => t.name.toLowerCase().includes(q));
  }, [tags, search]);

  useEffect(() => {
    if (!open) return;

    function handlePointerDown(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
      }
    }

    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  return (
    <div ref={containerRef} className="relative shrink-0">
      <button
        type="button"
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={() => {
          setOpen((prev) => !prev);
          setSearch("");
        }}
        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 ${
          selectedInOverflow
            ? "border-accent bg-accent/10 text-accent-bright"
            : "border-line bg-surface text-fg-muted hover:bg-surface-2 hover:text-fg"
        }`}
      >
        <span>
          {selectedInOverflow ? selectedTag : `+${tags.length} lainnya`}
        </span>
        <CaretDown
          size={12}
          weight="bold"
          className={`transition-transform ${open ? "rotate-180" : ""}`}
          aria-hidden="true"
        />
      </button>

      {open ? (
        <div
          role="menu"
          aria-label="Tag lainnya"
          className="absolute left-0 z-30 mt-2 w-60 rounded-2xl border border-line bg-surface p-2 shadow-lg"
        >
          {tags.length > 6 ? (
            <div className="mb-1.5 px-1">
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari tag…"
                aria-label="Cari tag lainnya"
                className="h-8 w-full rounded-lg border border-line bg-ink-2 px-2.5 text-xs text-fg placeholder:text-fg-faint focus:border-accent focus:bg-surface focus:outline-none focus:ring-2 focus:ring-accent/20"
              />
            </div>
          ) : null}
          <div className="max-h-60 space-y-0.5 overflow-y-auto">
            {filteredTags.length === 0 ? (
              <p className="px-2.5 py-3 text-center text-xs text-fg-faint">
                Tag tidak ditemukan
              </p>
            ) : (
              filteredTags.map((t) => {
                const isSelected = selectedTag === t.name;
                return (
                  <button
                    key={t.id}
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      onSelectTag(isSelected ? "" : t.name);
                      setOpen(false);
                    }}
                    className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors ${
                      isSelected
                        ? "bg-accent/10 font-semibold text-accent-bright"
                        : "text-fg hover:bg-surface-2"
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-1.5">
                      {isSelected ? (
                        <Check size={12} weight="bold" className="shrink-0" aria-hidden="true" />
                      ) : null}
                      <span className="truncate">{t.name}</span>
                    </span>
                    <span className="bk-tabular shrink-0 font-mono text-[10px] text-fg-faint">
                      {formatNumber(t.memberCount)}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function ContactsPanel({ hasAddon }: { hasAddon: boolean }) {
  const [contacts, setContacts] = useState<ContactView[]>([]);
  const [total, setTotal] = useState(0);
  const [stats, setStats] = useState<ContactStats | null>(null);
  const [allTags, setAllTags] = useState<ContactTagSummary[]>([]);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const [query, setQuery] = useState("");
  const [selectedTag, setSelectedTag] = useState("");
  const [optedOutFilter, setOptedOutFilter] = useState<OptedOutFilter>("all");
  const [outreachStatusFilter, setOutreachStatusFilter] = useState<OutreachStatusFilter>("all");
  const [maxNoResponse, setMaxNoResponse] = useState(2);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [resettingOutreachId, setResettingOutreachId] = useState<string | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);

  // Dialogs & Drawers
  const [addDialogOpen, setAddDialogOpen] = useState(false);
  const [editingContact, setEditingContact] = useState<ContactView | null>(null);
  const [detailContact, setDetailContact] = useState<ContactView | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget | null>(null);
  const [bulkTagTarget, setBulkTagTarget] = useState<BulkTagTarget | null>(null);

  // CSV Import Modal
  const fileRef = useRef<HTMLInputElement>(null);
  const [importDialogOpen, setImportDialogOpen] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState("");

  const contactsAbortRef = useRef<AbortController | null>(null);
  const statsAbortRef = useRef<AbortController | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const addForm = useForm<CreateContactValues>({
    resolver: zodResolver(createContactSchema),
    defaultValues: { nomor: "", name: "", tags: "", notes: "" },
  });

  const editForm = useForm<EditContactValues>({
    resolver: zodResolver(editContactSchema),
    defaultValues: { name: "", tags: "", notes: "", optedOut: false },
  });

  const bulkTagForm = useForm<BulkTagValues>({
    resolver: zodResolver(bulkTagSchema),
    defaultValues: { tag: "" },
  });

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  useEffect(() => {
    let active = true;
    void fetch("/api/campaigns/outreach-settings")
      .then((res) =>
        res.ok ? safeReadJson<{ ok?: boolean; maxNoResponse?: number }>(res) : null,
      )
      .then((data) => {
        if (!active || !data?.ok) return;
        if (typeof data.maxNoResponse === "number" && data.maxNoResponse >= 1) {
          setMaxNoResponse(data.maxNoResponse);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const fetchStats = useCallback(async () => {
    statsAbortRef.current?.abort();
    const controller = new AbortController();
    statsAbortRef.current = controller;
    try {
      const res = await fetch("/api/campaigns/contacts?tab=stats", {
        signal: controller.signal,
      });
      const data = await safeReadJson<{
        ok?: boolean;
        stats?: ContactStats;
        tags?: ContactTagSummary[];
        error?: string;
      }>(res);
      if (!res.ok || !data.ok) {
        notify.error(data.error ?? "Gagal memuat ringkasan kontak");
        return;
      }
      if (data.stats) setStats(data.stats);
      if (Array.isArray(data.tags)) setAllTags(data.tags);
    } catch (e) {
      if ((e as Error)?.name === "AbortError") return;
      notify.error("Gagal memuat ringkasan kontak");
    }
  }, []);

  const fetchContacts = useCallback(async () => {
    contactsAbortRef.current?.abort();
    const controller = new AbortController();
    contactsAbortRef.current = controller;
    setLoadError("");
    try {
      const params = new URLSearchParams({
        page: String(page),
        limit: String(pageSize),
      });
      const trimmedQ = query.trim();
      if (trimmedQ) params.set("q", trimmedQ);
      if (selectedTag) params.set("tag", selectedTag);
      if (optedOutFilter === "active") params.set("optedOut", "false");
      if (optedOutFilter === "opted_out") params.set("optedOut", "true");
      if (outreachStatusFilter !== "all") params.set("outreachStatus", outreachStatusFilter);

      const res = await fetch(`/api/campaigns/contacts?${params.toString()}`, {
        signal: controller.signal,
      });
      const data = await safeReadJson<{
        contacts?: ContactView[];
        total?: number;
        error?: string;
      }>(res);
      if (!res.ok) {
        setLoadError(data.error ?? "Gagal memuat kontak");
        setContacts([]);
        setTotal(0);
        return;
      }
      const nextContacts = data.contacts ?? [];
      const nextTotal = Number(data.total ?? 0);
      setContacts(nextContacts);
      setTotal(nextTotal);
      setLastUpdated(new Date());
      const totalPagesNow = Math.max(1, Math.ceil(nextTotal / pageSize));
      if (page > totalPagesNow) {
        setPage(totalPagesNow);
      }
    } catch (e) {
      if ((e as Error)?.name === "AbortError") return;
      setLoadError(e instanceof Error ? e.message : "Gagal memuat kontak");
    } finally {
      if (!controller.signal.aborted) {
        setLoading(false);
      }
    }
  }, [page, pageSize, query, selectedTag, optedOutFilter, outreachStatusFilter]);

  useEffect(() => {
    const t = setTimeout(() => {
      void fetchContacts();
    }, 0);
    return () => {
      clearTimeout(t);
      contactsAbortRef.current?.abort();
    };
  }, [fetchContacts, refreshKey]);

  useEffect(() => {
    const t = setTimeout(() => {
      void fetchStats();
    }, 0);
    return () => {
      clearTimeout(t);
      statsAbortRef.current?.abort();
    };
  }, [fetchStats, refreshKey]);

  const triggerRefresh = useCallback((resetToFirstPage = false) => {
    setLoadError("");
    setLoading(true);
    if (resetToFirstPage) {
      setPage(1);
    }
    setRefreshKey((k) => k + 1);
  }, []);

  const handleSearchChange = useCallback(
    (next: string) => {
      if (next.trim() === query.trim() && page === 1) {
        if (next !== query) setQuery(next);
        return;
      }
      setLoading(true);
      setQuery(next);
      setPage(1);
    },
    [query, page],
  );

  const handlePageChange = useCallback(
    (nextPage: number) => {
      if (nextPage === page) return;
      setLoading(true);
      setPage(nextPage);
    },
    [page],
  );

  const handlePageSizeChange = useCallback(
    (nextSize: number) => {
      if (nextSize === pageSize && page === 1) return;
      setLoading(true);
      setPageSize(nextSize);
      setPage(1);
    },
    [pageSize, page],
  );

  const handleStatusFilterChange = useCallback(
    (next: OptedOutFilter) => {
      if (next === optedOutFilter && page === 1) return;
      setLoading(true);
      setOptedOutFilter(next);
      setPage(1);
    },
    [optedOutFilter, page],
  );

  const handleTagFilterChange = useCallback(
    (nextTag: string) => {
      if (nextTag === selectedTag && page === 1) return;
      setLoading(true);
      setSelectedTag(nextTag);
      setPage(1);
    },
    [selectedTag, page],
  );

  const handleOutreachStatusFilterChange = useCallback(
    (next: OutreachStatusFilter) => {
      if (next === outreachStatusFilter && page === 1) return;
      setLoading(true);
      setOutreachStatusFilter(next);
      setPage(1);
    },
    [outreachStatusFilter, page],
  );

  const handleResetFilters = useCallback(() => {
    if (
      !query &&
      !selectedTag &&
      optedOutFilter === "all" &&
      outreachStatusFilter === "all" &&
      page === 1
    ) {
      return;
    }
    setLoading(true);
    setQuery("");
    setSelectedTag("");
    setOptedOutFilter("all");
    setOutreachStatusFilter("all");
    setPage(1);
  }, [query, selectedTag, optedOutFilter, outreachStatusFilter, page]);

  const handleCopyText = useCallback(async (key: string, value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      notify.success(`${label} disalin ke clipboard`);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? null : prev));
      }, 1800);
    } catch {
      notify.error(`Tidak dapat menyalin ${label.toLowerCase()} ke clipboard.`);
    }
  }, []);

  const openAddDialog = useCallback(() => {
    addForm.reset({ nomor: "", name: "", tags: "", notes: "" });
    setAddDialogOpen(true);
  }, [addForm]);

  const openEditDialog = useCallback(
    (contact: ContactView) => {
      setDetailContact(null);
      editForm.reset({
        name: contact.name ?? "",
        tags: tagsOf(contact).join(", "),
        notes: contact.notes ?? "",
        optedOut: contact.optedOut,
      });
      setEditingContact(contact);
    },
    [editForm],
  );

  const handleCreateContact = useCallback(
    async (values: CreateContactValues) => {
      try {
        const res = await fetch("/api/campaigns/contacts", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            nomor: values.nomor.trim(),
            name: values.name.trim() || undefined,
            tags: parseTags(values.tags),
            notes: values.notes.trim() || undefined,
          }),
        });
        const data = await safeReadJson<{ error?: string }>(res);
        if (!res.ok) {
          const message = data.error ?? "Gagal menyimpan kontak.";
          addForm.setError("nomor", { message });
          notify.error(message);
          return;
        }
        setAddDialogOpen(false);
        addForm.reset({ nomor: "", name: "", tags: "", notes: "" });
        notify.success("Kontak berhasil ditambahkan.");
        triggerRefresh(true);
      } catch (err) {
        const message = err instanceof Error ? err.message : "Gagal menyimpan kontak.";
        notify.error(message);
      }
    },
    [addForm, triggerRefresh],
  );

  const handleUpdateContact = useCallback(
    async (values: EditContactValues) => {
      if (!editingContact) return;
      try {
        const res = await fetch(`/api/campaigns/contacts/${editingContact.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: values.name.trim() || null,
            tags: parseTags(values.tags),
            notes: values.notes.trim() || null,
            optedOut: values.optedOut,
          }),
        });
        const data = await safeReadJson<{ error?: string }>(res);
        if (!res.ok) {
          const message = data.error ?? "Gagal mengupdate kontak.";
          editForm.setError("name", { message });
          notify.error(message);
          return;
        }
        setEditingContact(null);
        notify.success("Perubahan kontak berhasil disimpan.");
        triggerRefresh(false);
      } catch (err) {
        const message = err instanceof Error ? err.message : "Gagal mengupdate kontak.";
        notify.error(message);
      }
    },
    [editingContact, editForm, triggerRefresh],
  );

  const handleToggleOptOut = useCallback(
    async (contact: ContactView) => {
      if (togglingId) return;
      setTogglingId(contact.id);
      const nextOptedOut = !contact.optedOut;
      try {
        const res = await fetch(`/api/campaigns/contacts/${contact.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ optedOut: nextOptedOut }),
        });
        const data = await safeReadJson<{ error?: string }>(res);
        if (!res.ok) {
          notify.error(data.error ?? "Gagal mengubah status kontak.");
          return;
        }
        setDetailContact((prev) =>
          prev && prev.id === contact.id ? { ...prev, optedOut: nextOptedOut } : prev,
        );
        notify.success(
          nextOptedOut
            ? "Kontak ditandai Opt-Out (tidak akan menerima broadcast)."
            : "Kontak kembali diaktifkan.",
        );
        triggerRefresh(false);
      } catch (err) {
        notify.error(err instanceof Error ? err.message : "Gagal mengubah status kontak.");
      } finally {
        setTogglingId(null);
      }
    },
    [togglingId, triggerRefresh],
  );

  const handleResetOutreach = useCallback(
    async (contact: ContactView) => {
      if (resettingOutreachId) return;
      setResettingOutreachId(contact.id);
      try {
        const res = await fetch(
          `/api/campaigns/contacts/${encodeURIComponent(contact.id)}/reset-outreach`,
          { method: "POST" },
        );
        const data = await safeReadJson<{ ok?: boolean; affected?: number; error?: string }>(res);
        if (!res.ok || !data.ok) {
          throw new Error(data.error ?? "Gagal mereset status broadcast kontak.");
        }
        notify.success(`Status broadcast ${contactLabelOf(contact)} direset ke Aktif.`);
        setDetailContact((prev) =>
          prev && prev.id === contact.id
            ? {
                ...prev,
                outreachStatus: "active",
                noResponseCount: 0,
                outreachPausedUntil: null,
                lastFlagReason: null,
              }
            : prev,
        );
        triggerRefresh(false);
      } catch (err) {
        notify.error(err instanceof Error ? err.message : "Gagal mereset status broadcast kontak.");
      } finally {
        setResettingOutreachId(null);
      }
    },
    [resettingOutreachId, triggerRefresh],
  );

  const handleBulkResetOutreach = useCallback(
    async (rows: ContactView[], clearSelection: () => void) => {
      if (bulkBusy || rows.length === 0) return;
      const chatIds = rows
        .map((r) => r.chatId?.trim() ?? "")
        .filter((id) => id.length > 0);
      const skipped = rows.length - chatIds.length;
      if (chatIds.length === 0) {
        notify.warning("Kontak terpilih tidak memiliki nomor WhatsApp yang valid.");
        return;
      }

      setBulkBusy(true);
      try {
        const affected = await runBulkContactsRequest(chatIds, "reset_outreach");
        const skipNote =
          skipped > 0 ? `${skipped} kontak tanpa nomor WhatsApp dilewati.` : undefined;
        if (affected > 0) {
          notify.success(
            `Status broadcast ${formatNumber(affected)} kontak berhasil direset.`,
            skipNote,
          );
        } else {
          notify.info("Tidak ada perubahan status broadcast untuk kontak terpilih.", skipNote);
        }
        clearSelection();
        triggerRefresh(false);
      } catch (err) {
        notify.error(
          err instanceof Error ? err.message : "Gagal mereset status broadcast kontak terpilih.",
        );
      } finally {
        setBulkBusy(false);
      }
    },
    [bulkBusy, triggerRefresh],
  );

  const handleBulkOptStatus = useCallback(
    async (rows: ContactView[], action: "opt_in" | "opt_out", clearSelection: () => void) => {
      if (bulkBusy || rows.length === 0) return;
      const chatIds = rows
        .map((r) => r.chatId?.trim() ?? "")
        .filter((id) => id.length > 0);
      const skipped = rows.length - chatIds.length;
      if (chatIds.length === 0) {
        notify.warning("Kontak terpilih tidak memiliki nomor WhatsApp yang valid.");
        return;
      }

      setBulkBusy(true);
      try {
        const affected = await runBulkContactsRequest(chatIds, action);
        const actionLabel = action === "opt_out" ? "ditandai Opt-Out" : "diaktifkan";
        const skipNote =
          skipped > 0 ? `${skipped} kontak tanpa nomor WhatsApp dilewati.` : undefined;
        if (affected > 0) {
          notify.success(`${formatNumber(affected)} kontak berhasil ${actionLabel}.`, skipNote);
        } else {
          notify.info(
            `Tidak ada perubahan status untuk kontak terpilih.`,
            skipNote,
          );
        }
        clearSelection();
        triggerRefresh(false);
      } catch (err) {
        notify.error(err instanceof Error ? err.message : "Gagal memperbarui kontak terpilih.");
      } finally {
        setBulkBusy(false);
      }
    },
    [bulkBusy, triggerRefresh],
  );

  const openBulkTagDialog = useCallback(
    (rows: ContactView[], clearSelection: () => void) => {
      const hasValidChatId = rows.some((r) => Boolean(r.chatId?.trim()));
      if (!hasValidChatId) {
        notify.warning("Kontak terpilih tidak memiliki nomor WhatsApp yang valid.");
        return;
      }
      bulkTagForm.reset({ tag: "" });
      setBulkTagTarget({ rows, clearSelection });
    },
    [bulkTagForm],
  );

  const handleBulkAddTag = useCallback(
    async (values: BulkTagValues) => {
      if (!bulkTagTarget) return;
      const cleanTag = values.tag.trim();
      const chatIds = bulkTagTarget.rows
        .map((r) => r.chatId?.trim() ?? "")
        .filter((id) => id.length > 0);
      const skipped = bulkTagTarget.rows.length - chatIds.length;
      if (chatIds.length === 0) {
        notify.warning("Kontak terpilih tidak memiliki nomor WhatsApp yang valid.");
        setBulkTagTarget(null);
        return;
      }

      try {
        const affected = await runBulkContactsRequest(chatIds, "add_tag", cleanTag);
        const skipNote =
          skipped > 0 ? `${skipped} kontak tanpa nomor WhatsApp dilewati.` : undefined;
        if (affected > 0) {
          notify.success(
            `Tag "${cleanTag}" ditambahkan ke ${formatNumber(affected)} kontak.`,
            skipNote,
          );
        } else {
          notify.info(
            `Tidak ada kontak yang diubah (tag sudah ada atau batas 10 tag tercapai).`,
            skipNote,
          );
        }
        const clear = bulkTagTarget.clearSelection;
        setBulkTagTarget(null);
        clear();
        triggerRefresh(false);
      } catch (err) {
        const message = err instanceof Error ? err.message : "Gagal menambahkan tag.";
        bulkTagForm.setError("tag", { message });
        notify.error(message);
      }
    },
    [bulkTagTarget, bulkTagForm, triggerRefresh],
  );

  const requestBulkDelete = useCallback((rows: ContactView[], clearSelection: () => void) => {
    const chatIds = rows
      .map((r) => r.chatId?.trim() ?? "")
      .filter((id) => id.length > 0);
    const skipped = rows.length - chatIds.length;
    if (chatIds.length === 0) {
      notify.warning("Kontak terpilih tidak memiliki nomor WhatsApp yang valid.");
      return;
    }
    setDeleteTarget({
      mode: "bulk",
      chatIds,
      skippedCount: skipped,
      label:
        skipped > 0
          ? `${formatNumber(chatIds.length)} kontak terpilih (${skipped} tanpa nomor dilewati)`
          : `${formatNumber(chatIds.length)} kontak terpilih`,
      clearSelection,
    });
  }, []);

  const requestSingleDelete = useCallback((contact: ContactView) => {
    setDeleteTarget({
      mode: "single",
      contactId: contact.id,
      label: contactLabelOf(contact),
    });
  }, []);

  const handleConfirmDelete = useCallback(async () => {
    if (!deleteTarget) return;

    if (deleteTarget.mode === "single" && deleteTarget.contactId) {
      const res = await fetch(`/api/campaigns/contacts/${deleteTarget.contactId}`, {
        method: "DELETE",
      });
      const data = await safeReadJson<{ error?: string }>(res);
      if (!res.ok) {
        throw new Error(data.error ?? "Gagal menghapus kontak.");
      }
      if (detailContact?.id === deleteTarget.contactId) {
        setDetailContact(null);
      }
      setDeleteTarget(null);
      notify.success("Kontak berhasil dihapus.");
      triggerRefresh(false);
      return;
    }

    const chatIds = deleteTarget.chatIds ?? [];
    const affected = await runBulkContactsRequest(chatIds, "delete");
    const skipNote =
      deleteTarget.skippedCount && deleteTarget.skippedCount > 0
        ? `${deleteTarget.skippedCount} kontak tanpa nomor WhatsApp dilewati.`
        : undefined;
    const clear = deleteTarget.clearSelection;
    setDeleteTarget(null);
    if (detailContact?.chatId && chatIds.includes(detailContact.chatId)) {
      setDetailContact(null);
    }
    if (clear) clear();
    notify.success(`${formatNumber(affected)} kontak berhasil dihapus.`, skipNote);
    triggerRefresh(false);
  }, [deleteTarget, detailContact, triggerRefresh]);

  const handleImportCsv = useCallback(
    async (file: File) => {
      setImporting(true);
      setImportError("");
      try {
        const csv = await file.text();
        const res = await fetch("/api/campaigns/contacts", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ csv }),
        });
        const data = await safeReadJson<{
          inserted?: number;
          updated?: number;
          invalid?: number;
          error?: string;
        }>(res);
        if (!res.ok) {
          const message = data.error ?? "Gagal mengimpor CSV.";
          setImportError(message);
          notify.error(message);
          return;
        }
        const summary = `${data.inserted ?? 0} baru, ${data.updated ?? 0} diperbarui${
          data.invalid ? `, ${data.invalid} baris dilewati` : ""
        }.`;
        notify.success("Impor CSV selesai", summary);
        setImportDialogOpen(false);
        setImportError("");
        triggerRefresh(true);
      } catch (err) {
        const message = err instanceof Error ? err.message : "Gagal mengimpor CSV.";
        setImportError(message);
        notify.error(message);
      } finally {
        setImporting(false);
        if (fileRef.current) fileRef.current.value = "";
      }
    },
    [triggerRefresh],
  );

  const handleExportAll = useCallback(async (): Promise<ContactView[]> => {
    const collected: ContactView[] = [];
    const trimmedQ = query.trim();
    for (let currentPage = 1; currentPage <= EXPORT_MAX_PAGES; currentPage++) {
      const params = new URLSearchParams({
        page: String(currentPage),
        limit: String(EXPORT_PAGE_SIZE),
      });
      if (trimmedQ) params.set("q", trimmedQ);
      if (selectedTag) params.set("tag", selectedTag);
      if (optedOutFilter === "active") params.set("optedOut", "false");
      if (optedOutFilter === "opted_out") params.set("optedOut", "true");
      if (outreachStatusFilter !== "all") params.set("outreachStatus", outreachStatusFilter);

      const res = await fetch(`/api/campaigns/contacts?${params.toString()}`);
      const data = await safeReadJson<{
        contacts?: ContactView[];
        total?: number;
        error?: string;
      }>(res);
      if (!res.ok) {
        throw new Error(data.error ?? "Gagal mengekspor semua kontak.");
      }
      const chunk = data.contacts ?? [];
      collected.push(...chunk);
      const expectedTotal = Number(data.total ?? collected.length);
      if (chunk.length < EXPORT_PAGE_SIZE || collected.length >= expectedTotal) {
        break;
      }
    }
    return collected;
  }, [query, selectedTag, optedOutFilter, outreachStatusFilter]);

  const columns = useMemo<DataTableColumnDef<ContactView>[]>(
    () => [
      {
        id: "name",
        accessorKey: "name",
        enableSorting: false,
        header: "Kontak",
        meta: {
          sticky: true,
          exportHeader: "Nama",
          exportValue: (row) => row.name ?? "",
          cellClassName: "min-w-[210px]",
        },
        cell: ({ row }) => {
          const c = row.original;
          const cleanPhone = cleanPhoneOf(c);
          const labelName = contactLabelOf(c);
          const tone = avatarToneFor(c.name || cleanPhone || c.id);
          return (
            <button
              type="button"
              onClick={() => setDetailContact(c)}
              className="group flex min-w-0 items-center gap-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 rounded-lg"
            >
              <span
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full border text-xs font-semibold ${tone}`}
                aria-hidden="true"
              >
                {initialsOf(c.name, cleanPhone)}
              </span>
              <span className="min-w-0">
                <span className="block truncate font-semibold text-fg transition-colors group-hover:text-accent-bright">
                  {labelName}
                </span>
                {!c.name && isLidContact(c) && !cleanPhone ? (
                  <span className="block truncate text-[11px] text-fg-faint">
                    ID Privasi WA · nomor belum tersedia
                  </span>
                ) : null}
              </span>
            </button>
          );
        },
      },
      {
        id: "nomor",
        accessorFn: (row) => cleanPhoneOf(row),
        enableSorting: false,
        header: "Nomor WhatsApp",
        meta: {
          exportHeader: "Nomor",
          exportValue: (row) => cleanPhoneOf(row),
          cellClassName: "whitespace-nowrap",
        },
        cell: ({ row }) => {
          const c = row.original;
          const cleanPhone = cleanPhoneOf(c);
          const formattedPhone = formatContactPhone(c);
          if (!cleanPhone) {
            return (
              <span className="text-xs text-fg-faint">
                {isLidContact(c) ? "ID Privasi WA" : "Tanpa nomor"}
              </span>
            );
          }
          const copyId = `phone:${c.id}`;
          return (
            <div className="inline-flex items-center gap-1.5 text-xs text-fg-muted">
              <span className="bk-tabular font-mono">{formattedPhone}</span>
              <button
                type="button"
                onClick={() => void handleCopyText(copyId, cleanPhone, "Nomor")}
                aria-label={`Salin nomor ${formattedPhone}`}
                title="Salin nomor"
                className="rounded p-1 text-fg-faint transition hover:bg-surface-2 hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
              >
                {copiedKey === copyId ? (
                  <Check size={12} weight="bold" className="text-emerald-600" aria-hidden="true" />
                ) : (
                  <Copy size={12} aria-hidden="true" />
                )}
              </button>
            </div>
          );
        },
      },
      {
        id: "tags",
        accessorFn: (row) => tagsOf(row).join(";"),
        enableSorting: false,
        header: "Tags",
        meta: {
          exportHeader: "Tags",
          exportValue: (row) => tagsOf(row).join(";"),
          cellClassName: "min-w-[140px]",
        },
        cell: ({ row }) => {
          const tagList = tagsOf(row.original);
          if (tagList.length === 0) {
            return <span className="text-xs text-fg-faint">—</span>;
          }
          const visible = tagList.slice(0, 3);
          const remaining = tagList.length - visible.length;
          return (
            <div className="flex flex-wrap items-center gap-1">
              {visible.map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => handleTagFilterChange(t)}
                  className="rounded-full border border-line bg-surface-2 px-2 py-0.5 text-[11px] font-medium text-fg-muted transition-colors hover:border-accent/40 hover:text-accent-bright"
                >
                  {t}
                </button>
              ))}
              {remaining > 0 ? (
                <span
                  title={tagList.slice(3).join(", ")}
                  className="rounded-full border border-line bg-surface px-1.5 py-0.5 font-mono text-[10px] font-medium text-fg-faint"
                >
                  +{remaining}
                </span>
              ) : null}
            </div>
          );
        },
      },
      {
        id: "notes",
        accessorKey: "notes",
        enableSorting: false,
        header: "Catatan",
        meta: {
          exportHeader: "Catatan",
          exportValue: (row) => row.notes ?? "",
          cellClassName: "max-w-[200px]",
        },
        cell: ({ row }) => {
          const note = row.original.notes;
          if (!note) return <span className="text-xs text-fg-faint">—</span>;
          return (
            <p className="truncate text-xs text-fg-muted" title={note}>
              {note}
            </p>
          );
        },
      },
      {
        id: "optedOut",
        accessorKey: "optedOut",
        enableSorting: false,
        header: "Status",
        meta: {
          exportHeader: "Status",
          exportValue: (row) => (row.optedOut ? "Opt-Out" : "Aktif"),
          cellClassName: "whitespace-nowrap",
        },
        cell: ({ row }) => (
          <Badge tone={row.original.optedOut ? "danger" : "success"}>
            {row.original.optedOut ? "Opt-Out" : "Aktif"}
          </Badge>
        ),
      },
      {
        id: "outreachStatus",
        accessorFn: (row) => outreachStatusOf(row),
        enableSorting: false,
        header: "Status Broadcast",
        meta: {
          exportHeader: "Status Broadcast",
          exportValue: (row) => outreachExportValue(row, maxNoResponse),
          cellClassName: "whitespace-nowrap",
        },
        cell: ({ row }) => {
          const c = row.original;
          const status = outreachStatusOf(c);
          const tooltip = outreachTooltipOf(c);
          return (
            <span title={tooltip} className="inline-flex">
              <Badge tone={outreachTone(status)}>{outreachLabelOf(c, maxNoResponse)}</Badge>
            </span>
          );
        },
      },
      {
        id: "createdAt",
        accessorKey: "createdAt",
        enableSorting: false,
        header: "Terdaftar",
        meta: {
          exportHeader: "Terdaftar",
          exportValue: (row) => formatDate(row.createdAt),
          cellClassName: "bk-tabular whitespace-nowrap text-xs text-fg-faint",
        },
        cell: ({ row }) => formatDate(row.original.createdAt),
      },
      {
        id: "actions",
        enableHiding: false,
        enableSorting: false,
        header: "Aksi",
        meta: {
          exportable: false,
          align: "right",
          cellClassName: "whitespace-nowrap",
        },
        cell: ({ row }) => {
          const c = row.original;
          const cleanPhone = cleanPhoneOf(c);
          const labelName = contactLabelOf(c);
          const busy = togglingId === c.id;
          return (
            <div className="inline-flex items-center justify-end gap-0.5">
              <button
                type="button"
                onClick={() => setDetailContact(c)}
                aria-label={`Lihat detail ${labelName}`}
                title="Lihat detail"
                className={iconBtnCls}
              >
                <Eye size={15} aria-hidden="true" />
              </button>
              {cleanPhone ? (
                <a
                  href={`https://wa.me/${cleanPhone}`}
                  target="_blank"
                  rel="noreferrer"
                  aria-label={`Chat ${labelName} di WhatsApp`}
                  title="Chat di WhatsApp"
                  className={`${iconBtnCls} hover:text-emerald-600`}
                >
                  <WhatsappLogo size={15} weight="bold" aria-hidden="true" />
                </a>
              ) : null}
              <button
                type="button"
                onClick={() => openEditDialog(c)}
                aria-label={`Edit ${labelName}`}
                title="Edit kontak"
                className={iconBtnCls}
              >
                <PencilSimple size={15} aria-hidden="true" />
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleToggleOptOut(c)}
                aria-label={c.optedOut ? `Aktifkan ${labelName}` : `Opt-out ${labelName}`}
                title={c.optedOut ? "Aktifkan kontak" : "Tandai Opt-Out"}
                className="rounded-lg px-2 py-1 text-xs font-medium text-fg-muted transition-colors hover:bg-surface-2 hover:text-fg disabled:opacity-50"
              >
                {c.optedOut ? "Aktifkan" : "Opt-out"}
              </button>
              {outreachStatusOf(c) !== "active" ? (
                <button
                  type="button"
                  disabled={resettingOutreachId === c.id}
                  onClick={() => void handleResetOutreach(c)}
                  aria-label={`Reset Status Broadcast ${labelName}`}
                  title="Reset Status Broadcast"
                  className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-xs font-medium text-amber-800 transition-colors hover:bg-amber-50 hover:text-amber-900 disabled:opacity-50"
                >
                  {resettingOutreachId === c.id ? (
                    <SpinnerGap size={13} className="animate-spin" aria-hidden="true" />
                  ) : (
                    <ArrowCounterClockwise size={13} weight="bold" aria-hidden="true" />
                  )}
                  <span className="sr-only">Reset Status Broadcast</span>
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => requestSingleDelete(c)}
                aria-label={`Hapus ${labelName}`}
                title="Hapus kontak"
                className={`${iconBtnCls} hover:bg-rose-50 hover:text-rose-600`}
              >
                <Trash size={15} aria-hidden="true" />
              </button>
            </div>
          );
        },
      },
    ],
    [
      copiedKey,
      togglingId,
      resettingOutreachId,
      maxNoResponse,
      handleCopyText,
      handleTagFilterChange,
      openEditDialog,
      handleToggleOptOut,
      handleResetOutreach,
      requestSingleDelete,
    ],
  );

  const visibleTags = useMemo(() => allTags.slice(0, MAX_VISIBLE_TAGS), [allTags]);
  const overflowTags = useMemo(() => allTags.slice(MAX_VISIBLE_TAGS), [allTags]);
  const hasFilters = Boolean(
    query.trim() || selectedTag || optedOutFilter !== "all" || outreachStatusFilter !== "all",
  );

  const statusFilterControls = (
    <div className="flex flex-wrap items-center gap-2">
      <div
        role="tablist"
        aria-label="Filter status kontak"
        className="inline-flex shrink-0 items-center rounded-full border border-line bg-surface p-0.5"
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
              onClick={() => handleStatusFilterChange(tab.id)}
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold transition-colors ${
                active
                  ? "bg-accent text-accent-ink"
                  : "text-fg-muted hover:bg-surface-2 hover:text-fg"
              }`}
            >
              <span>{tab.label}</span>
              {typeof tab.count === "number" ? (
                <span
                  className={`bk-tabular font-mono text-[11px] ${
                    active ? "text-accent-ink/85" : "text-fg-faint"
                  }`}
                >
                  {formatNumber(tab.count)}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>
      <Select
        aria-label="Status Broadcast"
        value={outreachStatusFilter}
        onChange={(e) => handleOutreachStatusFilterChange(e.target.value as OutreachStatusFilter)}
        className="min-h-8 w-auto min-w-[185px] rounded-full py-1 pl-3 pr-8 text-xs"
      >
        <option value="all">Status Broadcast: Semua</option>
        <option value="active">Aktif</option>
        <option value="warning">Menunggu Respons</option>
        <option value="paused">Di-skip • Tanpa Respons</option>
      </Select>
    </div>
  );

  const detailPhoneDigits = detailContact ? cleanPhoneOf(detailContact) : "";
  const detailPhoneDisplay = detailContact ? formatContactPhone(detailContact) : "";
  const detailTags = detailContact ? tagsOf(detailContact) : [];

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
          <Button
            variant="outline"
            size="md"
            disabled={importing}
            onClick={() => {
              setImportError("");
              setImportDialogOpen(true);
            }}
          >
            <UploadSimple size={15} weight="bold" aria-hidden="true" />
            {importing ? "Mengimpor…" : "Impor CSV"}
          </Button>
          <Button variant="primary" size="md" onClick={openAddDialog}>
            <Plus size={15} weight="bold" aria-hidden="true" />
            Tambah Kontak
          </Button>
        </div>
      </header>

      {/* Metrics Strip */}
      <section
        aria-label="Ringkasan kontak"
        className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-line bg-line lg:grid-cols-4"
      >
        <button
          type="button"
          onClick={() => handleStatusFilterChange("all")}
          className="bg-surface p-4 text-left transition-colors hover:bg-surface-2/60 sm:p-5"
        >
          <div className="flex items-center gap-2 text-fg-faint">
            <UsersThree size={15} className="text-accent-bright" aria-hidden="true" />
            <span className="text-[11px] font-semibold uppercase tracking-wide">Total Kontak</span>
          </div>
          <p className="bk-tabular mt-2.5 font-display text-2xl font-semibold tracking-tight text-fg">
            {stats ? formatNumber(stats.total) : loading ? "—" : formatNumber(total)}
          </p>
        </button>

        <button
          type="button"
          onClick={() => handleStatusFilterChange("active")}
          className="bg-surface p-4 text-left transition-colors hover:bg-surface-2/60 sm:p-5"
        >
          <div className="flex items-center gap-2 text-fg-faint">
            <CheckCircle size={15} className="text-emerald-600" aria-hidden="true" />
            <span className="text-[11px] font-semibold uppercase tracking-wide">Aktif</span>
          </div>
          <p className="bk-tabular mt-2.5 font-display text-2xl font-semibold tracking-tight text-fg">
            {stats ? formatNumber(stats.active) : "—"}
          </p>
        </button>

        <button
          type="button"
          onClick={() => handleStatusFilterChange("opted_out")}
          className="bg-surface p-4 text-left transition-colors hover:bg-surface-2/60 sm:p-5"
        >
          <div className="flex items-center gap-2 text-fg-faint">
            <Prohibit size={15} className="text-rose-600" aria-hidden="true" />
            <span className="text-[11px] font-semibold uppercase tracking-wide">Opt-Out</span>
          </div>
          <p className="bk-tabular mt-2.5 font-display text-2xl font-semibold tracking-tight text-fg">
            {stats ? formatNumber(stats.optedOut) : "—"}
          </p>
        </button>

        <div className="bg-surface p-4 sm:p-5">
          <div className="flex items-center gap-2 text-fg-faint">
            <TagIcon size={15} className="text-sky-600" aria-hidden="true" />
            <span className="text-[11px] font-semibold uppercase tracking-wide">Tag Unik</span>
          </div>
          <p className="bk-tabular mt-2.5 font-display text-2xl font-semibold tracking-tight text-fg">
            {formatNumber(allTags.length)}
          </p>
        </div>
      </section>

      {/* Single ErrorBanner */}
      {loadError ? <ErrorBanner message={loadError} onRetry={() => triggerRefresh(false)} /> : null}

      {/* Tag Filter Strip with Overflow Popover (>10 tags) */}
      {visibleTags.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-fg-faint">
            <TagIcon size={12} aria-hidden="true" /> Tag:
          </span>
          {visibleTags.map((t) => {
            const isSelected = selectedTag === t.name;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => handleTagFilterChange(isSelected ? "" : t.name)}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors ${
                  isSelected
                    ? "border-accent bg-accent/10 text-accent-bright"
                    : "border-line bg-surface text-fg-muted hover:bg-surface-2 hover:text-fg"
                }`}
              >
                <span>{t.name}</span>
                <span className="bk-tabular font-mono text-[10px] text-fg-faint">
                  {formatNumber(t.memberCount)}
                </span>
              </button>
            );
          })}
          {overflowTags.length > 0 ? (
            <TagOverflowDropdown
              tags={overflowTags}
              selectedTag={selectedTag}
              onSelectTag={handleTagFilterChange}
            />
          ) : null}
          {selectedTag ? (
            <button
              type="button"
              onClick={() => handleTagFilterChange("")}
              className="inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-1 text-xs font-medium text-fg-faint hover:text-fg"
            >
              Reset tag <X size={12} aria-hidden="true" />
            </button>
          ) : null}
        </div>
      ) : null}

      {/* Contacts Server DataTable */}
      <DataTable<ContactView>
        tableId="contacts"
        mode="server"
        data={contacts}
        columns={columns}
        getRowId={(row) => row.id}
        exportFilename="kontak-pintasend"
        exportSheetName="Kontak"
        onExportAll={handleExportAll}
        loading={loading}
        onRefresh={() => triggerRefresh(false)}
        lastUpdated={lastUpdated}
        searchValue={query}
        onSearchChange={handleSearchChange}
        searchPlaceholder="Cari nama atau nomor WhatsApp…"
        filterControls={statusFilterControls}
        hasActiveFilters={hasFilters}
        onResetFilters={handleResetFilters}
        page={page}
        pageSize={pageSize}
        totalCount={total}
        onPageChange={handlePageChange}
        onPageSizeChange={handlePageSizeChange}
        pageSizeOptions={PAGE_SIZE_OPTIONS}
        emptyTitle="Belum ada kontak tersimpan"
        emptyDescription="Tambahkan kontak secara manual, impor dari CSV, atau tunggu pesan masuk dari WhatsApp."
        emptyAction={
          <div className="flex flex-wrap justify-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setImportError("");
                setImportDialogOpen(true);
              }}
            >
              <UploadSimple size={14} weight="bold" aria-hidden="true" />
              Impor CSV
            </Button>
            <Button variant="primary" size="sm" onClick={openAddDialog}>
              <Plus size={14} weight="bold" aria-hidden="true" />
              Tambah Kontak
            </Button>
          </div>
        }
        bulkActions={({ selectedRows, clearSelection }) => (
          <>
            <Button
              variant="outline"
              size="sm"
              disabled={bulkBusy}
              onClick={() => void handleBulkOptStatus(selectedRows, "opt_in", clearSelection)}
            >
              <CheckCircle size={14} weight="bold" className="text-emerald-600" aria-hidden="true" />
              Aktifkan
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={bulkBusy}
              onClick={() => void handleBulkOptStatus(selectedRows, "opt_out", clearSelection)}
            >
              <Prohibit size={14} weight="bold" className="text-amber-700" aria-hidden="true" />
              Opt-out
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={bulkBusy}
              onClick={() => void handleBulkResetOutreach(selectedRows, clearSelection)}
            >
              <ArrowCounterClockwise
                size={14}
                weight="bold"
                className="text-amber-800"
                aria-hidden="true"
              />
              Reset Status Broadcast
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={bulkBusy}
              onClick={() => openBulkTagDialog(selectedRows, clearSelection)}
            >
              <TagIcon size={14} weight="bold" className="text-sky-600" aria-hidden="true" />
              Tambah Tag
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={bulkBusy}
              onClick={() => requestBulkDelete(selectedRows, clearSelection)}
              className="border-rose-200 text-rose-700 hover:border-rose-300 hover:bg-rose-50 hover:text-rose-800"
            >
              <Trash size={14} weight="bold" aria-hidden="true" />
              Hapus
            </Button>
          </>
        )}
        renderMobileCard={(c, { selected, toggle }) => {
          const tagList = tagsOf(c);
          const cleanPhone = cleanPhoneOf(c);
          const formattedPhone = formatContactPhone(c);
          const isLid = isLidContact(c);
          const labelName = contactLabelOf(c);
          const tone = avatarToneFor(c.name || cleanPhone || c.id);
          const copyId = `m-phone:${c.id}`;
          const busy = togglingId === c.id;

          return (
            <div
              className={`space-y-3 rounded-xl transition-colors ${
                selected ? "bg-emerald-50/50 p-2 -m-2" : ""
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex min-w-0 items-start gap-2.5">
                  <Checkbox
                    checked={selected}
                    onChange={toggle}
                    aria-label={`Pilih ${labelName}`}
                    className="mt-2 shrink-0"
                  />
                  <button
                    type="button"
                    onClick={() => setDetailContact(c)}
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full border text-xs font-semibold ${tone}`}
                    aria-label={`Lihat detail ${labelName}`}
                  >
                    {initialsOf(c.name, cleanPhone)}
                  </button>
                  <div className="min-w-0">
                    <button
                      type="button"
                      onClick={() => setDetailContact(c)}
                      className="block max-w-full truncate text-left text-sm font-semibold text-fg hover:text-accent-bright"
                    >
                      {labelName}
                    </button>
                    <div className="mt-0.5 flex items-center gap-1.5 text-xs text-fg-faint">
                      {cleanPhone ? (
                        <>
                          <span className="bk-tabular font-mono">{formattedPhone}</span>
                          <button
                            type="button"
                            onClick={() => void handleCopyText(copyId, cleanPhone, "Nomor")}
                            aria-label={`Salin nomor ${formattedPhone}`}
                            className="rounded p-0.5 hover:bg-surface-2 hover:text-fg"
                          >
                            {copiedKey === copyId ? (
                              <Check size={12} weight="bold" className="text-emerald-600" aria-hidden="true" />
                            ) : (
                              <Copy size={12} aria-hidden="true" />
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
                <div className="flex shrink-0 flex-col items-end gap-1">
                  <Badge tone={c.optedOut ? "danger" : "success"} className="shrink-0">
                    {c.optedOut ? "Opt-Out" : "Aktif"}
                  </Badge>
                  {outreachStatusOf(c) !== "active" ? (
                    <span title={outreachTooltipOf(c)} className="inline-flex">
                      <Badge tone={outreachTone(outreachStatusOf(c))}>
                        {outreachLabelOf(c, maxNoResponse)}
                      </Badge>
                    </span>
                  ) : null}
                </div>
              </div>

              {tagList.length > 0 || c.notes ? (
                <div className="space-y-1.5 pl-6">
                  {tagList.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5">
                      {tagList.map((t) => (
                        <button
                          key={t}
                          type="button"
                          onClick={() => handleTagFilterChange(t)}
                          className="rounded-full border border-line bg-surface-2 px-2 py-0.5 text-[11px] font-medium text-fg-muted"
                        >
                          {t}
                        </button>
                      ))}
                    </div>
                  ) : null}
                  {c.notes ? (
                    <p className="flex items-start gap-1.5 text-xs text-fg-muted">
                      <NotePencil size={13} className="mt-0.5 shrink-0 text-fg-faint" aria-hidden="true" />
                      <span className="line-clamp-2">{c.notes}</span>
                    </p>
                  ) : null}
                </div>
              ) : null}

              <div className="flex flex-wrap items-center justify-between gap-2 pl-6 pt-1">
                <span className="bk-tabular text-[11px] text-fg-faint">
                  {formatDate(c.createdAt)}
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setDetailContact(c)}
                    aria-label={`Lihat detail ${labelName}`}
                    className={`${iconBtnCls} border border-line`}
                  >
                    <Eye size={14} aria-hidden="true" />
                  </button>
                  {cleanPhone ? (
                    <a
                      href={`https://wa.me/${cleanPhone}`}
                      target="_blank"
                      rel="noreferrer"
                      aria-label={`Chat ${labelName} di WhatsApp`}
                      className="inline-flex h-8 items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 text-xs font-semibold text-emerald-700"
                    >
                      <WhatsappLogo size={14} weight="bold" aria-hidden="true" />
                      Chat
                    </a>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => openEditDialog(c)}
                    aria-label={`Edit ${labelName}`}
                    className={`${iconBtnCls} border border-line`}
                  >
                    <PencilSimple size={14} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleToggleOptOut(c)}
                    className="inline-flex h-8 items-center rounded-lg border border-line px-2 text-[11px] font-medium text-fg-muted hover:bg-surface-2 disabled:opacity-50"
                  >
                    {c.optedOut ? "Aktifkan" : "Opt-out"}
                  </button>
                  {outreachStatusOf(c) !== "active" ? (
                    <button
                      type="button"
                      disabled={resettingOutreachId === c.id}
                      onClick={() => void handleResetOutreach(c)}
                      className="inline-flex h-8 items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2 text-[11px] font-medium text-amber-900 hover:bg-amber-100 disabled:opacity-50"
                    >
                      <ArrowCounterClockwise size={12} weight="bold" aria-hidden="true" />
                      Reset
                    </button>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => requestSingleDelete(c)}
                    aria-label={`Hapus ${labelName}`}
                    className={`${iconBtnCls} border border-line text-rose-600 hover:bg-rose-50`}
                  >
                    <Trash size={14} aria-hidden="true" />
                  </button>
                </div>
              </div>
            </div>
          );
        }}
      />

      {/* Contact Detail Drawer */}
      <Drawer
        open={Boolean(detailContact)}
        onOpenChange={(open) => {
          if (!open) setDetailContact(null);
        }}
        title={detailContact ? contactLabelOf(detailContact) : "Detail Kontak"}
        description={
          detailContact
            ? detailPhoneDisplay ||
              (isLidContact(detailContact)
                ? "ID Privasi WA · nomor belum tersedia"
                : "Tanpa nomor WhatsApp")
            : undefined
        }
        footer={
          detailContact ? (
            <div className="flex w-full flex-wrap items-center justify-between gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => requestSingleDelete(detailContact)}
                className="border-rose-200 text-rose-700 hover:border-rose-300 hover:bg-rose-50"
              >
                <Trash size={14} weight="bold" aria-hidden="true" />
                Hapus
              </Button>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  loading={togglingId === detailContact.id}
                  onClick={() => void handleToggleOptOut(detailContact)}
                >
                  {detailContact.optedOut ? "Aktifkan" : "Opt-out"}
                </Button>
                {outreachStatusOf(detailContact) !== "active" ? (
                  <Button
                    variant="outline"
                    size="sm"
                    loading={resettingOutreachId === detailContact.id}
                    onClick={() => void handleResetOutreach(detailContact)}
                  >
                    <ArrowCounterClockwise size={14} weight="bold" aria-hidden="true" />
                    Reset Status Broadcast
                  </Button>
                ) : null}
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => openEditDialog(detailContact)}
                >
                  <PencilSimple size={14} weight="bold" aria-hidden="true" />
                  Edit Kontak
                </Button>
              </div>
            </div>
          ) : null
        }
      >
        {detailContact ? (
          <div className="space-y-5">
            {/* Identity Header */}
            <div className="flex items-center gap-3.5 rounded-2xl border border-line bg-ink-2 p-4">
              <span
                className={`flex h-14 w-14 shrink-0 items-center justify-center rounded-full border text-base font-semibold ${avatarToneFor(
                  detailContact.name || detailPhoneDigits || detailContact.id,
                )}`}
                aria-hidden="true"
              >
                {initialsOf(detailContact.name, detailPhoneDigits)}
              </span>
              <div className="min-w-0 flex-1 space-y-1">
                <p className="truncate font-display text-base font-semibold text-fg">
                  {contactLabelOf(detailContact)}
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={detailContact.optedOut ? "danger" : "success"}>
                    {detailContact.optedOut ? "Opt-Out" : "Aktif"}
                  </Badge>
                  <span title={outreachTooltipOf(detailContact)} className="inline-flex">
                    <Badge tone={outreachTone(outreachStatusOf(detailContact))}>
                      {outreachLabelOf(detailContact, maxNoResponse)}
                    </Badge>
                  </span>
                  <span className="bk-tabular text-xs text-fg-faint">
                    Terdaftar {formatDateTime(detailContact.createdAt)}
                  </span>
                </div>
                {outreachTooltipOf(detailContact) ? (
                  <p className="text-xs text-fg-muted">{outreachTooltipOf(detailContact)}</p>
                ) : null}
              </div>
            </div>

            {/* Phone & WhatsApp Action */}
            <section className="space-y-2">
              <h3 className="text-[11px] font-semibold uppercase tracking-wide text-fg-faint">
                Nomor WhatsApp
              </h3>
              {detailPhoneDigits ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-surface px-3.5 py-2.5">
                  <span className="bk-tabular font-mono text-sm font-medium text-fg">
                    {detailPhoneDisplay}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        void handleCopyText(
                          `drawer-phone:${detailContact.id}`,
                          detailPhoneDigits,
                          "Nomor",
                        )
                      }
                    >
                      {copiedKey === `drawer-phone:${detailContact.id}` ? (
                        <Check size={13} weight="bold" className="text-emerald-600" aria-hidden="true" />
                      ) : (
                        <Copy size={13} aria-hidden="true" />
                      )}
                      Salin
                    </Button>
                    <a
                      href={`https://wa.me/${detailPhoneDigits}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 transition hover:bg-emerald-100"
                    >
                      <WhatsappLogo size={14} weight="bold" aria-hidden="true" />
                      Chat
                    </a>
                  </div>
                </div>
              ) : (
                <p className="rounded-xl border border-line bg-surface px-3.5 py-2.5 text-xs text-fg-muted">
                  {isLidContact(detailContact)
                    ? "ID Privasi WA · nomor telepon belum tersedia."
                    : "Kontak belum memiliki nomor WhatsApp."}
                </p>
              )}

              {detailContact.chatId ? (
                <div className="flex items-center justify-between gap-2 rounded-xl border border-line-soft bg-surface-2/60 px-3 py-2 text-xs">
                  <span className="truncate font-mono text-fg-muted" title={detailContact.chatId}>
                    {detailContact.chatId}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      void handleCopyText(
                        `drawer-jid:${detailContact.id}`,
                        detailContact.chatId!,
                        "Chat ID",
                      )
                    }
                    aria-label="Salin Chat ID"
                    className="shrink-0 rounded p-1 text-fg-faint hover:bg-surface hover:text-fg"
                  >
                    {copiedKey === `drawer-jid:${detailContact.id}` ? (
                      <Check size={12} weight="bold" className="text-emerald-600" aria-hidden="true" />
                    ) : (
                      <Copy size={12} aria-hidden="true" />
                    )}
                  </button>
                </div>
              ) : null}
            </section>

            {/* Tags */}
            <section className="space-y-2">
              <h3 className="text-[11px] font-semibold uppercase tracking-wide text-fg-faint">
                Tags
              </h3>
              {detailTags.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {detailTags.map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => {
                        handleTagFilterChange(t);
                        setDetailContact(null);
                      }}
                      className="rounded-full border border-line bg-surface-2 px-2.5 py-1 text-xs font-medium text-fg-muted transition-colors hover:border-accent/40 hover:text-accent-bright"
                    >
                      {t}
                    </button>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-fg-faint">Belum ada tag pada kontak ini.</p>
              )}
            </section>

            {/* Notes */}
            <section className="space-y-2">
              <h3 className="text-[11px] font-semibold uppercase tracking-wide text-fg-faint">
                Catatan Internal
              </h3>
              <div className="rounded-xl border border-line bg-surface px-3.5 py-3 text-sm leading-relaxed text-fg">
                {detailContact.notes ? (
                  <p className="whitespace-pre-wrap break-words">{detailContact.notes}</p>
                ) : (
                  <p className="text-xs text-fg-faint">Belum ada catatan internal.</p>
                )}
              </div>
            </section>
          </div>
        ) : null}
      </Drawer>

      {/* Add Contact FormDialog */}
      <FormDialog<CreateContactValues>
        open={addDialogOpen}
        onOpenChange={(open) => {
          setAddDialogOpen(open);
          if (!open) addForm.reset({ nomor: "", name: "", tags: "", notes: "" });
        }}
        form={addForm}
        title="Tambah Kontak Baru"
        description="Simpan kontak WhatsApp ke buku audiens campaign dan inbox."
        submitLabel="Simpan Kontak"
        onSubmit={handleCreateContact}
      >
        <FormField
          name="nomor"
          label="Nomor WhatsApp"
          htmlFor="create-contact-nomor"
          hint="Format 6281234567890 atau 081234567890."
          required
        >
          <FormInput
            id="create-contact-nomor"
            name="nomor"
            placeholder="081234567890"
            autoComplete="tel"
          />
        </FormField>

        <FormField name="name" label="Nama Kontak" htmlFor="create-contact-name">
          <FormInput id="create-contact-name" name="name" placeholder="Opsional" />
        </FormField>

        <FormField
          name="tags"
          label="Tags"
          htmlFor="create-contact-tags"
          hint="Pisahkan dengan koma, titik koma, atau garis lurus (maks. 10 tag)."
        >
          <FormInput id="create-contact-tags" name="tags" placeholder="vip, lead, pelanggan" />
        </FormField>

        <FormField name="notes" label="Catatan Internal" htmlFor="create-contact-notes">
          <FormTextarea
            id="create-contact-notes"
            name="notes"
            placeholder="Catatan mengenai kontak ini (opsional)…"
          />
        </FormField>
      </FormDialog>

      {/* Edit Contact FormDialog */}
      <FormDialog<EditContactValues>
        open={Boolean(editingContact)}
        onOpenChange={(open) => {
          if (!open) setEditingContact(null);
        }}
        form={editForm}
        title="Edit Kontak"
        description={
          editingContact
            ? formatContactPhone(editingContact) ||
              (isLidContact(editingContact)
                ? "ID Privasi WA · nomor belum tersedia"
                : "Tanpa nomor WhatsApp")
            : undefined
        }
        submitLabel="Simpan Perubahan"
        onSubmit={handleUpdateContact}
      >
        <FormField name="name" label="Nama Kontak" htmlFor="edit-contact-name">
          <FormInput id="edit-contact-name" name="name" placeholder="Nama kontak" />
        </FormField>

        <FormField
          name="tags"
          label="Tags"
          htmlFor="edit-contact-tags"
          hint="Pisahkan dengan koma (maks. 10 tag)."
        >
          <FormInput id="edit-contact-tags" name="tags" placeholder="vip, pelanggan, jabodetabek" />
        </FormField>

        <FormField name="notes" label="Catatan Internal" htmlFor="edit-contact-notes">
          <FormTextarea
            id="edit-contact-notes"
            name="notes"
            placeholder="Catatan mengenai kontak ini…"
          />
        </FormField>

        <div className="flex items-center justify-between gap-3 rounded-xl border border-line bg-surface-2/60 px-3.5 py-3">
          <div className="min-w-0">
            <p className="text-sm font-medium text-fg">Tandai Opt-Out</p>
            <p className="text-xs text-fg-muted">Kontak tidak akan menerima broadcast campaign.</p>
          </div>
          <FormSwitch name="optedOut" label="Tandai Opt-Out" />
        </div>
      </FormDialog>

      {/* Bulk Add Tag FormDialog */}
      <FormDialog<BulkTagValues>
        open={Boolean(bulkTagTarget)}
        onOpenChange={(open) => {
          if (!open) setBulkTagTarget(null);
        }}
        form={bulkTagForm}
        title="Tambah Tag Massal"
        description={
          bulkTagTarget
            ? `Tambahkan tag ke ${formatNumber(bulkTagTarget.rows.length)} kontak terpilih.`
            : undefined
        }
        submitLabel="Tambahkan Tag"
        size="sm"
        onSubmit={handleBulkAddTag}
      >
        <FormField
          name="tag"
          label="Nama Tag"
          htmlFor="bulk-tag-input"
          hint="Kontak yang sudah memiliki tag atau mencapai batas 10 tag akan dilewati."
          required
        >
          <FormInput
            id="bulk-tag-input"
            name="tag"
            placeholder="mis. vip atau promo-ramadan"
            list="existing-contact-tags"
          />
        </FormField>
        {allTags.length > 0 ? (
          <>
            <datalist id="existing-contact-tags">
              {allTags.map((t) => (
                <option key={t.id} value={t.name} />
              ))}
            </datalist>
            <div className="space-y-1.5">
              <p className="text-[11px] font-medium text-fg-faint">Pilih tag yang sudah ada:</p>
              <div className="flex max-h-28 flex-wrap gap-1.5 overflow-y-auto">
                {allTags.slice(0, 20).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() =>
                      bulkTagForm.setValue("tag", t.name, {
                        shouldDirty: true,
                        shouldValidate: true,
                      })
                    }
                    className="rounded-full border border-line bg-surface-2 px-2.5 py-0.5 text-xs font-medium text-fg-muted transition-colors hover:border-accent/40 hover:text-accent-bright"
                  >
                    {t.name}
                  </button>
                ))}
              </div>
            </div>
          </>
        ) : null}
      </FormDialog>

      {/* CSV Import Dialog */}
      <Dialog
        open={importDialogOpen}
        onOpenChange={(open) => {
          if (!importing) {
            setImportDialogOpen(open);
            if (!open) setImportError("");
          }
        }}
        title="Impor Kontak dari CSV"
        description="Unggah daftar kontak WhatsApp secara massal. Nomor duplikat otomatis diperbarui."
        size="md"
        preventClose={importing}
        footer={
          <div className="flex w-full flex-wrap items-center justify-between gap-2">
            <Button variant="outline" size="sm" onClick={downloadSampleContactsCsv}>
              <DownloadSimple size={14} weight="bold" aria-hidden="true" />
              Unduh Contoh CSV
            </Button>
            <Button
              variant="ghost"
              size="sm"
              disabled={importing}
              onClick={() => setImportDialogOpen(false)}
            >
              Tutup
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          <div className="flex items-start gap-3 rounded-xl border border-line bg-ink-2 p-3.5">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-accent/25 bg-accent/10 text-accent-bright">
              <FileCsv size={20} weight="fill" aria-hidden="true" />
            </span>
            <p className="text-xs leading-relaxed text-fg-muted">
              Gunakan header{" "}
              <code className="rounded bg-surface px-1 py-0.5 font-mono text-[11px] text-fg">
                nomor
              </code>
              ,{" "}
              <code className="rounded bg-surface px-1 py-0.5 font-mono text-[11px] text-fg">
                nama
              </code>
              , dan{" "}
              <code className="rounded bg-surface px-1 py-0.5 font-mono text-[11px] text-fg">
                tag
              </code>{" "}
              (pisahkan tag dengan <code className="font-mono">;</code>).
            </p>
          </div>

          {importError ? (
            <div
              role="alert"
              className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800"
            >
              {importError}
            </div>
          ) : null}

          <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-line bg-surface px-6 py-8 text-center transition-colors hover:border-accent/50 hover:bg-accent/5">
            {importing ? (
              <SpinnerGap size={26} className="animate-spin text-accent" aria-hidden="true" />
            ) : (
              <UploadSimple size={26} weight="bold" className="text-accent-bright" aria-hidden="true" />
            )}
            <span className="text-sm font-semibold text-fg">
              {importing ? "Mengimpor file CSV…" : "Pilih File CSV"}
            </span>
            <span className="text-xs text-fg-faint">Format .csv UTF-8 · maks. 10.000 baris</span>
            <input
              ref={fileRef}
              type="file"
              accept=".csv,text/csv"
              className="hidden"
              disabled={importing}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleImportCsv(file);
              }}
            />
          </label>
        </div>
      </Dialog>

      {/* Delete ConfirmDialog (Single & Bulk) */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        title={deleteTarget?.mode === "bulk" ? "Hapus kontak terpilih?" : "Hapus kontak?"}
        description={
          deleteTarget ? (
            <>
              Tindakan ini akan menghapus{" "}
              <strong className="text-fg">{deleteTarget.label}</strong> secara permanen dari buku
              kontak.
            </>
          ) : (
            "Kontak akan dihapus secara permanen."
          )
        }
        confirmLabel="Ya, Hapus"
        cancelLabel="Batal"
        tone="danger"
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
}
