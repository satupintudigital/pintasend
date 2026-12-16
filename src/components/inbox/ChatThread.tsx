"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowLeft,
  CheckCircle,
  Lightning,
  LockSimple,
  PaperPlaneTilt,
  Robot,
  SidebarSimple,
  SpinnerGap,
  UserCheck,
  Users,
  Warning,
  WifiHigh,
  WifiSlash,
} from "@phosphor-icons/react";
import { AnimatePresence, motion } from "motion/react";
import { FormattedChatText } from "@/components/chat/FormattedChatText";
import { QuickReplyModal } from "./QuickReplyModal";
import {
  buildAgentWsUrl,
  channelBadgeLabel,
  extractSlashQuery,
  filterActivePeerPresence,
  filterCannedResponses,
  formatContactTitle,
  formatThreadIdentifier,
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
  currentUser: AgentOption;
  agents: AgentOption[];
  onConversationUpdated: (updated: Partial<ConversationItem> & { id: string }) => void;
  onRefreshList: () => void;
  onBackMobile?: () => void;
  showContactPanel?: boolean;
  onToggleContactPanel?: () => void;
  aiBotEnabled?: boolean;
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
}: ChatThreadProps) {
  const [messages, setMessages] = useState<InboxMessageItem[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [sending, setSending] = useState(false);
  const [assigning, setAssigning] = useState(false);
  const [error, setError] = useState("");
  const [composerText, setComposerText] = useState("");
  const [isInternalNote, setIsInternalNote] = useState(false);
  const [showScrollBottom, setShowScrollBottom] = useState(false);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);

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

  // Realtime WebSocket & collision presence
  const [wsConnected, setWsConnected] = useState(false);
  const [peers, setPeers] = useState<PeerPresence[]>([]);
  const [nowTick, setNowTick] = useState(() => Date.now());
  const wsRef = useRef<WebSocket | null>(null);
  const lastTypingSentRef = useRef<number>(0);
  const endOfMessagesRef = useRef<HTMLDivElement>(null);
  const activeConvIdRef = useRef<string | null>(null);
  const activeUnreadCountRef = useRef<number>(0);
  const onConversationUpdatedRef = useRef(onConversationUpdated);
  const onRefreshListRef = useRef(onRefreshList);

  useEffect(() => {
    activeConvIdRef.current = conversation?.id ?? null;
    activeUnreadCountRef.current = conversation?.unreadCount ?? 0;
  }, [conversation?.id, conversation?.unreadCount]);

  useEffect(() => {
    onConversationUpdatedRef.current = onConversationUpdated;
    onRefreshListRef.current = onRefreshList;
  }, [onConversationUpdated, onRefreshList]);

  // Periodically expire stale peer presence banners
  useEffect(() => {
    const id = setInterval(() => setNowTick(Date.now()), 3000);
    return () => clearInterval(id);
  }, []);

  const loadMessages = useCallback(async (convId: string, silent = false) => {
    if (!silent) setLoadingMessages(true);
    setError("");
    try {
      const res = await fetch(`/api/inbox/conversations/${convId}/messages`);
      const json = await res.json().catch(() => ({}));
      if (activeConvIdRef.current !== convId) return;
      if (!res.ok) throw new Error(json.error ?? "Gagal memuat pesan");
      setMessages(Array.isArray(json.data) ? json.data : []);
      if (!silent || activeUnreadCountRef.current > 0) {
        onConversationUpdatedRef.current({ id: convId, unreadCount: 0 });
      }
    } catch (e) {
      if (activeConvIdRef.current !== convId) return;
      if (!silent) setError(e instanceof Error ? e.message : "Gagal memuat pesan");
    } finally {
      if (!silent && activeConvIdRef.current === convId) setLoadingMessages(false);
    }
  }, []);

  // Load messages when conversation changes
  useEffect(() => {
    const convId = conversation?.id;
    const t = setTimeout(() => {
      if (!convId) {
        setMessages([]);
        return;
      }
      void loadMessages(convId);
    }, 0);
    return () => clearTimeout(t);
  }, [conversation?.id, loadMessages]);

  // Auto-scroll to bottom when messages change
  useEffect(() => {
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

  // Connect WebSocket via /api/inbox/ws-token; graceful fallback to polling when disconnected
  useEffect(() => {
    let closed = false;
    let ws: WebSocket | null = null;

    async function connect() {
      try {
        const res = await fetch("/api/inbox/ws-token");
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data?.token || !data?.tenantId || closed) return;

        const baseWsUrl =
          data.wsUrl ?? process.env.NEXT_PUBLIC_REALTIME_WS_URL ?? null;
        const fullUrl = buildAgentWsUrl(
          baseWsUrl,
          data.tenantId,
          data.token,
          currentUser.id,
        );
        if (!fullUrl || closed) return;

        ws = new WebSocket(fullUrl);
        wsRef.current = ws;

        ws.onopen = () => {
          if (closed) return;
          setWsConnected(true);
          if (activeConvIdRef.current) {
            ws?.send(
              JSON.stringify({
                type: "conversation.focus",
                conversationId: activeConvIdRef.current,
                userId: currentUser.id,
                userName: currentUser.name || currentUser.email,
              }),
            );
          }
        };

        ws.onclose = () => {
          if (!closed) setWsConnected(false);
        };

        ws.onerror = () => {
          if (!closed) setWsConnected(false);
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
                  const idToCheck = String(p.messageId ?? "");
                  if (idToCheck && prev.some((m) => m.messageId === idToCheck || m.id === idToCheck)) {
                    return prev;
                  }
                  return [
                    ...prev,
                    {
                      id: idToCheck || `ws_${Date.now()}`,
                      messageId: idToCheck || null,
                      direction: p.senderType === "contact" ? "incoming" : "outgoing",
                      body: String(p.body ?? ""),
                      type: String(p.type ?? "text"),
                      senderType: p.senderType ? String(p.senderType) : null,
                      senderUserId: p.senderUserId ? String(p.senderUserId) : null,
                      isInternalNote: Boolean(p.isInternalNote),
                      createdAt: String(p.createdAt ?? new Date().toISOString()),
                    },
                  ];
                });
              }
              onRefreshListRef.current();
              return;
            }

            if (msg.type === "conversation.updated") {
              const p = msg.payload ?? {};
              if (p.conversationId) {
                onConversationUpdatedRef.current({
                  id: String(p.conversationId),
                  status: p.status ? String(p.status) : undefined,
                  assignedAgentId:
                    p.assignedAgentId !== undefined ? (p.assignedAgentId as string | null) : undefined,
                });
              }
              onRefreshListRef.current();
            }
          } catch {}
        };
      } catch {
        setWsConnected(false);
      }
    }

    void connect();

    return () => {
      closed = true;
      setWsConnected(false);
      if (ws) {
        try {
          ws.close();
        } catch {}
      }
      wsRef.current = null;
    };
  }, [currentUser.id, currentUser.name, currentUser.email]);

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

  async function sendMessageText(rawText: string) {
    const text = rawText.trim();
    if (!conversation || !text || sending) return;

    setSending(true);
    setError("");
    try {
      const res = await fetch(`/api/inbox/conversations/${conversation.id}/messages`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          body: text,
          type: "text",
          isInternalNote,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? "Gagal mengirim pesan");

      setComposerText("");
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
              type: String(created.type ?? "text"),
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
    } finally {
      setSending(false);
    }
  }

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    await sendMessageText(composerText);
  }

  async function handleAssignPatch(payload: {
    assignedAgentId?: string | null;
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
  const isResolved = conversation.status === "resolved";
  const isMine = conversation.assignedAgentId === currentUser.id;
  const trustLevel = conversation.contactTrustLevel ?? 5;
  const isAiLocked = trustLevel <= 1 && Boolean(conversation.contactAiLockedUntil);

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
            <p className="truncate font-mono text-[11px] text-fg-faint">
              {conversation.channelName || conversation.channelType} · {threadSub}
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
              className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-surface px-3 py-1.5 text-xs font-semibold text-fg transition-colors hover:bg-surface-2 disabled:opacity-50"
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
            <option value="">Unassigned</option>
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
                  : "AI aktif — akan membalas otomatis jika chat Unassigned"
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
              href="/dashboard/bot"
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
            {isResolved ? "Buka Lagi" : "Resolve"}
          </button>

          {onToggleContactPanel && (
            <button
              type="button"
              onClick={onToggleContactPanel}
              title={showContactPanel ? "Sembunyikan panel kontak" : "Tampilkan panel kontak"}
              aria-label="Toggle panel kontak"
              className={`hidden h-8 w-8 items-center justify-center rounded-xl border transition-colors lg:inline-flex ${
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
          messages.map((msg, idx) => {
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
                    <FormattedChatText text={msg.body} />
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
                    </div>
                  </div>
                </motion.div>
              </div>
            );
          })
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
              onClick={() => setIsInternalNote(false)}
              className={`relative rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors ${
                !isInternalNote ? "text-fg" : "text-fg-muted"
              }`}
            >
              {!isInternalNote && (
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
                isInternalNote ? "text-amber-900" : "text-fg-muted"
              }`}
            >
              {isInternalNote && (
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
            <span className="hidden font-mono text-[10px] text-fg-faint sm:inline">
              Enter kirim · Shift+Enter baris baru · <code className="rounded bg-surface-2 px-1">/shortcut</code>
            </span>
          </div>
        </div>

        <div className="flex items-end gap-2">
          <textarea
            rows={2}
            value={composerText}
            onChange={(e) => handleComposerChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                if (composerText.trim() && !sending) {
                  void handleSend(e);
                }
              }
            }}
            placeholder={
              isInternalNote
                ? "Tulis catatan internal untuk tim (tidak dikirim ke kontak)..."
                : "Tulis balasan pesan..."
            }
            className={`min-h-[44px] flex-1 resize-none rounded-xl border px-3.5 py-2.5 text-sm text-fg placeholder:text-fg-faint focus:outline-none ${
              isInternalNote
                ? "border-amber-300 bg-amber-50/50 focus:border-amber-500"
                : "border-line bg-ink-2 focus:border-accent"
            }`}
          />
          <button
            type="submit"
            disabled={sending || !composerText.trim()}
            className={`inline-flex h-11 items-center justify-center gap-1.5 rounded-xl px-4 text-sm font-semibold transition-opacity disabled:opacity-50 ${
              isInternalNote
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
            onSendNow={(rendered) => sendMessageText(rendered)}
            onTemplatesChanged={(next) => setCannedList(next)}
          />
        )}
      </AnimatePresence>
    </section>
  );
}
