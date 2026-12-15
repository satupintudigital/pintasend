"use client";

import { useState } from "react";
import Link from "next/link";
import {
  Check,
  ChatCircleDots,
  PencilSimple,
  Robot,
  SlidersHorizontal,
  Tag,
  UserCircle,
  WhatsappLogo,
} from "@phosphor-icons/react";
import { channelBadgeLabel, formatContactTitle, formatRelativeTime, formatThreadIdentifier } from "./inboxHelpers";
import type { ConversationItem } from "./types";

interface ContactSidebarProps {
  conversation: ConversationItem | null;
  onConversationUpdated?: (updated: Partial<ConversationItem> & { id: string }) => void;
}

export function ContactSidebar({ conversation, onConversationUpdated }: ContactSidebarProps) {
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState(conversation?.contactName?.trim() || "");
  const [savingName, setSavingName] = useState(false);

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
  const isLid = conversation.externalThreadId.endsWith("@lid");
  const displayName = formatContactTitle(
    conversation.contactName,
    conversation.contactChatId,
    conversation.externalThreadId,
  );
  const formattedSub = formatThreadIdentifier(
    conversation.contactChatId || conversation.externalThreadId,
  );

  async function saveContactName(e: React.FormEvent) {
    e.preventDefault();
    if (!conversation) return;
    setSavingName(true);
    try {
      const res = await fetch(`/api/inbox/conversations/${conversation.id}/contact`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: nameDraft }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        data?: { contactName?: string | null };
      };
      if (res.ok && json.ok) {
        onConversationUpdated?.({
          id: conversation.id,
          contactName: json.data?.contactName ?? null,
        });
        setEditingName(false);
      }
    } finally {
      setSavingName(false);
    }
  }

  return (
    <aside className="flex h-full min-h-0 flex-col gap-5 overflow-y-auto overscroll-contain border-l border-line bg-surface p-4">
      {/* Contact Identity */}
      <div className="space-y-3 border-b border-line-soft pb-4">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-accent/20 bg-accent/8 text-accent-bright">
            <UserCircle size={22} weight="duotone" />
          </div>
          <div className="min-w-0 flex-1">
            {editingName ? (
              <form onSubmit={(e) => void saveContactName(e)} className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={nameDraft}
                  onChange={(e) => setNameDraft(e.target.value)}
                  placeholder="Nama kontak..."
                  autoFocus
                  className="min-w-0 flex-1 rounded-lg border border-line bg-ink-2 px-2 py-1 text-xs text-fg focus:border-accent focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={savingName}
                  aria-label="Simpan nama kontak"
                  className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-accent text-accent-ink disabled:opacity-50"
                >
                  <Check size={13} weight="bold" />
                </button>
              </form>
            ) : (
              <div className="flex items-center gap-1.5">
                <h3 className="truncate font-display text-sm font-semibold text-fg">
                  {displayName}
                </h3>
                <button
                  type="button"
                  onClick={() => {
                    setNameDraft(conversation.contactName?.trim() || "");
                    setEditingName(true);
                  }}
                  title="Edit nama kontak"
                  aria-label="Edit nama kontak"
                  className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-fg-faint transition-colors hover:bg-surface-2 hover:text-fg"
                >
                  <PencilSimple size={12} />
                </button>
              </div>
            )}
            <p className="truncate font-mono text-[11px] text-fg-faint">
              {formattedSub}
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
          {isLid && (
            <span
              title="WhatsApp Linked ID (nomor telepon disembunyikan oleh privasi WhatsApp)"
              className="rounded-full bg-amber-500/15 px-2 py-0.5 font-mono text-[10px] font-medium text-amber-800"
            >
              Privacy LID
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
