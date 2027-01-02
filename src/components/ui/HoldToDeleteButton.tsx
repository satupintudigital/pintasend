"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { notify } from "@/lib/notify";
import { Button, type ButtonSize, type ButtonVariant } from "./Button";

export interface HoldToDeleteButtonProps {
  /** Dipanggil setelah tombol ditahan penuh. Boleh async. */
  onDelete: () => void | Promise<void>;
  children: ReactNode;
  /** Label aksesibilitas, mis. "Hapus kontak". */
  label: string;
  /** Lama tahan dalam milidetik. Default 800ms. */
  duration?: number;
  disabled?: boolean;
  variant?: ButtonVariant;
  size?: ButtonSize;
  className?: string;
}

const HINT_TEXT = "Tahan untuk hapus";
const HINT_LINGER_MS = 1400;
const GAP_PX = 8;
const VIEWPORT_MARGIN_PX = 12;

/**
 * Tombol hapus reusable dengan interaksi hold-to-delete:
 * - Saat ditekan/klik, muncul label "Tahan untuk hapus" sehingga pengguna
 *   langsung tahu cara memakainya (bukan lewat tooltip hover).
 * - Tahan pointer / Spasi / Enter selama `duration` untuk menghapus.
 * - Lepas sebelum selesai = batal, progress kembali ke nol; label tetap
 *   tampil sebentar agar petunjuknya terbaca.
 * - Menampilkan progress fill di dalam tombol selama ditahan.
 */
export function HoldToDeleteButton({
  onDelete,
  children,
  label,
  duration = 800,
  disabled = false,
  variant = "ghost",
  size = "icon",
  className = "",
}: HoldToDeleteButtonProps) {
  const [progress, setProgress] = useState(0);
  const [holding, setHolding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [hintVisible, setHintVisible] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number } | null>(null);

  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const hintRef = useRef<HTMLSpanElement | null>(null);
  const activeRef = useRef(false);
  const finishedRef = useRef(false);
  const rafRef = useRef<number | null>(null);
  const startRef = useRef(0);
  const hintTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearHintTimer = useCallback(() => {
    if (hintTimerRef.current !== null) {
      clearTimeout(hintTimerRef.current);
      hintTimerRef.current = null;
    }
  }, []);

  const scheduleHintHide = useCallback(
    (delay: number) => {
      clearHintTimer();
      hintTimerRef.current = setTimeout(() => {
        hintTimerRef.current = null;
        setHintVisible(false);
      }, delay);
    },
    [clearHintTimer],
  );

  const stopLoop = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  }, []);

  const updatePosition = useCallback(() => {
    const button = buttonRef.current;
    const hint = hintRef.current;
    if (!button || !hint) return;

    const br = button.getBoundingClientRect();
    const hp = hint.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    // Utamakan di atas tombol; pindah ke bawah bila tidak ada ruang.
    let top = br.top - hp.height - GAP_PX;
    if (top < VIEWPORT_MARGIN_PX) {
      top = br.bottom + GAP_PX;
    }
    if (top + hp.height > vh - VIEWPORT_MARGIN_PX) {
      top = br.top - hp.height - GAP_PX;
    }
    let left = br.left + br.width / 2 - hp.width / 2;

    left = Math.max(VIEWPORT_MARGIN_PX, Math.min(vw - hp.width - VIEWPORT_MARGIN_PX, left));
    top = Math.max(VIEWPORT_MARGIN_PX, Math.min(vh - hp.height - VIEWPORT_MARGIN_PX, top));

    setCoords({ top, left });
  }, []);

  useLayoutEffect(() => {
    if (!hintVisible) return;
    updatePosition();
  }, [hintVisible, holding, busy, updatePosition]);

  useEffect(() => {
    if (!hintVisible) return;
    const onScrollOrResize = () => updatePosition();
    window.addEventListener("scroll", onScrollOrResize, true);
    window.addEventListener("resize", onScrollOrResize);
    return () => {
      window.removeEventListener("scroll", onScrollOrResize, true);
      window.removeEventListener("resize", onScrollOrResize);
    };
  }, [hintVisible, updatePosition]);

  const cancelHold = useCallback(
    (linger = true) => {
      if (!activeRef.current) return;
      activeRef.current = false;
      finishedRef.current = false;
      stopLoop();
      setHolding(false);
      setProgress(0);
      if (linger) {
        scheduleHintHide(HINT_LINGER_MS);
      } else {
        clearHintTimer();
        setHintVisible(false);
      }
    },
    [clearHintTimer, scheduleHintHide, stopLoop],
  );

  const finishHold = useCallback(async () => {
    if (!activeRef.current || finishedRef.current) return;
    finishedRef.current = true;
    activeRef.current = false;
    stopLoop();
    clearHintTimer();
    setHolding(false);
    setProgress(1);
    setHintVisible(true);
    setBusy(true);
    try {
      await onDelete();
    } catch (err) {
      notify.error(
        err instanceof Error && err.message.trim() ? err.message : "Gagal menghapus data.",
      );
    } finally {
      setBusy(false);
      setProgress(0);
      clearHintTimer();
      setHintVisible(false);
    }
  }, [clearHintTimer, onDelete, stopLoop]);

  const startHold = useCallback(() => {
    if (disabled || busy || activeRef.current) return;
    activeRef.current = true;
    finishedRef.current = false;
    clearHintTimer();
    setHintVisible(true);
    startRef.current = performance.now();
    setHolding(true);
    setProgress(0);

    const tick = (now: number) => {
      if (!activeRef.current) return;
      const ratio = Math.min(1, (now - startRef.current) / Math.max(1, duration));
      setProgress(ratio);
      if (ratio >= 1) {
        void finishHold();
        return;
      }
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
  }, [busy, clearHintTimer, disabled, duration, finishHold]);

  useEffect(() => {
    return () => {
      stopLoop();
      clearHintTimer();
    };
  }, [clearHintTimer, stopLoop]);

  // Batalkan bila window kehilangan fokus / pointer dilepas di luar tombol.
  useEffect(() => {
    if (!holding) return;
    const handleRelease = () => cancelHold(false);
    const handleBlur = () => cancelHold(false);
    window.addEventListener("blur", handleBlur);
    window.addEventListener("pointerup", handleRelease);
    window.addEventListener("pointercancel", handleRelease);
    return () => {
      window.removeEventListener("blur", handleBlur);
      window.removeEventListener("pointerup", handleRelease);
      window.removeEventListener("pointercancel", handleRelease);
    };
  }, [holding, cancelHold]);

  const handlePointerDown = (event: PointerEvent<HTMLButtonElement>) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    if (disabled || busy) return;
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Pointer capture dapat gagal pada sebagian browser; tetap lanjut.
    }
    startHold();
  };

  const handlePointerUp = (event: PointerEvent<HTMLButtonElement>) => {
    // Batalkan dulu (dengan label yang tetap terlihat sesaat), baru lepas
    // pointer capture agar event lostpointercapture tidak menyembunyikan label.
    cancelHold(true);
    try {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
    } catch {
      // abaikan
    }
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key !== " " && event.key !== "Enter") return;
    event.preventDefault();
    if (event.repeat) return;
    startHold();
  };

  const handleKeyUp = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key !== " " && event.key !== "Enter") return;
    event.preventDefault();
    cancelHold(true);
  };

  const percent = Math.round(progress * 100);
  const isDisabled = disabled || busy;
  const hintText = busy ? "Menghapus…" : HINT_TEXT;

  return (
    <>
      <Button
        ref={buttonRef}
        type="button"
        variant={variant}
        size={size}
        disabled={isDisabled}
        loading={busy}
        aria-label={label}
        data-holding={holding || undefined}
        className={`relative select-none overflow-hidden touch-none ${
          holding ? "ring-2 ring-rose-400/60" : ""
        } ${className}`}
        onPointerDown={handlePointerDown}
        onPointerUp={handlePointerUp}
        onPointerCancel={() => cancelHold(false)}
        onPointerLeave={() => cancelHold(false)}
        onLostPointerCapture={() => cancelHold(false)}
        onKeyDown={handleKeyDown}
        onKeyUp={handleKeyUp}
        onBlur={() => cancelHold(false)}
        onContextMenu={(event) => event.preventDefault()}
        onDragStart={(event) => event.preventDefault()}
      >
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-0 bg-rose-600/25 transition-[width] duration-75 ease-linear"
          style={{ width: `${percent}%` }}
        />
        <span className="relative z-10 inline-flex items-center justify-center gap-1.5">
          {children}
        </span>
        <span className="sr-only" role="status" aria-live="polite">
          {busy
            ? "Menghapus…"
            : holding
              ? "Tahan untuk menghapus, lepas untuk batal"
              : hintVisible
                ? "Tahan tombol untuk menghapus."
                : ""}
        </span>
      </Button>
      {hintVisible && typeof document !== "undefined"
        ? createPortal(
            <span
              ref={hintRef}
              aria-hidden="true"
              style={
                coords
                  ? { top: `${coords.top}px`, left: `${coords.left}px`, visibility: "visible" }
                  : { top: "-9999px", left: "-9999px", visibility: "hidden" }
              }
              className="pointer-events-none fixed z-[100] w-max max-w-xs rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1.5 text-xs font-medium leading-snug text-white shadow-lg"
            >
              {hintText}
            </span>,
            document.body,
          )
        : null}
    </>
  );
}
