"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  ChatsCircle,
  Check,
  CheckCircle,
  Envelope,
  PaperPlaneTilt,
  Phone,
  SignOut,
  SpinnerGap,
  Star,
  User,
  UserCircle,
  WarningCircle,
  WhatsappLogo,
  X,
} from "@phosphor-icons/react";
import { FormattedChatText } from "./FormattedChatText";

interface StandaloneWebchatProps {
  widgetKey: string;
  title: string;
  greeting: string;
  primaryColor: string;
  offlineMessage: string;
  preChatEnabled: boolean;
  preChatFields: string[];
  wsBaseUrl: string;
}

interface ChatMessage {
  id?: string;
  messageId?: string | null;
  direction?: string;
  senderType?: string | null;
  senderName?: string | null;
  type?: string | null;
  mediaUrl?: string | null;
  buttons?: Array<{ id: string; label: string }>;
  body: string;
  createdAt?: string;
  _optimistic?: boolean;
}

const DEFAULT_PRECHAT_LABELS: Record<string, string> = {
  name: "Nama Lengkap",
  phone: "No. WhatsApp",
  email: "Email",
};

const LC_FALLBACK = "#0f766e";

function lcNormalizeHex(input: string): [number, number, number] {
  let hex = (input || "").trim().replace(/^#/, "");
  if (/^[0-9a-fA-F]{3}$/.test(hex)) {
    hex = hex
      .split("")
      .map((c) => c + c)
      .join("");
  }
  if (!/^[0-9a-fA-F]{6}$/.test(hex)) hex = LC_FALLBACK.slice(1);
  return [
    parseInt(hex.slice(0, 2), 16),
    parseInt(hex.slice(2, 4), 16),
    parseInt(hex.slice(4, 6), 16),
  ];
}

function lcLuminance(r: number, g: number, b: number): number {
  const lin = (v: number) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function lcThemeVars(primaryColor: string): Record<string, string> {
  const [r, g, b] = lcNormalizeHex(primaryColor);
  const lum = lcLuminance(r, g, b);
  const whiteContrast = 1.05 / (lum + 0.05);
  const lumAt = (factor: number) =>
    lcLuminance(Math.round(r * factor), Math.round(g * factor), Math.round(b * factor));

  let ink: string;
  let factor = 0.78;
  if (whiteContrast >= 4.5) {
    // White ink: darkening the gradient stop only improves contrast.
    ink = "#ffffff";
  } else {
    // Dark ink must also clear 4.5:1 on the darker gradient stop, so pick the
    // deepest darkening (up to 22%) that keeps the stop light enough.
    ink = lum >= 0.23 ? "#0b1f1a" : "#000000";
    const target = 4.5 * ((ink === "#0b1f1a" ? 0.0113 : 0) + 0.05) - 0.05;
    if (lumAt(0.78) >= target) {
      factor = 0.78;
    } else {
      let lo = 0.78;
      let hi = 1;
      for (let i = 0; i < 12; i++) {
        const mid = (lo + hi) / 2;
        if (lumAt(mid) >= target) lo = mid;
        else hi = mid;
      }
      factor = lo;
    }
  }

  const isDarkInk = ink !== "#ffffff";
  const ir = isDarkInk ? (ink === "#000000" ? 0 : 11) : 255;
  const ig = isDarkInk ? (ink === "#000000" ? 0 : 31) : 255;
  const ib = isDarkInk ? (ink === "#000000" ? 0 : 26) : 255;
  return {
    "--lc-primary": `rgb(${r}, ${g}, ${b})`,
    "--lc-primary-dark": `rgb(${Math.round(r * factor)}, ${Math.round(g * factor)}, ${Math.round(b * factor)})`,
    "--lc-primary-ink": ink,
    "--lc-primary-soft": `rgba(${r}, ${g}, ${b}, 0.10)`,
    "--lc-primary-ring": `rgba(${r}, ${g}, ${b}, 0.28)`,
    "--lc-on-primary-soft": `rgba(${ir}, ${ig}, ${ib}, 0.14)`,
    "--lc-on-primary-hover": `rgba(${ir}, ${ig}, ${ib}, 0.24)`,
  };
}

function lcDayLabel(d: Date): string {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const target = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const diffDays = Math.round((today.getTime() - target.getTime()) / 86400000);
  if (diffDays === 0) return "Hari Ini";
  if (diffDays === 1) return "Kemarin";
  return target.toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" });
}

const LC_FIELD_INPUT =
  "h-11 w-full rounded-xl border border-line bg-white pl-10 pr-3.5 text-sm text-fg placeholder:text-fg-faint transition-colors focus:border-[color:var(--lc-primary)] focus:outline-none focus:ring-2 focus:ring-[color:var(--lc-primary-ring)]";

const LC_PANEL_INPUT =
  "h-10 w-full rounded-xl border border-line bg-white px-3 text-sm text-fg placeholder:text-fg-faint transition-colors focus:border-[color:var(--lc-primary)] focus:outline-none focus:ring-2 focus:ring-[color:var(--lc-primary-ring)]";

interface ChatRow {
  m: ChatMessage;
  key: string;
  isContact: boolean;
  senderLabel: string;
  grouped: boolean;
  showDay: boolean;
  dayText: string;
  timeText: string;
}

function lcBuildRows(messages: ChatMessage[]): ChatRow[] {
  let lastDayKey = "";
  let lastSenderKey = "";
  let lastTimestamp = 0;
  return messages.map((m, idx) => {
    const isContact = m.senderType === "contact" || m.direction === "incoming";
    const senderLabel = isContact
      ? ""
      : m.senderType === "bot"
        ? "Auto-Reply Bot"
        : m.senderName || "Tim PintaSend";
    const date = m.createdAt ? new Date(m.createdAt) : null;
    const validDate = date !== null && !Number.isNaN(date.getTime());
    const dayKey =
      validDate && date ? `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}` : "";
    const showDay = dayKey !== "" && dayKey !== lastDayKey;
    if (showDay) lastDayKey = dayKey;
    const senderKey = isContact ? "contact" : `agent:${m.senderType ?? ""}:${senderLabel}`;
    const ts = validDate && date ? date.getTime() : 0;
    const grouped =
      !showDay &&
      senderKey === lastSenderKey &&
      (!ts || !lastTimestamp || Math.abs(ts - lastTimestamp) <= 5 * 60 * 1000);
    lastSenderKey = senderKey;
    if (ts) lastTimestamp = ts;
    return {
      m,
      key: m.id || m.messageId || `m-${idx}`,
      isContact,
      senderLabel,
      grouped,
      showDay,
      dayText: showDay && date ? lcDayLabel(date) : "",
      timeText:
        validDate && date
          ? `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`
          : "",
    };
  });
}

export function StandaloneWebchatClient({
  widgetKey,
  title,
  greeting,
  primaryColor,
  preChatEnabled,
  preChatFields,
  wsBaseUrl,
}: StandaloneWebchatProps) {
  const storageKey = `pintasend_lc_${widgetKey}`;
  const [sessionId, setSessionId] = useState("");
  const [visitorToken, setVisitorToken] = useState("");
  const [preChatDone, setPreChatDone] = useState(!preChatEnabled);
  const [contactFields, setContactFields] = useState<Record<string, string>>({});
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [inputText, setInputText] = useState("");
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [wsConnected, setWsConnected] = useState(false);
  const [error, setError] = useState("");
  const [showProfile, setShowProfile] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileNotice, setProfileNotice] = useState("");
  const [showEndPanel, setShowEndPanel] = useState(false);
  const [sendTranscript, setSendTranscript] = useState(true);
  const [transcriptPhone, setTranscriptPhone] = useState("");
  const [endingChat, setEndingChat] = useState(false);
  const [chatEnded, setChatEnded] = useState(false);
  const [endedNotice, setEndedNotice] = useState("");
  const [csatResolved, setCsatResolved] = useState(false);
  const [csatRating, setCsatRating] = useState(0);
  const [csatComment, setCsatComment] = useState("");
  const [csatSubmitting, setCsatSubmitting] = useState(false);
  const [csatDone, setCsatDone] = useState(false);
  const [csatError, setCsatError] = useState("");
  const [hoverRating, setHoverRating] = useState(0);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const composerRef = useRef<HTMLTextAreaElement | null>(null);

  const themeVars = lcThemeVars(primaryColor) as React.CSSProperties;
  const monogram = title.trim().charAt(0).toUpperCase();
  const activeStar = hoverRating || csatRating;

  const persistSession = useCallback(
    (sid: string, token: string, done: boolean, contact: Record<string, string>) => {
      try {
        localStorage.setItem(
          storageKey,
          JSON.stringify({ visitorSessionId: sid, visitorToken: token, preChatDone: done, contact }),
        );
      } catch {}
    },
    [storageKey],
  );

  const fetchMessages = useCallback(async (token: string) => {
    if (!token) return;
    try {
      const r = await fetch("/api/public/livechat/messages", {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!r.ok) return;
      const res = (await r.json()) as {
        ok?: boolean;
        data?: ChatMessage[];
        conversation?: { status?: string; resolvedAt?: string | null };
      };
      if (res.ok && Array.isArray(res.data)) {
        setMessages(res.data);
        if (res.data.length > 0) setPreChatDone(true);
        if (res.conversation?.status === "resolved" || res.conversation?.resolvedAt) {
          setCsatResolved(true);
        } else if (res.conversation?.status === "open") {
          setCsatResolved(false);
        }
      }
    } catch {}
  }, []);

  useEffect(() => {
    let cancelled = false;
    let savedSid = "";
    let savedToken = "";
    let savedDone = !preChatEnabled;
    let savedContact: Record<string, string> = {};

    try {
      const raw = localStorage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw) as {
          visitorSessionId?: string;
          visitorToken?: string;
          preChatDone?: boolean;
          contact?: Record<string, string>;
        };
        savedSid = parsed.visitorSessionId ?? "";
        savedToken = parsed.visitorToken ?? "";
        if (typeof parsed.preChatDone === "boolean") savedDone = parsed.preChatDone;
        if (parsed.contact && typeof parsed.contact === "object") savedContact = parsed.contact;
      }
    } catch {}

    fetch("/api/public/livechat/init", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        widgetKey,
        visitorSessionId: savedSid || undefined,
        visitorToken: savedToken || undefined,
      }),
    })
      .then((r) => r.json())
      .then(
        async (res: {
          ok?: boolean;
          visitorSessionId?: string;
          visitorToken?: string;
          data?: { visitorSessionId?: string; visitorToken?: string };
          error?: string;
        }) => {
          if (cancelled) return;
          const sid = res?.data?.visitorSessionId ?? res?.visitorSessionId;
          const tok = res?.data?.visitorToken ?? res?.visitorToken;
          if (!res?.ok || !sid || !tok) {
            throw new Error(res?.error ?? "Gagal memulai sesi livechat");
          }
          setContactFields(savedContact);
          setTranscriptPhone(savedContact.phone ?? "");
          setPreChatDone(savedDone);
          setSessionId(sid);
          setVisitorToken(tok);
          persistSession(sid, tok, savedDone, savedContact);
          await fetchMessages(tok);
        },
      )
      .catch((e: unknown) => {
        if (!cancelled) setError(e instanceof Error ? e.message : "Gagal terhubung");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [widgetKey, preChatEnabled, storageKey, persistSession, fetchMessages]);

  useEffect(() => {
    if (!visitorToken || !sessionId || !wsBaseUrl) return;
    let ws: WebSocket | null = null;
    let closed = false;

    const cleanBase = wsBaseUrl.trim().replace(/\/+$/, "");
    const url = `${cleanBase}/ws/livechat?sessionKey=${encodeURIComponent(sessionId)}&token=${encodeURIComponent(visitorToken)}`;
    try {
      ws = new WebSocket(url);
      ws.onopen = () => {
        if (!closed) setWsConnected(true);
      };
      ws.onclose = () => {
        if (!closed) setWsConnected(false);
      };
      ws.onerror = () => {
        if (!closed) setWsConnected(false);
      };
      ws.onmessage = (ev) => {
        try {
          const parsed = JSON.parse(String(ev.data)) as {
            type?: string;
            payload?: ChatMessage;
          };
          if (parsed?.type === "message.created" && parsed.payload?.body) {
            const incoming = parsed.payload;
            setMessages((prev) => {
              const exists = prev.some(
                (m) =>
                  (incoming.messageId && m.messageId === incoming.messageId) ||
                  (m._optimistic && m.body === incoming.body && m.senderType === incoming.senderType),
              );
              if (exists) return prev;
              return [...prev, incoming];
            });
          }
        } catch {}
      };
    } catch {}

    return () => {
      closed = true;
      setWsConnected(false);
      try {
        ws?.close();
      } catch {}
    };
  }, [visitorToken, sessionId, wsBaseUrl]);

  useEffect(() => {
    if (!visitorToken || wsConnected) return;
    const timer = setInterval(() => {
      void fetchMessages(visitorToken);
    }, 5000);
    return () => clearInterval(timer);
  }, [visitorToken, wsConnected, fetchMessages]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const reduce =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    el.scrollTo({ top: el.scrollHeight, behavior: reduce ? "auto" : "smooth" });
  }, [messages.length]);

  useEffect(() => {
    const el = composerRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 100)}px`;
  }, [inputText]);

  async function sendMessage(text: string) {
    const trimmed = text.trim();
    if (!trimmed || !visitorToken || sending) return;
    setSending(true);
    setError("");
    setMessages((prev) => [
      ...prev,
      { body: trimmed, senderType: "contact", direction: "incoming", _optimistic: true },
    ]);
    setInputText("");

    try {
      const r = await fetch("/api/public/livechat/messages", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${visitorToken}`,
        },
        body: JSON.stringify({
          body: trimmed,
          name: contactFields.name || undefined,
          phone: contactFields.phone || undefined,
          email: contactFields.email || undefined,
        }),
      });
      const json = (await r.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        data?: { messageId?: string };
      };
      if (!r.ok || !json.ok) {
        throw new Error(json.error ?? "Gagal mengirim pesan");
      }
      if (json.data?.messageId) {
        setMessages((prev) =>
          prev.map((m) =>
            m._optimistic && m.body === trimmed
              ? { ...m, messageId: json.data?.messageId, _optimistic: false }
              : m,
          ),
        );
      }
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Gagal mengirim pesan");
    } finally {
      setSending(false);
    }
  }

  function handlePreChatSubmit(e: React.FormEvent) {
    e.preventDefault();
    setPreChatDone(true);
    if (contactFields.phone && !transcriptPhone) {
      setTranscriptPhone(contactFields.phone);
    }
    persistSession(sessionId, visitorToken, true, contactFields);
  }

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    if (!visitorToken || savingProfile) return;
    setSavingProfile(true);
    setError("");
    setProfileNotice("");
    try {
      const r = await fetch("/api/public/livechat/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${visitorToken}` },
        body: JSON.stringify({
          name: contactFields.name ?? "",
          email: contactFields.email ?? "",
          phone: contactFields.phone ?? "",
        }),
      });
      const json = (await r.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!r.ok || !json.ok) {
        throw new Error(json.error ?? "Gagal memperbarui identitas");
      }
      persistSession(sessionId, visitorToken, preChatDone, contactFields);
      if (contactFields.phone) setTranscriptPhone(contactFields.phone);
      setProfileNotice("Identitas berhasil diperbarui.");
      setTimeout(() => {
        setProfileNotice("");
        setShowProfile(false);
      }, 1200);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Gagal memperbarui identitas");
    } finally {
      setSavingProfile(false);
    }
  }

  async function handleEndChat(e: React.FormEvent) {
    e.preventDefault();
    if (!visitorToken || endingChat) return;
    setEndingChat(true);
    setError("");
    try {
      const targetPhone = (transcriptPhone || contactFields.phone || "").trim();
      const r = await fetch("/api/public/livechat/end", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${visitorToken}` },
        body: JSON.stringify({
          sendTranscript: sendTranscript && Boolean(targetPhone),
          whatsapp: targetPhone || undefined,
        }),
      });
      const json = (await r.json().catch(() => ({}))) as {
        ok?: boolean;
        transcriptSent?: boolean;
        transcriptError?: string;
        error?: string;
      };
      if (!r.ok || !json.ok) {
        throw new Error(json.error ?? "Gagal mengakhiri sesi livechat");
      }
      setChatEnded(true);
      setCsatResolved(true);
      setShowEndPanel(false);
      setShowProfile(false);
      if (sendTranscript && targetPhone) {
        setEndedNotice(
          json.transcriptSent
            ? `Sesi berakhir. Transkrip percakapan telah dikirim ke WhatsApp ${targetPhone}.`
            : `Sesi berakhir. Transkrip belum terkirim${json.transcriptError ? ` (${json.transcriptError})` : ""}.`,
        );
      } else {
        setEndedNotice("Sesi livechat telah berakhir. Terima kasih telah menghubungi kami!");
      }
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Gagal mengakhiri sesi livechat");
    } finally {
      setEndingChat(false);
    }
  }

  async function handleSubmitCsat(e: React.FormEvent) {
    e.preventDefault();
    if (!visitorToken || csatSubmitting || csatRating < 1) return;
    setCsatSubmitting(true);
    setCsatError("");
    try {
      const r = await fetch("/api/public/livechat/csat", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${visitorToken}` },
        body: JSON.stringify({ rating: csatRating, comment: csatComment || undefined }),
      });
      const json = (await r.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!r.ok || !json.ok) throw new Error(json.error ?? "Gagal mengirim penilaian");
      setCsatDone(true);
      if (!endedNotice) {
        setEndedNotice(
          csatResolved && !chatEnded
            ? "Terima kasih atas penilaian Anda! Percakapan ini telah selesai."
            : "Terima kasih atas penilaian Anda!",
        );
      }
    } catch (err: unknown) {
      setCsatError(err instanceof Error ? err.message : "Gagal mengirim penilaian");
    } finally {
      setCsatSubmitting(false);
    }
  }

  function handleStartNewSession() {
    try {
      localStorage.removeItem(storageKey);
    } catch {}
    window.location.reload();
  }

  const rows = lcBuildRows(messages);
  const isClosed = chatEnded || csatResolved;

  return (
    <div
      className="flex h-[100dvh] w-full flex-col items-center justify-center overflow-hidden bg-[#f4f6f8] sm:h-auto sm:min-h-[100dvh] sm:overflow-visible sm:p-6"
      style={{
        ...themeVars,
        backgroundImage:
          "radial-gradient(1100px 480px at 50% -8%, var(--lc-primary-soft), transparent 62%)",
      }}
    >
      <style>{`
        @keyframes lc-rise {
          from { opacity: 0; transform: translateY(8px); }
          to { opacity: 1; transform: translateY(0); }
        }
        @keyframes lc-pop {
          from { opacity: 0; transform: translateY(6px) scale(0.98); }
          to { opacity: 1; transform: translateY(0) scale(1); }
        }
        @keyframes lc-ping-soft {
          0%, 100% { opacity: 1; transform: scale(1); }
          50% { opacity: 0.45; transform: scale(0.82); }
        }
        .lc-rise { animation: lc-rise 0.26s cubic-bezier(0.22, 0.8, 0.26, 1) both; }
        .lc-pop { animation: lc-pop 0.2s ease-out both; }
        .lc-ping-soft { animation: lc-ping-soft 1.8s ease-in-out infinite; }
        .lc-hdr-btn { background-color: var(--lc-on-primary-soft); }
        .lc-hdr-btn:hover { background-color: var(--lc-on-primary-hover, var(--lc-on-primary-soft)); }
        .lc-hdr-btn:focus-visible {
          outline: 2px solid var(--lc-primary-ink);
          outline-offset: 2px;
        }
        .lc-chip:hover { background-color: var(--lc-primary-soft); }
        @media (prefers-reduced-motion: reduce) {
          .lc-rise, .lc-pop, .lc-ping-soft { animation: none !important; }
          .lc-hdr-btn, .lc-chip { transition: none !important; }
        }
      `}</style>

      <div className="flex h-full w-full flex-col overflow-hidden bg-white sm:h-[min(880px,calc(100dvh-48px))] sm:min-h-[560px] sm:max-w-3xl sm:rounded-2xl sm:shadow-[0_24px_70px_-30px_rgba(15,23,42,0.28)]">
        {/* Header */}
        <header
          className="relative flex shrink-0 items-center justify-between gap-3 px-4 py-3 sm:px-5 sm:py-4"
          style={{
            background:
              "radial-gradient(120% 160% at 100% 0%, rgba(255,255,255,0.18), transparent 45%), linear-gradient(135deg, var(--lc-primary), var(--lc-primary-dark))",
            color: "var(--lc-primary-ink)",
          }}
        >
          <div className="flex min-w-0 items-center gap-3">
            <span
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full font-display text-sm font-semibold"
              style={{
                backgroundColor: "var(--lc-on-primary-soft)",
                color: "var(--lc-primary-ink)",
              }}
              aria-hidden="true"
            >
              {monogram || <ChatsCircle size={20} weight="duotone" />}
            </span>
            <div className="min-w-0">
              <h1
                className="truncate font-display text-[15px] font-semibold leading-tight sm:text-base"
                style={{ whiteSpace: "nowrap" }}
              >
                {title}
              </h1>
              {greeting && (
                <p
                  className="mt-0.5 truncate text-xs leading-tight opacity-85"
                  style={{ whiteSpace: "nowrap" }}
                >
                  {greeting}
                </p>
              )}
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <span
              className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-[11px] font-semibold leading-none"
              style={{ backgroundColor: "var(--lc-on-primary-soft)" }}
              title={
                isClosed
                  ? "Percakapan selesai"
                  : wsConnected
                    ? "Terhubung real-time"
                    : "Sinkronisasi otomatis"
              }
              aria-label={
                isClosed
                  ? "Status: percakapan selesai"
                  : wsConnected
                    ? "Status: terhubung real-time"
                    : "Status: sinkronisasi otomatis"
              }
              role="status"
            >
              {isClosed ? (
                <CheckCircle size={13} weight="fill" aria-hidden="true" />
              ) : (
                <span
                  className={`h-1.5 w-1.5 rounded-full ${wsConnected ? "lc-ping-soft" : ""}`}
                  style={{ backgroundColor: "currentColor" }}
                  aria-hidden="true"
                />
              )}
              <span>{isClosed ? "Selesai" : wsConnected ? "Live" : "Online"}</span>
            </span>

            {preChatDone && !isClosed && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setShowProfile((p) => !p);
                    setShowEndPanel(false);
                  }}
                  title="Perbarui identitas (nama, email, no. WhatsApp)"
                  aria-label="Perbarui identitas"
                  className="lc-hdr-btn inline-flex h-10 min-w-10 items-center justify-center gap-1.5 rounded-full px-0 text-xs font-medium transition-colors sm:px-3"
                >
                  <UserCircle size={18} />
                  <span className="hidden sm:inline">Identitas</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowEndPanel((p) => !p);
                    setShowProfile(false);
                  }}
                  title="Akhiri sesi & kirim transkrip ke WhatsApp"
                  aria-label="Akhiri sesi dan kirim transkrip ke WhatsApp"
                  className="lc-hdr-btn inline-flex h-10 min-w-10 items-center justify-center gap-1.5 rounded-full px-0 text-xs font-medium transition-colors sm:px-3"
                >
                  <SignOut size={18} />
                  <span className="hidden sm:inline">Akhiri</span>
                </button>
              </>
            )}
          </div>
        </header>

        {showProfile && !isClosed && (
          <form
            onSubmit={handleSaveProfile}
            className="lc-rise shrink-0 border-b border-line bg-surface-2 p-4 sm:p-5"
          >
            <div className="mb-3 flex items-center justify-between gap-3">
              <p className="text-sm font-semibold text-fg">Perbarui Identitas Anda</p>
              <button
                type="button"
                onClick={() => setShowProfile(false)}
                title="Tutup"
                aria-label="Tutup panel identitas"
                className="inline-flex h-10 w-10 items-center justify-center rounded-full text-fg-muted transition-colors hover:bg-white hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--lc-primary-ring)]"
              >
                <X size={18} />
              </button>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <label
                  htmlFor="lc-profile-name"
                  className="mb-1 block text-[11px] font-semibold text-fg-muted"
                >
                  Nama Lengkap
                </label>
                <input
                  id="lc-profile-name"
                  type="text"
                  autoComplete="name"
                  placeholder="Nama Lengkap"
                  value={contactFields.name ?? ""}
                  onChange={(e) => setContactFields((p) => ({ ...p, name: e.target.value }))}
                  className={LC_PANEL_INPUT}
                />
              </div>
              <div>
                <label
                  htmlFor="lc-profile-email"
                  className="mb-1 block text-[11px] font-semibold text-fg-muted"
                >
                  Email
                </label>
                <input
                  id="lc-profile-email"
                  type="email"
                  autoComplete="email"
                  placeholder="Email"
                  value={contactFields.email ?? ""}
                  onChange={(e) => setContactFields((p) => ({ ...p, email: e.target.value }))}
                  className={LC_PANEL_INPUT}
                />
              </div>
              <div>
                <label
                  htmlFor="lc-profile-phone"
                  className="mb-1 block text-[11px] font-semibold text-fg-muted"
                >
                  No. Telepon / WhatsApp
                </label>
                <input
                  id="lc-profile-phone"
                  type="tel"
                  autoComplete="tel"
                  placeholder="No. Telepon / WhatsApp"
                  value={contactFields.phone ?? ""}
                  onChange={(e) => setContactFields((p) => ({ ...p, phone: e.target.value }))}
                  className={LC_PANEL_INPUT}
                />
              </div>
            </div>
            <div className="mt-3 flex items-center justify-between gap-2">
              <span className="text-[11px] text-emerald-700" role="status">
                {profileNotice}
              </span>
              <button
                type="submit"
                disabled={savingProfile}
                className="inline-flex h-10 items-center justify-center gap-1.5 rounded-full px-4 text-xs font-semibold transition-opacity hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--lc-primary-ring)] focus-visible:ring-offset-2"
                style={{ backgroundColor: "var(--lc-primary)", color: "var(--lc-primary-ink)" }}
              >
                <Check size={14} weight="bold" />
                {savingProfile ? "Menyimpan..." : "Simpan Identitas"}
              </button>
            </div>
          </form>
        )}

        {showEndPanel && !isClosed && (
          <form
            onSubmit={handleEndChat}
            className="lc-rise shrink-0 space-y-3 border-b border-line bg-surface-2 p-4 sm:p-5"
          >
            <div className="flex items-center justify-between gap-3">
              <p className="text-sm font-semibold text-fg">Akhiri Sesi Livechat</p>
              <button
                type="button"
                onClick={() => setShowEndPanel(false)}
                title="Tutup"
                aria-label="Tutup panel akhiri sesi"
                className="inline-flex h-10 w-10 items-center justify-center rounded-full text-fg-muted transition-colors hover:bg-white hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--lc-primary-ring)]"
              >
                <X size={18} />
              </button>
            </div>
            <label
              htmlFor="lc-end-transcript"
              className="flex items-center gap-2.5 text-xs font-medium text-fg-muted"
            >
              <input
                id="lc-end-transcript"
                type="checkbox"
                checked={sendTranscript}
                onChange={(e) => setSendTranscript(e.target.checked)}
                className="h-4 w-4"
                style={{ accentColor: "var(--lc-primary)" }}
              />
              <WhatsappLogo size={15} className="shrink-0 text-fg-faint" aria-hidden="true" />
              <span>Kirim transkrip percakapan ke WhatsApp</span>
            </label>
            {sendTranscript && (
              <div>
                <label
                  htmlFor="lc-end-whatsapp"
                  className="mb-1 block text-[11px] font-semibold text-fg-muted"
                >
                  Nomor WhatsApp tujuan transkrip
                </label>
                <input
                  id="lc-end-whatsapp"
                  type="tel"
                  required
                  autoComplete="tel"
                  placeholder="Contoh: 6281234567890"
                  value={transcriptPhone}
                  onChange={(e) => setTranscriptPhone(e.target.value)}
                  className={LC_PANEL_INPUT}
                />
              </div>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="submit"
                disabled={endingChat}
                className="inline-flex h-10 items-center justify-center gap-1.5 rounded-full bg-rose-600 px-4 text-xs font-semibold text-white transition-colors hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400 focus-visible:ring-offset-2"
              >
                {endingChat && <SpinnerGap size={14} className="animate-spin" />}
                {endingChat ? "Mengakhiri..." : "Konfirmasi Akhiri Chat"}
              </button>
            </div>
          </form>
        )}

        {error && (
          <div
            role="alert"
            className="flex shrink-0 items-start gap-2 border-b border-rose-200 bg-rose-50 px-4 py-2.5 text-xs leading-relaxed text-rose-700 sm:px-5"
          >
            <WarningCircle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
            <span className="min-w-0 break-words">{error}</span>
          </div>
        )}

        {/* Body */}
        <div
          ref={scrollRef}
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain bg-[#f8fafc]"
        >
          {loading ? (
            <div className="flex min-h-full flex-col items-center justify-center gap-3 px-5 py-10 text-center">
              <span
                className="flex h-12 w-12 items-center justify-center rounded-full"
                style={{ backgroundColor: "var(--lc-primary-soft)", color: "var(--lc-primary-dark)" }}
                aria-hidden="true"
              >
                <SpinnerGap size={24} className="animate-spin" />
              </span>
              <p className="text-xs text-fg-muted">Menyiapkan ruang chat...</p>
            </div>
          ) : !preChatDone ? (
            <div className="flex min-h-full items-center justify-center px-5 py-8 sm:px-8">
              <form onSubmit={handlePreChatSubmit} className="lc-rise mx-auto w-full max-w-md">
                <div className="mb-5 text-center">
                  <span
                    className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl font-display text-xl font-semibold"
                    style={{
                      backgroundColor: "var(--lc-primary-soft)",
                      color: "var(--lc-primary-dark)",
                    }}
                    aria-hidden="true"
                  >
                    {monogram || <ChatsCircle size={28} weight="duotone" />}
                  </span>
                  <h2 className="font-display text-xl font-semibold tracking-tight text-fg sm:text-2xl">
                    {greeting || "Mulai Percakapan"}
                  </h2>
                  <p className="mx-auto mt-2 max-w-sm text-sm leading-relaxed text-fg-muted">
                    Isi data singkat berikut agar tim kami dapat membantu Anda.
                  </p>
                </div>

                <div className="space-y-4">
                  {(preChatFields.length > 0 ? preChatFields : ["name"]).map((field) => {
                    const FieldIcon = field === "email" ? Envelope : field === "phone" ? Phone : User;
                    const fieldId = `lc-prechat-${field}`;
                    const fieldLabel = DEFAULT_PRECHAT_LABELS[field] ?? field;
                    const autoComplete = field === "email" ? "email" : field === "phone" ? "tel" : "name";
                    return (
                      <div key={field}>
                        <label
                          htmlFor={fieldId}
                          className="mb-1.5 block text-xs font-semibold text-fg"
                        >
                          {fieldLabel}
                          {field === "name" && (
                            <>
                              <span className="ml-0.5 text-rose-600" aria-hidden="true">
                                *
                              </span>
                              <span className="sr-only"> (wajib)</span>
                            </>
                          )}
                        </label>
                        <div className="relative">
                          <FieldIcon
                            size={17}
                            className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-fg-faint"
                            aria-hidden="true"
                          />
                          <input
                            id={fieldId}
                            type={field === "email" ? "email" : field === "phone" ? "tel" : "text"}
                            required={field === "name"}
                            autoComplete={autoComplete}
                            value={contactFields[field] ?? ""}
                            onChange={(e) =>
                              setContactFields((prev) => ({ ...prev, [field]: e.target.value }))
                            }
                            placeholder={fieldLabel}
                            className={LC_FIELD_INPUT}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>

                <button
                  type="submit"
                  className="mt-5 inline-flex h-11 w-full items-center justify-center gap-2 rounded-full px-5 text-sm font-semibold transition-[opacity,transform] hover:opacity-95 active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--lc-primary-ring)] focus-visible:ring-offset-2"
                  style={{ backgroundColor: "var(--lc-primary)", color: "var(--lc-primary-ink)" }}
                >
                  Mulai Chat
                  <ArrowRight size={16} weight="bold" />
                </button>
                <p className="mt-3 text-center text-[11px] leading-relaxed text-fg-faint">
                  Data Anda membantu tim kami menindaklanjuti percakapan ini.
                </p>
              </form>
            </div>
          ) : messages.length === 0 ? (
            <div className="flex min-h-full items-center justify-center px-5 py-10">
              <div className="lc-pop flex w-full max-w-md items-start gap-3">
                <span
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full font-display text-xs font-semibold"
                  style={{
                    backgroundColor: "var(--lc-primary-soft)",
                    color: "var(--lc-primary-dark)",
                  }}
                  aria-hidden="true"
                >
                  {monogram || <ChatsCircle size={18} weight="duotone" />}
                </span>
                <div className="min-w-0 flex-1 rounded-2xl rounded-tl-md border border-line bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
                  <p className="text-[11px] font-semibold text-fg-muted">Tim PintaSend</p>
                  {greeting && (
                    <p className="mt-1 whitespace-pre-wrap break-words text-sm leading-relaxed text-fg">
                      {greeting}
                    </p>
                  )}
                  <p className="mt-2.5 text-xs leading-relaxed text-fg-muted">
                    <span className="font-semibold text-fg">Tim kami siap membantu.</span> Ketik
                    pesan Anda di bawah untuk memulai.
                  </p>
                </div>
              </div>
            </div>
          ) : (
            <div className="px-4 py-4 sm:px-6 sm:py-5" aria-live="polite">
              {rows.map(({ m, key, isContact, senderLabel, grouped, showDay, dayText, timeText }) => (
                <div key={key}>
                  {showDay && (
                    <div className="my-3 flex items-center justify-center first:mt-0">
                      <span className="rounded-full border border-line bg-white px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-fg-faint">
                        {dayText}
                      </span>
                    </div>
                  )}
                  <div
                    className={`flex ${grouped ? "mt-1" : "mt-2.5"} ${
                      isContact ? "justify-end" : grouped ? "pl-9" : "items-end gap-2"
                    }`}
                  >
                    {!isContact && !grouped && (
                      <span
                        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-line bg-white font-display text-[11px] font-semibold"
                        style={{ color: "var(--lc-primary-dark)" }}
                        aria-hidden="true"
                      >
                        {(senderLabel || "T").trim().charAt(0).toUpperCase()}
                      </span>
                    )}
                    <div
                      className={`flex min-w-0 max-w-[78%] flex-col ${
                        isContact ? "items-end" : "items-start"
                      }`}
                    >
                      {!isContact && !grouped && (
                        <span className="mb-1 px-1 text-[11px] font-semibold text-fg-muted">
                          {senderLabel}
                        </span>
                      )}
                      <div
                        className={`lc-pop max-w-full break-words rounded-2xl px-3.5 py-2.5 text-sm shadow-[0_1px_2px_rgba(15,23,42,0.05)] ${
                          isContact
                            ? "rounded-br-md"
                            : "rounded-bl-md border border-line bg-white text-fg"
                        }`}
                        style={
                          isContact
                            ? {
                                backgroundColor: "var(--lc-primary)",
                                color: "var(--lc-primary-ink)",
                              }
                            : undefined
                        }
                      >
                        {m.mediaUrl && (
                          <div className="mb-2 overflow-hidden rounded-xl">
                            {m.type === "video" ? (
                              <video
                                src={m.mediaUrl}
                                controls
                                className="max-h-56 w-full rounded-xl"
                              />
                            ) : m.type === "document" ? (
                              <a
                                href={m.mediaUrl}
                                target="_blank"
                                rel="noreferrer"
                                download
                                className="inline-flex items-center gap-1.5 rounded-lg border border-current/20 px-3 py-1.5 text-xs font-medium underline-offset-2 hover:underline"
                              >
                                Unduh Lampiran
                              </a>
                            ) : (
                              <img
                                src={m.mediaUrl}
                                alt="Lampiran"
                                className="max-h-56 w-full rounded-xl object-contain"
                              />
                            )}
                          </div>
                        )}
                        <FormattedChatText text={m.body} />
                        {!isContact && m.buttons && m.buttons.length > 0 && (
                          <div className="mt-2.5 flex flex-wrap gap-1.5">
                            {m.buttons.map((btn) => (
                              <button
                                key={btn.id}
                                type="button"
                                onClick={() => void sendMessage(btn.label)}
                                className="lc-chip inline-flex min-h-9 items-center rounded-full border bg-white px-3 py-1 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--lc-primary-ring)]"
                                style={{
                                  borderColor: "var(--lc-primary)",
                                  color: "var(--lc-primary-dark)",
                                }}
                              >
                                {btn.label}
                              </button>
                            ))}
                          </div>
                        )}
                        {(m._optimistic || timeText) && (
                          <div
                            className={`mt-1.5 flex items-center gap-1.5 text-[10px] tabular-nums ${
                              isContact ? "justify-end" : "justify-start text-fg-faint"
                            }`}
                          >
                            {m._optimistic ? (
                              <span className="inline-flex items-center gap-1">
                                <SpinnerGap size={11} className="animate-spin" aria-hidden="true" />
                                Mengirim…
                              </span>
                            ) : (
                              <span>{timeText}</span>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Composer / CSAT / Ended */}
        {isClosed && !csatDone ? (
          <form
            onSubmit={handleSubmitCsat}
            className="lc-rise shrink-0 border-t border-line bg-white px-4 py-4 sm:px-5 sm:py-5"
          >
            <div className="mx-auto max-w-md space-y-3">
              <div className="text-center">
                <p className="font-display text-base font-semibold text-fg">
                  Bagaimana layanan kami?
                </p>
                <p className="mt-1 text-xs leading-relaxed text-fg-muted">
                  Beri penilaian 1–5 bintang untuk membantu kami meningkatkan layanan.
                </p>
              </div>
              <div
                className="flex items-center justify-center gap-1"
                role="group"
                aria-label="Penilaian bintang 1 sampai 5"
                onMouseLeave={() => setHoverRating(0)}
              >
                {[1, 2, 3, 4, 5].map((n) => {
                  const active = n <= activeStar;
                  return (
                    <button
                      key={n}
                      type="button"
                      onClick={() => setCsatRating(n)}
                      onMouseEnter={() => setHoverRating(n)}
                      onMouseLeave={() => setHoverRating(0)}
                      onFocus={() => setHoverRating(n)}
                      onBlur={() => setHoverRating(0)}
                      aria-label={`Nilai ${n} bintang`}
                      aria-pressed={csatRating >= n}
                      title={`${n} bintang`}
                      className="inline-flex h-11 w-11 items-center justify-center rounded-full transition-colors hover:bg-amber-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
                    >
                      <Star
                        size={26}
                        weight={active ? "fill" : "regular"}
                        color={active ? "#f59e0b" : "#94a3b8"}
                        aria-hidden="true"
                      />
                    </button>
                  );
                })}
              </div>
              <div>
                <label htmlFor="lc-csat-comment" className="sr-only">
                  Komentar opsional
                </label>
                <textarea
                  id="lc-csat-comment"
                  rows={2}
                  maxLength={1000}
                  value={csatComment}
                  onChange={(e) => setCsatComment(e.target.value)}
                  placeholder="Komentar opsional..."
                  className="w-full resize-none rounded-xl border border-line bg-[#f8fafc] px-3.5 py-2.5 text-sm text-fg placeholder:text-fg-faint focus:border-[color:var(--lc-primary)] focus:outline-none focus:ring-2 focus:ring-[color:var(--lc-primary-ring)]"
                />
              </div>
              {csatError && (
                <p role="alert" className="text-xs text-rose-600">
                  {csatError}
                </p>
              )}
              <div className="flex items-center justify-center gap-2">
                <button
                  type="submit"
                  disabled={csatRating < 1 || csatSubmitting}
                  className="inline-flex h-10 items-center justify-center gap-1.5 rounded-full px-5 text-xs font-semibold transition-opacity hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--lc-primary-ring)] focus-visible:ring-offset-2"
                  style={{ backgroundColor: "var(--lc-primary)", color: "var(--lc-primary-ink)" }}
                >
                  {csatSubmitting && <SpinnerGap size={14} className="animate-spin" />}
                  {csatSubmitting ? "Mengirim..." : "Kirim Penilaian"}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (!endedNotice) {
                      setEndedNotice(
                        "Percakapan ini telah selesai. Terima kasih telah menghubungi kami.",
                      );
                    }
                    setCsatDone(true);
                  }}
                  className="inline-flex h-10 items-center justify-center rounded-full border border-transparent px-4 text-xs font-medium text-fg-muted transition-colors hover:border-line hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--lc-primary-ring)]"
                >
                  Lewati
                </button>
              </div>
            </div>
          </form>
        ) : isClosed ? (
          <div className="lc-rise shrink-0 border-t border-line bg-white px-4 py-5 text-center sm:px-5">
            <div className="mx-auto flex max-w-sm flex-col items-center gap-3">
              <span
                className="flex h-12 w-12 items-center justify-center rounded-full"
                style={{ backgroundColor: "var(--lc-primary-soft)", color: "var(--lc-primary-dark)" }}
                aria-hidden="true"
              >
                <CheckCircle size={28} weight="fill" />
              </span>
              <p role="status" className="text-sm leading-relaxed text-fg">
                {endedNotice ||
                  "Sesi livechat telah berakhir. Terima kasih telah menghubungi kami."}
              </p>
              <button
                type="button"
                onClick={handleStartNewSession}
                className="inline-flex h-10 items-center justify-center rounded-full px-5 text-xs font-semibold transition-opacity hover:opacity-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--lc-primary-ring)] focus-visible:ring-offset-2"
                style={{ backgroundColor: "var(--lc-primary)", color: "var(--lc-primary-ink)" }}
              >
                Mulai Sesi Baru
              </button>
            </div>
          </div>
        ) : preChatDone ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void sendMessage(inputText);
            }}
            className="shrink-0 border-t border-line bg-white px-3.5 pb-3 pt-3 sm:px-5 sm:pt-3.5"
          >
            <div className="flex items-end gap-2">
              <label htmlFor="lc-composer" className="sr-only">
                Tulis pesan
              </label>
              <textarea
                id="lc-composer"
                ref={composerRef}
                rows={1}
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    void sendMessage(inputText);
                  }
                }}
                placeholder="Tulis pesan..."
                className="max-h-[100px] min-h-11 flex-1 resize-none overflow-y-auto rounded-xl border border-line bg-[#f8fafc] px-3.5 py-2.5 text-sm leading-5 text-fg placeholder:text-fg-faint transition-colors focus:border-[color:var(--lc-primary)] focus:outline-none focus:ring-2 focus:ring-[color:var(--lc-primary-ring)]"
              />
              <button
                type="submit"
                disabled={!inputText.trim() || sending || !visitorToken}
                aria-label="Kirim pesan"
                className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition-opacity hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--lc-primary-ring)] focus-visible:ring-offset-2"
                style={{ backgroundColor: "var(--lc-primary)", color: "var(--lc-primary-ink)" }}
              >
                {sending ? (
                  <SpinnerGap size={18} className="animate-spin" aria-hidden="true" />
                ) : (
                  <PaperPlaneTilt size={18} weight="fill" aria-hidden="true" />
                )}
                <span className="sr-only">Kirim pesan</span>
              </button>
            </div>
            <p className="mt-1.5 hidden px-1 text-[11px] text-fg-faint sm:block">
              Enter untuk mengirim · Shift+Enter baris baru
            </p>
          </form>
        ) : null}

        <footer className="flex shrink-0 items-center justify-center gap-1.5 border-t border-line-soft bg-white py-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] text-[10px] font-medium text-fg-faint sm:pb-2">
          <ChatsCircle size={12} weight="duotone" aria-hidden="true" />
          <span>Powered by PintaSend</span>
        </footer>
      </div>
    </div>
  );
}
