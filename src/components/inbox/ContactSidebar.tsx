"use client";

import { useState } from "react";
import Link from "next/link";
import {
  Check,
  ChatCircleDots,
  NotePencil,
  PencilSimple,
  Robot,
  SlidersHorizontal,
  SpinnerGap,
  Tag,
  UserCircle,
  WarningCircle,
  WhatsappLogo,
} from "@phosphor-icons/react";
import {
  channelBadgeLabel,
  channelLabel,
  formatContactTitle,
  formatRelativeTime,
  formatThreadIdentifier,
  isUuidLike,
  priorityLabel,
  statusLabel,
} from "./inboxHelpers";
import { ChatSummaryCard } from "./ChatSummaryCard";
import type { ConversationItem } from "./types";

interface ContactSidebarProps {
  conversation: ConversationItem | null;
  onConversationUpdated?: (updated: Partial<ConversationItem> & { id: string }) => void;
}

export function ContactSidebar({ conversation, onConversationUpdated }: ContactSidebarProps) {
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState(conversation?.contactName?.trim() || "");
  const [savingName, setSavingName] = useState(false);
  const [notesDraft, setNotesDraft] = useState(conversation?.contactNotes?.trim() || "");
  const [savingNotes, setSavingNotes] = useState(false);
  const [notesSaved, setNotesSaved] = useState(false);
  const [savingPriority, setSavingPriority] = useState(false);
  const [saveError, setSaveError] = useState("");

  if (!conversation) {
    return (
      <aside className="flex h-full flex-col border-l border-line bg-surface p-5">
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
  const channelTypeRaw = (conversation.channelType ?? "").toLowerCase();
  const hasReadableIdentifier = Boolean(
    conversation.contactChatId || !isUuidLike(conversation.externalThreadId),
  );

  async function savePriority(nextPriority: string) {
    if (!conversation || savingPriority || nextPriority === (conversation.priority || "normal")) return;
    setSavingPriority(true);
    setSaveError("");
    try {
      const res = await fetch(`/api/inbox/conversations/${conversation.id}/assign`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ priority: nextPriority }),
      });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) throw new Error(json.error ?? "Gagal menyimpan prioritas");
      onConversationUpdated?.({ id: conversation.id, priority: nextPriority });
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : "Gagal menyimpan prioritas");
    } finally {
      setSavingPriority(false);
    }
  }

  async function saveContactName(e: React.FormEvent) {
    e.preventDefault();
    if (!conversation) return;
    setSavingName(true);
    setSaveError("");
    try {
      const res = await fetch(`/api/inbox/conversations/${conversation.id}/contact`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: nameDraft }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        data?: { contactName?: string | null };
      };
      if (!res.ok || !json.ok) throw new Error(json.error ?? "Gagal menyimpan nama kontak");
      onConversationUpdated?.({
        id: conversation.id,
        contactName: json.data?.contactName ?? null,
      });
      setEditingName(false);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : "Gagal menyimpan nama kontak");
    } finally {
      setSavingName(false);
    }
  }

  async function saveContactNotes(e: React.FormEvent) {
    e.preventDefault();
    if (!conversation) return;
    setSavingNotes(true);
    setNotesSaved(false);
    setSaveError("");
    try {
      const res = await fetch(`/api/inbox/conversations/${conversation.id}/contact`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ notes: notesDraft }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        data?: { notes?: string | null };
      };
      if (!res.ok || !json.ok) throw new Error(json.error ?? "Gagal menyimpan catatan kontak");
      onConversationUpdated?.({
        id: conversation.id,
        contactNotes: json.data?.notes ?? null,
      });
      setNotesDraft(json.data?.notes ?? "");
      setNotesSaved(true);
      setTimeout(() => setNotesSaved(false), 2000);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : "Gagal menyimpan catatan kontak");
    } finally {
      setSavingNotes(false);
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

      {/* Ringkasan AI */}
      <ChatSummaryCard conversationId={conversation.id} />

      {/* Conversation Summary */}
      <div className="space-y-2.5 border-b border-line-soft pb-4 text-xs">
        <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-fg-faint">
          Ringkasan Percakapan
        </p>

        <div className="flex items-center justify-between">
          <span className="text-fg-muted">Status</span>
          <span className="rounded-full bg-surface-2 px-2 py-0.5 font-mono text-[11px] font-semibold text-fg">
            {statusLabel(conversation.status)}
          </span>
        </div>

        <div className="flex items-center justify-between gap-2">
          <span className="text-fg-muted">Prioritas</span>
          <select
            aria-label="Prioritas percakapan"
            value={conversation.priority || "normal"}
            disabled={savingPriority}
            onChange={(e) => void savePriority(e.target.value)}
            className="rounded-lg border border-line bg-ink-2 px-2 py-0.5 font-mono text-[11px] font-medium text-fg focus:border-accent focus:outline-none disabled:opacity-50"
          >
            <option value="low">{priorityLabel("low")}</option>
            <option value="normal">{priorityLabel("normal")}</option>
            <option value="high">{priorityLabel("high")}</option>
            <option value="urgent">{priorityLabel("urgent")}</option>
          </select>
        </div>

        <div className="flex items-center justify-between">
          <span className="text-fg-muted">Agen</span>
          <span className="truncate font-medium text-fg">
            {conversation.assignedAgentName || "Belum ditugaskan"}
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

      {/* Catatan Kontak */}
      <form onSubmit={(e) => void saveContactNotes(e)} className="space-y-2 border-b border-line-soft pb-4 text-xs">
        <p className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.18em] text-fg-faint">
          <NotePencil size={12} />
          Catatan Kontak
        </p>
        <textarea
          rows={3}
          value={notesDraft}
          onChange={(e) => {
            setNotesDraft(e.target.value);
            setNotesSaved(false);
          }}
          maxLength={1000}
          placeholder="Catatan internal tentang kontak ini..."
          className="w-full resize-none rounded-xl border border-line bg-ink-2 px-2.5 py-2 text-xs text-fg placeholder:text-fg-faint focus:border-accent focus:outline-none"
        />
        <div className="flex items-center justify-between gap-2">
          <span className="font-mono text-[10px] text-fg-faint">{notesDraft.length}/1000</span>
          <button
            type="submit"
            disabled={savingNotes || notesDraft.trim() === (conversation.contactNotes?.trim() || "")}
            className="inline-flex items-center gap-1 rounded-lg border border-line bg-ink-2 px-2.5 py-1 text-[11px] font-semibold text-fg transition-colors hover:border-accent hover:text-accent-bright disabled:opacity-50"
          >
            {savingNotes ? (
              <SpinnerGap size={11} className="animate-spin" />
            ) : notesSaved ? (
              <Check size={11} weight="bold" className="text-emerald-500" />
            ) : null}
            {savingNotes ? "Menyimpan..." : notesSaved ? "Tersimpan" : "Simpan Catatan"}
          </button>
        </div>
        {saveError && (
          <p className="flex items-center gap-1 text-[11px] text-rose-700">
            <WarningCircle size={12} className="shrink-0" />
            {saveError}
          </p>
        )}
      </form>

      {/* ContactIdentity & Channel Links */}
      <div className="space-y-2.5 text-xs">
        <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-fg-faint">
          Identitas & Kanal
        </p>
        <dl className="divide-y divide-line-soft rounded-xl border border-line-soft bg-ink-2 px-3 text-[11px]">
          <div className="flex items-center justify-between gap-3 py-2">
            <dt className="shrink-0 text-fg-faint">Nama kontak</dt>
            <dd className="truncate text-right font-medium text-fg">{displayName}</dd>
          </div>
          <div className="flex items-center justify-between gap-3 py-2">
            <dt className="shrink-0 text-fg-faint">
              {channelTypeRaw === "livechat" ? "Sesi" : isLid ? "WhatsApp LID" : "Nomor"}
            </dt>
            <dd className="truncate text-right font-medium text-fg">
              {hasReadableIdentifier ? formattedSub : "Pengunjung webchat"}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-3 py-2">
            <dt className="shrink-0 text-fg-faint">Kanal</dt>
            <dd className="truncate text-right font-medium text-fg">
              {conversation.channelName || channelLabel(conversation.channelType)}
            </dd>
          </div>
        </dl>

        <div className="flex flex-col gap-1.5 pt-1">
          <Link
            href="/kontak"
            className="inline-flex items-center gap-2 rounded-xl border border-line px-3 py-2 text-xs font-medium text-fg-muted transition-colors hover:bg-surface-2 hover:text-fg"
          >
            <Tag size={14} />
            Kelola Label & Kontak
          </Link>
          <Link
            href="/channels/livechat"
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
