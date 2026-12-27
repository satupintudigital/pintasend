"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowClockwise,
  ArrowSquareOut,
  ChatCircleText,
  CheckCircle,
  Copy,
  DeviceMobile,
  Eye,
  File,
  FileText,
  Image as ImageIcon,
  Megaphone,
  MusicNote,
  PaperPlaneTilt,
  Smiley,
  VideoCamera,
  WhatsappLogo,
} from "@phosphor-icons/react";
import { DataTable, type DataTableColumnDef } from "@/components/data-table";
import { SendTemplateModal } from "@/components/dashboard/SendTemplateModal";
import { QuickSendModal } from "@/components/dashboard/QuickSendModal";
import { Badge, StatusBadge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Checkbox } from "@/components/ui/controls";
import { Dialog } from "@/components/ui/Dialog";
import { ErrorBanner } from "@/components/ui/ErrorBanner";
import { formatDateTime, formatNumber, formatPhoneId } from "@/lib/format";
import { classifyMedia, MEDIA_KIND_LABEL, type MediaKind } from "@/lib/mediaInfo";
import { notify } from "@/lib/notify";
import { getStatusMeta } from "@/lib/statusMeta";

export interface MessageRow {
  id: string;
  deviceId: string | null;
  deviceLabel: string | null;
  direction: string;
  chatId: string;
  body: string;
  type: string | null;
  status: string | null;
  messageId: string | null;
  mediaUrl: string | null;
  mimetype: string | null;
  reaction: string | null;
  watermark: boolean;
  triggeredAt: string | null;
  sentAt: string | null;
  createdAt: string;
}

interface DeviceOption {
  id: string;
  label: string;
  phone?: string | null;
  status?: string;
  updatedAt?: string;
}

const DEFAULT_PAGE_SIZE = 20;
const PAGE_SIZE_OPTIONS = [10, 20, 50];

type DirectionFilter = "" | "incoming" | "outgoing";
type StatusFilter = "" | "received" | "sent" | "delivered" | "read" | "failed";

/**
 * Opsi dropdown filter status — satu sumber untuk nilai query `status` dan
 * labelnya. Label sengaja sama dengan badge status (mis. `received` →
 * "Diterima") supaya filter dan badge tidak pernah menyebut status yang sama
 * dengan nama berbeda.
 */
export const STATUS_FILTER_OPTIONS: { value: Exclude<StatusFilter, "">; label: string }[] = [
  { value: "received", label: "Diterima" },
  { value: "sent", label: "Terkirim" },
  { value: "delivered", label: "Tersampaikan" },
  { value: "read", label: "Terbaca" },
  { value: "failed", label: "Gagal" },
];

const STATUS_LABEL_BY_VALUE: Record<string, string> = Object.fromEntries(
  STATUS_FILTER_OPTIONS.map((opt) => [opt.value, opt.label]),
);

const KIND_STYLE: Record<
  MediaKind,
  { icon: typeof ImageIcon; box: string; dot: string }
> = {
  image: {
    icon: ImageIcon,
    box: "border-emerald-200 bg-emerald-50 text-emerald-800",
    dot: "bg-emerald-500",
  },
  video: {
    icon: VideoCamera,
    box: "border-violet-200 bg-violet-50 text-violet-800",
    dot: "bg-violet-500",
  },
  audio: {
    icon: MusicNote,
    box: "border-amber-300 bg-amber-50 text-amber-900",
    dot: "bg-amber-500",
  },
  document: {
    icon: FileText,
    box: "border-sky-200 bg-sky-50 text-sky-800",
    dot: "bg-sky-500",
  },
  sticker: {
    icon: Smiley,
    box: "border-pink-200 bg-pink-50 text-pink-800",
    dot: "bg-pink-500",
  },
  other: {
    icon: File,
    box: "border-line bg-surface-2 text-fg-muted",
    dot: "bg-fg-faint",
  },
};

function isSafeHttpUrl(url: string | null | undefined): url is string {
  return Boolean(url && /^https?:\/\//i.test(url));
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

function isGroupChat(chatId: string): boolean {
  return chatId.endsWith("@g.us");
}

function isPrivateLid(chatId: string): boolean {
  return chatId.endsWith("@lid");
}

function extractDigits(chatId: string): string {
  return chatId.replace(/@.*/, "").replace(/\D/g, "");
}

function formatChatDisplay(chatId: string): string {
  if (isGroupChat(chatId)) {
    return `${chatId.replace(/@g\.us$/, "")} (Grup)`;
  }
  return formatPhoneId(chatId);
}

// Pesan masuk lama tercatat tanpa status; tampilkan sebagai "received".
function effectiveStatus(m: MessageRow): string | null {
  if (m.status) return m.status;
  return m.direction === "incoming" ? "received" : null;
}

function statusLabel(m: MessageRow): string {
  const s = effectiveStatus(m);
  if (!s) return "-";
  return STATUS_LABEL_BY_VALUE[s] ?? getStatusMeta("messageStatus", s).label;
}

function messageTypeLabel(m: MessageRow): string {
  const media = classifyMedia(m.type, m.mimetype);
  if (media.isMedia) return MEDIA_KIND_LABEL[media.kind];
  return "Teks";
}

function messageDelaySec(m: MessageRow): number | null {
  if (m.direction !== "outgoing" || !m.triggeredAt || !m.sentAt) return null;
  const diffMs = new Date(m.sentAt).getTime() - new Date(m.triggeredAt).getTime();
  if (!Number.isFinite(diffMs) || diffMs <= 0) return null;
  return diffMs / 1000;
}

function canRetryMessage(m: MessageRow): boolean {
  const media = classifyMedia(m.type, m.mimetype);
  return (
    m.direction === "outgoing" &&
    m.status === "failed" &&
    !media.isMedia &&
    m.body.trim().length > 0
  );
}

function reactionSummary(reaction: string | null): { emoji: string; count: number }[] | null {
  if (!reaction) return null;
  try {
    const obj: unknown = JSON.parse(reaction);
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) return null;
    const counts = new Map<string, number>();
    for (const v of Object.values(obj as Record<string, unknown>)) {
      if (typeof v === "string" && v.length > 0) counts.set(v, (counts.get(v) ?? 0) + 1);
    }
    const list = [...counts.entries()].map(([emoji, count]) => ({ emoji, count }));
    return list.length > 0 ? list : null;
  } catch {
    return null;
  }
}

function MessageStatusBadge({ message }: { message: MessageRow }) {
  const s = effectiveStatus(message);
  if (!s) {
    return <span className="text-xs text-fg-faint">—</span>;
  }
  if (s === "received") {
    return <Badge tone="success">{STATUS_LABEL_BY_VALUE.received}</Badge>;
  }
  return (
    <StatusBadge
      domain="messageStatus"
      value={s}
      label={STATUS_LABEL_BY_VALUE[s]}
    />
  );
}

function MediaThumb({ src, alt }: { src: string; alt: string }) {
  const [failed, setFailed] = useState(false);
  if (failed || !isSafeHttpUrl(src)) {
    const s = KIND_STYLE.image;
    return (
      <span
        className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border ${s.box}`}
        title={alt}
      >
        <s.icon size={18} weight="bold" aria-hidden="true" />
      </span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={alt || "Media thumbnail"}
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className="h-10 w-10 shrink-0 rounded-lg border border-line object-cover"
    />
  );
}

function MediaPreview({
  src,
  kind,
  alt,
  mimetype,
}: {
  src: string;
  kind: MediaKind;
  alt: string;
  mimetype: string | null;
}) {
  const [failed, setFailed] = useState(false);
  const style = KIND_STYLE[kind];
  const label = MEDIA_KIND_LABEL[kind];

  if (!isSafeHttpUrl(src) || failed) {
    return (
      <div className={`flex items-center gap-3 rounded-xl border p-3 ${style.box}`}>
        <style.icon size={22} weight="bold" className="shrink-0" aria-hidden="true" />
        <div className="min-w-0 flex-1 text-xs">
          <p className="font-semibold">Pratinjau {label.toLowerCase()} tidak tersedia</p>
          {mimetype ? <p className="font-mono text-[11px] opacity-80">{mimetype}</p> : null}
        </div>
        {isSafeHttpUrl(src) ? (
          <a
            href={src}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex shrink-0 items-center gap-1 rounded-full border border-current/25 bg-surface px-2.5 py-1 text-[11px] font-semibold text-fg transition hover:bg-surface-2"
          >
            Buka
            <ArrowSquareOut size={12} weight="bold" aria-hidden="true" />
          </a>
        ) : null}
      </div>
    );
  }

  return (
    <div className="space-y-2 rounded-xl border border-line bg-ink-2 p-3">
      {kind === "image" || kind === "sticker" ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={src}
          alt={alt || label}
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className="max-h-72 w-full rounded-lg border border-line bg-surface object-contain"
        />
      ) : kind === "video" ? (
        <video
          controls
          preload="metadata"
          src={src}
          onError={() => setFailed(true)}
          className="max-h-72 w-full rounded-lg border border-line bg-slate-950"
        />
      ) : kind === "audio" ? (
        <audio
          controls
          preload="metadata"
          src={src}
          onError={() => setFailed(true)}
          className="w-full"
        />
      ) : (
        <div className="flex items-center gap-3">
          <span
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border ${style.box}`}
          >
            <style.icon size={18} weight="bold" aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1 text-xs">
            <p className="font-semibold text-fg">{label}</p>
            {mimetype ? <p className="truncate font-mono text-[11px] text-fg-muted">{mimetype}</p> : null}
          </div>
        </div>
      )}

      <div className="flex items-center justify-between gap-2 text-[11px] text-fg-muted">
        <span className="truncate font-mono">{mimetype ?? label}</span>
        <a
          href={src}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex shrink-0 items-center gap-1 font-semibold text-accent-bright hover:underline"
        >
          Buka media
          <ArrowSquareOut size={12} weight="bold" aria-hidden="true" />
        </a>
      </div>
    </div>
  );
}

export function MessageHistoryPanel() {
  const [templateOpen, setTemplateOpen] = useState(false);
  const [quickSendOpen, setQuickSendOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [direction, setDirection] = useState<DirectionFilter>("");
  const [status, setStatus] = useState<StatusFilter>("");
  const [selectedDevice, setSelectedDevice] = useState<string>("");
  const [devices, setDevices] = useState<DeviceOption[]>([]);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const [messages, setMessages] = useState<MessageRow[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [inspectMessage, setInspectMessage] = useState<MessageRow | null>(null);
  const [copiedField, setCopiedField] = useState<"id" | "json" | null>(null);
  const [retryingId, setRetryingId] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const loadDevices = async () => {
      try {
        const res = await fetch("/api/devices", { signal: controller.signal });
        const data = await safeReadJson<{ devices?: DeviceOption[]; error?: string }>(res);
        if (!res.ok) {
          notify.error(data.error ?? "Gagal memuat daftar perangkat");
          return;
        }
        setDevices(data.devices ?? []);
      } catch (e) {
        if ((e as Error)?.name === "AbortError") return;
        notify.error("Gagal memuat daftar perangkat");
      }
    };
    void loadDevices();
    return () => controller.abort();
  }, []);

  const abortRef = useRef<AbortController | null>(null);
  const fetchMessages = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setLoadError("");
    try {
      const params = new URLSearchParams({
        page: String(page),
        limit: String(pageSize),
      });
      const trimmed = query.trim();
      if (trimmed) params.set("q", trimmed);
      if (direction) params.set("direction", direction);
      if (status) params.set("status", status);
      if (selectedDevice) params.set("deviceId", selectedDevice);

      const res = await fetch(`/api/messages?${params}`, { signal: controller.signal });
      const data = await safeReadJson<{
        messages?: MessageRow[];
        total?: number;
        error?: string;
      }>(res);
      if (!res.ok) {
        setLoadError(data.error ?? "Gagal memuat riwayat pesan");
        setMessages([]);
        setTotal(0);
        return;
      }
      const nextTotal = Number(data.total ?? 0);
      setMessages(data.messages ?? []);
      setTotal(nextTotal);
      setLastUpdated(new Date());
      const totalPagesNow = Math.max(1, Math.ceil(nextTotal / pageSize));
      if (page > totalPagesNow) {
        setPage(totalPagesNow);
      }
    } catch (e) {
      if ((e as Error)?.name === "AbortError") return;
      setLoadError("Terjadi kesalahan jaringan. Coba lagi.");
    } finally {
      if (!controller.signal.aborted) {
        setLoading(false);
      }
    }
  }, [page, pageSize, query, direction, status, selectedDevice]);

  useEffect(() => {
    const t = setTimeout(() => {
      void fetchMessages();
    }, 0);
    return () => {
      clearTimeout(t);
      abortRef.current?.abort();
    };
  }, [fetchMessages, refreshKey]);

  const handleRefresh = useCallback(() => {
    setLoading(true);
    setRefreshKey((k) => k + 1);
  }, []);

  const handleSearchChange = useCallback(
    (next: string) => {
      if (next === query && page === 1) return;
      setLoading(true);
      setQuery(next);
      setPage(1);
    },
    [query, page],
  );

  const handleResetFilters = useCallback(() => {
    if (!query && !direction && !status && !selectedDevice && page === 1) return;
    setLoading(true);
    setQuery("");
    setDirection("");
    setStatus("");
    setSelectedDevice("");
    setPage(1);
  }, [query, direction, status, selectedDevice, page]);

  const handleCopyText = useCallback(async (text: string, field: "id" | "json", label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedField(field);
      notify.success(`${label} disalin ke clipboard`);
      setTimeout(() => {
        setCopiedField((prev) => (prev === field ? null : prev));
      }, 2000);
    } catch {
      notify.error(`Gagal menyalin ${label.toLowerCase()}`);
    }
  }, []);

  const handleRetryMessage = useCallback(async (msg: MessageRow) => {
    const trimmedBody = msg.body.trim();
    if (!trimmedBody) {
      notify.error("Isi pesan kosong sehingga tidak dapat dikirim ulang");
      return;
    }
    setRetryingId(msg.id);
    try {
      const res = await fetch("/api/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          deviceId: msg.deviceId ?? undefined,
          to: msg.chatId,
          message: trimmedBody,
        }),
      });
      const data = await safeReadJson<{ error?: string; ok?: boolean }>(res);
      if (!res.ok) {
        notify.error(data.error ?? "Gagal mengirim ulang pesan");
        return;
      }
      notify.success("Pesan berhasil dikirim ulang");
      setInspectMessage(null);
      setPage(1);
      setLoading(true);
      setRefreshKey((k) => k + 1);
    } catch {
      notify.error("Terjadi kesalahan jaringan saat mengirim ulang pesan");
    } finally {
      setRetryingId(null);
    }
  }, []);

  const columns = useMemo<DataTableColumnDef<MessageRow>[]>(
    () => [
      {
        id: "createdAt",
        accessorKey: "createdAt",
        enableSorting: false,
        header: "Waktu",
        meta: {
          exportHeader: "Waktu",
          exportValue: (row) => formatDateTime(row.createdAt),
          cellClassName: "whitespace-nowrap font-mono text-xs text-fg-muted bk-tabular",
        },
        cell: ({ row }) => formatDateTime(row.original.createdAt),
      },
      {
        id: "direction",
        accessorKey: "direction",
        enableSorting: false,
        header: "Arah",
        meta: {
          exportHeader: "Arah",
          exportValue: (row) => getStatusMeta("messageDirection", row.direction).label,
          cellClassName: "whitespace-nowrap",
        },
        cell: ({ row }) => (
          <StatusBadge domain="messageDirection" value={row.original.direction} />
        ),
      },
      {
        id: "chatId",
        accessorKey: "chatId",
        enableSorting: false,
        header: "Kontak",
        meta: {
          exportHeader: "Nomor / JID",
          exportValue: (row) => formatChatDisplay(row.chatId),
          cellClassName: "whitespace-nowrap",
        },
        cell: ({ row }) => {
          const m = row.original;
          return (
            <div className="min-w-0">
              <p
                className="bk-tabular font-mono text-xs font-medium text-fg"
                title={m.chatId}
              >
                {formatChatDisplay(m.chatId)}
              </p>
            </div>
          );
        },
      },
      {
        id: "body",
        accessorKey: "body",
        enableSorting: false,
        header: "Pesan",
        meta: {
          exportHeader: "Isi Pesan",
          exportValue: (row) => row.body || "",
          cellClassName: "min-w-[240px] max-w-md",
        },
        cell: ({ row }) => {
          const m = row.original;
          const media = classifyMedia(m.type, m.mimetype);
          const kindStyle = KIND_STYLE[media.kind];
          const kindLabel = MEDIA_KIND_LABEL[media.kind];
          const showThumb = media.kind === "image" && Boolean(m.mediaUrl);
          const reactions = reactionSummary(m.reaction);

          return (
            <div className="space-y-1.5">
              <div className="flex items-start gap-2.5">
                {media.isMedia ? (
                  showThumb ? (
                    <MediaThumb src={m.mediaUrl!} alt={m.body} />
                  ) : (
                    <span
                      className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border ${kindStyle.box}`}
                    >
                      <kindStyle.icon size={16} weight="bold" aria-hidden="true" />
                    </span>
                  )
                ) : null}
                <p className="line-clamp-2 break-words text-xs leading-relaxed text-fg">
                  {m.body || (
                    <span className="italic text-fg-faint">
                      (tanpa teks — {(media.isMedia ? kindLabel : m.type ?? "pesan").toLowerCase()})
                    </span>
                  )}
                </p>
              </div>
              {(m.watermark || reactions) && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {m.watermark ? (
                    <span className="inline-flex items-center gap-1 rounded-full border border-line bg-surface-2 px-2 py-0.5 font-mono text-[10px] font-medium text-fg-muted">
                      <Megaphone size={10} weight="fill" aria-hidden="true" />
                      Watermark
                    </span>
                  ) : null}
                  {reactions ? (
                    <span className="inline-flex items-center gap-1 rounded-full border border-pink-200 bg-pink-50 px-2 py-0.5 text-pink-900">
                      {reactions.map((r) => (
                        <span key={r.emoji} className="text-[11px] leading-none">
                          {r.emoji}
                          {r.count > 1 ? (
                            <sup className="ml-0.5 text-[9px] text-pink-800">{r.count}</sup>
                          ) : null}
                        </span>
                      ))}
                    </span>
                  ) : null}
                </div>
              )}
            </div>
          );
        },
      },
      {
        id: "type",
        accessorKey: "type",
        enableSorting: false,
        header: "Tipe",
        meta: {
          exportHeader: "Tipe",
          exportValue: (row) => messageTypeLabel(row),
          cellClassName: "whitespace-nowrap",
        },
        cell: ({ row }) => {
          const m = row.original;
          const media = classifyMedia(m.type, m.mimetype);
          if (!media.isMedia) {
            return <span className="text-xs text-fg-muted">Teks</span>;
          }
          const kindStyle = KIND_STYLE[media.kind];
          return (
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium ${kindStyle.box}`}
            >
              <span className={`h-1.5 w-1.5 rounded-full ${kindStyle.dot}`} aria-hidden="true" />
              {MEDIA_KIND_LABEL[media.kind]}
            </span>
          );
        },
      },
      {
        id: "deviceLabel",
        accessorKey: "deviceLabel",
        enableSorting: false,
        header: "Perangkat",
        meta: {
          exportHeader: "Perangkat",
          exportValue: (row) => row.deviceLabel ?? "-",
          cellClassName: "whitespace-nowrap",
        },
        cell: ({ row }) =>
          row.original.deviceLabel ? (
            <span className="inline-flex items-center gap-1 rounded-full border border-line bg-surface-2 px-2 py-0.5 text-[11px] font-medium text-fg-muted">
              <DeviceMobile size={12} aria-hidden="true" />
              {row.original.deviceLabel}
            </span>
          ) : (
            <span className="text-xs text-fg-faint">—</span>
          ),
      },
      {
        id: "status",
        accessorKey: "status",
        enableSorting: false,
        header: "Status",
        meta: {
          exportHeader: "Status",
          exportValue: (row) => statusLabel(row),
          cellClassName: "whitespace-nowrap",
        },
        cell: ({ row }) => <MessageStatusBadge message={row.original} />,
      },
      {
        id: "delay",
        enableSorting: false,
        header: "Delay",
        meta: {
          exportHeader: "Delay (dtk)",
          exportValue: (row) => {
            const d = messageDelaySec(row);
            return d !== null ? Number(d.toFixed(1)) : "";
          },
          numeric: true,
          align: "right",
          cellClassName: "whitespace-nowrap",
        },
        cell: ({ row }) => {
          const delaySec = messageDelaySec(row.original);
          if (delaySec === null) {
            return <span className="text-xs text-fg-faint">—</span>;
          }
          if (delaySec >= 1) {
            return (
              <span className="inline-flex rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 font-mono text-[11px] font-medium text-amber-900">
                {delaySec.toFixed(1).replace(".", ",")} dtk
              </span>
            );
          }
          return (
            <span className="font-mono text-xs text-fg-muted">
              {delaySec.toFixed(1).replace(".", ",")} dtk
            </span>
          );
        },
      },
      {
        id: "actions",
        enableSorting: false,
        enableHiding: false,
        header: "Aksi",
        meta: {
          exportable: false,
          align: "right",
          cellClassName: "whitespace-nowrap",
        },
        cell: ({ row }) => {
          const m = row.original;
          const digits = extractDigits(m.chatId);
          const showWaLink = !isGroupChat(m.chatId) && !isPrivateLid(m.chatId) && digits.length > 0;
          return (
            <div className="inline-flex items-center justify-end gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setCopiedField(null);
                  setInspectMessage(m);
                }}
                className="inline-flex items-center gap-1 rounded-full border border-line bg-surface px-2.5 py-1 text-xs font-medium text-fg-muted transition hover:border-fg-faint/40 hover:bg-surface-2 hover:text-fg"
              >
                <Eye size={13} aria-hidden="true" />
                Detail
              </button>
              {showWaLink ? (
                <a
                  href={`https://wa.me/${digits}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 rounded-full border border-line bg-surface px-2.5 py-1 text-xs font-medium text-fg-muted transition hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-800"
                >
                  <WhatsappLogo size={13} weight="fill" aria-hidden="true" />
                  Chat
                </a>
              ) : null}
            </div>
          );
        },
      },
    ],
    [],
  );

  const hasActiveFilters = Boolean(direction || status || selectedDevice);

  const filterControls = (
    <>
      <div
        role="group"
        aria-label="Filter arah pesan"
        className="inline-flex h-9 items-center rounded-full border border-line bg-ink-2 p-0.5"
      >
        {(
          [
            { value: "", label: "Semua" },
            { value: "incoming", label: "Masuk" },
            { value: "outgoing", label: "Keluar" },
          ] as const
        ).map((opt) => (
          <button
            key={opt.value || "all"}
            type="button"
            onClick={() => {
              if (opt.value === direction && page === 1) return;
              setLoading(true);
              setDirection(opt.value);
              setPage(1);
            }}
            aria-pressed={direction === opt.value}
            className={`h-full rounded-full px-3 text-xs font-medium transition-colors ${
              direction === opt.value
                ? "bg-accent text-accent-ink"
                : "text-fg-muted hover:text-fg"
            }`}
          >
            {opt.label}
          </button>
        ))}
      </div>

      <select
        aria-label="Filter status pesan"
        value={status}
        onChange={(e) => {
          const nextStatus = e.target.value as StatusFilter;
          if (nextStatus === status && page === 1) return;
          setLoading(true);
          setStatus(nextStatus);
          setPage(1);
        }}
        className="h-9 rounded-full border border-line bg-surface px-3 text-xs font-medium text-fg transition-colors focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20"
      >
        <option value="">Semua Status</option>
        {STATUS_FILTER_OPTIONS.map((opt) => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </select>

      <select
        aria-label="Filter perangkat"
        value={selectedDevice}
        onChange={(e) => {
          const nextDevice = e.target.value;
          if (nextDevice === selectedDevice && page === 1) return;
          setLoading(true);
          setSelectedDevice(nextDevice);
          setPage(1);
        }}
        className="h-9 rounded-full border border-line bg-surface px-3 text-xs font-medium text-fg transition-colors focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20"
      >
        <option value="">Semua Perangkat</option>
        {devices.map((d) => (
          <option key={d.id} value={d.id}>
            {d.label}
          </option>
        ))}
      </select>
    </>
  );

  const inspectMedia = inspectMessage
    ? classifyMedia(inspectMessage.type, inspectMessage.mimetype)
    : null;
  const inspectDelaySec = inspectMessage ? messageDelaySec(inspectMessage) : null;
  const inspectDigits = inspectMessage ? extractDigits(inspectMessage.chatId) : "";
  const inspectShowWaLink = Boolean(
    inspectMessage &&
      !isGroupChat(inspectMessage.chatId) &&
      !isPrivateLid(inspectMessage.chatId) &&
      inspectDigits.length > 0,
  );
  const inspectJson = inspectMessage ? JSON.stringify(inspectMessage, null, 2) : "";

  return (
    <div className="space-y-6">
      {/* Header & Action Bar */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-accent/25 bg-emerald-50 text-accent-bright">
            <ChatCircleText size={20} weight="bold" aria-hidden="true" />
          </span>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-display text-2xl font-semibold tracking-tight text-fg md:text-3xl">
                Riwayat Pesan
              </h1>
              {!loading && !loadError ? (
                <span className="bk-tabular rounded-full border border-line bg-surface-2 px-2.5 py-0.5 font-mono text-xs font-medium text-fg-muted">
                  {formatNumber(total)} pesan
                </span>
              ) : null}
            </div>
            <p className="text-xs text-fg-muted">
              Pusat data lalu lintas pesan masuk via webhook &amp; keluar via API / Dashboard.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => setQuickSendOpen(true)}>
            <PaperPlaneTilt size={14} weight="bold" aria-hidden="true" />
            Kirim Cepat
          </Button>
          <Button variant="primary" size="sm" onClick={() => setTemplateOpen(true)}>
            <Megaphone size={14} weight="bold" aria-hidden="true" />
            Kirim Template
          </Button>
        </div>
      </div>

      {/* Single ErrorBanner */}
      {loadError ? <ErrorBanner message={loadError} onRetry={handleRefresh} /> : null}

      {/* Main DataTable */}
      <DataTable<MessageRow>
        tableId="message-history"
        mode="server"
        data={messages}
        columns={columns}
        getRowId={(row) => row.id}
        exportFilename="riwayat-pesan"
        exportSheetName="Riwayat Pesan"
        loading={loading}
        onRefresh={handleRefresh}
        lastUpdated={lastUpdated}
        searchValue={query}
        onSearchChange={handleSearchChange}
        searchPlaceholder="Cari pesan atau nomor (mis. 62812...)"
        filterControls={filterControls}
        hasActiveFilters={hasActiveFilters}
        onResetFilters={handleResetFilters}
        page={page}
        pageSize={pageSize}
        totalCount={total}
        onPageChange={(nextPage) => {
          if (nextPage === page) return;
          setLoading(true);
          setPage(nextPage);
        }}
        onPageSizeChange={(nextSize) => {
          if (nextSize === pageSize && page === 1) return;
          setLoading(true);
          setPageSize(nextSize);
          setPage(1);
        }}
        pageSizeOptions={PAGE_SIZE_OPTIONS}
        emptyTitle="Tidak ada pesan ditemukan"
        emptyDescription="Pesan yang dikirim via API atau diterima via Webhook akan tercatat otomatis."
        renderMobileCard={(m, meta) => {
          const media = classifyMedia(m.type, m.mimetype);
          const kindStyle = KIND_STYLE[media.kind];
          const kindLabel = MEDIA_KIND_LABEL[media.kind];
          const showThumb = media.kind === "image" && Boolean(m.mediaUrl);
          const delaySec = messageDelaySec(m);
          const reactions = reactionSummary(m.reaction);
          const digits = extractDigits(m.chatId);
          const showWaLink = !isGroupChat(m.chatId) && !isPrivateLid(m.chatId) && digits.length > 0;

          return (
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <Checkbox
                  checked={meta.selected}
                  onChange={meta.toggle}
                  aria-label={`Pilih pesan ${m.id}`}
                />
                <StatusBadge domain="messageDirection" value={m.direction} />
                <MessageStatusBadge message={m} />
                <span className="bk-tabular ml-auto font-mono text-[11px] text-fg-faint">
                  {formatDateTime(m.createdAt)}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <span className="bk-tabular font-mono text-xs font-semibold text-fg" title={m.chatId}>
                  {formatChatDisplay(m.chatId)}
                </span>
                {m.deviceLabel ? (
                  <span className="inline-flex items-center gap-1 rounded-full border border-line bg-surface-2 px-2 py-0.5 text-[10px] font-medium text-fg-muted">
                    <DeviceMobile size={11} aria-hidden="true" />
                    {m.deviceLabel}
                  </span>
                ) : null}
                {delaySec !== null && delaySec >= 1 ? (
                  <span className="rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 font-mono text-[10px] font-medium text-amber-900">
                    delay {delaySec.toFixed(1).replace(".", ",")} dtk
                  </span>
                ) : null}
                {m.watermark ? (
                  <span className="inline-flex items-center gap-1 rounded-full border border-line bg-surface-2 px-2 py-0.5 font-mono text-[10px] font-medium text-fg-muted">
                    <Megaphone size={10} weight="fill" aria-hidden="true" />
                    Watermark
                  </span>
                ) : null}
                {reactions ? (
                  <span className="inline-flex items-center gap-1 rounded-full border border-pink-200 bg-pink-50 px-2 py-0.5 text-pink-900">
                    {reactions.map((r) => (
                      <span key={r.emoji} className="text-xs leading-none">
                        {r.emoji}
                        {r.count > 1 ? (
                          <sup className="ml-0.5 text-[9px] text-pink-800">{r.count}</sup>
                        ) : null}
                      </span>
                    ))}
                  </span>
                ) : null}
              </div>

              <div className="flex items-start gap-2.5">
                {media.isMedia ? (
                  showThumb ? (
                    <MediaThumb src={m.mediaUrl!} alt={m.body} />
                  ) : (
                    <span
                      className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border ${kindStyle.box}`}
                    >
                      <kindStyle.icon size={16} weight="bold" aria-hidden="true" />
                    </span>
                  )
                ) : null}
                <div className="min-w-0 flex-1 space-y-1">
                  {media.isMedia ? (
                    <span
                      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium ${kindStyle.box}`}
                    >
                      <span className={`h-1.5 w-1.5 rounded-full ${kindStyle.dot}`} aria-hidden="true" />
                      {kindLabel}
                    </span>
                  ) : null}
                  <p className="line-clamp-3 break-words text-xs leading-relaxed text-fg">
                    {m.body || (
                      <span className="italic text-fg-faint">
                        (tanpa teks — {(media.isMedia ? kindLabel : m.type ?? "pesan").toLowerCase()})
                      </span>
                    )}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 pt-0.5">
                <button
                  type="button"
                  onClick={() => {
                    setCopiedField(null);
                    setInspectMessage(m);
                  }}
                  className="inline-flex items-center gap-1 rounded-full border border-line bg-surface px-2.5 py-1 text-xs font-medium text-fg-muted transition hover:border-fg-faint/40 hover:bg-surface-2 hover:text-fg"
                >
                  <Eye size={13} aria-hidden="true" />
                  Detail
                </button>
                {showWaLink ? (
                  <a
                    href={`https://wa.me/${digits}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 rounded-full border border-line bg-surface px-2.5 py-1 text-xs font-medium text-fg-muted transition hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-800"
                  >
                    <WhatsappLogo size={13} weight="fill" aria-hidden="true" />
                    Chat
                  </a>
                ) : null}
              </div>
            </div>
          );
        }}
      />

      {/* Message Inspector Dialog */}
      <Dialog
        open={Boolean(inspectMessage)}
        onOpenChange={(open) => {
          if (!open) {
            setInspectMessage(null);
            setCopiedField(null);
          }
        }}
        preventClose={Boolean(retryingId)}
        size="lg"
        title={
          <span className="inline-flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-accent/25 bg-emerald-50 text-accent-bright">
              <Eye size={16} weight="bold" aria-hidden="true" />
            </span>
            Detail Pesan
          </span>
        }
        description={inspectMessage ? formatChatDisplay(inspectMessage.chatId) : undefined}
        footer={
          inspectMessage ? (
            <>
              {canRetryMessage(inspectMessage) ? (
                <Button
                  variant="primary"
                  size="sm"
                  loading={retryingId === inspectMessage.id}
                  onClick={() => void handleRetryMessage(inspectMessage)}
                >
                  <ArrowClockwise size={14} weight="bold" aria-hidden="true" />
                  Kirim Ulang
                </Button>
              ) : null}
              {inspectShowWaLink ? (
                <a
                  href={`https://wa.me/${inspectDigits}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 transition hover:bg-emerald-100"
                >
                  <WhatsappLogo size={14} weight="fill" aria-hidden="true" />
                  Chat WhatsApp
                </a>
              ) : null}
              <Button
                variant="outline"
                size="sm"
                disabled={Boolean(retryingId)}
                onClick={() => {
                  setInspectMessage(null);
                  setCopiedField(null);
                }}
              >
                Tutup
              </Button>
            </>
          ) : null
        }
      >
        {inspectMessage ? (
          <div className="space-y-4 text-xs">
            {inspectMedia?.isMedia ? (
              inspectMessage.mediaUrl ? (
                <MediaPreview
                  key={inspectMessage.id}
                  src={inspectMessage.mediaUrl}
                  kind={inspectMedia.kind}
                  alt={inspectMessage.body}
                  mimetype={inspectMessage.mimetype}
                />
              ) : (
                <div className="rounded-xl border border-line bg-ink-2 px-3 py-2.5 text-xs text-fg-muted">
                  Pratinjau media tidak tersedia (URL media kosong).
                </div>
              )
            ) : null}

            <div>
              <p className="font-medium text-fg-faint">Nomor Tujuan / JID</p>
              <p className="mt-0.5 font-mono text-sm font-semibold text-fg">
                {inspectMessage.chatId}
              </p>
            </div>

            <div>
              <p className="font-medium text-fg-faint">Isi Pesan</p>
              <div className="mt-1 max-h-48 overflow-y-auto whitespace-pre-wrap break-words rounded-xl border border-line bg-ink-2 p-3 font-sans text-xs leading-relaxed text-fg">
                {inspectMessage.body || (
                  <span className="italic text-fg-faint">(tanpa teks)</span>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 pt-1 sm:grid-cols-2">
              <div>
                <p className="font-medium text-fg-faint">Arah</p>
                <div className="mt-1">
                  <StatusBadge domain="messageDirection" value={inspectMessage.direction} />
                </div>
              </div>
              <div>
                <p className="font-medium text-fg-faint">Status</p>
                <div className="mt-1">
                  <MessageStatusBadge message={inspectMessage} />
                </div>
              </div>
              <div>
                <p className="font-medium text-fg-faint">Tipe Pesan</p>
                <p className="mt-0.5 font-medium text-fg">
                  {messageTypeLabel(inspectMessage)}
                  {inspectMessage.mimetype ? (
                    <span className="ml-1.5 font-mono text-[11px] font-normal text-fg-muted">
                      ({inspectMessage.mimetype})
                    </span>
                  ) : null}
                </p>
              </div>
              <div>
                <p className="font-medium text-fg-faint">Perangkat</p>
                <p className="mt-0.5 font-mono text-fg">
                  {inspectMessage.deviceLabel ?? "—"}
                </p>
              </div>
              <div>
                <p className="font-medium text-fg-faint">Waktu Dibuat</p>
                <p className="bk-tabular mt-0.5 font-mono text-fg">
                  {formatDateTime(inspectMessage.createdAt)}
                </p>
              </div>
              <div>
                <p className="font-medium text-fg-faint">Waktu Terkirim</p>
                <p className="bk-tabular mt-0.5 font-mono text-fg">
                  {inspectMessage.sentAt ? formatDateTime(inspectMessage.sentAt) : "—"}
                </p>
              </div>
              <div>
                <p className="font-medium text-fg-faint">Delay Pengiriman</p>
                <p className="bk-tabular mt-0.5 font-mono text-fg">
                  {inspectDelaySec !== null
                    ? `${inspectDelaySec.toFixed(1).replace(".", ",")} dtk (${formatNumber(inspectDelaySec * 1000)} ms)`
                    : "—"}
                </p>
              </div>
              <div>
                <p className="font-medium text-fg-faint">Watermark</p>
                <p className="mt-0.5 font-medium text-fg">
                  {inspectMessage.watermark ? "Ya" : "Tidak"}
                </p>
              </div>
            </div>

            {inspectMessage.messageId ? (
              <div>
                <p className="font-medium text-fg-faint">WhatsApp Message ID</p>
                <div className="mt-1 flex items-center gap-2 rounded-xl border border-line bg-ink-2 px-3 py-2">
                  <code className="min-w-0 flex-1 truncate font-mono text-[11px] text-fg-muted">
                    {inspectMessage.messageId}
                  </code>
                  <button
                    type="button"
                    onClick={() =>
                      void handleCopyText(inspectMessage.messageId!, "id", "Message ID")
                    }
                    className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-fg-muted transition hover:bg-surface-2 hover:text-fg"
                    aria-label="Salin Message ID"
                    title="Salin ID"
                  >
                    {copiedField === "id" ? (
                      <CheckCircle size={15} weight="fill" className="text-accent-bright" aria-hidden="true" />
                    ) : (
                      <Copy size={15} aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>
            ) : null}

            <details className="rounded-xl border border-line bg-ink-2">
              <summary className="cursor-pointer px-3 py-2.5 text-xs font-semibold text-fg-muted transition hover:text-fg">
                Pratinjau Payload JSON
              </summary>
              <div className="border-t border-line">
                <div className="flex items-center justify-end border-b border-line-soft px-3 py-1.5">
                  <button
                    type="button"
                    onClick={() => void handleCopyText(inspectJson, "json", "Payload JSON")}
                    className="inline-flex items-center gap-1 rounded-full border border-line bg-surface px-2.5 py-0.5 text-[11px] font-medium text-fg-muted transition hover:bg-surface-2 hover:text-fg"
                  >
                    {copiedField === "json" ? (
                      <CheckCircle size={12} weight="fill" className="text-accent-bright" aria-hidden="true" />
                    ) : (
                      <Copy size={12} aria-hidden="true" />
                    )}
                    Salin JSON
                  </button>
                </div>
                <pre className="max-h-56 overflow-auto p-3 font-mono text-[11px] leading-relaxed text-fg">
                  {inspectJson}
                </pre>
              </div>
            </details>
          </div>
        ) : null}
      </Dialog>

      {/* Modals */}
      <QuickSendModal
        devices={devices.map((d) => ({
          id: d.id,
          label: d.label,
          phone: d.phone ?? null,
          status: d.status ?? "ready",
          updatedAt: d.updatedAt ?? new Date().toISOString(),
        }))}
        isOpen={quickSendOpen}
        onClose={() => {
          setQuickSendOpen(false);
          setPage(1);
          setLoading(true);
          setRefreshKey((k) => k + 1);
        }}
      />
      <SendTemplateModal
        key={templateOpen ? "open" : "closed"}
        open={templateOpen}
        onClose={() => setTemplateOpen(false)}
        onSent={() => {
          setPage(1);
          setLoading(true);
          setRefreshKey((k) => k + 1);
        }}
      />
    </div>
  );
}
