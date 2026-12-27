"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { OnChangeFn, SortingState } from "@tanstack/react-table";
import {
  ArrowClockwise,
  CheckCircle,
  DotsThree,
  PaperPlaneTilt,
  ShieldCheck,
  SpinnerGap,
  Trash,
  XCircle,
} from "@phosphor-icons/react";
import {
  DataTable,
  DataTableColumnHeader,
  type DataTableColumnDef,
} from "@/components/data-table";
import { StatusBadge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { ErrorBanner } from "@/components/ui/ErrorBanner";
import { Checkbox } from "@/components/ui/controls";
import { formatDateTime } from "@/lib/format";
import { notify } from "@/lib/notify";
import { getStatusMeta } from "@/lib/statusMeta";
import type {
  PublicWebhookDeliveryRow,
  WebhookDeliverySortBy,
  WebhookDeliveryStatus,
} from "@/lib/webhookDelivery";

export interface WebhookView {
  id: string;
  tenantId: string;
  url: string;
  events: string[];
  filters: WebhookFilters | null;
  active: boolean;
  secretMasked: string;
  hasSecret: boolean;
  createdAt: string;
  updatedAt: string;
}

type WebhookFilters = {
  conditions: Array<{
    field: string;
    operator: string;
    value: string | string[] | boolean;
    caseSensitive?: boolean;
  }>;
};

const EVENT_OPTIONS = [
  { value: "message.received", label: "message.received", desc: "Pesan masuk dari pelanggan" },
  { value: "session.status", label: "session.status", desc: "Perubahan status device (ready, disconnected, …)" },
  { value: "message.ack", label: "message.ack", desc: "Status kirim pesan keluar (delivered / read)" },
  { value: "message.failed", label: "message.failed", desc: "Pesan keluar gagal terkirim" },
  { value: "message.edited", label: "message.edited", desc: "Pesan diedit (masuk atau keluar)" },
  { value: "message.reaction", label: "message.reaction", desc: "Reaksi emoji pada sebuah pesan" },
  { value: "session.restriction", label: "session.restriction", desc: "Akun dibatasi WhatsApp (time-lock / TOS block)" },
  { value: "message.sent", label: "message.sent", desc: "Pesan keluar berhasil terkirim dari device" },
  { value: "message.revoked", label: "message.revoked", desc: "Pesan dihapus/ditarik (unsend)" },
  { value: "campaign.completed", label: "campaign.completed", desc: "Campaign blast selesai dieksekusi (modul Campaign)" },
];

const DELIVERY_STATUS_OPTIONS: { value: "" | WebhookDeliveryStatus; label: string }[] = [
  { value: "", label: "Semua status" },
  { value: "pending", label: "Menunggu" },
  { value: "delivered", label: "Terkirim" },
  { value: "failed", label: "Gagal" },
];

const SORTABLE_LOG_KEYS = new Set<WebhookDeliverySortBy>([
  "createdAt",
  "updatedAt",
  "lastAttemptAt",
  "nextAttemptAt",
  "status",
  "event",
  "attempts",
]);

function resolveLogSort(sorting: SortingState): {
  sortBy: WebhookDeliverySortBy;
  sortDir: "asc" | "desc";
} {
  const first = sorting[0];
  if (first && SORTABLE_LOG_KEYS.has(first.id as WebhookDeliverySortBy)) {
    return {
      sortBy: first.id as WebhookDeliverySortBy,
      sortDir: first.desc ? "desc" : "asc",
    };
  }
  return { sortBy: "createdAt", sortDir: "desc" };
}

function parseHttpStatus(row: PublicWebhookDeliveryRow): string {
  if (row.lastError) {
    const match = /^HTTP\s+(\d{3})\b/i.exec(row.lastError.trim());
    if (match) return `HTTP ${match[1]}`;
  }
  if (row.status === "delivered") return "HTTP 2xx";
  return "—";
}

// ── Smart filters editor (mirror src/lib/webhookFilters.ts) ────────────────
type FilterFieldKind = "id" | "text" | "enum" | "boolean";

const FILTER_FIELDS: { field: string; label: string; kind: FilterFieldKind }[] = [
  { field: "sender", label: "Pengirim (sender)", kind: "id" },
  { field: "recipient", label: "Penerima (recipient)", kind: "id" },
  { field: "body", label: "Isi pesan (body)", kind: "text" },
  { field: "type", label: "Tipe pesan (type)", kind: "enum" },
  { field: "isGroup", label: "Pesan grup (isGroup)", kind: "boolean" },
  { field: "fromMe", label: "Dari nomormu (fromMe)", kind: "boolean" },
  { field: "hasMedia", label: "Punya media (hasMedia)", kind: "boolean" },
];

const OPERATORS_BY_KIND: Record<FilterFieldKind, { value: string; label: string }[]> = {
  id: [
    { value: "is", label: "adalah" },
    { value: "isNot", label: "bukan" },
  ],
  text: [
    { value: "contains", label: "mengandung" },
    { value: "equals", label: "sama persis dengan" },
  ],
  enum: [
    { value: "is", label: "adalah" },
    { value: "isNot", label: "bukan" },
  ],
  boolean: [{ value: "is", label: "adalah" }],
};

const MESSAGE_TYPES = [
  "text", "image", "video", "audio", "voice", "document", "sticker", "location", "contact", "poll",
  "call", "revoked", "masked", "unknown",
];

interface ConditionDraft {
  field: string;
  operator: string;
  value: string; // boolean disimpan sbg "true"/"false"; id/enum koma-separated
  caseSensitive: boolean;
}

function kindOf(field: string): FilterFieldKind {
  return FILTER_FIELDS.find((f) => f.field === field)?.kind ?? "text";
}

function toDraft(filters: WebhookFilters | null): ConditionDraft[] {
  if (!filters?.conditions?.length) return [];
  return filters.conditions.map((c) => {
    const value = Array.isArray(c.value)
      ? c.value.join(", ")
      : typeof c.value === "boolean"
        ? String(c.value)
        : String(c.value ?? "");
    return { field: c.field, operator: c.operator, value, caseSensitive: c.caseSensitive ?? false };
  });
}

function buildFilters(conds: ConditionDraft[]): WebhookFilters | null {
  const conditions = conds
    .filter((c) => c.field)
    .map((c) => {
      const kind = kindOf(c.field);
      if (kind === "boolean") return { field: c.field, operator: "is", value: c.value === "true" };
      if (kind === "id" || kind === "enum") {
        return {
          field: c.field,
          operator: c.operator,
          value: c.value.split(",").map((s) => s.trim()).filter(Boolean),
        };
      }
      return { field: c.field, operator: c.operator, value: c.value, caseSensitive: c.caseSensitive };
    });
  return conditions.length > 0 ? { conditions } : null;
}

const fieldClass =
  "min-h-12 w-full rounded-xl border border-line bg-ink-2 px-4 py-3 text-base text-fg placeholder:text-fg-faint transition-colors focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/30";

export function WebhookPanel() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [error, setError] = useState("");
  const [testResult, setTestResult] = useState<{ ok: boolean; status: number; durationMs: number; error?: string } | null>(null);

  const [url, setUrl] = useState("");
  const [events, setEvents] = useState<string[]>([...EVENT_OPTIONS.map((o) => o.value)]);
  const [conditions, setConditions] = useState<ConditionDraft[]>([]);
  const [secret, setSecret] = useState(""); // kosong = pertahankan / generate
  const [active, setActive] = useState(true);
  const [hasConfig, setHasConfig] = useState(false);
  const [secretMasked, setSecretMasked] = useState("");
  const [updatedAt, setUpdatedAt] = useState("");

  // ── WebhookDelivery logs state (server-mode DataTable) ────────────────────
  const [logs, setLogs] = useState<PublicWebhookDeliveryRow[]>([]);
  const [logsTotal, setLogsTotal] = useState(0);
  const [logsLoading, setLogsLoading] = useState(true);
  const [logsError, setLogsError] = useState("");
  const [logsLastUpdated, setLogsLastUpdated] = useState<Date | null>(null);
  const [logPage, setLogPage] = useState(1);
  const [logPageSize, setLogPageSize] = useState(20);
  const [logStatus, setLogStatus] = useState<"" | WebhookDeliveryStatus>("");
  const [logEvent, setLogEvent] = useState("");
  const [logSearch, setLogSearch] = useState("");
  const [logSorting, setLogSorting] = useState<SortingState>([
    { id: "createdAt", desc: true },
  ]);
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const logsReqSeqRef = useRef(0);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/webhooks");
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Gagal memuat konfigurasi webhook");
      const wh: WebhookView | null = data.webhook;
      if (wh) {
        setUrl(wh.url);
        setEvents(wh.events);
        setConditions(toDraft(wh.filters ?? null));
        setActive(wh.active);
        setHasConfig(true);
        setSecretMasked(wh.secretMasked);
        setUpdatedAt(wh.updatedAt);
      } else {
        setHasConfig(false);
      }
      setError("");
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Gagal memuat konfigurasi webhook";
      setError(msg);
      notify.error("Gagal memuat webhook", msg);
    } finally {
      setLoading(false);
    }
  }, []);

  const loadLogs = useCallback(
    async (silent = false) => {
      const seq = ++logsReqSeqRef.current;
      if (!silent) setLogsLoading(true);
      setLogsError("");
      try {
        const { sortBy, sortDir } = resolveLogSort(logSorting);
        const params = new URLSearchParams({
          page: String(logPage),
          pageSize: String(logPageSize),
          sortBy,
          sortDir,
        });
        if (logStatus) params.set("status", logStatus);
        if (logEvent) params.set("event", logEvent);
        const q = logSearch.trim();
        if (q) params.set("q", q);

        const res = await fetch(`/api/admin/webhooks/logs?${params.toString()}`);
        const data = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          error?: string;
          items?: PublicWebhookDeliveryRow[];
          total?: number;
        };
        if (seq !== logsReqSeqRef.current) return;
        if (!res.ok || !data.ok) {
          throw new Error(data.error ?? "Gagal memuat log delivery webhook");
        }
        setLogs(Array.isArray(data.items) ? data.items : []);
        setLogsTotal(Number(data.total ?? 0));
        setLogsLastUpdated(new Date());
      } catch (e) {
        if (seq !== logsReqSeqRef.current) return;
        const msg = e instanceof Error ? e.message : "Gagal memuat log delivery webhook";
        setLogsError(msg);
      } finally {
        if (seq === logsReqSeqRef.current && !silent) {
          setLogsLoading(false);
        }
      }
    },
    [logEvent, logPage, logPageSize, logSearch, logSorting, logStatus],
  );

  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  useEffect(() => {
    const t = setTimeout(() => void loadLogs(false), 0);
    return () => clearTimeout(t);
  }, [loadLogs]);

  // Guard no-op transitions BEFORE triggering fetch / setLogsLoading(true).
  const handleLogSearchChange = useCallback((next: string) => {
    setLogSearch((prev) => {
      if (prev === next) return prev;
      setLogPage(1);
      return next;
    });
  }, []);

  const handleLogStatusChange = useCallback((next: "" | WebhookDeliveryStatus) => {
    setLogStatus((prev) => {
      if (prev === next) return prev;
      setLogPage(1);
      return next;
    });
  }, []);

  const handleLogEventChange = useCallback((next: string) => {
    setLogEvent((prev) => {
      if (prev === next) return prev;
      setLogPage(1);
      return next;
    });
  }, []);

  const handleLogPageChange = useCallback((next: number) => {
    setLogPage((prev) => (prev === next ? prev : next));
  }, []);

  const handleLogPageSizeChange = useCallback((next: number) => {
    setLogPageSize((prev) => {
      if (prev === next) return prev;
      setLogPage(1);
      return next;
    });
  }, []);

  const handleLogSortingChange: OnChangeFn<SortingState> = useCallback((updater) => {
    setLogSorting((prev) => {
      const next = typeof updater === "function" ? updater(prev) : updater;
      if (
        prev.length === next.length &&
        prev.every((s, idx) => s.id === next[idx]?.id && s.desc === next[idx]?.desc)
      ) {
        return prev;
      }
      setLogPage(1);
      return next;
    });
  }, []);

  const handleResetLogFilters = useCallback(() => {
    if (!logStatus && !logEvent && !logSearch) return;
    setLogStatus("");
    setLogEvent("");
    setLogSearch("");
    setLogPage(1);
  }, [logEvent, logSearch, logStatus]);

  function toggleEvent(value: string) {
    setEvents((prev) =>
      prev.includes(value) ? prev.filter((e) => e !== value) : [...prev, value],
    );
  }

  function addCondition() {
    setConditions((prev) => [...prev, { field: "sender", operator: "is", value: "", caseSensitive: false }]);
  }

  function updateCondition(index: number, patch: Partial<ConditionDraft>) {
    setConditions((prev) => prev.map((c, i) => (i === index ? { ...c, ...patch } : c)));
  }

  function removeCondition(index: number) {
    setConditions((prev) => prev.filter((_, i) => i !== index));
  }

  async function onSave(regenerateSecret = false) {
    if (!url.trim() || events.length === 0 || saving) return;
    setSaving(true);
    setError("");
    setTestResult(null);
    try {
      // secret: "" = pertahankan lama; "__REGENERATE__" = buat baru (eksplisit).
      const res = await fetch("/api/admin/webhooks", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          url: url.trim(),
          events,
          filters: buildFilters(conditions),
          active,
          secret: regenerateSecret ? "__REGENERATE__" : secret,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Gagal menyimpan konfigurasi webhook");
      setSecret("");
      setHasConfig(true);
      notify.success(
        regenerateSecret ? "Secret webhook diperbarui" : "Konfigurasi webhook disimpan",
        regenerateSecret
          ? "Perbarui verifikasi x-pintasend-signature di endpoint-mu."
          : undefined,
      );
      await load();
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Gagal menyimpan konfigurasi webhook";
      setError(msg);
      notify.error("Gagal menyimpan webhook", msg);
    } finally {
      setSaving(false);
    }
  }

  async function onTest() {
    if (testing) return;
    setTesting(true);
    setTestResult(null);
    setError("");
    try {
      const res = await fetch("/api/admin/webhooks/test", { method: "POST" });
      const data = await res.json().catch(() => ({}));
      const result = {
        ok: Boolean(data.ok),
        status: Number(data.status ?? res.status ?? 0),
        durationMs: Number(data.durationMs ?? 0),
        error: typeof data.error === "string" ? data.error : undefined,
      };
      setTestResult(result);
      if (result.ok) {
        notify.success(
          "Event uji terkirim",
          `HTTP ${result.status} dalam ${result.durationMs} ms.`,
        );
      } else {
        notify.error(
          "Event uji gagal",
          result.error ?? `HTTP ${result.status} (${result.durationMs} ms).`,
        );
      }
      void loadLogs(true);
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Gagal mengirim event uji";
      setTestResult({ ok: false, status: 0, durationMs: 0, error: msg });
      notify.error("Event uji gagal", msg);
    } finally {
      setTesting(false);
    }
  }

  async function onConfirmDelete() {
    setDeleting(true);
    setError("");
    try {
      const res = await fetch("/api/admin/webhooks", { method: "DELETE" });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error ?? "Gagal menghapus webhook");
      }
      setUrl("");
      setEvents(EVENT_OPTIONS.map((o) => o.value));
      setConditions([]);
      setActive(true);
      setHasConfig(false);
      setSecretMasked("");
      setUpdatedAt("");
      setTestResult(null);
      setDeleteConfirmOpen(false);
      notify.success("Konfigurasi webhook dihapus", "Event tidak akan diteruskan lagi.");
      void loadLogs(true);
    } finally {
      setDeleting(false);
    }
  }

  const onRetryDelivery = useCallback(
    async (row: PublicWebhookDeliveryRow) => {
      setRetryingId(row.id);
      try {
        const res = await fetch(`/api/admin/webhooks/logs/${encodeURIComponent(row.id)}/retry`, {
          method: "POST",
        });
        const data = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          status?: WebhookDeliveryStatus;
          error?: string;
        };
        if (!res.ok || !data.ok) {
          throw new Error(data.error ?? "Gagal mengirim ulang webhook");
        }
        if (data.status === "delivered") {
          notify.success("Webhook terkirim ulang", `Event ${row.event} berhasil diterima.`);
        } else if (data.status === "pending") {
          notify.warning(
            "Pengiriman ulang dijadwalkan",
            `Event ${row.event} masih gagal dan akan dicoba ulang.`,
          );
        } else {
          notify.error(
            "Pengiriman ulang gagal",
            `Event ${row.event} mencapai batas percobaan maksimal.`,
          );
        }
        await loadLogs(true);
      } catch (e) {
        const msg = e instanceof Error ? e.message : "Gagal mengirim ulang webhook";
        notify.error("Gagal mengirim ulang webhook", msg);
      } finally {
        setRetryingId(null);
      }
    },
    [loadLogs],
  );

  const logColumns = useMemo<DataTableColumnDef<PublicWebhookDeliveryRow>[]>(
    () => [
      {
        accessorKey: "createdAt",
        meta: {
          exportHeader: "Waktu",
          sticky: true,
          exportValue: (row) => formatDateTime(row.createdAt),
        },
        header: ({ column }) => <DataTableColumnHeader column={column} title="Waktu" />,
        cell: ({ row }) => (
          <span className="whitespace-nowrap font-mono text-xs text-fg-muted">
            {formatDateTime(row.original.createdAt)}
          </span>
        ),
      },
      {
        accessorKey: "event",
        meta: {
          exportHeader: "Event",
          exportValue: (row) => row.event,
        },
        header: ({ column }) => <DataTableColumnHeader column={column} title="Event" />,
        cell: ({ row }) => (
          <span className="whitespace-nowrap font-mono text-xs font-medium text-fg">
            {row.original.event}
          </span>
        ),
      },
      {
        accessorKey: "url",
        enableSorting: false,
        meta: {
          exportHeader: "Target URL",
          exportValue: (row) => row.url,
        },
        header: "Target URL",
        cell: ({ row }) => (
          <span
            className="block max-w-[240px] truncate font-mono text-xs text-fg-muted"
            title={row.original.url}
          >
            {row.original.url}
          </span>
        ),
      },
      {
        accessorKey: "status",
        meta: {
          exportHeader: "Status",
          exportValue: (row) => getStatusMeta("webhookDelivery", row.status).label,
        },
        header: ({ column }) => <DataTableColumnHeader column={column} title="Status" />,
        cell: ({ row }) => <StatusBadge domain="webhookDelivery" value={row.original.status} />,
      },
      {
        accessorKey: "attempts",
        meta: {
          exportHeader: "HTTP / Percobaan",
          numeric: true,
          align: "right",
          exportValue: (row) => `${parseHttpStatus(row)} (${row.attempts}x)`,
        },
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title="HTTP / Percobaan" align="right" />
        ),
        cell: ({ row }) => (
          <div className="whitespace-nowrap text-right font-mono text-xs">
            <div className="text-fg">{parseHttpStatus(row.original)}</div>
            <div className="text-[11px] text-fg-faint">{row.original.attempts}x coba</div>
          </div>
        ),
      },
      {
        accessorKey: "lastError",
        enableSorting: false,
        meta: {
          exportHeader: "Error",
          exportValue: (row) => row.lastError ?? "",
        },
        header: "Error",
        cell: ({ row }) =>
          row.original.lastError ? (
            <span
              className="block max-w-[220px] truncate text-xs text-rose-700"
              title={row.original.lastError}
            >
              {row.original.lastError}
            </span>
          ) : (
            <span className="text-xs text-fg-faint">—</span>
          ),
      },
      {
        id: "actions",
        enableSorting: false,
        enableHiding: false,
        meta: { exportable: false, align: "right" },
        header: () => <span className="sr-only">Aksi</span>,
        cell: ({ row }) => {
          const item = row.original;
          const busy = retryingId === item.id;
          return (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => void onRetryDelivery(item)}
                disabled={busy}
                className="inline-flex items-center gap-1 rounded-lg border border-line bg-ink-2 px-2.5 py-1 text-[11px] font-medium text-fg transition-colors hover:border-accent hover:text-accent-bright disabled:opacity-50"
              >
                {busy ? (
                  <SpinnerGap size={12} className="animate-spin" />
                ) : (
                  <ArrowClockwise size={12} weight="bold" />
                )}
                Retry
              </button>
            </div>
          );
        },
      },
    ],
    [onRetryDelivery, retryingId],
  );

  const hasActiveLogFilters = Boolean(logStatus || logEvent || logSearch);

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="font-mono text-xs uppercase tracking-[0.2em] text-accent-bright">
            Integrasi
          </p>
          <h1 className="mt-2 font-display text-3xl font-semibold leading-tight tracking-tight md:text-4xl">
            Webhook
          </h1>
          <p className="mt-2 max-w-xl text-sm text-fg-muted">
            Terima <strong>pesan masuk</strong> dan perubahan{" "}
            <strong>status device</strong> secara realtime. PintaSend meneruskan event ke URL-mu
            dengan tanda tangan <code className="font-mono text-accent-bright">x-pintasend-signature</code>{" "}
            (HMAC-SHA256) agar bisa diverifikasi.
          </p>
        </div>
        <div className="flex h-11 items-center gap-2 rounded-full border border-accent/25 bg-accent/10 px-4 text-sm text-accent-bright">
          <ShieldCheck size={17} weight="bold" />
          Khusus owner
        </div>
      </div>

      {error ? (
        <ErrorBanner message={error} onRetry={() => void load()} />
      ) : null}

      {loading ? (
        <div className="space-y-4">
          <div className="h-24 animate-pulse rounded-2xl bg-surface-2" />
          <div className="h-64 animate-pulse rounded-2xl bg-surface-2" />
        </div>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[1fr_0.8fr]">
          {/* Form */}
          <div className="bk-lift rounded-2xl border border-line bg-surface p-6 md:p-7 hover:border-accent/25">
            <div className="flex items-center gap-3">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-accent/20 bg-accent/10 text-accent-bright">
                <PaperPlaneTilt size={19} weight="bold" />
              </span>
              <div>
                <p className="font-display text-lg font-semibold tracking-tight">
                  {hasConfig ? "Konfigurasi Webhook" : "Aktifkan Webhook"}
                </p>
                <p className="text-xs text-fg-muted">
                  {hasConfig ? `Terakhir disimpan ${formatDateTime(updatedAt)}` : "Belum ada konfigurasi."}
                </p>
              </div>
            </div>

            <div className="mt-6">
              <label htmlFor="wh-url" className="mb-1.5 block text-sm font-medium text-fg">
                URL endpoint (milikmu)
              </label>
              <input
                id="wh-url"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                className={fieldClass}
                placeholder="https://api.tokomu.com/webhooks/pintasend"
                maxLength={500}
                required
              />
              <p className="mt-1.5 text-xs text-fg-faint">
                PintaSend akan mem-POST event ke URL ini. Pastikan menerima method POST.
              </p>
            </div>

            <div className="mt-5">
              <p className="mb-1.5 text-sm font-medium text-fg">Event yang diteruskan</p>
              <div className="space-y-2.5">
                {EVENT_OPTIONS.map((opt) => (
                  <label
                    key={opt.value}
                    className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3.5 transition-colors ${
                      events.includes(opt.value)
                        ? "border-accent/40 bg-accent/5"
                        : "border-line bg-ink-2/50 hover:border-fg-faint/40"
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={events.includes(opt.value)}
                      onChange={() => toggleEvent(opt.value)}
                      className="mt-0.5 h-4 w-4 accent-[var(--color-accent)]"
                    />
                    <span className="min-w-0">
                      <span className="block font-mono text-sm text-fg">{opt.label}</span>
                      <span className="mt-0.5 block text-xs text-fg-muted">{opt.desc}</span>
                    </span>
                  </label>
                ))}
              </div>
            </div>

            <div className="mt-5">
              <div className="mb-1.5 flex items-center justify-between">
                <p className="text-sm font-medium text-fg">Smart filters (opsional)</p>
                <button
                  type="button"
                  onClick={addCondition}
                  className="rounded-lg border border-line px-2.5 py-1 text-xs font-medium text-fg-muted transition-colors hover:border-accent/40 hover:text-accent-bright"
                >
                  + Tambah kondisi
                </button>
              </div>
              <p className="mb-2.5 text-xs text-fg-faint">
                Hanya teruskan <code className="font-mono">message.received</code> /{" "}
                <code className="font-mono">message.edited</code> yang cocok. Semua kondisi
                digabung <strong>AND</strong>; kosong = semua event diteruskan.
              </p>

              {conditions.length === 0 ? (
                <div className="rounded-xl border border-dashed border-line px-4 py-4 text-center text-xs text-fg-faint">
                  Belum ada filter — semua event akan diteruskan.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {conditions.map((c, i) => {
                    const kind = kindOf(c.field);
                    const operators = OPERATORS_BY_KIND[kind];
                    return (
                      <div key={i} className="rounded-xl border border-line bg-ink-2/50 p-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <select
                            value={c.field}
                            onChange={(e) =>
                              updateCondition(i, {
                                field: e.target.value,
                                operator: OPERATORS_BY_KIND[kindOf(e.target.value)][0].value,
                              })
                            }
                            className="min-h-10 flex-1 rounded-lg border border-line bg-ink-2 px-3 py-2 text-sm text-fg focus:border-accent focus:outline-none"
                          >
                            {FILTER_FIELDS.map((f) => (
                              <option key={f.field} value={f.field}>
                                {f.label}
                              </option>
                            ))}
                          </select>
                          <select
                            value={c.operator}
                            onChange={(e) => updateCondition(i, { operator: e.target.value })}
                            className="min-h-10 w-36 rounded-lg border border-line bg-ink-2 px-3 py-2 text-sm text-fg focus:border-accent focus:outline-none"
                          >
                            {operators.map((op) => (
                              <option key={op.value} value={op.value}>
                                {op.label}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            onClick={() => removeCondition(i)}
                            className="rounded-lg border border-line p-2 text-fg-muted transition-colors hover:border-rose-300 hover:text-rose-700"
                            aria-label="Hapus kondisi"
                          >
                            <Trash size={15} />
                          </button>
                        </div>

                        <div className="mt-2">
                          {kind === "boolean" ? (
                            <select
                              value={c.value || "false"}
                              onChange={(e) => updateCondition(i, { value: e.target.value })}
                              className="min-h-10 w-full rounded-lg border border-line bg-ink-2 px-3 py-2 text-sm text-fg focus:border-accent focus:outline-none"
                            >
                              <option value="true">true</option>
                              <option value="false">false</option>
                            </select>
                          ) : (
                            <input
                              value={c.value}
                              onChange={(e) => updateCondition(i, { value: e.target.value })}
                              className="min-h-10 w-full rounded-lg border border-line bg-ink-2 px-3 py-2 text-sm text-fg placeholder:text-fg-faint focus:border-accent focus:outline-none"
                              placeholder={
                                kind === "enum"
                                  ? `mis. ${MESSAGE_TYPES.slice(0, 3).join(", ")}…`
                                  : kind === "id"
                                    ? "mis. 62812…, 62813…"
                                    : "teks yang dicari…"
                              }
                            />
                          )}
                          {kind === "text" && (
                            <label className="mt-2 flex items-center gap-2 text-xs text-fg-muted">
                              <input
                                type="checkbox"
                                checked={c.caseSensitive}
                                onChange={(e) => updateCondition(i, { caseSensitive: e.target.checked })}
                                className="h-3.5 w-3.5 accent-[var(--color-accent)]"
                              />
                              Case-sensitive
                            </label>
                          )}
                          {kind === "enum" && (
                            <p className="mt-1.5 text-xs text-fg-faint">
                              Pisahkan dengan koma. Pilihan: {MESSAGE_TYPES.join(", ")}.
                            </p>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="mt-5">
              <label htmlFor="wh-secret" className="mb-1.5 block text-sm font-medium text-fg">
                Secret (opsional)
              </label>
              <div className="flex gap-2">
                <input
                  id="wh-secret"
                  value={secret}
                  onChange={(e) => setSecret(e.target.value)}
                  className={`${fieldClass} font-mono`}
                  placeholder={
                    hasConfig
                      ? `${secretMasked} — biarkan kosong untuk mempertahankan`
                      : "Kosongkan untuk generate otomatis"
                  }
                  maxLength={128}
                />
                {hasConfig && (
                  <button
                    type="button"
                    onClick={() => void onSave(true)}
                    disabled={saving}
                    className="shrink-0 rounded-xl border border-line px-4 text-xs font-medium text-fg-muted transition-colors hover:border-accent/40 hover:text-accent-bright disabled:opacity-40"
                  >
                    Regenerasi
                  </button>
                )}
              </div>
              <p className="mt-1.5 text-xs text-fg-faint">
                Dipakai PintaSend untuk menandatangani delivery (
                <code className="font-mono">x-pintasend-signature</code>). Mengganti secret akan
                memutus verifikasi lama di endpoint-mu — perbarui di sisi client.
              </p>
            </div>

            <label className="mt-5 flex cursor-pointer items-center justify-between rounded-xl border border-line bg-ink-2/50 px-4 py-3.5">
              <span>
                <span className="block text-sm font-medium text-fg">Aktifkan pengiriman</span>
                <span className="block text-xs text-fg-muted">
                  Nonaktif sementara tanpa menghapus konfigurasi.
                </span>
              </span>
              <span
                className="relative inline-flex h-6 w-11 items-center rounded-full transition-colors"
                style={{ background: active ? "var(--color-accent)" : "var(--color-line)" }}
              >
                <span
                  className="inline-block h-5 w-5 transform rounded-full bg-ink shadow transition-transform"
                  style={{ transform: active ? "translateX(22px)" : "translateX(2px)" }}
                />
                <input
                  type="checkbox"
                  checked={active}
                  onChange={(e) => setActive(e.target.checked)}
                  className="sr-only"
                  aria-label="Aktifkan webhook"
                />
              </span>
            </label>

            <div className="mt-6 flex flex-wrap gap-3">
              <button
                type="button"
                onClick={() => void onSave()}
                disabled={saving || !url.trim() || events.length === 0}
                className="flex items-center gap-2 rounded-full bg-accent px-6 py-3 text-sm font-semibold text-accent-ink transition-all hover:bg-accent-bright active:scale-[0.98] disabled:opacity-50"
              >
                {saving ? <DotsThree size={16} className="animate-pulse" /> : <CheckCircle size={16} weight="bold" />}
                {saving ? "Menyimpan…" : "Simpan Konfigurasi"}
              </button>
              {hasConfig && (
                <Button
                  variant="outline"
                  onClick={() => setDeleteConfirmOpen(true)}
                  disabled={deleting}
                  className="border-rose-200 px-5 py-3 text-rose-700 hover:bg-rose-50 hover:border-rose-300"
                >
                  <Trash size={15} />
                  Hapus
                </Button>
              )}
            </div>
          </div>

          {/* Status / test */}
          <div className="space-y-6">
            <div className="rounded-2xl border border-line bg-surface p-6">
              <p className="font-display text-lg font-semibold tracking-tight">Uji Kirim</p>
              <p className="mt-1 text-sm text-fg-muted">
                Kirim event uji <code className="font-mono">message.received</code> ke endpoint-mu
                untuk memastikan integrasi bekerja.
              </p>
              <button
                type="button"
                onClick={() => void onTest()}
                disabled={testing || !hasConfig}
                className="mt-4 flex w-full items-center justify-center gap-2 rounded-full border border-accent/30 bg-accent/10 px-5 py-3 text-sm font-semibold text-accent-bright transition-all hover:bg-accent/20 active:scale-[0.98] disabled:opacity-40"
              >
                <ArrowClockwise size={15} className={testing ? "animate-spin" : undefined} weight="bold" />
                {testing ? "Mengirim…" : "Kirim Event Uji"}
              </button>

              {testResult && (
                <div
                  className={`mt-4 flex items-start gap-2.5 rounded-xl border p-3.5 text-sm ${
                    testResult.ok
                      ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                      : "border-rose-200 bg-rose-50 text-rose-800"
                  }`}
                >
                  {testResult.ok ? (
                    <CheckCircle size={16} className="bk-pop mt-0.5 shrink-0" weight="fill" />
                  ) : (
                    <XCircle size={16} className="mt-0.5 shrink-0" weight="fill" />
                  )}
                  <span>
                    {testResult.ok
                      ? `Terkirim (HTTP ${testResult.status}) dalam ${testResult.durationMs} ms.`
                      : `Gagal — ${testResult.error ?? `HTTP ${testResult.status}`} (${testResult.durationMs} ms).`}
                  </span>
                </div>
              )}
            </div>

            <div className="rounded-2xl border border-line bg-surface p-6">
              <p className="font-display text-lg font-semibold tracking-tight">Catatan</p>
              <ul className="mt-3 space-y-2.5 text-sm leading-relaxed text-fg-muted">
                <li className="flex gap-2.5">
                  <span className="text-accent-bright">✓</span>
                  Event masuk dari gateway WhatsApp diverifikasi HMAC sebelum diteruskan.
                </li>
                <li className="flex gap-2.5">
                  <span className="text-accent-bright">✓</span>
                  Delivery keluar ditandatangani <code className="font-mono">x-pintasend-signature</code> —
                  verifikasi di sisi-mu agar aman dari pemalsuan.
                </li>
                <li className="flex gap-2.5">
                  <span className="text-accent-bright">✓</span>
                  Jika endpoint-mu down, PintaSend mencoba mengirim ulang otomatis dan mencatat status di riwayat bawah.
                </li>
              </ul>
            </div>
          </div>
        </div>
      )}

      {/* Riwayat Pengiriman Webhook (WebhookDelivery) */}
      <section className="space-y-4">
        <div>
          <h2 className="font-display text-xl font-semibold tracking-tight text-fg">
            Riwayat Pengiriman Webhook
          </h2>
          <p className="mt-1 text-sm text-fg-muted">
            Log pengiriman event keluar ke endpoint-mu beserta status, percobaan, dan tombol kirim
            ulang manual.
          </p>
        </div>

        <DataTable<PublicWebhookDeliveryRow>
          tableId="webhook-logs"
          mode="server"
          data={logs}
          columns={logColumns}
          getRowId={(row) => row.id}
          exportFilename="webhook-delivery-logs"
          exportSheetName="Riwayat Webhook"
          loading={logsLoading && logs.length === 0}
          error={logsError || null}
          onRetry={() => void loadLogs(false)}
          onRefresh={() => loadLogs(false)}
          lastUpdated={logsLastUpdated}
          searchValue={logSearch}
          onSearchChange={handleLogSearchChange}
          searchPlaceholder="Cari event, URL, atau error..."
          sorting={logSorting}
          onSortingChange={handleLogSortingChange}
          page={logPage}
          pageSize={logPageSize}
          totalCount={logsTotal}
          onPageChange={handleLogPageChange}
          onPageSizeChange={handleLogPageSizeChange}
          pageSizeOptions={[10, 20, 50, 100]}
          filterControls={
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Filter status delivery"
                value={logStatus}
                onChange={(e) =>
                  handleLogStatusChange(e.target.value as "" | WebhookDeliveryStatus)
                }
                className="h-9 rounded-lg border border-line bg-surface px-2.5 text-xs font-medium text-fg focus:border-accent focus:outline-none"
              >
                {DELIVERY_STATUS_OPTIONS.map((opt) => (
                  <option key={opt.value || "all"} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
              <select
                aria-label="Filter event webhook"
                value={logEvent}
                onChange={(e) => handleLogEventChange(e.target.value)}
                className="h-9 rounded-lg border border-line bg-surface px-2.5 text-xs font-medium text-fg focus:border-accent focus:outline-none"
              >
                <option value="">Semua event</option>
                {EVENT_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          }
          hasActiveFilters={hasActiveLogFilters}
          onResetFilters={handleResetLogFilters}
          emptyTitle="Belum ada riwayat pengiriman"
          emptyDescription="Log pengiriman event webhook akan muncul di sini setelah event dikirim."
          renderMobileCard={(item, { selected, toggle }) => {
            const busy = retryingId === item.id;
            return (
              <div className="space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-start gap-2.5">
                    <Checkbox
                      checked={selected}
                      onChange={toggle}
                      aria-label={`Pilih log ${item.event}`}
                      className="mt-0.5"
                    />
                    <div className="min-w-0">
                      <p className="truncate font-mono text-xs font-semibold text-fg">
                        {item.event}
                      </p>
                      <p className="truncate font-mono text-[11px] text-fg-faint" title={item.url}>
                        {item.url}
                      </p>
                    </div>
                  </div>
                  <StatusBadge domain="webhookDelivery" value={item.status} />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-fg-muted">
                  <span className="font-mono">
                    {parseHttpStatus(item)} · {item.attempts}x coba
                  </span>
                  <span>{formatDateTime(item.createdAt)}</span>
                </div>

                {item.lastError ? (
                  <p className="truncate text-[11px] text-rose-700" title={item.lastError}>
                    {item.lastError}
                  </p>
                ) : null}

                <div className="flex justify-end pt-1">
                  <button
                    type="button"
                    onClick={() => void onRetryDelivery(item)}
                    disabled={busy}
                    className="inline-flex items-center gap-1 rounded-lg border border-line bg-ink-2 px-2.5 py-1 text-[11px] font-medium text-fg transition-colors hover:border-accent hover:text-accent-bright disabled:opacity-50"
                  >
                    {busy ? (
                      <SpinnerGap size={12} className="animate-spin" />
                    ) : (
                      <ArrowClockwise size={12} weight="bold" />
                    )}
                    Retry
                  </button>
                </div>
              </div>
            );
          }}
        />
      </section>

      <ConfirmDialog
        open={deleteConfirmOpen}
        onOpenChange={setDeleteConfirmOpen}
        tone="danger"
        title="Hapus konfigurasi webhook?"
        description="Event tidak akan diteruskan lagi ke endpoint-mu dan delivery pending akan dibatalkan."
        confirmLabel="Hapus webhook"
        loading={deleting}
        onConfirm={onConfirmDelete}
      />
    </div>
  );
}
