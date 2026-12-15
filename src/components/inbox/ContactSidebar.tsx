"use client";

import Link from "next/link";
import {
  ChatCircleDots,
  Robot,
  SlidersHorizontal,
  Tag,
  UserCircle,
  WhatsappLogo,
} from "@phosphor-icons/react";
import { channelBadgeLabel, formatRelativeTime } from "./inboxHelpers";
import type { ConversationItem } from "./types";

interface ContactSidebarProps {
  conversation: ConversationItem | null;
}

export function ContactSidebar({ conversation }: ContactSidebarProps) {
  if (!conversation) {
    return (
      <aside className="hidden h-full flex-col border-l border-line bg-surface p-5 lg:flex">
        <p className="text-xs text-fg-faint">
          Detail kontak dan identitas channel akan muncul di sini.
        </p>
      </aside>
    );
  }

  const isWa =
    conversation.channelType === "whatsapp_baileys" ||
    conversation.channelType === "whatsapp_cloud" ||
    conversation.channelType === "whatsapp";
  const displayName =
    conversation.contactName?.trim() ||
    conversation.contactChatId ||
    conversation.externalThreadId;

  return (
    <aside className="flex h-full min-h-0 flex-col gap-5 overflow-y-auto overscroll-contain border-l border-line bg-surface p-4">
      {/* Contact Identity */}
      <div className="space-y-3 border-b border-line-soft pb-4">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-accent/20 bg-accent/8 text-accent-bright">
            <UserCircle size={22} weight="duotone" />
          </div>
          <div className="min-w-0">
            <h3 className="truncate font-display text-sm font-semibold text-fg">
              {displayName}
            </h3>
            <p className="truncate font-mono text-[11px] text-fg-faint">
              {conversation.contactChatId || conversation.externalThreadId}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span
            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold ${
              isWa
                ? "bg-emerald-500/15 text-emerald-700"
                : "bg-sky-500/15 text-sky-700"
            }`}
          >
            {isWa ? <WhatsappLogo size={11} weight="fill" /> : <ChatCircleDots size={11} weight="fill" />}
            {channelBadgeLabel(conversation.channelType)}
          </span>
          {conversation.channelName && (
            <span className="rounded-full bg-surface-2 px-2 py-0.5 text-[10px] font-medium text-fg-muted">
              {conversation.channelName}
            </span>
          )}
        </div>
      </div>

      {/* Conversation Summary */}
      <div className="space-y-2.5 border-b border-line-soft pb-4 text-xs">
        <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-fg-faint">
          Ringkasan Percakapan
        </p>

        <div className="flex items-center justify-between">
          <span className="text-fg-muted">Status</span>
          <span className="rounded-full bg-surface-2 px-2 py-0.5 font-mono text-[11px] font-semibold uppercase text-fg">
            {conversation.status}
          </span>
        </div>

        <div className="flex items-center justify-between">
          <span className="text-fg-muted">Prioritas</span>
          <span className="font-mono text-[11px] font-medium text-fg">
            {conversation.priority || "normal"}
          </span>
        </div>

        <div className="flex items-center justify-between">
          <span className="text-fg-muted">Agen</span>
          <span className="truncate font-medium text-fg">
            {conversation.assignedAgentName || "Unassigned"}
          </span>
        </div>

        <div className="flex items-center justify-between">
          <span className="text-fg-muted">Auto-Reply Bot</span>
          <span className="inline-flex items-center gap-1 font-mono text-[11px] text-fg">
            <Robot size={12} />
            {conversation.botPaused ? "Dijeda" : "Aktif"}
          </span>
        </div>

        <div className="flex items-center justify-between">
          <span className="text-fg-muted">Pesan Terakhir</span>
          <span className="font-mono text-[11px] text-fg-faint">
            {formatRelativeTime(conversation.lastMessageAt)}
          </span>
        </div>
      </div>

      {/* ContactIdentity & Channel Links */}
      <div className="space-y-2.5 text-xs">
        <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-fg-faint">
          Identitas & Kanal
        </p>
        <div className="rounded-xl border border-line-soft bg-ink-2 p-2.5 font-mono text-[11px] text-fg-muted">
          <div className="flex items-center justify-between gap-2">
            <span>Thread ID</span>
            <span className="truncate text-fg">{conversation.externalThreadId}</span>
          </div>
          <div className="mt-1 flex items-center justify-between gap-2">
            <span>Contact ID</span>
            <span className="truncate text-fg">{conversation.contactId}</span>
          </div>
        </div>

        <div className="flex flex-col gap-1.5 pt-1">
          <Link
            href="/dashboard/kontak"
            className="inline-flex items-center gap-2 rounded-xl border border-line px-3 py-2 text-xs font-medium text-fg-muted transition-colors hover:bg-surface-2 hover:text-fg"
          >
            <Tag size={14} />
            Kelola Label & Kontak
          </Link>
          <Link
            href="/dashboard/channels/livechat"
            className="inline-flex items-center gap-2 rounded-xl border border-line px-3 py-2 text-xs font-medium text-fg-muted transition-colors hover:bg-surface-2 hover:text-fg"
          >
            <SlidersHorizontal size={14} />
            Pengaturan Widget Livechat
          </Link>
        </div>
      </div>
    </aside>
  );
}
