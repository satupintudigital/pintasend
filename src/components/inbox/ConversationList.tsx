"use client";

import { useState, type ReactNode } from "react";
import {
  ArrowClockwise,
  ChatCircleDots,
  Check,
  LinkSimple,
  MagnifyingGlass,
  SpinnerGap,
  WarningCircle,
  WhatsappLogo,
} from "@phosphor-icons/react";
import { motion } from "motion/react";
import {
  channelBadgeLabel,
  formatContactTitle,
  formatRelativeTime,
  priorityLabel,
  statusLabel,
} from "./inboxHelpers";
import { computeSlaMetrics, formatSlaRemaining, type SlaPolicyLike } from "@/lib/inbox/slaMath";
import { parseAttributionJson, attributionBadgeText } from "@/lib/inbox/attribution";
import { RefreshButton } from "@/components/ui/RefreshButton";
import { formatBadgeCount } from "@/components/notifications/notificationHelpers";
import { useOperatorNotifications } from "@/components/notifications/OperatorNotificationProvider";
import type { ChannelFilter, ConversationItem, InboxFilterTab } from "./types";

interface ConversationListProps {
  conversations: ConversationItem[];
  slaPolicy?: SlaPolicyLike | null;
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
  error?: string;
  onRetry?: () => void;
  onRefresh?: () => void | Promise<void>;
  hasMore?: boolean;
  loadingMore?: boolean;
  onLoadMore?: () => void;
  /** Bulk multi-select (P0.4). */
  selectedIds?: Set<string>;
  onToggleSelect?: (id: string) => void;
  onSelectAll?: () => void;
  bulkBar?: ReactNode;
  notice?: string;
}

const TABS: { id: InboxFilterTab; label: string }[] = [
  { id: "all", label: "Semua" },
  { id: "mine", label: "Saya" },
  { id: "waiting", label: "Menunggu" },
  { id: "unassigned", label: "Belum Ditugaskan" },
  { id: "resolved", label: "Selesai" },
  { id: "sla", label: "Risiko SLA" },
];

export function ConversationList({
  conversations,
  slaPolicy = null,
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
  error = "",
  onRetry,
  onRefresh,
  hasMore = false,
  loadingMore = false,
  onLoadMore,
  selectedIds,
  onToggleSelect,
  onSelectAll,
  bulkBar,
  notice = "",
}: ConversationListProps) {
  const [copiedLink, setCopiedLink] = useState(false);
  const { count: waitingCount } = useOperatorNotifications();
  const waitingBadge = formatBadgeCount(waitingCount);
  const selectedCount = selectedIds?.size ?? 0;
  const allVisibleSelected =
    conversations.length > 0 && conversations.every((c) => selectedIds?.has(c.id));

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
          <div className="flex items-center gap-2">
            {onSelectAll && conversations.length > 0 && (
              <input
                type="checkbox"
                aria-label="Pilih semua percakapan"
                title="Pilih semua percakapan"
                checked={allVisibleSelected}
                onChange={() => onSelectAll()}
                className="h-3.5 w-3.5 rounded border-line accent-accent"
              />
            )}
            <h2 className="font-display text-base font-semibold text-fg">Percakapan</h2>
          </div>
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
              <option value="">Semua Kanal</option>
              <option value="whatsapp_baileys">WhatsApp</option>
              <option value="livechat">Livechat</option>
            </select>
            {(onRefresh || onRetry) && (
              <RefreshButton
                iconOnly
                size="sm"
                loading={loading}
                onRefresh={onRefresh ?? onRetry}
                label="Sinkronkan percakapan"
              />
            )}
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

        {/* Filter Tabs — wrap ke baris baru agar semua tab terlihat di sidebar sempit */}
        <div className="flex flex-wrap items-center gap-1 rounded-xl bg-surface-2 p-1">
            {TABS.map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => onTabChange(tab.id)}
                  className={`relative shrink-0 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-[11px] font-semibold transition-colors ${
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
                  <span className="relative z-10 inline-flex items-center gap-1">
                    {tab.label}
                    {tab.id === "waiting" && waitingBadge && (
                      <span className="bk-tabular inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-amber-500 px-1 font-mono text-[9px] font-bold leading-none text-white">
                        {waitingBadge}
                      </span>
                    )}
                  </span>
                </button>
              );
            })}
        </div>
      </div>

      {notice && (
        <div className="shrink-0 border-b border-emerald-200 bg-emerald-50 px-3.5 py-2 text-[11px] text-emerald-700">
          {notice}
        </div>
      )}

      {selectedCount > 0 && bulkBar && (
        <div className="shrink-0 border-b border-line bg-accent/5 px-3 py-2">{bulkBar}</div>
      )}

      {/* Conversation items */}
      <div className="min-h-0 flex-1 divide-y divide-line-soft overflow-y-auto overscroll-contain">
        {error && (
          <div className="flex items-center justify-between gap-2 border-b border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700">
            <span className="inline-flex items-center gap-1.5">
              <WarningCircle size={14} className="shrink-0" />
              {error}
            </span>
            {onRetry && (
              <button
                type="button"
                onClick={onRetry}
                className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-rose-300 bg-white px-2 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-100"
              >
                <ArrowClockwise size={11} />
                Coba lagi
              </button>
            )}
          </div>
        )}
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
            const sla = computeSlaMetrics({
              status: conv.status,
              createdAt: conv.createdAt,
              firstResponseAt: conv.firstResponseAt,
              operatorHandledAt: conv.operatorHandledAt,
              resolvedAt: conv.resolvedAt,
              policy: slaPolicy,
            })?.active ?? null;
            const attribution = parseAttributionJson(conv.attributionJson);
            return (
              <div
                key={conv.id}
                className={`flex items-start gap-2 px-3.5 py-3 transition-all duration-150 ${
                  selected
                    ? "bg-accent/10 ring-1 ring-inset ring-accent/25"
                    : "hover:bg-surface-2/70"
                }`}
              >
                {onToggleSelect && (
                  <input
                    type="checkbox"
                    aria-label={`Pilih percakapan ${title}`}
                    checked={selectedIds?.has(conv.id) ?? false}
                    onChange={() => onToggleSelect(conv.id)}
                    className="mt-1 h-3.5 w-3.5 shrink-0 rounded border-line accent-accent"
                  />
                )}
                <button
                  type="button"
                  onClick={() => onSelect(conv)}
                  className="flex min-w-0 flex-1 flex-col gap-1.5 text-left active:scale-[0.995]"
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
                    {attribution && (
                      <span
                        title={
                          attribution.source === "ctwa"
                            ? `Sumber: Iklan CTWA${attribution.headline ? ` — ${attribution.headline}` : ""}`
                            : `Sumber: UTM ${attribution.label}`
                        }
                        className="inline-flex shrink-0 max-w-[92px] items-center truncate rounded-full bg-indigo-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-indigo-700"
                      >
                        {attributionBadgeText(attribution)}
                      </span>
                    )}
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
                    {conv.assignedAgentName ? `Agen: ${conv.assignedAgentName}` : "Belum ditugaskan"}
                  </span>
                  <span className="flex shrink-0 items-center gap-1">
                    {sla && (
                      <span
                        title={
                          sla.state === "breached"
                            ? `SLA ${sla.label} terlampaui (target ${sla.targetMin} menit)`
                            : `SLA ${sla.label} — sisa ${formatSlaRemaining(sla.remainingSec)} (target ${sla.targetMin} menit)`
                        }
                        className={`rounded-full px-1.5 py-0.5 font-mono uppercase ${
                          sla.state === "breached"
                            ? "bg-rose-500/15 text-rose-700"
                            : sla.state === "warning"
                              ? "bg-amber-500/15 text-amber-800"
                              : "bg-emerald-500/10 text-emerald-700"
                        }`}
                      >
                        {sla.state === "breached"
                          ? `${sla.key === "ai_first_response" ? "AI" : "OPR"} SLA !`
                          : `${sla.key === "ai_first_response" ? "AI" : "OPR"} ${formatSlaRemaining(sla.remainingSec)}`}
                      </span>
                    )}
                    {(conv.priority === "high" || conv.priority === "urgent") && (
                      <span
                        className={`rounded-full px-1.5 py-0.5 font-mono uppercase ${
                          conv.priority === "urgent"
                            ? "bg-rose-500/15 text-rose-700"
                            : "bg-orange-500/15 text-orange-700"
                        }`}
                      >
                        {priorityLabel(conv.priority)}
                      </span>
                    )}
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
                        ? "Menunggu"
                        : statusLabel(conv.status)}
                    </span>
                  </span>
                </div>
                </button>
              </div>
            );
          })
        )}
        {hasMore && onLoadMore && (
          <div className="flex justify-center p-3">
            <button
              type="button"
              disabled={loadingMore}
              onClick={onLoadMore}
              className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-3 py-1.5 text-[11px] font-semibold text-fg-muted transition-colors hover:bg-surface-2 hover:text-fg disabled:opacity-50"
            >
              {loadingMore && <SpinnerGap size={12} className="animate-spin text-accent" />}
              {loadingMore ? "Memuat..." : "Muat lebih banyak"}
            </button>
          </div>
        )}
      </div>
    </aside>
  );
}
