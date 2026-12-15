"use client";

import { useState } from "react";
import {
  ChatCircleDots,
  Check,
  LinkSimple,
  MagnifyingGlass,
  SpinnerGap,
  WhatsappLogo,
} from "@phosphor-icons/react";
import { motion } from "motion/react";
import { channelBadgeLabel, formatContactTitle, formatRelativeTime } from "./inboxHelpers";
import type { ChannelFilter, ConversationItem, InboxFilterTab } from "./types";

interface ConversationListProps {
  conversations: ConversationItem[];
  selectedId: string | null;
  onSelect: (conv: ConversationItem) => void;
  activeTab: InboxFilterTab;
  onTabChange: (tab: InboxFilterTab) => void;
  channelFilter: ChannelFilter;
  onChannelFilterChange: (channel: ChannelFilter) => void;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  loading?: boolean;
  livechatWidgetKey?: string | null;
}

const TABS: { id: InboxFilterTab; label: string }[] = [
  { id: "mine", label: "Mine" },
  { id: "waiting", label: "Waiting" },
  { id: "unassigned", label: "Unassigned" },
  { id: "all", label: "All" },
  { id: "resolved", label: "Resolved" },
];

export function ConversationList({
  conversations,
  selectedId,
  onSelect,
  activeTab,
  onTabChange,
  channelFilter,
  onChannelFilterChange,
  searchQuery,
  onSearchChange,
  loading = false,
  livechatWidgetKey = null,
}: ConversationListProps) {
  const [copiedLink, setCopiedLink] = useState(false);

  async function handleCopyWebchatLink() {
    if (!livechatWidgetKey || typeof window === "undefined") return;
    const url = `${window.location.origin}/chat/${livechatWidgetKey}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {}
  }

  return (
    <aside className="flex h-full min-h-0 flex-col overflow-hidden border-r border-line bg-surface">
      {/* Header & Search */}
      <div className="shrink-0 space-y-3 border-b border-line p-3.5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-base font-semibold text-fg">Percakapan</h2>
          <div className="flex items-center gap-1.5">
            {livechatWidgetKey && (
              <button
                type="button"
                onClick={() => void handleCopyWebchatLink()}
                title="Salin link standalone webchat untuk dibagikan"
                className="inline-flex items-center gap-1 rounded-lg border border-line bg-ink-2 px-2 py-1 text-[11px] font-medium text-fg transition-colors hover:border-accent hover:text-accent-bright"
              >
                {copiedLink ? (
                  <>
                    <Check size={12} weight="bold" className="text-emerald-500" />
                    <span>Tersalin</span>
                  </>
                ) : (
                  <>
                    <LinkSimple size={12} />
                    <span>Link Chat</span>
                  </>
                )}
              </button>
            )}
            <select
              aria-label="Filter channel"
              value={channelFilter}
              onChange={(e) => onChannelFilterChange(e.target.value as ChannelFilter)}
              className="rounded-lg border border-line bg-ink-2 px-2 py-1 text-xs font-medium text-fg-muted focus:border-accent focus:outline-none"
            >
              <option value="">Semua Channel</option>
              <option value="whatsapp_baileys">WhatsApp</option>
              <option value="livechat">Livechat</option>
            </select>
          </div>
        </div>

        <div className="relative">
          <MagnifyingGlass
            size={15}
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-fg-faint"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Cari nama, nomor, pesan..."
            className="w-full rounded-xl border border-line bg-ink-2 py-2 pl-8 pr-3 text-xs text-fg placeholder:text-fg-faint focus:border-accent focus:outline-none"
          />
        </div>

        {/* Filter Tabs */}
        <div className="grid grid-cols-5 gap-1 rounded-xl bg-surface-2 p-1">
          {TABS.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onTabChange(tab.id)}
                className={`relative rounded-lg px-2 py-1.5 text-[11px] font-semibold transition-colors ${
                  active ? "text-fg" : "text-fg-muted hover:text-fg"
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="inbox-tab-pill"
                    transition={{ type: "spring", stiffness: 450, damping: 34 }}
                    className="absolute inset-0 rounded-lg bg-surface shadow-xs"
                  />
                )}
                <span className="relative z-10">{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Conversation items */}
      <div className="min-h-0 flex-1 divide-y divide-line-soft overflow-y-auto overscroll-contain">
        {loading && conversations.length === 0 ? (
          <div className="flex items-center justify-center gap-2 py-12 text-xs text-fg-muted">
            <SpinnerGap size={16} className="animate-spin text-accent" />
            Memuat percakapan...
          </div>
        ) : conversations.length === 0 ? (
          <div className="px-4 py-12 text-center text-xs text-fg-muted">
            Tidak ada percakapan pada filter ini.
          </div>
        ) : (
          conversations.map((conv) => {
            const selected = conv.id === selectedId;
            const title = formatContactTitle(
              conv.contactName,
              conv.contactChatId,
              conv.externalThreadId,
            );
            const isWa =
              conv.channelType === "whatsapp_baileys" ||
              conv.channelType === "whatsapp_cloud" ||
              conv.channelType === "whatsapp";
            return (
              <button
                key={conv.id}
                type="button"
                onClick={() => onSelect(conv)}
                className={`flex w-full flex-col gap-1.5 px-3.5 py-3 text-left transition-all duration-150 ${
                  selected
                    ? "bg-accent/10 ring-1 ring-inset ring-accent/25"
                    : "hover:bg-surface-2/70 active:scale-[0.995]"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <span
                      className={`inline-flex shrink-0 items-center gap-1 rounded-full px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                        isWa
                          ? "bg-emerald-500/15 text-emerald-700"
                          : "bg-sky-500/15 text-sky-700"
                      }`}
                    >
                      {isWa ? <WhatsappLogo size={11} weight="fill" /> : <ChatCircleDots size={11} weight="fill" />}
                      {channelBadgeLabel(conv.channelType)}
                    </span>
                    <span className="truncate text-sm font-semibold text-fg">
                      {title}
                    </span>
                  </div>
                  <span className="shrink-0 font-mono text-[10px] text-fg-faint">
                    {formatRelativeTime(conv.lastMessageAt)}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <p className="truncate text-xs text-fg-muted">
                    {conv.lastMessagePreview || "(Belum ada pesan)"}
                  </p>
                  {conv.unreadCount > 0 && (
                    <span className="bk-tabular inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-accent px-1.5 font-mono text-[10px] font-bold text-accent-ink">
                      {conv.unreadCount > 99 ? "99+" : conv.unreadCount}
                    </span>
                  )}
                </div>

                <div className="flex items-center justify-between gap-2 text-[10px] text-fg-faint">
                  <span className="truncate">
                    {conv.assignedAgentName ? `Agen: ${conv.assignedAgentName}` : "Belum di-assign"}
                  </span>
                  <span
                    className={`rounded-full px-1.5 py-0.5 font-mono uppercase ${
                      conv.status === "resolved"
                        ? "bg-slate-200/80 text-slate-600"
                        : conv.status === "pending" || conv.waitingStatus === "waiting"
                          ? "bg-amber-500/15 text-amber-800"
                          : "bg-emerald-500/10 text-emerald-700"
                    }`}
                  >
                    {conv.status === "pending" || conv.waitingStatus === "waiting"
                      ? "Waiting List"
                      : conv.status}
                  </span>
                </div>
              </button>
            );
          })
        )}
      </div>
    </aside>
  );
}
