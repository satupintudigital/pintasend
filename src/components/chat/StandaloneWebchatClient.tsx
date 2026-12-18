"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Check,
  EnvelopeSimple,
  PaperPlaneTilt,
  SignOut,
  SpinnerGap,
  UserCircle,
  WifiHigh,
  WifiSlash,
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
  const [transcriptEmail, setTranscriptEmail] = useState("");
  const [endingChat, setEndingChat] = useState(false);
  const [chatEnded, setChatEnded] = useState(false);
  const [endedNotice, setEndedNotice] = useState("");
  const [csatResolved, setCsatResolved] = useState(false);
  const [csatRating, setCsatRating] = useState(0);
  const [csatComment, setCsatComment] = useState("");
  const [csatSubmitting, setCsatSubmitting] = useState(false);
  const [csatDone, setCsatDone] = useState(false);
  const [csatError, setCsatError] = useState("");
  const endRef = useRef<HTMLDivElement | null>(null);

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
          setTranscriptEmail(savedContact.email ?? "");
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
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length]);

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
    if (contactFields.email && !transcriptEmail) {
      setTranscriptEmail(contactFields.email);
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
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${visitorToken}`,
        },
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
      if (contactFields.email) setTranscriptEmail(contactFields.email);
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
      const targetEmail = (transcriptEmail || contactFields.email || "").trim();
      const r = await fetch("/api/public/livechat/end", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${visitorToken}`,
        },
        body: JSON.stringify({
          sendTranscript: sendTranscript && Boolean(targetEmail),
          email: targetEmail || undefined,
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
      if (sendTranscript && targetEmail) {
        setEndedNotice(
          json.transcriptSent
            ? `Sesi berakhir. Transkrip percakapan telah dikirim ke ${targetEmail}.`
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
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${visitorToken}`,
        },
        body: JSON.stringify({ rating: csatRating, comment: csatComment || undefined }),
      });
      const json = (await r.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!r.ok || !json.ok) throw new Error(json.error ?? "Gagal mengirim penilaian");
      setCsatDone(true);
      if (!endedNotice) setEndedNotice("Terima kasih atas penilaian Anda!");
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

  return (
    <div className="flex h-[100dvh] w-full flex-col bg-ink-2 sm:p-6">
      <div className="mx-auto flex h-full w-full max-w-2xl flex-col overflow-hidden bg-surface sm:rounded-2xl sm:border sm:border-line sm:shadow-xl">
        {/* Header */}
        <header
          className="flex shrink-0 items-center justify-between gap-3 px-5 py-4 text-white"
          style={{ backgroundColor: primaryColor }}
        >
          <div className="min-w-0">
            <h1 className="truncate font-display text-base font-semibold">{title}</h1>
            <p className="truncate text-xs opacity-90">{greeting}</p>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {preChatDone && !chatEnded && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setShowProfile((p) => !p);
                    setShowEndPanel(false);
                  }}
                  title="Perbarui identitas (nama, email, no. WhatsApp)"
                  className="inline-flex items-center gap-1 rounded-full bg-white/15 px-2.5 py-1 text-[11px] font-medium text-white transition-colors hover:bg-white/25"
                >
                  <UserCircle size={13} />
                  <span className="hidden sm:inline">Identitas</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowEndPanel((p) => !p);
                    setShowProfile(false);
                  }}
                  title="Akhiri sesi & kirim transkrip ke email"
                  className="inline-flex items-center gap-1 rounded-full bg-white/15 px-2.5 py-1 text-[11px] font-medium text-white transition-colors hover:bg-rose-500/80"
                >
                  <SignOut size={13} />
                  <span className="hidden sm:inline">Akhiri</span>
                </button>
              </>
            )}
            <span
              className="inline-flex shrink-0 items-center gap-1 rounded-full bg-white/15 px-2.5 py-1 font-mono text-[10px] font-medium"
              title={wsConnected ? "Terhubung real-time" : "Sinkronisasi otomatis"}
            >
              {wsConnected ? <WifiHigh size={12} /> : <WifiSlash size={12} />}
              {wsConnected ? "Live" : "Online"}
            </span>
          </div>
        </header>

        {showProfile && !chatEnded && (
          <form
            onSubmit={handleSaveProfile}
            className="shrink-0 space-y-2.5 border-b border-line bg-surface p-4"
          >
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold text-fg">Perbarui Identitas Anda</p>
              <button
                type="button"
                onClick={() => setShowProfile(false)}
                className="text-xs text-fg-faint hover:text-fg"
              >
                Tutup
              </button>
            </div>
            <div className="grid gap-2 sm:grid-cols-3">
              <input
                type="text"
                placeholder="Nama Lengkap"
                value={contactFields.name ?? ""}
                onChange={(e) => setContactFields((p) => ({ ...p, name: e.target.value }))}
                className="rounded-lg border border-line bg-ink-2 px-3 py-1.5 text-xs text-fg focus:border-accent focus:outline-none"
              />
              <input
                type="email"
                placeholder="Email"
                value={contactFields.email ?? ""}
                onChange={(e) => setContactFields((p) => ({ ...p, email: e.target.value }))}
                className="rounded-lg border border-line bg-ink-2 px-3 py-1.5 text-xs text-fg focus:border-accent focus:outline-none"
              />
              <input
                type="tel"
                placeholder="No. Telepon / WhatsApp"
                value={contactFields.phone ?? ""}
                onChange={(e) => setContactFields((p) => ({ ...p, phone: e.target.value }))}
                className="rounded-lg border border-line bg-ink-2 px-3 py-1.5 text-xs text-fg focus:border-accent focus:outline-none"
              />
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] text-emerald-700">{profileNotice}</span>
              <button
                type="submit"
                disabled={savingProfile}
                className="inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
                style={{ backgroundColor: primaryColor }}
              >
                <Check size={12} weight="bold" />
                {savingProfile ? "Menyimpan..." : "Simpan Identitas"}
              </button>
            </div>
          </form>
        )}

        {showEndPanel && !chatEnded && (
          <form
            onSubmit={handleEndChat}
            className="shrink-0 space-y-2.5 border-b border-line bg-surface p-4"
          >
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold text-fg">Akhiri Sesi Livechat</p>
              <button
                type="button"
                onClick={() => setShowEndPanel(false)}
                className="text-xs text-fg-faint hover:text-fg"
              >
                Batal
              </button>
            </div>
            <label className="flex items-center gap-2 text-xs text-fg-muted">
              <input
                type="checkbox"
                checked={sendTranscript}
                onChange={(e) => setSendTranscript(e.target.checked)}
                className="accent-accent"
              />
              <EnvelopeSimple size={14} />
              Kirim transkrip percakapan ke email
            </label>
            {sendTranscript && (
              <input
                type="email"
                required
                placeholder="Masukkan alamat email tujuan transkrip"
                value={transcriptEmail}
                onChange={(e) => setTranscriptEmail(e.target.value)}
                className="w-full rounded-lg border border-line bg-ink-2 px-3 py-1.5 text-xs text-fg focus:border-accent focus:outline-none"
              />
            )}
            <div className="flex justify-end gap-2">
              <button
                type="submit"
                disabled={endingChat}
                className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
              >
                {endingChat ? "Mengakhiri..." : "Konfirmasi Akhiri Chat"}
              </button>
            </div>
          </form>
        )}

        {error && (
          <div className="shrink-0 border-b border-rose-200 bg-rose-50 px-4 py-2 text-xs text-rose-700">
            {error}
          </div>
        )}

        {/* Body */}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain bg-ink-2 p-4 sm:p-5">
          {loading ? (
            <div className="flex h-full items-center justify-center gap-2 text-xs text-fg-muted">
              <SpinnerGap size={18} className="animate-spin text-accent" />
              Menyiapkan ruang chat...
            </div>
          ) : !preChatDone ? (
            <form
              onSubmit={handlePreChatSubmit}
              className="mx-auto mt-6 max-w-sm space-y-3 rounded-2xl border border-line bg-surface p-5 shadow-xs"
            >
              <p className="text-sm font-semibold text-fg">Mulai Percakapan</p>
              <p className="text-xs text-fg-muted">
                Silakan isi data singkat di bawah sebelum mengirim pesan.
              </p>
              {(preChatFields.length > 0 ? preChatFields : ["name"]).map((field) => (
                <div key={field}>
                  <label className="mb-1 block text-xs font-medium text-fg-muted">
                    {DEFAULT_PRECHAT_LABELS[field] ?? field}
                  </label>
                  <input
                    type={field === "email" ? "email" : field === "phone" ? "tel" : "text"}
                    required={field === "name"}
                    value={contactFields[field] ?? ""}
                    onChange={(e) =>
                      setContactFields((prev) => ({ ...prev, [field]: e.target.value }))
                    }
                    placeholder={DEFAULT_PRECHAT_LABELS[field] ?? field}
                    className="w-full rounded-xl border border-line bg-ink-2 px-3 py-2 text-sm text-fg focus:border-accent focus:outline-none"
                  />
                </div>
              ))}
              <button
                type="submit"
                className="w-full rounded-xl py-2.5 text-sm font-semibold text-white transition-opacity hover:opacity-90"
                style={{ backgroundColor: primaryColor }}
              >
                Mulai Chat
              </button>
            </form>
          ) : messages.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center text-center text-xs text-fg-muted">
              <p className="max-w-xs leading-relaxed">{greeting}</p>
              <p className="mt-1 text-fg-faint">Ketik pesan Anda di bawah untuk memulai.</p>
            </div>
          ) : (
            <div className="space-y-3">
              {messages.map((m, idx) => {
                const isContact = m.senderType === "contact" || m.direction === "incoming";
                const senderLabel = m.senderType === "bot" ? "Auto-Reply Bot" : m.senderName;
                return (
                  <div
                    key={m.id || m.messageId || `m-${idx}`}
                    className={`flex flex-col ${isContact ? "items-end" : "items-start"}`}
                  >
                    <div
                      className={`max-w-[82%] rounded-2xl px-4 py-2.5 text-sm shadow-2xs ${
                        isContact
                          ? "rounded-br-sm text-white"
                          : "rounded-bl-sm border border-line bg-surface text-fg"
                      }`}
                      style={isContact ? { backgroundColor: primaryColor } : undefined}
                    >
                      {m.mediaUrl && (
                        <div className="mb-2 overflow-hidden rounded-xl">
                          {m.type === "video" ? (
                            <video src={m.mediaUrl} controls className="max-h-56 w-full rounded-xl" />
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
                              className="rounded-full border border-emerald-500/40 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700 transition-colors hover:bg-emerald-100"
                            >
                              {btn.label}
                            </button>
                          ))}
                        </div>
                      )}
                      {!isContact && senderLabel && (
                        <div className="mt-1 font-mono text-[10px] text-fg-faint">
                          — {senderLabel}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
              <div ref={endRef} />
            </div>
          )}
        </div>

        {/* Composer / Ended state / CSAT */}
        {(chatEnded || csatResolved) && !csatDone ? (
          <form
            onSubmit={handleSubmitCsat}
            className="shrink-0 space-y-3 border-t border-line bg-surface p-4"
          >
            <div className="text-center">
              <p className="text-sm font-semibold text-fg">Bagaimana layanan kami?</p>
              <p className="mt-0.5 text-xs text-fg-muted">
                Beri penilaian 1–5 bintang untuk membantu kami meningkatkan layanan.
              </p>
            </div>
            <div className="flex justify-center gap-1.5">
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setCsatRating(n)}
                  aria-label={`Nilai ${n} bintang`}
                  title={`${n} bintang`}
                  className={`rounded-lg px-1.5 text-2xl leading-none transition-transform hover:scale-110 ${
                    n <= csatRating ? "opacity-100" : "opacity-30"
                  }`}
                >
                  ★
                </button>
              ))}
            </div>
            <textarea
              rows={2}
              maxLength={1000}
              value={csatComment}
              onChange={(e) => setCsatComment(e.target.value)}
              placeholder="Komentar opsional..."
              className="w-full resize-none rounded-xl border border-line bg-ink-2 px-3 py-2 text-xs text-fg placeholder:text-fg-faint focus:border-accent focus:outline-none"
            />
            {csatError && <p className="text-xs text-rose-600">{csatError}</p>}
            <div className="flex justify-center gap-2">
              <button
                type="submit"
                disabled={csatRating < 1 || csatSubmitting}
                className="inline-flex items-center justify-center rounded-xl px-4 py-2 text-xs font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-50"
                style={{ backgroundColor: primaryColor }}
              >
                {csatSubmitting ? "Mengirim..." : "Kirim Penilaian"}
              </button>
              <button
                type="button"
                onClick={() => setCsatDone(true)}
                className="rounded-xl border border-line px-4 py-2 text-xs font-medium text-fg-muted hover:bg-surface-2"
              >
                Lewati
              </button>
            </div>
          </form>
        ) : chatEnded ? (
          <div className="shrink-0 space-y-2 border-t border-line bg-surface p-4 text-center">
            <p className="text-xs font-medium text-fg">{endedNotice}</p>
            <button
              type="button"
              onClick={handleStartNewSession}
              className="inline-flex items-center justify-center rounded-xl px-4 py-2 text-xs font-semibold text-white transition-opacity hover:opacity-90"
              style={{ backgroundColor: primaryColor }}
            >
              Mulai Sesi Baru
            </button>
          </div>
        ) : (
          preChatDone && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void sendMessage(inputText);
              }}
              className="flex shrink-0 items-end gap-2 border-t border-line bg-surface p-3.5"
            >
              <textarea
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
                className="min-h-[42px] max-h-28 flex-1 resize-none rounded-xl border border-line bg-ink-2 px-3.5 py-2.5 text-sm text-fg placeholder:text-fg-faint focus:border-accent focus:outline-none"
              />
              <button
                type="submit"
                disabled={!inputText.trim() || sending || !visitorToken}
                className="inline-flex h-[42px] shrink-0 items-center justify-center gap-1.5 rounded-xl px-4 text-sm font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-50"
                style={{ backgroundColor: primaryColor }}
              >
                {sending ? <SpinnerGap size={16} className="animate-spin" /> : <PaperPlaneTilt size={16} weight="fill" />}
                Kirim
              </button>
            </form>
          )
        )}

        <div className="shrink-0 border-t border-line-soft bg-surface py-1.5 text-center font-mono text-[10px] text-fg-faint">
          Powered by PintaSend
        </div>
      </div>
    </div>
  );
}
