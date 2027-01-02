"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChatThread } from "./ChatThread";
import { ContactSidebar } from "./ContactSidebar";
import { ConversationList } from "./ConversationList";
import { formatTitleWithWaitingCount } from "@/components/notifications/notificationHelpers";
import { useOperatorNotifications } from "@/components/notifications/OperatorNotificationProvider";
import { defaultSlaPolicy, type SlaPolicyLike } from "@/lib/inbox/slaMath";
import type {
  AgentOption,
  ChannelFilter,
  ConversationItem,
  InboxFilterTab,
} from "./types";

interface InboxWorkspaceProps {
  currentUser: AgentOption;
  agents: AgentOption[];
  livechatWidgetKey?: string | null;
  aiBotEnabled?: boolean;
  isImpersonating?: boolean;
}

export function InboxWorkspace({
  currentUser,
  agents,
  livechatWidgetKey = null,
  aiBotEnabled = false,
  isImpersonating = false,
}: InboxWorkspaceProps) {
  const [conversations, setConversations] = useState<ConversationItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [mobileShowThread, setMobileShowThread] = useState(false);
  const [showContactPanel, setShowContactPanel] = useState(true);
  const [activeTab, setActiveTab] = useState<InboxFilterTab>("all");
  const [channelFilter, setChannelFilter] = useState<ChannelFilter>("");
  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [listError, setListError] = useState("");
  const [wsConnected, setWsConnected] = useState(true);
  const [slaPolicy, setSlaPolicy] = useState<SlaPolicyLike>(defaultSlaPolicy);
  const [labels, setLabels] = useState<Array<{ id: string; name: string; color: string }>>([]);
  const [bulkSelectedIds, setBulkSelectedIds] = useState<Set<string>>(new Set());
  const [bulkAgentId, setBulkAgentId] = useState("");
  const [bulkLabelId, setBulkLabelId] = useState("");
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkError, setBulkError] = useState("");
  const [bulkNotice, setBulkNotice] = useState("");
  const listAbortRef = useRef<AbortController | null>(null);
  const pendingSelectIdRef = useRef<string | null>(null);
  const conversationsRef = useRef<ConversationItem[]>([]);
  const filterStateRef = useRef({
    activeTab: "all" as InboxFilterTab,
    channelFilter: "" as ChannelFilter,
    searchQuery: "",
    debouncedQuery: "",
  });
  const fetchConversationsRef = useRef<(silent?: boolean) => Promise<void>>(async () => {});
  const { count: waitingCount } = useOperatorNotifications();

  useEffect(() => {
    conversationsRef.current = conversations;
  }, [conversations]);

  useEffect(() => {
    filterStateRef.current = { activeTab, channelFilter, searchQuery, debouncedQuery };
  }, [activeTab, channelFilter, searchQuery, debouncedQuery]);

  const buildListParams = useCallback(() => {
    const params = new URLSearchParams();
    if (activeTab === "resolved") {
      params.set("status", "resolved");
      params.set("filter", "all");
    } else if (activeTab === "sla") {
      params.set("filter", "sla");
    } else {
      params.set("filter", activeTab);
    }
    if (channelFilter) params.set("channelType", channelFilter);
    if (debouncedQuery) params.set("q", debouncedQuery);
    return params;
  }, [activeTab, channelFilter, debouncedQuery]);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(searchQuery.trim()), 300);
    return () => clearTimeout(t);
  }, [searchQuery]);

  // Di layar kecil panel kontak dimulai tertutup (dibuka sebagai drawer).
  useEffect(() => {
    if (typeof window !== "undefined" && window.matchMedia("(max-width: 1023px)").matches) {
      setShowContactPanel(false);
    }
  }, []);

  const fetchConversations = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      listAbortRef.current?.abort();
      const controller = new AbortController();
      listAbortRef.current = controller;
      try {
        const params = buildListParams();
        const res = await fetch(`/api/inbox/conversations?${params.toString()}`, {
          signal: controller.signal,
        });
        const json = await res.json().catch(() => ({}));
        if (controller.signal.aborted) return;
        if (res.ok && Array.isArray(json.data)) {
          setListError("");
          setConversations(json.data);
          setHasMore(Boolean(json.hasMore));
          setNextCursor(json.nextCursor ?? null);
          setBulkSelectedIds((prev) => {
            if (prev.size === 0) return prev;
            const visible = new Set((json.data as ConversationItem[]).map((c) => c.id));
            const next = new Set(Array.from(prev).filter((id) => visible.has(id)));
            return next.size === prev.size ? prev : next;
          });
          const items = json.data as ConversationItem[];
          const pendingId = pendingSelectIdRef.current;
          const isUnfiltered =
            !params.get("status") &&
            params.get("filter") === "all" &&
            !params.get("channelType") &&
            !params.get("q");
          const pendingFound = Boolean(pendingId && items.some((c) => c.id === pendingId));
          if (pendingFound && pendingId) {
            pendingSelectIdRef.current = null;
            setSelectedId(pendingId);
            setMobileShowThread(true);
          } else {
            if (pendingId && isUnfiltered) {
              // Selesai mencoba fetch unfiltered; bersihkan agar refresh berikutnya tidak membajak pilihan manual.
              pendingSelectIdRef.current = null;
            }
            setSelectedId((prev) => {
              if (prev && items.some((c) => c.id === prev)) {
                return prev;
              }
              return items[0]?.id ?? null;
            });
          }
        } else {
          setListError(json.error ?? "Gagal memuat daftar percakapan");
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setListError("Gagal memuat daftar percakapan");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    },
    [buildListParams],
  );

  useEffect(() => {
    fetchConversationsRef.current = fetchConversations;
  }, [fetchConversations]);

  const loadMoreConversations = useCallback(async () => {
    if (!hasMore || !nextCursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const params = buildListParams();
      params.set("before", nextCursor);
      const res = await fetch(`/api/inbox/conversations?${params.toString()}`);
      const json = await res.json().catch(() => ({}));
      if (res.ok && Array.isArray(json.data)) {
        setListError("");
        const moreItems = json.data as ConversationItem[];
        setConversations((prev) => {
          const seen = new Set(prev.map((c) => c.id));
          const merged = [...prev];
          for (const item of moreItems) {
            if (!seen.has(item.id)) merged.push(item);
          }
          return merged;
        });
        const pendingId = pendingSelectIdRef.current;
        if (pendingId && moreItems.some((c) => c.id === pendingId)) {
          pendingSelectIdRef.current = null;
          setSelectedId(pendingId);
          setMobileShowThread(true);
        }
        setHasMore(Boolean(json.hasMore));
        setNextCursor(json.nextCursor ?? null);
      } else {
        setListError(json.error ?? "Gagal memuat percakapan lainnya");
      }
    } catch {
      setListError("Gagal memuat percakapan lainnya");
    } finally {
      setLoadingMore(false);
    }
  }, [buildListParams, hasMore, nextCursor, loadingMore]);

  useEffect(() => {
    return () => listAbortRef.current?.abort();
  }, []);

  // Deep-link ?conv=<id> & event klik notifikasi saat sudah di halaman /inbox.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const applyDeepLink = (convId: string | null, fromEvent = false) => {
      const target = convId?.trim();
      if (!target) return;
      if (conversationsRef.current.some((c) => c.id === target)) {
        pendingSelectIdRef.current = null;
        setSelectedId(target);
        setMobileShowThread(true);
        return;
      }
      pendingSelectIdRef.current = target;
      const fs = filterStateRef.current;
      const isFiltered =
        fs.activeTab !== "all" ||
        fs.channelFilter !== "" ||
        fs.searchQuery !== "" ||
        fs.debouncedQuery !== "";
      if (isFiltered) {
        setActiveTab("all");
        setChannelFilter("");
        setSearchQuery("");
        setDebouncedQuery("");
      } else if (fromEvent) {
        void fetchConversationsRef.current(true);
      }
    };

    const readFromUrl = (fromEvent = false) => {
      const params = new URLSearchParams(window.location.search);
      applyDeepLink(params.get("conv"), fromEvent);
    };

    readFromUrl(false);

    const onPopState = () => readFromUrl(true);
    const onSelectEvent = (e: Event) => {
      const detail = (e as CustomEvent<{ conversationId?: string }>).detail;
      applyDeepLink(detail?.conversationId ?? null, true);
    };

    window.addEventListener("popstate", onPopState);
    window.addEventListener("pintasend:select-conversation", onSelectEvent);
    return () => {
      window.removeEventListener("popstate", onPopState);
      window.removeEventListener("pintasend:select-conversation", onSelectEvent);
    };
  }, []);

  // Segarkan daftar percakapan secara senyap saat antrian menunggu berubah.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const onWaitingUpdated = () => {
      void fetchConversations(true);
    };
    window.addEventListener("pintasend:waiting-updated", onWaitingUpdated);
    return () => window.removeEventListener("pintasend:waiting-updated", onWaitingUpdated);
  }, [fetchConversations]);

  // Judul tab dasar untuk halaman Inbox; prefix (N) dikelola oleh OperatorNotificationProvider.
  useEffect(() => {
    document.title = formatTitleWithWaitingCount("Inbox — PintaSend", waitingCount);
  }, [waitingCount]);

  useEffect(() => {
    const t = setTimeout(() => void fetchConversations(), 0);
    return () => clearTimeout(t);
  }, [fetchConversations]);

  useEffect(() => {
    fetch("/api/inbox/sla")
      .then((r) => (r.ok ? r.json() : null))
      .then((json: { data?: SlaPolicyLike } | null) => {
        if (json?.data) setSlaPolicy(json.data);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    fetch("/api/labels")
      .then((r) => (r.ok ? r.json() : null))
      .then((json: { labels?: Array<{ id: string; name: string; color: string }> } | null) => {
        if (Array.isArray(json?.labels)) setLabels(json.labels);
      })
      .catch(() => {});
  }, []);

  // Fallback polling daftar percakapan saat WebSocket terputus.
  useEffect(() => {
    if (wsConnected) return;
    const timer = setInterval(() => {
      void fetchConversations(true);
    }, 10_000);
    return () => clearInterval(timer);
  }, [wsConnected, fetchConversations]);

  // Tutup drawer panel kontak di layar kecil dengan tombol Escape.
  useEffect(() => {
    if (!showContactPanel || !selectedId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && window.matchMedia("(max-width: 1023px)").matches) {
        setShowContactPanel(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [showContactPanel, selectedId]);

  const handleConversationUpdated = useCallback(
    (updated: Partial<ConversationItem> & { id: string }) => {
      setConversations((prev) =>
        prev.map((c) => (c.id === updated.id ? { ...c, ...updated } : c)),
      );
    },
    [],
  );

  const handleRefreshList = useCallback(() => {
    void fetchConversations(true);
  }, [fetchConversations]);

  // Server sudah memfilter tab SLA (filter=sla); jangan saring ulang di client.
  const visibleConversations = conversations;

  const selectedConversation = useMemo(
    () => conversations.find((c) => c.id === selectedId) ?? null,
    [conversations, selectedId],
  );

  const toggleBulkSelect = useCallback((id: string) => {
    setBulkSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const toggleSelectAll = useCallback(() => {
    const visibleIds = visibleConversations.map((c) => c.id);
    setBulkSelectedIds((prev) => {
      const allSelected = visibleIds.length > 0 && visibleIds.every((id) => prev.has(id));
      if (allSelected) {
        const next = new Set(prev);
        for (const id of visibleIds) next.delete(id);
        return next;
      }
      return new Set([...Array.from(prev), ...visibleIds]);
    });
  }, [visibleConversations]);

  const clearBulk = useCallback(() => {
    setBulkSelectedIds(new Set());
    setBulkError("");
    setBulkNotice("");
  }, []);

  const runBulk = useCallback(
    async (action: "resolve" | "assign" | "label") => {
      const ids = Array.from(bulkSelectedIds);
      if (ids.length === 0 || bulkBusy) return;
      if (action === "assign" && !bulkAgentId) {
        setBulkError("Pilih agen tujuan terlebih dahulu.");
        return;
      }
      if (action === "label" && !bulkLabelId) {
        setBulkError("Pilih label terlebih dahulu.");
        return;
      }
      setBulkBusy(true);
      setBulkError("");
      setBulkNotice("");
      try {
        const res = await fetch("/api/inbox/conversations/bulk", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            conversationIds: ids,
            action,
            ...(action === "assign" ? { assignedAgentId: bulkAgentId } : {}),
            ...(action === "label" ? { labelId: bulkLabelId } : {}),
          }),
        });
        const json = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          error?: string;
          data?: { updated?: number };
        };
        if (!res.ok || !json.ok) throw new Error(json.error ?? "Aksi bulk gagal");
        const updated = json.data?.updated ?? ids.length;
        setBulkSelectedIds(new Set());
        setBulkNotice(
          action === "resolve"
            ? `${updated} percakapan ditandai selesai.`
            : action === "assign"
              ? `${updated} percakapan ditugaskan.`
              : `${updated} percakapan ditambah ke label.`,
        );
        void fetchConversations(true);
      } catch (e) {
        setBulkError(e instanceof Error ? e.message : "Aksi bulk gagal");
      } finally {
        setBulkBusy(false);
      }
    },
    [bulkSelectedIds, bulkBusy, bulkAgentId, bulkLabelId, fetchConversations],
  );

  const bulkBar = (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-[11px] font-semibold text-fg">
          {bulkSelectedIds.size} dipilih
        </span>
        <button
          type="button"
          onClick={() => void runBulk("resolve")}
          disabled={bulkBusy}
          className="rounded-lg bg-accent px-2 py-1 text-[11px] font-semibold text-accent-ink hover:opacity-90 disabled:opacity-50"
        >
          Resolve
        </button>
        <select
          aria-label="Agen tujuan bulk assign"
          value={bulkAgentId}
          onChange={(e) => setBulkAgentId(e.target.value)}
          className="max-w-[110px] rounded-lg border border-line bg-ink-2 px-1.5 py-1 text-[11px] text-fg focus:border-accent focus:outline-none"
        >
          <option value="">Agen...</option>
          {agents.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name || a.email}
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={() => void runBulk("assign")}
          disabled={bulkBusy}
          className="rounded-lg border border-line bg-surface px-2 py-1 text-[11px] font-semibold text-fg hover:border-accent disabled:opacity-50"
        >
          Assign
        </button>
        <select
          aria-label="Label tujuan bulk"
          value={bulkLabelId}
          onChange={(e) => setBulkLabelId(e.target.value)}
          className="max-w-[110px] rounded-lg border border-line bg-ink-2 px-1.5 py-1 text-[11px] text-fg focus:border-accent focus:outline-none"
        >
          <option value="">Label...</option>
          {labels.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={() => void runBulk("label")}
          disabled={bulkBusy}
          className="rounded-lg border border-line bg-surface px-2 py-1 text-[11px] font-semibold text-fg hover:border-accent disabled:opacity-50"
        >
          + Label
        </button>
        <button
          type="button"
          onClick={clearBulk}
          disabled={bulkBusy}
          className="rounded-lg px-2 py-1 text-[11px] font-medium text-fg-muted hover:text-fg disabled:opacity-50"
        >
          Batal
        </button>
      </div>
      {bulkError && <p className="text-[11px] text-rose-600">{bulkError}</p>}
      {bulkNotice && <p className="text-[11px] text-emerald-700">{bulkNotice}</p>}
    </div>
  );

  return (
    <div className="h-full w-full overflow-hidden bg-surface">
      <div
        className={`grid h-full min-h-0 grid-cols-1 md:grid-cols-[320px_1fr] ${
          showContactPanel ? "lg:grid-cols-[320px_1fr_290px]" : "lg:grid-cols-[320px_1fr]"
        }`}
      >
        <div
          className={`h-full min-h-0 overflow-hidden ${
            mobileShowThread ? "hidden md:block" : "block"
          }`}
        >
          <ConversationList
            conversations={visibleConversations}
            slaPolicy={slaPolicy}
            selectedId={selectedId}
            onSelect={(conv) => {
              pendingSelectIdRef.current = null;
              setSelectedId(conv.id);
              setMobileShowThread(true);
            }}
            activeTab={activeTab}
            onTabChange={setActiveTab}
            channelFilter={channelFilter}
            onChannelFilterChange={setChannelFilter}
            searchQuery={searchQuery}
            onSearchChange={setSearchQuery}
            loading={loading}
            livechatWidgetKey={livechatWidgetKey}
            error={listError}
            onRetry={() => void fetchConversations()}
            onRefresh={() => fetchConversations(true)}
            hasMore={hasMore}
            loadingMore={loadingMore}
            onLoadMore={() => void loadMoreConversations()}
            selectedIds={bulkSelectedIds}
            onToggleSelect={toggleBulkSelect}
            onSelectAll={toggleSelectAll}
            bulkBar={bulkBar}
            notice={bulkNotice}
          />
        </div>

        <div
          className={`h-full min-h-0 overflow-hidden ${
            mobileShowThread ? "block" : "hidden md:block"
          }`}
        >
          <ChatThread
            conversation={selectedConversation}
            slaPolicy={slaPolicy}
            currentUser={currentUser}
            agents={agents}
            onConversationUpdated={handleConversationUpdated}
            onRefreshList={handleRefreshList}
            onBackMobile={() => setMobileShowThread(false)}
            showContactPanel={showContactPanel}
            onToggleContactPanel={() => setShowContactPanel((v) => !v)}
            aiBotEnabled={aiBotEnabled}
            isImpersonating={isImpersonating}
            onWsStatusChange={setWsConnected}
          />
        </div>

        {showContactPanel && (
          <div className="hidden h-full min-h-0 overflow-hidden lg:block">
            <ContactSidebar
              key={selectedConversation?.id ?? "none"}
              conversation={selectedConversation}
              onConversationUpdated={handleConversationUpdated}
            />
          </div>
        )}
      </div>

      {/* Drawer panel kontak untuk mobile/tablet */}
      {showContactPanel && selectedConversation && (
        <div className="fixed inset-0 z-40 flex justify-end lg:hidden">
          <button
            type="button"
            aria-label="Tutup panel kontak"
            onClick={() => setShowContactPanel(false)}
            className="absolute inset-0 bg-black/40"
          />
          <div className="relative z-10 h-full w-[min(320px,88vw)] overflow-hidden bg-surface shadow-xl">
            <ContactSidebar
              key={selectedConversation.id}
              conversation={selectedConversation}
              onConversationUpdated={handleConversationUpdated}
            />
          </div>
        </div>
      )}
    </div>
  );
}
