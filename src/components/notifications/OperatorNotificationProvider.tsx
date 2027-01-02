"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { usePathname } from "next/navigation";
import { buildAgentWsUrl } from "@/components/inbox/inboxHelpers";
import {
  formatTitleWithWaitingCount,
  urlBase64ToUint8Array,
  type WaitingQueueItem,
} from "./notificationHelpers";

const SOUND_STORAGE_KEY = "pintasend.notif.sound";
const FALLBACK_POLL_MS = 30_000;
const WS_DEBOUNCE_MS = 300;
const SW_PATH = "/sw.js";

export interface OperatorNotificationContextValue {
  count: number;
  items: WaitingQueueItem[];
  loading: boolean;
  soundEnabled: boolean;
  toggleSound: () => void;
  pushSupported: boolean;
  pushAvailable: boolean;
  pushEnabled: boolean;
  pushBusy: boolean;
  pushError: string | null;
  togglePush: () => Promise<void>;
  isImpersonating: boolean;
  refresh: () => Promise<void>;
}

const DEFAULT_CONTEXT: OperatorNotificationContextValue = {
  count: 0,
  items: [],
  loading: false,
  soundEnabled: true,
  toggleSound: () => {},
  pushSupported: false,
  pushAvailable: false,
  pushEnabled: false,
  pushBusy: false,
  pushError: null,
  togglePush: async () => {},
  isImpersonating: false,
  refresh: async () => {},
};

const OperatorNotificationContext =
  createContext<OperatorNotificationContextValue>(DEFAULT_CONTEXT);

export function useOperatorNotifications(): OperatorNotificationContextValue {
  return useContext(OperatorNotificationContext);
}

function playNotificationChime() {
  if (typeof window === "undefined") return;
  try {
    const AudioCtx =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    const now = ctx.currentTime;
    osc.frequency.setValueAtTime(660, now);
    osc.frequency.exponentialRampToValueAtTime(880, now + 0.14);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(0.08, now + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.3);
    osc.onended = () => {
      void ctx.close().catch(() => {});
    };
  } catch {
    // Abaikan error AudioContext (mis. kebijakan autoplay browser)
  }
}

export interface OperatorNotificationProviderProps {
  tenantId: string;
  userId: string;
  isImpersonating?: boolean;
  children: ReactNode;
}

export function OperatorNotificationProvider({
  tenantId,
  userId,
  isImpersonating = false,
  children,
}: OperatorNotificationProviderProps) {
  const pathname = usePathname();
  const [count, setCount] = useState(0);
  const [items, setItems] = useState<WaitingQueueItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [pushSupported, setPushSupported] = useState(false);
  const [pushAvailable, setPushAvailable] = useState(false);
  const [pushEnabled, setPushEnabled] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const [pushError, setPushError] = useState<string | null>(null);
  const [wsConnected, setWsConnected] = useState(false);

  const prevCountRef = useRef<number | null>(null);
  const prevSigRef = useRef<string | null>(null);
  const soundEnabledRef = useRef(true);
  const vapidKeyRef = useRef<string | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    soundEnabledRef.current = soundEnabled;
  }, [soundEnabled]);

  // Baca preferensi suara dari localStorage & deteksi dukungan Push API di client.
  useEffect(() => {
    const timer = setTimeout(() => {
      if (!mountedRef.current) return;
      try {
        const saved = window.localStorage.getItem(SOUND_STORAGE_KEY);
        if (saved === "0") {
          soundEnabledRef.current = false;
          setSoundEnabled(false);
        }
      } catch {
        // Abaikan error localStorage
      }
      const supported =
        typeof window !== "undefined" &&
        "serviceWorker" in navigator &&
        "PushManager" in window &&
        "Notification" in window;
      setPushSupported(supported);
    }, 0);
    return () => clearTimeout(timer);
  }, []);

  const toggleSound = useCallback(() => {
    setSoundEnabled((prev) => {
      const next = !prev;
      soundEnabledRef.current = next;
      try {
        window.localStorage.setItem(SOUND_STORAGE_KEY, next ? "1" : "0");
      } catch {
        // Abaikan error localStorage
      }
      return next;
    });
  }, []);

  const fetchWaiting = useCallback(async () => {
    if (!tenantId || !userId) return;
    if (mountedRef.current) setLoading(true);
    try {
      const res = await fetch("/api/inbox/notifications/waiting", {
        cache: "no-store",
      });
      if (!res.ok) return;
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        data?: { count?: number; items?: WaitingQueueItem[] };
      } | null;
      if (!json?.ok || !json.data || !mountedRef.current) return;

      const nextCount = Number.isFinite(json.data.count) ? Math.max(0, Number(json.data.count)) : 0;
      const nextItems = Array.isArray(json.data.items) ? json.data.items : [];
      const nextSig = `${nextCount}|${nextItems
        .map((it) => `${it.conversationId}:${it.waitingSince ?? ""}:${it.intent ?? ""}`)
        .join(",")}`;

      if (
        prevCountRef.current !== null &&
        nextCount > prevCountRef.current &&
        soundEnabledRef.current
      ) {
        playNotificationChime();
      }

      const changed = prevSigRef.current !== null && prevSigRef.current !== nextSig;
      prevCountRef.current = nextCount;
      prevSigRef.current = nextSig;

      setCount(nextCount);
      setItems(nextItems);

      if (changed && typeof window !== "undefined") {
        window.dispatchEvent(
          new CustomEvent("pintasend:waiting-updated", {
            detail: { count: nextCount, items: nextItems },
          }),
        );
      }
    } catch {
      // Abaikan gangguan jaringan sementara
    } finally {
      if (mountedRef.current) setLoading(false);
    }
  }, [tenantId, userId]);

  // Fetch awal & saat tab kembali aktif.
  useEffect(() => {
    if (!tenantId || !userId) return;
    const initTimer = setTimeout(() => {
      void fetchWaiting();
    }, 0);

    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        void fetchWaiting();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      clearTimeout(initTimer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [tenantId, userId, fetchWaiting]);

  // Update judul tab browser dengan jumlah menunggu operator (single source of truth).
  useEffect(() => {
    if (typeof document === "undefined") return;
    const t = setTimeout(() => {
      document.title = formatTitleWithWaitingCount(document.title, count);
    }, 0);
    return () => clearTimeout(t);
  }, [count, pathname]);

  // Koneksi WebSocket realtime (debounced 300ms untuk event antrian/percakapan).
  useEffect(() => {
    if (!tenantId || !userId) return;
    let closed = false;
    let ws: WebSocket | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    let attempt = 0;

    function scheduleRefresh() {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        void fetchWaiting();
      }, WS_DEBOUNCE_MS);
    }

    function scheduleReconnect() {
      if (closed) return;
      const delay = Math.min(FALLBACK_POLL_MS, 1000 * 2 ** attempt);
      attempt += 1;
      reconnectTimer = setTimeout(() => {
        void connect();
      }, delay);
    }

    async function connect() {
      if (closed) return;
      try {
        const res = await fetch("/api/inbox/ws-token");
        const data = (await res.json().catch(() => null)) as {
          token?: string;
          tenantId?: string;
          wsUrl?: string | null;
        } | null;
        if (!res.ok || !data?.token || !data?.tenantId || closed) {
          if (!closed) setWsConnected(false);
          scheduleReconnect();
          return;
        }

        const baseWsUrl =
          data.wsUrl ?? process.env.NEXT_PUBLIC_REALTIME_WS_URL ?? null;
        const fullUrl = buildAgentWsUrl(baseWsUrl, data.tenantId, data.token, userId);
        if (!fullUrl || closed) {
          if (!closed) setWsConnected(false);
          scheduleReconnect();
          return;
        }

        ws = new WebSocket(fullUrl);
        ws.onopen = () => {
          if (closed) return;
          attempt = 0;
          setWsConnected(true);
        };
        ws.onclose = () => {
          if (closed) return;
          setWsConnected(false);
          scheduleReconnect();
        };
        ws.onerror = () => {
          if (closed) return;
          setWsConnected(false);
        };
        ws.onmessage = (event) => {
          if (closed) return;
          try {
            const msg = JSON.parse(String(event.data)) as { type?: string };
            if (
              msg.type === "waiting_queue.updated" ||
              msg.type === "conversation.updated"
            ) {
              scheduleRefresh();
            }
          } catch {
            // Abaikan frame non-JSON
          }
        };
      } catch {
        if (!closed) {
          setWsConnected(false);
          scheduleReconnect();
        }
      }
    }

    void connect();

    return () => {
      closed = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (debounceTimer) clearTimeout(debounceTimer);
      try {
        ws?.close();
      } catch {
        // Abaikan error close
      }
    };
  }, [tenantId, userId, fetchWaiting]);

  // Fallback polling 30 detik hanya saat WS tidak terhubung.
  useEffect(() => {
    if (!tenantId || !userId || wsConnected) return;
    const timer = setInterval(() => {
      void fetchWaiting();
    }, FALLBACK_POLL_MS);
    return () => clearInterval(timer);
  }, [tenantId, userId, wsConnected, fetchWaiting]);

  // Cek ketersediaan VAPID key & status langganan push (HANYA jika bukan mode impersonate).
  useEffect(() => {
    if (isImpersonating || !pushSupported || !tenantId || !userId) return;
    let cancelled = false;

    async function initPushState() {
      try {
        const res = await fetch("/api/inbox/push/vapid-key", { cache: "no-store" });
        const json = (await res.json().catch(() => null)) as {
          ok?: boolean;
          enabled?: boolean;
          publicKey?: string | null;
        } | null;
        if (!cancelled && json?.ok && json.enabled && json.publicKey) {
          vapidKeyRef.current = json.publicKey;
          setPushAvailable(true);
        } else if (!cancelled) {
          vapidKeyRef.current = null;
          setPushAvailable(false);
        }

        const reg = await navigator.serviceWorker.getRegistration(SW_PATH);
        const sub = reg ? await reg.pushManager.getSubscription() : null;
        if (!cancelled) setPushEnabled(Boolean(sub));
      } catch {
        if (!cancelled) {
          setPushAvailable(false);
          setPushEnabled(false);
        }
      }
    }

    void initPushState();
    return () => {
      cancelled = true;
    };
  }, [isImpersonating, pushSupported, tenantId, userId]);

  const togglePush = useCallback(async () => {
    if (isImpersonating || !pushSupported || !pushAvailable || pushBusy) return;
    setPushBusy(true);
    setPushError(null);

    try {
      if (pushEnabled) {
        const reg = await navigator.serviceWorker.getRegistration(SW_PATH);
        const sub = reg ? await reg.pushManager.getSubscription() : null;
        if (sub) {
          await fetch("/api/inbox/push/subscribe", {
            method: "DELETE",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ endpoint: sub.endpoint }),
          }).catch(() => {});
          await sub.unsubscribe().catch(() => {});
        }
        if (mountedRef.current) setPushEnabled(false);
        return;
      }

      const publicKey = vapidKeyRef.current;
      if (!publicKey) {
        throw new Error("Kunci notifikasi push belum tersedia.");
      }

      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        if (mountedRef.current) {
          setPushError("Izin notifikasi browser ditolak. Aktifkan melalui pengaturan browser.");
        }
        return;
      }

      const reg = await navigator.serviceWorker.register(SW_PATH, { scope: "/" });
      const activeReg = reg.active ? reg : await navigator.serviceWorker.ready;
      const existingSub = await activeReg.pushManager.getSubscription();
      const sub =
        existingSub ??
        (await activeReg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(publicKey),
        }));

      const payload = sub.toJSON();
      const res = await fetch("/api/inbox/push/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          endpoint: payload.endpoint,
          keys: payload.keys,
          userAgent: navigator.userAgent,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
      };
      if (!res.ok || !json.ok) {
        throw new Error(json.error ?? "Gagal mengaktifkan notifikasi browser.");
      }

      if (mountedRef.current) setPushEnabled(true);
    } catch (err) {
      if (mountedRef.current) {
        setPushError(
          err instanceof Error
            ? err.message
            : "Gagal mengubah status notifikasi browser.",
        );
      }
    } finally {
      if (mountedRef.current) setPushBusy(false);
    }
  }, [isImpersonating, pushSupported, pushAvailable, pushBusy, pushEnabled]);

  const value = useMemo<OperatorNotificationContextValue>(
    () => ({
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
      refresh: fetchWaiting,
    }),
    [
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
      fetchWaiting,
    ],
  );

  return (
    <OperatorNotificationContext.Provider value={value}>
      {children}
    </OperatorNotificationContext.Provider>
  );
}
