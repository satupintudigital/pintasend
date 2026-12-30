"use client";

import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";

export type TooltipSide = "top" | "bottom" | "left" | "right";

export interface TooltipProps {
  content: ReactNode;
  children: ReactNode;
  side?: TooltipSide;
}

const GAP_PX = 8;
const VIEWPORT_MARGIN_PX = 12;

export function Tooltip({ content, children, side = "top" }: TooltipProps) {
  const id = useId();
  const triggerRef = useRef<HTMLSpanElement | null>(null);
  const tipRef = useRef<HTMLSpanElement | null>(null);
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number } | null>(null);

  const updatePosition = useCallback(() => {
    const trigger = triggerRef.current;
    const tip = tipRef.current;
    if (!trigger || !tip) return;

    const tr = trigger.getBoundingClientRect();
    const tp = tip.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    let top = 0;
    let left = 0;

    if (side === "right") {
      top = tr.top + tr.height / 2 - tp.height / 2;
      left = tr.right + GAP_PX;
      if (left + tp.width > vw - VIEWPORT_MARGIN_PX) {
        left = tr.left - tp.width - GAP_PX;
      }
    } else if (side === "left") {
      top = tr.top + tr.height / 2 - tp.height / 2;
      left = tr.left - tp.width - GAP_PX;
      if (left < VIEWPORT_MARGIN_PX) {
        left = tr.right + GAP_PX;
      }
    } else if (side === "bottom") {
      top = tr.bottom + GAP_PX;
      left = tr.left + tr.width / 2 - tp.width / 2;
      if (top + tp.height > vh - VIEWPORT_MARGIN_PX) {
        top = tr.top - tp.height - GAP_PX;
      }
    } else {
      top = tr.top - tp.height - GAP_PX;
      left = tr.left + tr.width / 2 - tp.width / 2;
      if (top < VIEWPORT_MARGIN_PX) {
        top = tr.bottom + GAP_PX;
      }
    }

    // Clamp agar tidak pernah terpotong tepi layar maupun scroll container.
    left = Math.max(VIEWPORT_MARGIN_PX, Math.min(vw - tp.width - VIEWPORT_MARGIN_PX, left));
    top = Math.max(VIEWPORT_MARGIN_PX, Math.min(vh - tp.height - VIEWPORT_MARGIN_PX, top));

    setCoords({ top, left });
  }, [side]);

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
  }, [open, content, updatePosition]);

  useEffect(() => {
    if (!open) return;
    const onScrollOrResize = () => updatePosition();
    window.addEventListener("scroll", onScrollOrResize, true);
    window.addEventListener("resize", onScrollOrResize);
    return () => {
      window.removeEventListener("scroll", onScrollOrResize, true);
      window.removeEventListener("resize", onScrollOrResize);
    };
  }, [open, updatePosition]);

  return (
    <span
      ref={triggerRef}
      className="inline-flex"
      aria-describedby={open ? id : undefined}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
      onFocus={() => setOpen(true)}
      onBlur={() => setOpen(false)}
    >
      {children}
      {open && typeof document !== "undefined"
        ? createPortal(
            <span
              ref={tipRef}
              id={id}
              role="tooltip"
              style={
                coords
                  ? { top: `${coords.top}px`, left: `${coords.left}px`, visibility: "visible" }
                  : { top: "-9999px", left: "-9999px", visibility: "hidden" }
              }
              className="pointer-events-none fixed z-[100] w-max max-w-xs rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1.5 text-xs font-medium leading-snug text-white shadow-lg"
            >
              {content}
            </span>,
            document.body,
          )
        : null}
    </span>
  );
}
