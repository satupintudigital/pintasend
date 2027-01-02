"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import {
  ArrowClockwise,
  Bell,
  BellRinging,
  BellSlash,
  ChatCircleDots,
  SpeakerHigh,
  SpeakerSlash,
  SpinnerGap,
  WarningCircle,
  WhatsappLogo,
} from "@phosphor-icons/react";
import { channelBadgeLabel, formatRelativeTime } from "@/components/inbox/inboxHelpers";
import { formatBadgeCount } from "./notificationHelpers";
import { useOperatorNotifications } from "./OperatorNotificationProvider";

export interface NotificationBellProps {
  collapsed?: boolean;
  align?: "left" | "right";
}

const POPOVER_WIDTH = 340;
const VIEWPORT_MARGIN = 12;

export function NotificationBell({
  collapsed = false,
  align = "left",
}: NotificationBellProps) {
  const {
    count,
    items,
    loading,
    soundEnabled,
    toggleSound,
    pushSupported,
    pushAvailable,
    pushEnabled,
    pushBusy,
    pushError,
    togglePush,
    isImpersonating,
    refresh,
  } = useOperatorNotifications();

  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number; width: number }>({
    top: 56,
    left: VIEWPORT_MARGIN,
    width: POPOVER_WIDTH,
  });

  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);

  const badge = formatBadgeCount(count);
  const visibleItems = items.slice(0, 15);

  const updatePosition = useCallback(() => {
    const btn = buttonRef.current;
    if (!btn || typeof window === "undefined") return;
    const rect = btn.getBoundingClientRect();
    const width = Math.min(POPOVER_WIDTH, window.innerWidth - VIEWPORT_MARGIN * 2);
    const preferredLeft =
      align === "right" ? rect.right - width : collapsed ? rect.right + 8 : rect.left;
    const left = Math.max(
      VIEWPORT_MARGIN,
      Math.min(preferredLeft, window.innerWidth - width - VIEWPORT_MARGIN),
    );
    const top = Math.min(
      Math.max(VIEWPORT_MARGIN, collapsed && align === "left" ? rect.top : rect.bottom + 8),
      window.innerHeight - 160,
    );
    setCoords({ top, left, width });
  }, [align, collapsed]);

  useEffect(() => {
    if (!open) return;
    updatePosition();

    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (
        panelRef.current?.contains(target) ||
        buttonRef.current?.contains(target)
      ) {
        return;
      }
      setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    const onReposition = () => updatePosition();

    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    window.addEventListener("resize", onReposition);
    window.addEventListener("scroll", onReposition, true);

    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("resize", onReposition);
      window.removeEventListener("scroll", onReposition, true);
    };
  }, [open, updatePosition]);

  const popover =
    open && typeof document !== "undefined"
      ? createPortal(
          <div
            ref={panelRef}
            role="dialog"
            aria-label="Daftar notifikasi menunggu operator"
            style={{ top: coords.top, left: coords.left, width: coords.width }}
            className="fixed z-50 flex max-h-[min(480px,calc(100dvh-24px))] flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-xl"
          >
            {/* Header */}
            <div className="flex shrink-0 items-center justify-between gap-2 border-b border-line px-4 py-3">
              <div className="min-w-0">
                <p className="truncate font-display text-sm font-semibold text-fg">
                  Menunggu Operator ({count})
                </p>
                {isImpersonating && (
                  <p className="text-[10px] font-medium text-amber-700">
                    Mode lihat saja (impersonasi)
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => void refresh()}
                disabled={loading}
                aria-label="Muat ulang notifikasi"
                title="Muat ulang"
                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-line text-fg-muted transition-colors hover:bg-surface-2 hover:text-fg disabled:opacity-50"
              >
                <ArrowClockwise size={14} className={loading ? "animate-spin" : ""} />
              </button>
            </div>

            {/* Controls */}
            <div className="shrink-0 space-y-2 border-b border-line-soft bg-ink-2/60 px-3.5 py-2.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={toggleSound}
                  aria-pressed={soundEnabled}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                    soundEnabled
                      ? "border-accent/30 bg-accent/10 text-accent-bright"
                      : "border-line bg-surface text-fg-muted hover:text-fg"
                  }`}
                >
                  {soundEnabled ? (
                    <SpeakerHigh size={13} weight="duotone" />
                  ) : (
                    <SpeakerSlash size={13} />
                  )}
                  Suara: {soundEnabled ? "Aktif" : "Mati"}
                </button>

                {pushSupported && pushAvailable && !isImpersonating && (
                  <button
                    type="button"
                    onClick={() => void togglePush()}
                    disabled={pushBusy}
                    aria-pressed={pushEnabled}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors disabled:opacity-60 ${
                      pushEnabled
                        ? "border-accent/30 bg-accent/10 text-accent-bright"
                        : "border-line bg-surface text-fg-muted hover:text-fg"
                    }`}
                  >
                    {pushBusy ? (
                      <SpinnerGap size={13} className="animate-spin" />
                    ) : pushEnabled ? (
                      <BellRinging size={13} weight="duotone" />
                    ) : (
                      <BellSlash size={13} />
                    )}
                    Notifikasi Browser: {pushEnabled ? "Aktif" : "Mati"}
                  </button>
                )}
              </div>

              {pushError && (
                <p className="flex items-start gap-1.5 text-[11px] text-rose-600">
                  <WarningCircle size={13} className="mt-0.5 shrink-0" />
                  <span>{pushError}</span>
                </p>
              )}
            </div>

            {/* Items */}
            <div className="min-h-0 flex-1 divide-y divide-line-soft overflow-y-auto overscroll-contain">
              {visibleItems.length === 0 ? (
                <div className="px-4 py-8 text-center text-xs text-fg-muted">
                  Tidak ada user yang menunggu balasan operator.
                </div>
              ) : (
                visibleItems.map((item) => {
                  const isWa =
                    item.channelType === "whatsapp_baileys" ||
                    item.channelType === "whatsapp_cloud" ||
                    item.channelType === "whatsapp";
                  const contactLabel = item.contactName?.trim() || "Pelanggan";
                  const relTime = formatRelativeTime(item.waitingSince);

                  return (
                    <Link
                      key={item.conversationId}
                      href={`/inbox?conv=${encodeURIComponent(item.conversationId)}`}
                      onClick={() => {
                        setOpen(false);
                        if (typeof window !== "undefined") {
                          window.dispatchEvent(
                            new CustomEvent("pintasend:select-conversation", {
                              detail: { conversationId: item.conversationId },
                            }),
                          );
                        }
                      }}
                      className="flex flex-col gap-1 px-4 py-3 transition-colors hover:bg-surface-2/80"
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
                            {isWa ? (
                              <WhatsappLogo size={10} weight="fill" />
                            ) : (
                              <ChatCircleDots size={10} weight="fill" />
                            )}
                            {channelBadgeLabel(item.channelType)}
                          </span>
                          <span className="truncate text-xs font-semibold text-fg">
                            {contactLabel}
                          </span>
                        </div>
                        {relTime && (
                          <span className="shrink-0 font-mono text-[10px] text-fg-faint">
                            {relTime}
                          </span>
                        )}
                      </div>

                      {item.intent ? (
                        <p className="truncate rounded-md bg-amber-500/10 px-2 py-0.5 text-[11px] font-medium text-amber-800">
                          {item.intent}
                        </p>
                      ) : (
                        <p className="truncate text-[11px] text-fg-muted">
                          {item.lastMessagePreview || "Membutuhkan bantuan operator"}
                        </p>
                      )}
                    </Link>
                  );
                })
              )}
            </div>
          </div>,
          document.body,
        )
      : null;

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={
          count > 0
            ? `Notifikasi operator (${count} menunggu)`
            : "Notifikasi operator"
        }
        title={
          count > 0
            ? `${count} percakapan menunggu operator`
            : "Notifikasi operator"
        }
        className="relative inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-line/70 text-fg-muted transition-colors hover:bg-surface-2 hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
      >
        {count > 0 ? (
          <BellRinging size={16} weight="duotone" className="text-amber-600" />
        ) : (
          <Bell size={16} />
        )}
        {badge && (
          <span className="bk-tabular pointer-events-none absolute -right-1.5 -top-1.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-600 px-1 font-mono text-[9px] font-bold leading-none text-white shadow-sm">
            {badge}
          </span>
        )}
      </button>
      {popover}
    </>
  );
}
