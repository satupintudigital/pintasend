"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowClockwise,
  ArrowDown,
  ArrowLeft,
  Broadcast,
  Check,
  CheckCircle,
  Checks,
  DownloadSimple,
  File as FileIcon,
  FileText,
  Image as ImageIcon,
  Lightning,
  LockSimple,
  MagnifyingGlassPlus,
  PaperPlaneTilt,
  Paperclip,
  Robot,
  SidebarSimple,
  SpinnerGap,
  UserCheck,
  Users,
  Warning,
  WarningCircle,
  WifiHigh,
  WifiSlash,
  X,
} from "@phosphor-icons/react";
import { AnimatePresence, motion } from "motion/react";
import { FormattedChatText } from "@/components/chat/FormattedChatText";
import { MediaLightbox, type LightboxImageItem } from "./MediaLightbox";
import { QuickReplyModal } from "./QuickReplyModal";
import { RichMessageModal } from "./RichMessageModal";
import { SendTranscriptModal } from "./SendTranscriptModal";
import { StatusComposerModal } from "@/components/status/StatusComposerModal";
import {
  downloadMediaToUserStorage,
  type StructuredMediaMeta,
} from "@/lib/inbox/mediaDownload";
import { computeSlaMetrics, formatSlaRemaining, type SlaPolicyLike } from "@/lib/inbox/slaMath";
import { parseAttributionJson, attributionBadgeText } from "@/lib/inbox/attribution";
import {
  buildAgentWsUrl,
  buildRealtimeMessageItem,
  canReplyInConversation,
  channelBadgeLabel,
  channelLabel,
  extractSlashQuery,
  filterActivePeerPresence,
  filterCannedResponses,
  formatContactTitle,
  formatThreadIdentifier,
  isDuplicateRealtimeMessage,
} from "./inboxHelpers";
import type {
  AgentOption,
  CannedResponseItem,
  CannedResponsePermissions,
  ConversationItem,
  InboxMessageItem,
  PeerPresence,
} from "./types";

interface ChatThreadProps {
  conversation: ConversationItem | null;
  slaPolicy?: SlaPolicyLike | null;
  currentUser: AgentOption;
  agents: AgentOption[];
  onConversationUpdated: (updated: Partial<ConversationItem> & { id: string }) => void;
  onRefreshList: () => void;
  onBackMobile?: () => void;
  showContactPanel?: boolean;
  onToggleContactPanel?: () => void;
  aiBotEnabled?: boolean;
  isImpersonating?: boolean;
  onWsStatusChange?: (connected: boolean) => void;
}

interface PendingAttachment {
  url: string;
  type: string;
  filename: string;
  mimetype: string;
  size: number;
}

function formatDateDivider(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const now = new Date();
  const sameDay = (a: Date, b: Date) =>
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate();
  if (sameDay(d, now)) return "Hari Ini";
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (sameDay(d, yesterday)) return "Kemarin";
  return d.toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" });
}

function resolveMessageMediaUrl(msg: InboxMessageItem, conversationId: string): string | null {
  return (
    msg.mediaUrl ||
    (msg.messageId
      ? `/api/inbox/conversations/${conversationId}/messages/${msg.id}/media`
      : null)
  );
}

function isImageMedia(msg: InboxMessageItem): boolean {
  const type = (msg.type ?? "text").toLowerCase();
  const mime = (msg.mimetype ?? "").toLowerCase();
  return type === "image" || type === "sticker" || mime.startsWith("image/");
}

function MessageMedia({
  msg,
  conversationId,
  channelType,
  contactName,
  contactIdentifier,
  downloadingId,
  onPreviewImage,
  onDownloadMedia,
}: {
  msg: InboxMessageItem;
  conversationId: string;
  channelType: string;
  contactName: string;
  contactIdentifier: string;
  downloadingId: string | null;
  onPreviewImage: (msgId: string) => void;
  onDownloadMedia: (id: string, meta: StructuredMediaMeta) => void;
}) {
  const type = (msg.type ?? "text").toLowerCase();
  const mime = (msg.mimetype ?? "").toLowerCase();
  const isRenderableMediaType =
    type === "image" ||
    type === "sticker" ||
    type === "video" ||
    type === "audio" ||
    type === "ptt" ||
    type === "voice" ||
    type === "document" ||
    Boolean(msg.mediaUrl) ||
    mime.startsWith("image/") ||
    mime.startsWith("video/") ||
    mime.startsWith("audio/") ||
    mime.startsWith("application/");
  if (!isRenderableMediaType) return null;
  const url = resolveMessageMediaUrl(msg, conversationId);
  const isImage = isImageMedia(msg);
  const isVideo = type === "video" || mime.startsWith("video/");
  const isAudio = type === "audio" || type === "ptt" || mime.startsWith("audio/");

  if (!url) {
    return (
      <div className="mb-1.5 flex items-center gap-2 rounded-lg border border-dashed border-current/30 px-2.5 py-2 text-xs opacity-80">
        {isImage ? <ImageIcon size={16} /> : <FileIcon size={16} />}
        <span>
          {isImage ? "Gambar" : isVideo ? "Video" : isAudio ? "Audio" : "Dokumen"} tidak tersedia
        </span>
      </div>
    );
  }

  const buildMeta = (): StructuredMediaMeta => ({
    url,
    saveToStorageUrl: `/api/inbox/conversations/${conversationId}/messages/${msg.id}/media`,
    channelType,
    contactName,
    contactIdentifier,
    createdAt: msg.createdAt,
    originalName: msg.body?.trim() || null,
    mimetype: msg.mimetype,
    mediaType: type,
  });

  const isBusy = downloadingId === msg.id;

  if (isImage) {
    return (
      <div className="group relative mb-1.5 overflow-hidden rounded-xl border border-black/10 bg-black/5">
        <button
          type="button"
          onClick={() => onPreviewImage(msg.id)}
          aria-label="Buka pratinjau gambar"
          className="block w-full cursor-zoom-in text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
        >
          <img
            src={url}
            alt={msg.body || "Gambar"}
            loading="lazy"
            className="max-h-64 w-full max-w-full rounded-xl object-contain transition-transform duration-200 group-hover:scale-[1.015]"
          />
          <span className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/50 via-transparent to-transparent opacity-0 transition-opacity duration-150 group-hover:opacity-100" />
        </button>
        <div className="absolute right-2 bottom-2 flex items-center gap-1 opacity-0 transition-opacity duration-150 group-focus-within:opacity-100 group-hover:opacity-100">
          <button
            type="button"
            onClick={() => onPreviewImage(msg.id)}
            title="Pratinjau Blackbox"
            aria-label="Pratinjau Blackbox"
            className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-zinc-950/80 text-white backdrop-blur-xs transition-colors hover:bg-zinc-900"
          >
            <MagnifyingGlassPlus size={14} weight="bold" />
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onDownloadMedia(msg.id, buildMeta());
            }}
            disabled={isBusy}
            title="Simpan gambar dengan format rapi"
            aria-label="Simpan gambar"
            className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-zinc-950/80 text-white backdrop-blur-xs transition-colors hover:bg-emerald-600 disabled:opacity-60"
          >
            {isBusy ? (
              <SpinnerGap size={13} className="animate-spin" />
            ) : (
              <DownloadSimple size={14} weight="bold" />
            )}
          </button>
        </div>
      </div>
    );
  }
  if (isVideo) {
    return (
      <div className="mb-1.5 space-y-1">
        <video src={url} controls className="max-h-64 max-w-full rounded-lg" />
        <button
          type="button"
          onClick={() => onDownloadMedia(msg.id, buildMeta())}
          disabled={isBusy}
          className="inline-flex items-center gap-1 rounded-full border border-current/20 px-2.5 py-1 text-[11px] font-medium transition-colors hover:bg-black/10 disabled:opacity-60"
        >
          {isBusy ? <SpinnerGap size={12} className="animate-spin" /> : <DownloadSimple size={12} />}
          <span>Simpan Video</span>
        </button>
      </div>
    );
  }
  if (isAudio) {
    return (
      <div className="mb-1.5 flex items-center gap-1.5">
        <audio src={url} controls className="w-full max-w-[235px]" />
        <button
          type="button"
          onClick={() => onDownloadMedia(msg.id, buildMeta())}
          disabled={isBusy}
          title="Simpan audio dengan format rapi"
          aria-label="Simpan audio"
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-current/20 transition-colors hover:bg-black/10 disabled:opacity-60"
        >
          {isBusy ? <SpinnerGap size={13} className="animate-spin" /> : <DownloadSimple size={14} />}
        </button>
      </div>
    );
  }

  const name = msg.body?.trim() || "Dokumen";
  return (
    <button
      type="button"
      onClick={() => onDownloadMedia(msg.id, buildMeta())}
      disabled={isBusy}
      title="Unduh dokumen ke storage dengan nama terstruktur"
      className="mb-1.5 flex w-full items-center gap-2 rounded-lg border border-current/20 px-2.5 py-2 text-left text-xs transition-colors hover:bg-black/5 disabled:opacity-60"
    >
      <FileIcon size={16} className="shrink-0" />
      <span className="min-w-0 flex-1 truncate font-medium">{name}</span>
      {isBusy ? (
        <SpinnerGap size={14} className="shrink-0 animate-spin" />
      ) : (
        <DownloadSimple size={14} className="shrink-0" />
      )}
    </button>
  );
}

export function ChatThread({
  conversation,
  currentUser,
  agents,
  onConversationUpdated,
  onRefreshList,
  onBackMobile,
  showContactPanel = true,
  onToggleContactPanel,
  aiBotEnabled = false,
  isImpersonating = false,
  slaPolicy = null,
  onWsStatusChange,
}: ChatThreadProps) {
  const [messages, setMessages] = useState<InboxMessageItem[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [oldestCursor, setOldestCursor] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [assigning, setAssigning] = useState(false);
  const [error, setError] = useState("");
  const [composerText, setComposerText] = useState("");
  const [isInternalNote, setIsInternalNote] = useState(false);
  const [showScrollBottom, setShowScrollBottom] = useState(false);
  const [attachments, setAttachments] = useState<PendingAttachment[]>([]);
  const [uploading, setUploading] = useState(false);
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [previewPendingAttachment, setPreviewPendingAttachment] = useState(false);
  const [downloadingMediaId, setDownloadingMediaId] = useState<string | null>(null);
  const [downloadToast, setDownloadToast] = useState<{ ok: boolean; text: string } | null>(null);
  const [storageDirHandle, setStorageDirHandle] = useState<FileSystemDirectoryHandle | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const nearBottomRef = useRef(true);
  const prevConvIdRef = useRef<string | null>(null);
  const onWsStatusChangeRef = useRef(onWsStatusChange);

  // Canned responses (/shortcut) & Quick Reply Preview modal
  const [cannedList, setCannedList] = useState<CannedResponseItem[]>([]);
  const [cannedPerms, setCannedPerms] = useState<CannedResponsePermissions>({
    canViewAll: false,
    canPublishShared: false,
    canManageAny: false,
  });
  const [cannedLoaded, setCannedLoaded] = useState(false);
  const [quickReplyOpen, setQuickReplyOpen] = useState(false);
  const [quickReplyInitial, setQuickReplyInitial] = useState<CannedResponseItem | null>(null);
  const [richModalOpen, setRichModalOpen] = useState(false);
  const [statusModalOpen, setStatusModalOpen] = useState(false);
  const [transcriptModalOpen, setTranscriptModalOpen] = useState(false);
  const [statusDevices, setStatusDevices] = useState<Array<{ id: string; label: string }>>([]);
  const [statusDevicesLoading, setStatusDevicesLoading] = useState(false);

  // Realtime WebSocket & collision presence
  const [wsConnected, setWsConnected] = useState(false);
  const [peers, setPeers] = useState<PeerPresence[]>([]);
  const [nowTick, setNowTick] = useState(() => Date.now());
  const wsRef = useRef<WebSocket | null>(null);
  const lastTypingSentRef = useRef<number>(0);
  const endOfMessagesRef = useRef<HTMLDivElement>(null);
  const activeConvIdRef = useRef<string | null>(null);
  const activeUnreadCountRef = useRef<number>(0);
  const isImpersonatingRef = useRef<boolean>(isImpersonating);
  const loadSeqRef = useRef(0);
  const onConversationUpdatedRef = useRef(onConversationUpdated);
  const onRefreshListRef = useRef(onRefreshList);

  useEffect(() => {
    isImpersonatingRef.current = isImpersonating;
  }, [isImpersonating]);

  useEffect(() => {
    activeConvIdRef.current = conversation?.id ?? null;
    activeUnreadCountRef.current = conversation?.unreadCount ?? 0;
  }, [conversation?.id, conversation?.unreadCount]);

  useEffect(() => {
    onConversationUpdatedRef.current = onConversationUpdated;
    onRefreshListRef.current = onRefreshList;
    onWsStatusChangeRef.current = onWsStatusChange;
  }, [onConversationUpdated, onRefreshList, onWsStatusChange]);

  // Periodically expire stale peer presence banners
  useEffect(() => {
    const id = setInterval(() => setNowTick(Date.now()), 3000);
    return () => clearInterval(id);
  }, []);

  const loadMessages = useCallback(async (convId: string, silent = false) => {
    if (!silent) setLoadingMessages(true);
    setError("");
    const seq = ++loadSeqRef.current;
    try {
      const res = await fetch(`/api/inbox/conversations/${convId}/messages?limit=50`);
      const json = await res.json().catch(() => ({}));
      if (activeConvIdRef.current !== convId || seq !== loadSeqRef.current) return;
      if (!res.ok) throw new Error(json.error ?? "Gagal memuat pesan");
      const page = Array.isArray(json.data) ? (json.data as InboxMessageItem[]) : [];
      const isSwitch = prevConvIdRef.current !== convId;
      setHasMore(Boolean(json.hasMore));
      setOldestCursor(json.nextCursor ?? page[0]?.createdAt ?? null);
      if (isSwitch) {
        setMessages(page);
        prevConvIdRef.current = convId;
        nearBottomRef.current = true;
        requestAnimationFrame(() => {
          endOfMessagesRef.current?.scrollIntoView({ behavior: "auto" });
        });
      } else {
        // Gabungkan halaman terbaru tanpa menghapus pesan lama yang sudah dimuat.
        setMessages((prev) => {
          if (prev.length === 0) return page;
          const merged = new Map<string, InboxMessageItem>();
          for (const m of prev) merged.set(m.messageId || m.id, m);
          for (const m of page) merged.set(m.messageId || m.id, m);
          return [...merged.values()].sort(
            (a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt),
          );
        });
      }
      if (!isImpersonatingRef.current && (!silent || activeUnreadCountRef.current > 0)) {
        onConversationUpdatedRef.current({ id: convId, unreadCount: 0 });
      }
    } catch (e) {
      if (activeConvIdRef.current !== convId || seq !== loadSeqRef.current) return;
      if (!silent) setError(e instanceof Error ? e.message : "Gagal memuat pesan");
    } finally {
      if (!silent && activeConvIdRef.current === convId && seq === loadSeqRef.current) {
        setLoadingMessages(false);
      }
    }
  }, []);

  const loadOlderMessages = useCallback(async () => {
    const convId = conversation?.id;
    if (!convId || loadingOlder || !hasMore) return;
    const cursor = oldestCursor ?? messages[0]?.createdAt;
    if (!cursor) return;
    setLoadingOlder(true);
    const container = scrollContainerRef.current;
    const prevScrollHeight = container?.scrollHeight ?? 0;
    const prevScrollTop = container?.scrollTop ?? 0;
    try {
      const res = await fetch(
        `/api/inbox/conversations/${convId}/messages?before=${encodeURIComponent(cursor)}&limit=50`,
      );
      const json = await res.json().catch(() => ({}));
      if (activeConvIdRef.current !== convId) return;
      if (!res.ok) throw new Error(json.error ?? "Gagal memuat pesan lama");
      const older = Array.isArray(json.data) ? (json.data as InboxMessageItem[]) : [];
      setMessages((prev) => {
        const merged = new Map<string, InboxMessageItem>();
        for (const m of older) merged.set(m.messageId || m.id, m);
        for (const m of prev) merged.set(m.messageId || m.id, m);
        return [...merged.values()].sort(
          (a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt),
        );
      });
      setHasMore(Boolean(json.hasMore));
      setOldestCursor(json.nextCursor ?? older[0]?.createdAt ?? null);
      requestAnimationFrame(() => {
        const node = scrollContainerRef.current;
        if (node) node.scrollTop = prevScrollTop + (node.scrollHeight - prevScrollHeight);
      });
    } catch (e) {
      if (activeConvIdRef.current !== convId) return;
      setError(e instanceof Error ? e.message : "Gagal memuat pesan lama");
    } finally {
      if (activeConvIdRef.current === convId) setLoadingOlder(false);
    }
  }, [conversation?.id, loadingOlder, hasMore, oldestCursor, messages]);

  // Load messages when conversation changes
  useEffect(() => {
    const convId = conversation?.id;
    const t = setTimeout(() => {
      if (!convId) {
        setMessages([]);
        return;
      }
      setAttachments([]);
      setHasMore(false);
      setOldestCursor(null);
      void loadMessages(convId);
    }, 0);
    return () => clearTimeout(t);
  }, [conversation?.id, loadMessages]);

  // Auto-scroll hanya bila agen sedang berada dekat bagian bawah percakapan
  useEffect(() => {
    if (!nearBottomRef.current) return;
    endOfMessagesRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length]);

  // Load canned responses once when composer is mounted
  useEffect(() => {
    if (cannedLoaded) return;
    fetch("/api/inbox/canned-responses")
      .then((r) => r.json())
      .then((json) => {
        if (json?.ok && Array.isArray(json.data)) {
          setCannedList(json.data);
        }
        if (json?.permissions) {
          setCannedPerms(json.permissions);
        }
      })
      .catch(() => {})
      .finally(() => setCannedLoaded(true));
  }, [cannedLoaded]);

  const sendWsEvent = useCallback((payload: Record<string, unknown>) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      try {
        ws.send(JSON.stringify(payload));
      } catch {}
    }
  }, []);

  // Connect WebSocket via /api/inbox/ws-token; reconnect dengan backoff + fallback polling
  useEffect(() => {
    let closed = false;
    let ws: WebSocket | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let attempt = 0;

    const setStatus = (connected: boolean) => {
      setWsConnected(connected);
      onWsStatusChangeRef.current?.(connected);
    };

    function scheduleReconnect() {
      if (closed) return;
      const delay = Math.min(30_000, 1000 * 2 ** attempt);
      attempt += 1;
      reconnectTimer = setTimeout(() => {
        void connect();
      }, delay);
    }

    async function connect() {
      if (closed) return;
      try {
        const res = await fetch("/api/inbox/ws-token");
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data?.token || !data?.tenantId || closed) {
          if (!closed) setStatus(false);
          scheduleReconnect();
          return;
        }

        const baseWsUrl =
          data.wsUrl ?? process.env.NEXT_PUBLIC_REALTIME_WS_URL ?? null;
        const fullUrl = buildAgentWsUrl(
          baseWsUrl,
          data.tenantId,
          data.token,
          currentUser.id,
        );
        if (!fullUrl || closed) {
          if (!closed) setStatus(false);
          scheduleReconnect();
          return;
        }

        ws = new WebSocket(fullUrl);
        wsRef.current = ws;

        ws.onopen = () => {
          if (closed) return;
          attempt = 0;
          setStatus(true);
          if (activeConvIdRef.current) {
            ws?.send(
              JSON.stringify({
                type: "conversation.focus",
                conversationId: activeConvIdRef.current,
                userId: currentUser.id,
                userName: currentUser.name || currentUser.email,
              }),
            );
            void loadMessages(activeConvIdRef.current, true);
          }
          onRefreshListRef.current();
        };

        ws.onclose = () => {
          if (closed) return;
          setStatus(false);
          scheduleReconnect();
        };

        ws.onerror = () => {
          if (!closed) setStatus(false);
        };

        ws.onmessage = (evt) => {
          try {
            const msg = JSON.parse(String(evt.data ?? "{}"));
            if (
              (msg.type === "conversation.focus" || msg.type === "conversation.typing") &&
              msg.conversationId &&
              msg.userId
            ) {
              setPeers((prev) => {
                const next = prev.filter(
                  (p) => !(p.userId === msg.userId && p.conversationId === msg.conversationId),
                );
                next.push({
                  userId: String(msg.userId),
                  userName: String(msg.userName || "Agen lain"),
                  conversationId: String(msg.conversationId),
                  mode: msg.type === "conversation.typing" ? "typing" : "focus",
                  updatedAt: Date.now(),
                });
                return next;
              });
              return;
            }

            if (msg.type === "message.created" || msg.type === "message.note") {
              const p = msg.payload ?? {};
              if (p.conversationId && p.conversationId === activeConvIdRef.current) {
                setMessages((prev) => {
                  if (isDuplicateRealtimeMessage(prev, p)) return prev;
                  return [...prev, buildRealtimeMessageItem(p)];
                });
                // Pesan masuk saat agen sedang melihat percakapan ini dan tab aktif → tandai dibaca.
                if (
                  !isImpersonatingRef.current &&
                  p.senderType === "contact" &&
                  typeof document !== "undefined" &&
                  document.visibilityState === "visible"
                ) {
                  void fetch(`/api/inbox/conversations/${String(p.conversationId)}/read`, {
                    method: "POST",
                  }).catch(() => {});
                  onConversationUpdatedRef.current({
                    id: String(p.conversationId),
                    unreadCount: 0,
                  });
                }
              }
              onRefreshListRef.current();
              return;
            }

            if (msg.type === "message.status") {
              const p = msg.payload ?? {};
              const target = String(p.localId ?? p.messageId ?? "");
              const remoteId = String(p.messageId ?? "");
              if (target || remoteId) {
                setMessages((prev) =>
                  prev.map((m) =>
                    m.id === target || m.id === remoteId || (remoteId && m.messageId === remoteId)
                      ? { ...m, status: p.status ? String(p.status) : m.status }
                      : m,
                  ),
                );
              }
              return;
            }

            if (msg.type === "conversation.updated") {
              const p = msg.payload ?? {};
              if (p.conversationId) {
                onConversationUpdatedRef.current({
                  id: String(p.conversationId),
                  status: p.status ? String(p.status) : undefined,
                  priority: p.priority ? String(p.priority) : undefined,
                  assignedAgentId:
                    p.assignedAgentId !== undefined ? (p.assignedAgentId as string | null) : undefined,
                });
              }
              onRefreshListRef.current();
            }
          } catch {}
        };
      } catch {
        if (!closed) {
          setStatus(false);
          scheduleReconnect();
        }
      }
    }

    void connect();

    return () => {
      closed = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      setWsConnected(false);
      if (ws) {
        try {
          ws.close();
        } catch {}
      }
      wsRef.current = null;
    };
  }, [currentUser.id, currentUser.name, currentUser.email, loadMessages]);

  // Broadcast conversation.focus whenever active conversation changes
  useEffect(() => {
    if (!conversation?.id || !wsConnected) return;
    sendWsEvent({
      type: "conversation.focus",
      conversationId: conversation.id,
      userId: currentUser.id,
      userName: currentUser.name || currentUser.email,
    });
  }, [conversation?.id, wsConnected, currentUser.id, currentUser.name, currentUser.email, sendWsEvent]);

  // Graceful polling fallback when WebSocket is not connected
  useEffect(() => {
    if (wsConnected || !conversation?.id) return;
    const convId = conversation.id;
    const timer = setInterval(() => {
      void loadMessages(convId, true);
    }, 5000);
    return () => clearInterval(timer);
  }, [wsConnected, conversation?.id, loadMessages]);

  // Saat tab kembali aktif, tandai percakapan yang sedang terbuka sudah dibaca
  // (pesan yang masuk selagi tab tersembunyi sempat menambah unreadCount).
  useEffect(() => {
    const convId = conversation?.id;
    const unread = conversation?.unreadCount ?? 0;
    if (!convId || unread <= 0 || isImpersonating) return;
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      void fetch(`/api/inbox/conversations/${convId}/read`, { method: "POST" }).catch(() => {});
      onConversationUpdatedRef.current({ id: convId, unreadCount: 0 });
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [conversation?.id, conversation?.unreadCount, isImpersonating]);

  const activeConvId = conversation?.id ?? null;
  const activePeers = useMemo(() => {
    if (!activeConvId) return [];
    return filterActivePeerPresence(peers, activeConvId, currentUser.id, nowTick);
  }, [peers, activeConvId, currentUser.id, nowTick]);

  const slashQuery = useMemo(() => extractSlashQuery(composerText), [composerText]);
  const slashMatches = useMemo(() => {
    if (slashQuery === null) return [];
    return filterCannedResponses(cannedList, slashQuery).slice(0, 6);
  }, [cannedList, slashQuery]);

  async function sendMessageText(rawText: string, includeAttachment = true) {
    const text = rawText.trim();
    const att = includeAttachment && attachments.length === 1 ? attachments[0] : null;
    if (!conversation || (!text && !att) || sending) return;
    const replyAllowed = canReplyInConversation(currentUser, conversation);

    nearBottomRef.current = true;
    setSending(true);
    setError("");
    try {
      const res = await fetch(`/api/inbox/conversations/${conversation.id}/messages`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          body: text,
          type: att?.type ?? "text",
          ...(att
            ? { mediaUrl: att.url, filename: att.filename, mimetype: att.mimetype }
            : {}),
          isInternalNote: !replyAllowed || isInternalNote,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? "Gagal mengirim pesan");

      setComposerText("");
      if (att) setAttachments([]);
      const created = json.data;
      if (created) {
        setMessages((prev) => {
          const msgId = String(created.messageId ?? "");
          if (msgId && prev.some((m) => m.messageId === msgId || m.id === msgId)) {
            return prev;
          }
          return [
            ...prev,
            {
              id: msgId || `local_${Date.now()}`,
              messageId: msgId || null,
              direction: "outgoing",
              body: String(created.body ?? text),
              type: String(created.type ?? att?.type ?? "text"),
              mediaUrl: created.mediaUrl ?? att?.url ?? null,
              mimetype: created.mimetype ?? att?.mimetype ?? null,
              status: "sent",
              senderType: "agent",
              senderUserId: currentUser.id,
              senderName: currentUser.name || currentUser.email,
              senderRole: currentUser.role,
              isInternalNote: Boolean(created.isInternalNote),
              createdAt: String(created.createdAt ?? new Date().toISOString()),
            },
          ];
        });
      }
      onRefreshList();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal mengirim pesan");
      // Muat ulang agar pesan gagal (status failed) tampil dengan tombol kirim ulang.
      void loadMessages(conversation.id, true);
    } finally {
      setSending(false);
    }
  }

  async function sendAlbumMessage(rawCaption: string) {
    if (!conversation || attachments.length < 2 || sending) return;
    const caption = rawCaption.trim();
    const replyAllowed = canReplyInConversation(currentUser, conversation);
    if (!replyAllowed || isInternalNote) {
      setError(
        "Album hanya untuk balasan WhatsApp. Kurangi jadi 1 lampiran atau matikan catatan internal.",
      );
      return;
    }
    if (conversation.channelType !== "whatsapp_baileys") {
      setError("Album hanya tersedia untuk kanal WhatsApp.");
      return;
    }
    if (attachments.some((a) => a.type !== "image" && a.type !== "video")) {
      setError("Album hanya mendukung gambar dan video.");
      return;
    }
    setSending(true);
    setError("");
    try {
      const res = await fetch(`/api/inbox/conversations/${conversation.id}/messages/rich`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          kind: "album",
          caption,
          media: attachments.map((a) => ({
            type: a.type,
            url: a.url,
            mimetype: a.mimetype,
            filename: a.filename,
          })),
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) throw new Error(json.error ?? "Gagal mengirim album");
      setComposerText("");
      setAttachments([]);
      onRefreshList();
      void loadMessages(conversation.id, true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal mengirim album");
    } finally {
      setSending(false);
    }
  }

  async function openStatusModal() {
    setStatusModalOpen(true);
    if (statusDevices.length > 0 || statusDevicesLoading) return;
    setStatusDevicesLoading(true);
    try {
      const res = await fetch("/api/devices");
      const json = (await res.json().catch(() => ({}))) as {
        devices?: Array<{ id: string; label: string; status?: string }>;
      };
      const list = Array.isArray(json.devices) ? json.devices : [];
      setStatusDevices(
        list
          .filter((d) => d.status === "ready")
          .map((d) => ({ id: d.id, label: d.label })),
      );
    } catch {
      // biarkan daftar kosong; modal menampilkan "Belum ada device siap."
    } finally {
      setStatusDevicesLoading(false);
    }
  }

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    e.target.value = "";
    if (files.length === 0) return;
    const remaining = 10 - attachments.length;
    if (remaining <= 0) {
      setError("Maksimal 10 lampiran.");
      return;
    }
    const accepted = files.slice(0, remaining);
    let warning = files.length > remaining ? "Maksimal 10 lampiran. File berlebih diabaikan." : "";
    setUploading(true);
    setError("");
    const uploaded: PendingAttachment[] = [];
    for (const file of accepted) {
      if (file.size > 10 * 1024 * 1024) {
        warning = `Ukuran file ${file.name} lebih dari 10 MB`;
        continue;
      }
      try {
        const fd = new FormData();
        fd.append("file", file);
        const res = await fetch("/api/inbox/attachments", { method: "POST", body: fd });
        const json = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          data?: PendingAttachment;
          error?: string;
        };
        if (!res.ok || !json.ok || !json.data) throw new Error(json.error ?? "Gagal mengunggah lampiran");
        uploaded.push(json.data);
      } catch (err) {
        warning = err instanceof Error ? err.message : "Gagal mengunggah lampiran";
      }
    }
    if (uploaded.length > 0) {
      setAttachments((prev) => [...prev, ...uploaded].slice(0, 10));
    }
    if (warning) setError(warning);
    setUploading(false);
  }

  async function retryMessage(msg: InboxMessageItem) {
    if (!conversation || retryingId) return;
    setRetryingId(msg.id);
    setError("");
    try {
      const res = await fetch(`/api/inbox/conversations/${conversation.id}/messages/retry`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ messageId: msg.id }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? "Gagal mengirim ulang pesan");
      setMessages((prev) =>
        prev.map((m) =>
          m.id === msg.id
            ? { ...m, status: "sent", messageId: json.data?.messageId ?? m.messageId }
            : m,
        ),
      );
      onRefreshList();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal mengirim ulang pesan");
    } finally {
      setRetryingId(null);
    }
  }

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    if (attachments.length > 1) {
      await sendAlbumMessage(composerText);
      return;
    }
    await sendMessageText(composerText);
  }

  async function handleAssignPatch(payload: {
    assignedAgentId?: string | null;
    aiPersonaId?: string | null;
    status?: string;
    botPaused?: boolean;
  }) {
    if (!conversation || assigning) return;
    setAssigning(true);
    setError("");
    try {
      const res = await fetch(`/api/inbox/conversations/${conversation.id}/assign`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? "Gagal memperbarui percakapan");

      const assignedAgent =
        payload.assignedAgentId !== undefined
          ? agents.find((a) => a.id === payload.assignedAgentId)
          : undefined;
      onConversationUpdated({
        id: conversation.id,
        ...(payload.assignedAgentId !== undefined
          ? {
              assignedAgentId: payload.assignedAgentId,
              assignedAgentName: assignedAgent ? assignedAgent.name : null,
            }
          : {}),
        ...(payload.aiPersonaId !== undefined ? { aiPersonaId: payload.aiPersonaId } : {}),
        ...(payload.status !== undefined ? { status: payload.status } : {}),
        ...(typeof json.data?.botPaused === "boolean"
          ? { botPaused: json.data.botPaused }
          : {}),
      });
      onRefreshList();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal memperbarui percakapan");
    } finally {
      setAssigning(false);
    }
  }

  async function handleResetTrustLevel() {
    if (!conversation || assigning) return;
    setAssigning(true);
    setError("");
    try {
      const res = await fetch(`/api/inbox/conversations/${conversation.id}/contact`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ trustLevel: 5, unlockAi: true }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? "Gagal memulihkan level kontak");
      onConversationUpdated({
        id: conversation.id,
        contactTrustLevel: 5,
        contactAiLockedUntil: null,
      });
      onRefreshList();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal memulihkan level kontak");
    } finally {
      setAssigning(false);
    }
  }

  function handleComposerChange(val: string) {
    setComposerText(val);
    if (conversation?.id && wsConnected && Date.now() - lastTypingSentRef.current > 2000) {
      lastTypingSentRef.current = Date.now();
      sendWsEvent({
        type: "conversation.typing",
        conversationId: conversation.id,
        userId: currentUser.id,
        userName: currentUser.name || currentUser.email,
      });
    }
  }

  if (!conversation) {
    return (
      <section className="flex h-full flex-col items-center justify-center bg-ink-2 p-8 text-center">
        <div className="max-w-sm space-y-2">
          <p className="font-display text-base font-semibold text-fg">
            Pilih percakapan untuk mulai membalas
          </p>
          <p className="text-xs text-fg-muted">
            Semua pesan masuk dari WhatsApp dan Livechat tampil real-time di sini.
          </p>
        </div>
      </section>
    );
  }

  const contactTitle = formatContactTitle(
    conversation.contactName,
    conversation.contactChatId,
    conversation.externalThreadId,
  );
  const threadSub = formatThreadIdentifier(conversation.externalThreadId);

  const pendingImage =
    attachments.length === 1 && attachments[0]?.type === "image" ? attachments[0] : null;
  const lightboxImages: LightboxImageItem[] = previewPendingAttachment && pendingImage
    ? [
        {
          id: "pending-attachment",
          url: pendingImage.url,
          title: pendingImage.filename,
          caption: pendingImage.filename,
          mimetype: pendingImage.mimetype,
          mediaType: "image",
          channelType: conversation.channelType,
          contactName: contactTitle,
          contactIdentifier: threadSub || conversation.externalThreadId,
        },
      ]
    : messages
        .filter((m) => isImageMedia(m) && Boolean(resolveMessageMediaUrl(m, conversation.id)))
        .map((m) => ({
          id: m.id,
          url: resolveMessageMediaUrl(m, conversation.id)!,
          saveToStorageUrl: `/api/inbox/conversations/${conversation.id}/messages/${m.id}/media`,
          title: m.body?.trim() || "Gambar",
          caption: m.body?.trim() || null,
          createdAt: m.createdAt,
          mimetype: m.mimetype,
          mediaType: m.type,
          channelType: conversation.channelType,
          contactName: contactTitle,
          contactIdentifier: threadSub || conversation.externalThreadId,
        }));

  const convId = conversation.id;
  function handlePreviewMessageImage(msgId: string) {
    setPreviewPendingAttachment(false);
    const idx = messages
      .filter((m) => isImageMedia(m) && Boolean(resolveMessageMediaUrl(m, convId)))
      .findIndex((m) => m.id === msgId);
    if (idx >= 0) setLightboxIndex(idx);
  }

  async function handleDownloadMessageMedia(msgId: string, meta: StructuredMediaMeta) {
    if (downloadingMediaId) return;
    setDownloadingMediaId(msgId);
    setDownloadToast(null);
    const result = await downloadMediaToUserStorage(meta, {
      directoryHandle: storageDirHandle,
    });
    setDownloadingMediaId(null);
    if (result.ok) {
      const storageSuffix = result.accountStoragePath
        ? ` · Tersimpan di Storage (${result.accountStoragePath})`
        : "";
      setDownloadToast({
        ok: true,
        text:
          result.mode === "filesystem"
            ? `Tersimpan rapi: ${result.displayPath}${storageSuffix}`
            : `Diunduh: ${result.filename}${storageSuffix}`,
      });
    } else {
      setDownloadToast({
        ok: false,
        text: result.error || "Gagal mengunduh media",
      });
    }
  }
  const isResolved = conversation.status === "resolved";
  const isMine = conversation.assignedAgentId === currentUser.id;
  const canReply = canReplyInConversation(currentUser, conversation);
  // Mode catatan internal efektif: terkunci selama operator belum bisa membalas.
  const showNoteMode = !canReply || isInternalNote;
  const slaMetrics = computeSlaMetrics({
    status: conversation.status,
    createdAt: conversation.createdAt,
    firstResponseAt: conversation.firstResponseAt,
    operatorHandledAt: conversation.operatorHandledAt,
    resolvedAt: conversation.resolvedAt,
    policy: slaPolicy,
  });
  const sla = slaMetrics?.active ?? null;
  const trustLevel = conversation.contactTrustLevel ?? 5;
  const isAiLocked = trustLevel <= 1 && Boolean(conversation.contactAiLockedUntil);
  const attribution = parseAttributionJson(conversation.attributionJson);

  return (
    <section className="relative flex h-full min-h-0 flex-col overflow-hidden bg-ink-2">
      {/* Thread Header */}
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-line bg-surface px-4 py-3">
        <div className="flex min-w-0 items-center gap-2.5">
          {onBackMobile && (
            <button
              type="button"
              onClick={onBackMobile}
              aria-label="Kembali ke daftar percakapan"
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-line bg-surface text-fg-muted transition-colors hover:bg-surface-2 hover:text-fg md:hidden"
            >
              <ArrowLeft size={16} />
            </button>
          )}
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="truncate font-display text-sm font-semibold text-fg">
                {contactTitle}
              </h2>
              <span
                title={wsConnected ? "Realtime WebSocket terhubung" : "Mode polling (fallback)"}
                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-mono text-[10px] ${
                  wsConnected
                    ? "bg-emerald-500/10 text-emerald-700"
                    : "bg-slate-200/70 text-slate-600"
                }`}
              >
                {wsConnected ? <WifiHigh size={11} /> : <WifiSlash size={11} />}
                {wsConnected ? "Live" : "Polling"}
              </span>
              {(conversation.status === "pending" || conversation.waitingStatus === "waiting") && (
                <span
                  title="Pelanggan menunggu operator (AI tetap aktif menjawab sampai di-Claim)"
                  className="inline-flex items-center rounded-full bg-amber-500/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-amber-800"
                >
                  Waiting List
                </span>
              )}
              {sla && (
                <span
                  title={
                    (sla.state === "breached"
                      ? `SLA ${sla.label} terlampaui (target ${sla.targetMin} menit)`
                      : `SLA ${sla.label} — sisa ${formatSlaRemaining(sla.remainingSec)} (target ${sla.targetMin} menit)`) +
                    (slaMetrics ? ` · Total percakapan ${formatSlaRemaining(slaMetrics.totalSec)}` : "")
                  }
                  className={`inline-flex items-center rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold ${
                    sla.state === "breached"
                      ? "bg-rose-500/15 text-rose-700"
                      : sla.state === "warning"
                        ? "bg-amber-500/15 text-amber-800"
                        : "bg-emerald-500/10 text-emerald-700"
                  }`}
                >
                  {sla.state === "breached"
                    ? `SLA ${sla.label} terlampaui`
                    : `${sla.label}: ${formatSlaRemaining(sla.remainingSec)}`}
                </span>
              )}
              <span
                title={
                  isAiLocked
                    ? `AI terkunci hingga ${new Date(conversation.contactAiLockedUntil!).toLocaleString("id-ID")}`
                    : `Trust Level ${trustLevel}/5 (default 5)`
                }
                className={`inline-flex items-center rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold ${
                  isAiLocked || trustLevel <= 1
                    ? "bg-red-500/15 text-red-700"
                    : trustLevel <= 3
                      ? "bg-amber-500/15 text-amber-800"
                      : "bg-emerald-500/10 text-emerald-700"
                }`}
              >
                {isAiLocked ? `Lvl 1 · AI Lock 72j` : `Lvl ${trustLevel}/5`}
              </span>
              {attribution && (
                <span
                  title={
                    attribution.source === "ctwa"
                      ? `Sumber: Iklan CTWA${attribution.headline ? ` — ${attribution.headline}` : ""}${attribution.clickId ? ` · click ${attribution.clickId}` : ""}`
                      : `Sumber: UTM ${attribution.label}${attribution.utmSource ? ` · ${attribution.utmSource}` : ""}`
                  }
                  className="inline-flex max-w-[200px] items-center truncate rounded-full bg-indigo-500/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-indigo-700"
                >
                  {attributionBadgeText(attribution)}
                </span>
              )}
              {(isAiLocked || trustLevel < 5) && (
                <button
                  type="button"
                  disabled={assigning}
                  onClick={() => void handleResetTrustLevel()}
                  title="Pulihkan ke Level 5 & buka kunci AI"
                  className="inline-flex items-center rounded-full border border-line bg-surface-2 px-2 py-0.5 font-mono text-[10px] font-semibold text-fg transition-colors hover:bg-surface disabled:opacity-50"
                >
                  Reset Lvl 5
                </button>
              )}
            </div>
            <p className="truncate text-[11px] text-fg-faint">
              {conversation.channelName || channelLabel(conversation.channelType)} · {threadSub}
            </p>
          </div>
        </div>

        {/* Claim / Assign / Resolve actions */}
        <div className="flex flex-wrap items-center gap-2">
          {!isMine && (
            <button
              type="button"
              disabled={assigning}
              onClick={() => void handleAssignPatch({ assignedAgentId: currentUser.id })}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors disabled:opacity-50 ${
                canReply
                  ? "border-line bg-surface text-fg hover:bg-surface-2"
                  : "border-accent/50 bg-accent/10 text-accent-bright hover:bg-accent/20"
              }`}
            >
              <UserCheck size={14} />
              Claim
            </button>
          )}

          <select
            aria-label="Assign agen"
            disabled={assigning}
            value={conversation.assignedAgentId ?? ""}
            onChange={(e) =>
              void handleAssignPatch({
                assignedAgentId: e.target.value ? e.target.value : null,
              })
            }
            className="rounded-xl border border-line bg-ink-2 px-2.5 py-1.5 text-xs font-medium text-fg focus:border-accent focus:outline-none disabled:opacity-50"
          >
            <option value="">Belum ditugaskan</option>
            {agents.map((ag) => (
              <option key={ag.id} value={ag.id}>
                {ag.name || ag.email}
              </option>
            ))}
          </select>

          {aiBotEnabled ? (
            <button
              type="button"
              disabled={assigning}
              onClick={() => void handleAssignPatch({ botPaused: !conversation.botPaused })}
              title={
                conversation.botPaused
                  ? "AI dijeda — klik untuk mengaktifkan kembali AI auto-reply"
                  : "AI aktif — membalas otomatis saat percakapan belum ditugaskan"
              }
              className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-xs font-medium transition-colors disabled:opacity-50 ${
                conversation.botPaused
                  ? "border-line bg-surface text-fg-muted hover:bg-surface-2"
                  : "border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
              }`}
            >
              <Robot size={14} weight={conversation.botPaused ? "regular" : "fill"} />
              {conversation.botPaused ? "AI Dijeda" : "AI Aktif"}
            </button>
          ) : (
            <a
              href="/bot"
              title="AI Auto-Reply belum diaktifkan di Pengaturan Bot"
              className="inline-flex items-center gap-1 rounded-xl border border-dashed border-line bg-ink-2 px-2.5 py-1.5 text-xs font-medium text-fg-faint hover:border-accent hover:text-fg"
            >
              <Robot size={14} />
              AI Nonaktif
            </a>
          )}

          <button
            type="button"
            disabled={assigning}
            onClick={() =>
              void handleAssignPatch({ status: isResolved ? "open" : "resolved" })
            }
            className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition-all active:scale-[0.98] disabled:opacity-50 ${
              isResolved
                ? "border border-line bg-surface text-fg hover:bg-surface-2"
                : "bg-accent text-accent-ink hover:opacity-90"
            }`}
          >
            <CheckCircle size={14} weight="bold" />
            {isResolved ? "Buka Lagi" : "Selesaikan"}
          </button>

          {onToggleContactPanel && (
            <button
              type="button"
              onClick={onToggleContactPanel}
              title={showContactPanel ? "Sembunyikan panel kontak" : "Tampilkan panel kontak"}
              aria-label="Toggle panel kontak"
              className={`inline-flex h-8 w-8 items-center justify-center rounded-xl border transition-colors ${
                showContactPanel
                  ? "border-accent/30 bg-accent/10 text-accent-bright"
                  : "border-line bg-surface text-fg-muted hover:bg-surface-2 hover:text-fg"
              }`}
            >
              <SidebarSimple size={16} />
            </button>
          )}
        </div>
      </header>

      {/* Collision Detection Banner */}
      <AnimatePresence>
        {activePeers.length > 0 && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            className="shrink-0 overflow-hidden border-b border-amber-200 bg-amber-50"
          >
            <div className="flex items-center gap-2 px-4 py-2 text-xs text-amber-900">
              <Users size={15} className="shrink-0 text-amber-700" />
              <span>
                {activePeers
                  .map((p) =>
                    p.mode === "typing"
                      ? `${p.userName} sedang mengetik...`
                      : `${p.userName} sedang melihat percakapan ini`,
                  )
                  .join(" · ")}
              </span>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Error banner */}
      <AnimatePresence>
        {error && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            className="shrink-0 overflow-hidden border-b border-rose-200 bg-rose-50"
          >
            <div className="flex items-center gap-2 px-4 py-2 text-xs text-rose-700">
              <Warning size={15} className="shrink-0" />
              <span>{error}</span>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Message Stream */}
      <div
        ref={scrollContainerRef}
        onScroll={(e) => {
          const el = e.currentTarget;
          const distFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
          nearBottomRef.current = distFromBottom <= 160;
          setShowScrollBottom(distFromBottom > 160);
        }}
        className="relative min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-5 py-4"
      >
        {loadingMessages ? (
          <div className="flex items-center justify-center gap-2 py-12 text-xs text-fg-muted">
            <SpinnerGap size={16} className="animate-spin text-accent" />
            Memuat pesan...
          </div>
        ) : messages.length === 0 ? (
          <div className="py-12 text-center text-xs text-fg-muted">
            Belum ada riwayat pesan pada percakapan ini.
          </div>
        ) : (
          <>
            {hasMore && (
              <div className="flex justify-center pb-1">
                <button
                  type="button"
                  disabled={loadingOlder}
                  onClick={() => void loadOlderMessages()}
                  className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-3 py-1 text-[11px] font-semibold text-fg-muted transition-colors hover:bg-surface-2 hover:text-fg disabled:opacity-50"
                >
                  {loadingOlder ? (
                    <SpinnerGap size={12} className="animate-spin text-accent" />
                  ) : (
                    <ArrowClockwise size={12} />
                  )}
                  {loadingOlder ? "Memuat pesan lama..." : "Muat pesan lama"}
                </button>
              </div>
            )}
          {messages.map((msg, idx) => {
            const isIncoming = msg.direction === "incoming";
            const isNote = Boolean(msg.isInternalNote);
            const dateLabel = formatDateDivider(msg.createdAt);
            const prevDateLabel = idx > 0 ? formatDateDivider(messages[idx - 1].createdAt) : "";
            const showDate = dateLabel && dateLabel !== prevDateLabel;
            const timeStr = new Date(msg.createdAt).toLocaleTimeString("id-ID", {
              hour: "2-digit",
              minute: "2-digit",
            });
            const matchedAgent = msg.senderUserId
              ? agents.find((a) => a.id === msg.senderUserId)
              : undefined;
            const resolvedSenderName =
              msg.senderType === "bot"
                ? "Auto-Reply Bot"
                : !isIncoming || isNote
                  ? msg.senderName?.trim() ||
                    msg.senderEmail ||
                    matchedAgent?.name?.trim() ||
                    matchedAgent?.email ||
                    (msg.senderUserId && msg.senderUserId === currentUser.id
                      ? currentUser.name || currentUser.email
                      : null)
                  : null;
            const senderLabel = resolvedSenderName
              ? resolvedSenderName
              : !isIncoming && !isNote
                ? "Sistem / API"
                : null;

            return (
              <div key={msg.id} className="space-y-3">
                {showDate && (
                  <div className="flex items-center justify-center py-1">
                    <span className="rounded-full border border-line bg-surface px-3 py-0.5 font-mono text-[10px] font-medium text-fg-faint shadow-2xs">
                      {dateLabel}
                    </span>
                  </div>
                )}
                <motion.div
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                  className={`flex flex-col ${
                    isIncoming ? "items-start" : "items-end"
                  }`}
                >
                  <div
                    className={`max-w-[78%] rounded-2xl px-3.5 py-2.5 text-sm shadow-2xs ${
                      isNote
                        ? "border border-amber-300 bg-amber-50 text-amber-950"
                        : isIncoming
                          ? "border border-line bg-surface text-fg"
                          : "bg-accent text-accent-ink"
                    }`}
                  >
                    {isNote && (
                      <div className="mb-1 flex items-center gap-1 font-mono text-[10px] font-semibold uppercase tracking-wider text-amber-700">
                        <LockSimple size={11} weight="bold" />
                        Catatan Internal
                      </div>
                    )}
                    <MessageMedia
                      msg={msg}
                      conversationId={conversation.id}
                      channelType={conversation.channelType ?? ""}
                      contactName={contactTitle}
                      contactIdentifier={threadSub || conversation.externalThreadId}
                      downloadingId={downloadingMediaId}
                      onPreviewImage={handlePreviewMessageImage}
                      onDownloadMedia={(id, meta) => void handleDownloadMessageMedia(id, meta)}
                    />
                    {msg.body ? <FormattedChatText text={msg.body} /> : null}
                    <div
                      className={`mt-1.5 flex items-center justify-end gap-1.5 font-mono text-[10px] ${
                        isNote
                          ? "text-amber-700/85"
                          : isIncoming
                            ? "text-fg-faint"
                            : "text-emerald-50/90"
                      }`}
                    >
                      {senderLabel && (
                        <>
                          <span className="truncate font-sans font-medium">
                            {senderLabel}
                          </span>
                          <span aria-hidden="true">·</span>
                        </>
                      )}
                      <span>{timeStr}</span>
                      {!isIncoming && !isNote && (
                        <span
                          title={
                            msg.status === "failed"
                              ? "Gagal terkirim"
                              : msg.status === "read"
                                ? "Dibaca"
                                : msg.status === "delivered"
                                  ? "Terkirim ke perangkat"
                                  : "Terkirim"
                          }
                          className="inline-flex items-center"
                        >
                          {msg.status === "failed" ? (
                            <WarningCircle size={13} weight="fill" className="text-rose-200" />
                          ) : msg.status === "read" ? (
                            <Checks size={13} weight="bold" className="text-sky-200" />
                          ) : msg.status === "delivered" ? (
                            <Checks size={13} weight="bold" />
                          ) : (
                            <Check size={13} weight="bold" />
                          )}
                        </span>
                      )}
                    </div>
                  </div>
                  {msg.status === "failed" && !isIncoming && !isNote && (
                    <button
                      type="button"
                      disabled={retryingId === msg.id || !canReply}
                      title={canReply ? undefined : "Claim percakapan terlebih dahulu"}
                      onClick={() => void retryMessage(msg)}
                      className="mt-1 inline-flex items-center gap-1 rounded-lg border border-rose-300 bg-rose-50 px-2 py-1 text-[11px] font-semibold text-rose-700 transition-colors hover:bg-rose-100 disabled:opacity-50"
                    >
                      {retryingId === msg.id ? (
                        <SpinnerGap size={12} className="animate-spin" />
                      ) : (
                        <ArrowClockwise size={12} />
                      )}
                      Kirim ulang
                    </button>
                  )}
                </motion.div>
              </div>
            );
          })}
          </>
        )}
        <div ref={endOfMessagesRef} />
      </div>

      {/* Floating Scroll to Bottom */}
      <AnimatePresence>
        {showScrollBottom && (
          <motion.button
            type="button"
            initial={{ opacity: 0, y: 10, scale: 0.94 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.94 }}
            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            onClick={() => endOfMessagesRef.current?.scrollIntoView({ behavior: "smooth" })}
            className="absolute bottom-36 right-6 z-10 inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-3 py-1.5 text-xs font-semibold text-fg shadow-md transition-colors hover:bg-surface-2"
          >
            <ArrowDown size={13} weight="bold" className="text-accent-bright" />
            Pesan terbaru
          </motion.button>
        )}
      </AnimatePresence>

      {/* Composer */}
      <form
        onSubmit={(e) => void handleSend(e)}
        className="relative shrink-0 border-t border-line bg-surface p-3.5"
      >
        {/* /shortcut Autocomplete Popover */}
        <AnimatePresence>
          {slashMatches.length > 0 && (
            <motion.div
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 6 }}
              transition={{ duration: 0.15, ease: [0.16, 1, 0.3, 1] }}
              className="absolute bottom-full left-3.5 right-3.5 mb-2 max-h-52 overflow-y-auto rounded-xl border border-line bg-surface p-1.5 shadow-lg"
            >
              <p className="px-2 py-1 font-mono text-[10px] uppercase tracking-wider text-fg-faint">
                Canned Responses
              </p>
              {slashMatches.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setComposerText("");
                    setQuickReplyInitial(item);
                    setQuickReplyOpen(true);
                  }}
                  className="flex w-full items-start justify-between gap-3 rounded-lg px-2.5 py-2 text-left text-xs hover:bg-surface-2"
                >
                  <div className="min-w-0">
                    <span className="font-mono font-semibold text-accent-bright">
                      /{item.shortcut}
                    </span>{" "}
                    <span className="font-medium text-fg">{item.title}</span>
                    <p className="truncate text-fg-muted">{item.body}</p>
                  </div>
                </button>
              ))}
            </motion.div>
          )}
        </AnimatePresence>

        {/* Mode Toggle: Reply vs Internal Note */}
        <div className="mb-2 flex items-center justify-between gap-2">
          <div className="inline-flex rounded-xl bg-surface-2 p-1">
            <button
              type="button"
              disabled={!canReply}
              onClick={() => {
                if (canReply) setIsInternalNote(false);
              }}
              title={canReply ? undefined : "Claim percakapan untuk membalas pelanggan"}
              className={`relative rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                !showNoteMode ? "text-fg" : "text-fg-muted"
              }`}
            >
              {!showNoteMode && (
                <motion.span
                  layoutId="composer-mode-pill"
                  transition={{ type: "spring", stiffness: 450, damping: 34 }}
                  className="absolute inset-0 rounded-lg bg-surface shadow-xs"
                />
              )}
              <span className="relative z-10">Reply</span>
            </button>
            <button
              type="button"
              onClick={() => setIsInternalNote(true)}
              className={`relative inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors ${
                showNoteMode ? "text-amber-900" : "text-fg-muted"
              }`}
            >
              {showNoteMode && (
                <motion.span
                  layoutId="composer-mode-pill"
                  transition={{ type: "spring", stiffness: 450, damping: 34 }}
                  className="absolute inset-0 rounded-lg bg-amber-100 shadow-xs"
                />
              )}
              <span className="relative z-10 inline-flex items-center gap-1">
                <LockSimple size={12} />
                Internal Note
              </span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              multiple
              className="hidden"
              accept="image/*,audio/*,video/*,application/pdf,text/plain,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.zip"
              onChange={(e) => void handleFileSelect(e)}
            />
            <button
              type="button"
              disabled={uploading}
              onClick={() => fileInputRef.current?.click()}
              title="Lampirkan file"
              aria-label="Lampirkan file"
              className="inline-flex items-center gap-1 rounded-lg border border-line bg-ink-2 px-2.5 py-1 text-xs font-medium text-fg transition-colors hover:border-accent hover:text-accent-bright disabled:opacity-50"
            >
              {uploading ? (
                <SpinnerGap size={13} className="animate-spin text-accent" />
              ) : (
                <Paperclip size={13} />
              )}
              Lampiran
            </button>
            <button
              type="button"
              onClick={() => {
                setQuickReplyInitial(null);
                setQuickReplyOpen(true);
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-line bg-ink-2 px-2.5 py-1 text-xs font-medium text-fg transition-colors hover:border-accent hover:text-accent-bright"
            >
              <Lightning size={13} weight="fill" className="text-accent-bright" />
              Pesan Cepat
            </button>
            {conversation.channelType === "whatsapp_baileys" && canReply && !showNoteMode && (
              <button
                type="button"
                onClick={() => setRichModalOpen(true)}
                title="Kirim Poll, Lokasi, atau Kontak vCard"
                className="inline-flex items-center gap-1 rounded-lg border border-line bg-ink-2 px-2.5 py-1 text-xs font-medium text-fg transition-colors hover:border-accent hover:text-accent-bright"
              >
                + Rich WA
              </button>
            )}
            <button
              type="button"
              onClick={() => void openStatusModal()}
              title="Kirim Status WhatsApp"
              className="inline-flex items-center gap-1 rounded-lg border border-line bg-ink-2 px-2.5 py-1 text-xs font-medium text-fg transition-colors hover:border-accent hover:text-accent-bright"
            >
              <Broadcast size={13} />
              Status
            </button>
            {conversation.channelType === "whatsapp_baileys" && (
              <button
                type="button"
                onClick={() => setTranscriptModalOpen(true)}
                title="Kirim transkrip percakapan ke WhatsApp"
                className="inline-flex items-center gap-1 rounded-lg border border-line bg-ink-2 px-2.5 py-1 text-xs font-medium text-fg transition-colors hover:border-accent hover:text-accent-bright"
              >
                <FileText size={13} />
                Transkrip
              </button>
            )}
            <span className="hidden font-mono text-[10px] text-fg-faint sm:inline">
              Enter kirim · Shift+Enter baris baru · <code className="rounded bg-surface-2 px-1">/shortcut</code>
            </span>
          </div>
        </div>

        {downloadToast && (
          <div
            className={`mb-2 flex items-center justify-between gap-2 rounded-xl border px-3 py-1.5 text-xs ${
              downloadToast.ok
                ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                : "border-rose-200 bg-rose-50 text-rose-900"
            }`}
          >
            <div className="flex min-w-0 items-center gap-1.5">
              {downloadToast.ok ? (
                <CheckCircle size={14} weight="fill" className="shrink-0 text-emerald-600" />
              ) : (
                <WarningCircle size={14} weight="fill" className="shrink-0 text-rose-600" />
              )}
              <span className="truncate font-mono text-[11px]">{downloadToast.text}</span>
            </div>
            <button
              type="button"
              onClick={() => setDownloadToast(null)}
              aria-label="Tutup notifikasi unduhan"
              className="shrink-0 rounded p-0.5 opacity-70 hover:opacity-100"
            >
              <X size={12} />
            </button>
          </div>
        )}

        {attachments.length > 0 && (
          <div className="mb-2 space-y-1.5">
            {attachments.map((att, idx) => (
              <div
                key={`${att.url}-${idx}`}
                className="flex items-center gap-2 rounded-xl border border-line bg-ink-2 p-2"
              >
                {att.type === "image" ? (
                  attachments.length === 1 ? (
                    <button
                      type="button"
                      onClick={() => {
                        setPreviewPendingAttachment(true);
                        setLightboxIndex(0);
                      }}
                      title="Pratinjau gambar di Blackbox"
                      className="group relative h-10 w-10 shrink-0 overflow-hidden rounded-lg"
                    >
                      <img src={att.url} alt={att.filename} className="h-full w-full object-cover" />
                      <span className="absolute inset-0 flex items-center justify-center bg-black/40 text-white opacity-0 transition-opacity group-hover:opacity-100">
                        <MagnifyingGlassPlus size={14} weight="bold" />
                      </span>
                    </button>
                  ) : (
                    <img
                      src={att.url}
                      alt={att.filename}
                      className="h-10 w-10 shrink-0 rounded-lg object-cover"
                    />
                  )
                ) : (
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-surface text-fg-muted">
                    <FileIcon size={18} />
                  </span>
                )}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-medium text-fg">{att.filename}</p>
                  <p className="font-mono text-[10px] text-fg-faint">
                    {att.type} · {(att.size / 1024).toFixed(0)} KB
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setAttachments((prev) => prev.filter((_, i) => i !== idx))}
                  title="Hapus lampiran"
                  aria-label="Hapus lampiran"
                  className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-fg-muted transition-colors hover:bg-surface hover:text-fg"
                >
                  <X size={14} />
                </button>
              </div>
            ))}
            {attachments.length > 1 && (
              <p className="text-[10px] text-fg-faint">
                {attachments.length} lampiran akan dikirim sebagai 1 album (gambar/video).
              </p>
            )}
          </div>
        )}

        <div className="flex items-end gap-2">
          <textarea
            rows={2}
            value={composerText}
            onChange={(e) => handleComposerChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                if ((composerText.trim() || attachments.length > 0) && !sending) {
                  void handleSend(e);
                }
              }
            }}
            placeholder={
              showNoteMode
                ? canReply
                  ? "Tulis catatan internal untuk tim (tidak dikirim ke kontak)..."
                  : "Claim percakapan untuk membalas pelanggan — tulis catatan internal di sini..."
                : "Tulis balasan pesan..."
            }
            className={`min-h-[44px] flex-1 resize-none rounded-xl border px-3.5 py-2.5 text-sm text-fg placeholder:text-fg-faint focus:outline-none ${
              showNoteMode
                ? "border-amber-300 bg-amber-50/50 focus:border-amber-500"
                : "border-line bg-ink-2 focus:border-accent"
            }`}
          />
          <button
            type="submit"
            disabled={sending || uploading || (!composerText.trim() && attachments.length === 0)}
            className={`inline-flex h-11 items-center justify-center gap-1.5 rounded-xl px-4 text-sm font-semibold transition-opacity disabled:opacity-50 ${
              showNoteMode
                ? "bg-amber-500 text-white hover:opacity-90"
                : "bg-accent text-accent-ink hover:opacity-90"
            }`}
          >
            {sending ? (
              <SpinnerGap size={16} className="animate-spin" />
            ) : (
              <PaperPlaneTilt size={16} weight="fill" />
            )}
            {isInternalNote ? "Simpan Note" : "Kirim"}
          </button>
        </div>
      </form>

      <AnimatePresence>
        {quickReplyOpen && (
          <QuickReplyModal
            key={quickReplyInitial?.id ?? "picker"}
            open={quickReplyOpen}
            onClose={() => setQuickReplyOpen(false)}
            templates={cannedList}
            initialTemplate={quickReplyInitial}
            currentUserId={currentUser.id}
            permissions={cannedPerms}
            contextDefaults={{
              nama: contactTitle,
              agen: currentUser.name || currentUser.email,
              kanal: channelBadgeLabel(conversation.channelType),
              tanggal: new Date().toLocaleDateString("id-ID", {
                day: "numeric",
                month: "short",
                year: "numeric",
              }),
            }}
            senderFootnote={
              !isInternalNote ? currentUser.name || currentUser.email : null
            }
            onInsertToComposer={(rendered) => setComposerText(rendered)}
            onSendNow={(rendered) => sendMessageText(rendered, false)}
            onTemplatesChanged={(next) => setCannedList(next)}
          />
        )}
      </AnimatePresence>

      <MediaLightbox
        items={lightboxImages}
        activeIndex={lightboxIndex}
        onChangeIndex={(next) => setLightboxIndex(next)}
        onClose={() => {
          setLightboxIndex(null);
          setPreviewPendingAttachment(false);
        }}
        directoryHandle={storageDirHandle}
        onDirectoryHandleChange={setStorageDirHandle}
        onMediaArchived={(msgId, mediaUrl) => {
          setMessages((prev) =>
            prev.map((m) => (m.id === msgId ? { ...m, mediaUrl } : m)),
          );
        }}
      />

      <AnimatePresence>
        {richModalOpen && (
          <RichMessageModal
            open={richModalOpen}
            conversationId={conversation.id}
            onClose={() => setRichModalOpen(false)}
            onSent={() => {
              onRefreshList();
              void loadMessages(conversation.id, true);
            }}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {statusModalOpen && (
          <StatusComposerModal
            open={statusModalOpen}
            devices={statusDevices}
            onClose={() => setStatusModalOpen(false)}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {transcriptModalOpen && (
          <SendTranscriptModal
            conversationId={conversation.id}
            defaultNumber={conversation.contactChatId || conversation.externalThreadId}
            onClose={() => setTranscriptModalOpen(false)}
            onSent={() => {
              onRefreshList();
              void loadMessages(conversation.id, true);
            }}
          />
        )}
      </AnimatePresence>
    </section>
  );
}
