"use client";

import { useMemo, useState } from "react";
import {
  DAY_LABELS_ID,
  formatWibHourLabel,
  heatmapLevel,
} from "./insightsHelpers";

export interface HourlyHeatmapProps {
  volumeMatrix: number[][];
  handoffMatrix: number[][];
  peakHourInsight?: string;
}

type HeatmapMode = "volume" | "handoff";

const VOLUME_CELL_CLASSES: Record<0 | 1 | 2 | 3 | 4, string> = {
  0: "bg-surface-2 border-line/70 print:bg-white print:border-slate-300",
  1: "bg-emerald-100 border-emerald-200 print:bg-emerald-100 print:border-emerald-400",
  2: "bg-emerald-300 border-emerald-400 print:bg-emerald-300 print:border-emerald-500",
  3: "bg-emerald-500 border-emerald-600 print:bg-emerald-500 print:border-emerald-700",
  4: "bg-emerald-700 border-emerald-800 print:bg-emerald-700 print:border-emerald-900",
};

const HANDOFF_CELL_CLASSES: Record<0 | 1 | 2 | 3 | 4, string> = {
  0: "bg-surface-2 border-line/70 print:bg-white print:border-slate-300",
  1: "bg-amber-100 border-amber-200 print:bg-amber-100 print:border-amber-400",
  2: "bg-amber-300 border-amber-400 print:bg-amber-300 print:border-amber-500",
  3: "bg-orange-400 border-orange-500 print:bg-orange-400 print:border-orange-600",
  4: "bg-rose-600 border-rose-700 print:bg-rose-600 print:border-rose-800",
};

const HOURS = Array.from({ length: 24 }, (_, hour) => hour);

function normalizeMatrix(matrix: number[][]): number[][] {
  return Array.from({ length: 7 }, (_, dayIndex) =>
    HOURS.map((hour) => {
      const value = matrix[dayIndex]?.[hour];
      return typeof value === "number" && Number.isFinite(value) && value > 0
        ? value
        : 0;
    }),
  );
}

export function HourlyHeatmap({
  volumeMatrix,
  handoffMatrix,
  peakHourInsight,
}: HourlyHeatmapProps) {
  const [mode, setMode] = useState<HeatmapMode>("volume");
  const [activeCell, setActiveCell] = useState<{
    dayIndex: number;
    hour: number;
    count: number;
  } | null>(null);

  const normalizedVolume = useMemo(
    () => normalizeMatrix(volumeMatrix),
    [volumeMatrix],
  );
  const normalizedHandoff = useMemo(
    () => normalizeMatrix(handoffMatrix),
    [handoffMatrix],
  );

  const matrix = mode === "volume" ? normalizedVolume : normalizedHandoff;
  const colorClasses =
    mode === "volume" ? VOLUME_CELL_CLASSES : HANDOFF_CELL_CLASSES;
  const unitLabel = mode === "volume" ? "chat" : "handoff";

  const max = useMemo(() => {
    let highest = 0;
    for (const row of matrix) {
      for (const value of row) {
        if (value > highest) highest = value;
      }
    }
    return highest;
  }, [matrix]);

  const totalCount = useMemo(() => {
    let total = 0;
    for (const row of matrix) {
      for (const value of row) total += value;
    }
    return total;
  }, [matrix]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          className="inline-flex rounded-full border border-line bg-ink-2 p-1 print:hidden"
          role="group"
          aria-label="Mode heatmap"
        >
          <button
            type="button"
            aria-pressed={mode === "volume"}
            onClick={() => {
              setMode("volume");
              setActiveCell(null);
            }}
            className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors ${
              mode === "volume"
                ? "bg-accent text-accent-ink shadow-sm"
                : "text-fg-muted hover:text-fg"
            }`}
          >
            Volume Chat
          </button>
          <button
            type="button"
            aria-pressed={mode === "handoff"}
            onClick={() => {
              setMode("handoff");
              setActiveCell(null);
            }}
            className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors ${
              mode === "handoff"
                ? "bg-rose-600 text-white shadow-sm"
                : "text-fg-muted hover:text-fg"
            }`}
          >
            Antrean &amp; Handoff
          </button>
        </div>

        <div className="flex items-center gap-3 text-xs text-fg-muted">
          <span className="hidden font-semibold text-fg print:inline">
            Mode: {mode === "volume" ? "Volume Chat" : "Antrean & Handoff"}
          </span>
          <span className="bk-tabular">
            Total: <strong className="text-fg">{totalCount.toLocaleString("id-ID")}</strong> {unitLabel}
          </span>
          <div className="flex items-center gap-1" aria-hidden="true">
            <span className="text-[11px] text-fg-faint">Rendah</span>
            {([0, 1, 2, 3, 4] as const).map((level) => (
              <span
                key={level}
                className={`inline-block h-3 w-3 rounded-[3px] border ${colorClasses[level]}`}
              />
            ))}
            <span className="text-[11px] text-fg-faint">Tinggi</span>
          </div>
        </div>
      </div>

      <div className="overflow-x-auto pb-1">
        <div className="min-w-[680px]">
          <div
            className="grid items-center gap-1"
            style={{ gridTemplateColumns: "3rem repeat(24, minmax(0, 1fr))" }}
          >
            <div className="text-[10px] font-medium text-fg-faint">WIB</div>
            {HOURS.map((hour) => (
              <div
                key={hour}
                className="bk-tabular text-center font-mono text-[10px] text-fg-faint"
              >
                {String(hour).padStart(2, "0")}
              </div>
            ))}
          </div>

          <div
            className="mt-1 space-y-1"
            role="grid"
            aria-label={
              mode === "volume"
                ? "Heatmap volume chat 7 hari kali 24 jam WIB"
                : "Heatmap antrean dan handoff 7 hari kali 24 jam WIB"
            }
          >
            {DAY_LABELS_ID.map((dayLabel, dayIndex) => (
              <div
                key={dayLabel}
                role="row"
                className="grid items-center gap-1"
                style={{ gridTemplateColumns: "3rem repeat(24, minmax(0, 1fr))" }}
              >
                <div
                  role="rowheader"
                  className="text-xs font-medium text-fg-muted"
                >
                  {dayLabel}
                </div>
                {HOURS.map((hour) => {
                  const count = matrix[dayIndex]?.[hour] ?? 0;
                  const level = heatmapLevel(count, max);
                  const label = formatWibHourLabel(dayIndex, hour);
                  const isActive =
                    activeCell?.dayIndex === dayIndex &&
                    activeCell?.hour === hour;
                  return (
                    <button
                      key={hour}
                      type="button"
                      role="gridcell"
                      aria-label={`${label}: ${count} ${unitLabel}`}
                      title={`${label} — ${count} ${unitLabel}`}
                      onMouseEnter={() =>
                        setActiveCell({ dayIndex, hour, count })
                      }
                      onMouseLeave={() => setActiveCell(null)}
                      onFocus={() => setActiveCell({ dayIndex, hour, count })}
                      onBlur={() => setActiveCell(null)}
                      className={`aspect-square w-full rounded-[4px] border transition-transform hover:scale-110 focus-visible:z-10 focus-visible:scale-110 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent ${colorClasses[level]} ${
                        isActive ? "ring-2 ring-fg/40" : ""
                      }`}
                    />
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="flex min-h-[2rem] flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-ink-2 px-3 py-2 text-xs text-fg-muted print:border-slate-300 print:bg-white">
        {activeCell ? (
          <p className="bk-tabular font-medium text-fg">
            {formatWibHourLabel(activeCell.dayIndex, activeCell.hour)}:{" "}
            <span className="font-semibold">
              {activeCell.count.toLocaleString("id-ID")} {unitLabel}
            </span>
          </p>
        ) : (
          <p className="text-fg-faint print:hidden">
            Arahkan kursor atau fokus ke sel untuk melihat detail hari, jam WIB, dan jumlah {unitLabel}.
          </p>
        )}
        {max > 0 ? (
          <span className="bk-tabular text-[11px] text-fg-faint">
            Puncak slot: {max.toLocaleString("id-ID")} {unitLabel}
          </span>
        ) : null}
      </div>

      {peakHourInsight ? (
        <p className="rounded-xl border border-emerald-200/80 bg-emerald-50/50 px-3.5 py-2.5 text-xs leading-relaxed text-emerald-900 print:border-slate-300 print:bg-slate-50 print:text-slate-900">
          {peakHourInsight}
        </p>
      ) : null}
    </div>
  );
}
