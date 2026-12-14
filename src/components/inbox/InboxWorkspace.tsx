"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ChatThread } from "./ChatThread";
import { ContactSidebar } from "./ContactSidebar";
import { ConversationList } from "./ConversationList";
import type {
  AgentOption,
  ChannelFilter,
  ConversationItem,
  InboxFilterTab,
} from "./types";

interface InboxWorkspaceProps {
  currentUser: AgentOption;
  agents: AgentOption[];
}

export function InboxWorkspace({ currentUser, agents }: InboxWorkspaceProps) {
  const [conversations, setConversations] = useState<ConversationItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<InboxFilterTab>("all");
  const [channelFilter, setChannelFilter] = useState<ChannelFilter>("");
  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(searchQuery.trim()), 300);
    return () => clearTimeout(t);
  }, [searchQuery]);

  const fetchConversations = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const params = new URLSearchParams();
        if (activeTab === "resolved") {
          params.set("status", "resolved");
          params.set("filter", "all");
        } else {
          params.set("filter", activeTab);
        }
        if (channelFilter) params.set("channelType", channelFilter);
        if (debouncedQuery) params.set("q", debouncedQuery);

        const res = await fetch(`/api/inbox/conversations?${params.toString()}`);
        const json = await res.json().catch(() => ({}));
        if (res.ok && Array.isArray(json.data)) {
          setConversations(json.data);
          setSelectedId((prev) => {
            if (prev && json.data.some((c: ConversationItem) => c.id === prev)) {
              return prev;
            }
            return json.data[0]?.id ?? null;
          });
        }
      } catch {
        // Keep current list on transient error
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [activeTab, channelFilter, debouncedQuery],
  );

  useEffect(() => {
    const t = setTimeout(() => void fetchConversations(), 0);
    return () => clearTimeout(t);
  }, [fetchConversations]);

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

  const selectedConversation = useMemo(
    () => conversations.find((c) => c.id === selectedId) ?? null,
    [conversations, selectedId],
  );

  return (
    <div className="overflow-hidden rounded-2xl border border-line bg-surface shadow-xs">
      <div className="grid h-[calc(100dvh-8.5rem)] min-h-[560px] grid-cols-1 md:grid-cols-[300px_1fr] lg:grid-cols-[300px_1fr_280px]">
        <ConversationList
          conversations={conversations}
          selectedId={selectedId}
          onSelect={(conv) => setSelectedId(conv.id)}
          activeTab={activeTab}
          onTabChange={setActiveTab}
          channelFilter={channelFilter}
          onChannelFilterChange={setChannelFilter}
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          loading={loading}
        />

        <ChatThread
          conversation={selectedConversation}
          currentUser={currentUser}
          agents={agents}
          onConversationUpdated={handleConversationUpdated}
          onRefreshList={handleRefreshList}
        />

        <ContactSidebar conversation={selectedConversation} />
      </div>
    </div>
  );
}
