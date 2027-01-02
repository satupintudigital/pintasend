"use client";

import type { PointerEvent } from "react";

/**
 * Updates CSS custom properties (--mx, --my) for `.bk-spotlight` surfaces
 * without triggering React re-renders.
 */
export function handleSpotlightMove(e: PointerEvent<HTMLElement>) {
  const el = e.currentTarget;
  const rect = el.getBoundingClientRect();
  el.style.setProperty("--mx", `${e.clientX - rect.left}px`);
  el.style.setProperty("--my", `${e.clientY - rect.top}px`);
}
