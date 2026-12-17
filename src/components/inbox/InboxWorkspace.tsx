"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChatThread } from "./ChatThread";
import { ContactSidebar } from "./ContactSidebar";
import { ConversationList } from "./ConversationList";
import { computeSlaMetrics, defaultSlaPolicy, type SlaPolicyLike } from "@/lib/inbox/slaMath";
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
}

export function InboxWorkspace({
  currentUser,
  agents,
  livechatWidgetKey = null,
  aiBotEnabled = false,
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

  const buildListParams = useCallback(() => {
    const params = new URLSearchParams();
    if (activeTab === "resolved") {
      params.set("status", "resolved");
      params.set("filter", "all");
    } else if (activeTab === "sla") {
      params.set("filter", "all");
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
          setSelectedId((prev) => {
            if (prev && json.data.some((c: ConversationItem) => c.id === prev)) {
              return prev;
            }
            return json.data[0]?.id ?? null;
          });
        } else {
          setListError(json.error ?? "Gagal memuat daftar percakapan");
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setListError("Gagal memuat daftar percakapan");
      } finally {
        if (!silent && !controller.signal.aborted) setLoading(false);
      }
    },
    [buildListParams],
  );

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
        setConversations((prev) => {
          const seen = new Set(prev.map((c) => c.id));
          const merged = [...prev];
          for (const item of json.data as ConversationItem[]) {
            if (!seen.has(item.id)) merged.push(item);
          }
          return merged;
        });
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

  // Tampilkan jumlah belum dibaca pada judul tab browser.
  useEffect(() => {
    const prevTitle = document.title;
    const totalUnread = conversations.reduce(
      (sum, c) => sum + (c.unreadCount > 0 ? c.unreadCount : 0),
      0,
    );
    document.title = totalUnread > 0 ? `(${totalUnread}) Inbox — PintaSend` : "Inbox — PintaSend";
    return () => {
      document.title = prevTitle;
    };
  }, [conversations]);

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

  const visibleConversations = useMemo(() => {
    if (activeTab !== "sla") return conversations;
    return conversations.filter((c) => {
      const m = computeSlaMetrics({
        status: c.status,
        createdAt: c.createdAt,
        firstResponseAt: c.firstResponseAt,
        operatorHandledAt: c.operatorHandledAt,
        resolvedAt: c.resolvedAt,
        policy: slaPolicy,
      });
      const active = m?.active;
      return Boolean(active && (active.state === "warning" || active.state === "breached"));
    });
  }, [conversations, activeTab, slaPolicy]);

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
