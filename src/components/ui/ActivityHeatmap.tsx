"use client";

import { useMemo, useState } from "react";

export interface HeatmapDay {
  isoDate: string;
  label: string;
  count: number;
  incoming?: number;
  outgoing?: number;
}

export interface ActivityHeatmapProps {
  data: HeatmapDay[];
  title?: string;
  subtitle?: string;
  unitLabel?: string;
  className?: string;
}

function getIntensityClass(count: number, maxCount: number): string {
  if (count <= 0 || maxCount <= 0) return "bg-surface-2 border-line/60";
  const ratio = count / maxCount;
  if (ratio <= 0.25) return "bg-emerald-100 border-emerald-200/80";
  if (ratio <= 0.5) return "bg-emerald-300 border-emerald-400/70";
  if (ratio <= 0.75) return "bg-emerald-500 border-emerald-600/60";
  return "bg-emerald-700 border-emerald-800/60";
}

export function ActivityHeatmap({
  data,
  title = "Heatmap Aktivitas",
  subtitle,
  unitLabel = "pesan",
  className = "",
}: ActivityHeatmapProps) {
  const [hovered, setHovered] = useState<{ day: HeatmapDay; index: number } | null>(null);

  const { maxCount, totalCount, activeDays } = useMemo(() => {
    let max = 0;
    let total = 0;
    let active = 0;
    for (const d of data) {
      if (d.count > max) max = d.count;
      total += d.count;
      if (d.count > 0) active += 1;
    }
    return { maxCount: max, totalCount: total, activeDays: active };
  }, [data]);

  const cols = useMemo(() => {
    // Group into columns of 7 days (oldest → newest)
    const chunks: HeatmapDay[][] = [];
    for (let i = 0; i < data.length; i += 7) {
      chunks.push(data.slice(i, i + 7));
    }
    return chunks;
  }, [data]);

  return (
    <div
      className={`rounded-2xl border border-line bg-surface p-5 md:p-6 ${className}`}
      onMouseLeave={() => setHovered(null)}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-base font-semibold text-fg">{title}</h2>
          <p className="mt-0.5 text-xs text-fg-muted">
            {subtitle ??
              `${totalCount.toLocaleString("id-ID")} ${unitLabel} · ${activeDays} dari ${data.length} hari aktif`}
          </p>
        </div>

        <div className="flex items-center gap-1.5 text-[11px] text-fg-faint">
          <span>Rendah</span>
          <span className="h-3 w-3 rounded-[4px] border border-line/60 bg-surface-2" />
          <span className="h-3 w-3 rounded-[4px] border border-emerald-200/80 bg-emerald-100" />
          <span className="h-3 w-3 rounded-[4px] border border-emerald-400/70 bg-emerald-300" />
          <span className="h-3 w-3 rounded-[4px] border border-emerald-600/60 bg-emerald-500" />
          <span className="h-3 w-3 rounded-[4px] border border-emerald-800/60 bg-emerald-700" />
          <span>Tinggi</span>
        </div>
      </div>

      <div className="relative mt-5 overflow-x-auto pb-1">
        <div className="flex min-w-max gap-1.5">
          {cols.map((week, wIdx) => (
            <div key={wIdx} className="flex flex-col gap-1.5">
              {week.map((day, dIdx) => {
                const flatIdx = wIdx * 7 + dIdx;
                const isActive = hovered?.index === flatIdx;
                return (
                  <button
                    key={day.isoDate}
                    type="button"
                    aria-label={`${day.label}: ${day.count.toLocaleString("id-ID")} ${unitLabel}`}
                    onMouseEnter={() => setHovered({ day, index: flatIdx })}
                    onFocus={() => setHovered({ day, index: flatIdx })}
                    onBlur={() => setHovered(null)}
                    className={`h-4 w-4 rounded-[4px] border transition-transform duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-1 sm:h-4.5 sm:w-4.5 ${getIntensityClass(
                      day.count,
                      maxCount,
                    )} ${isActive ? "scale-125 ring-2 ring-accent/40 z-10" : "hover:scale-110"}`}
                  />
                );
              })}
            </div>
          ))}
        </div>
      </div>

      {/* Live readout bar (avoids clipping inside overflow-x-auto) */}
      <div className="mt-3 flex min-h-6 flex-wrap items-center justify-between gap-2 border-t border-line-soft pt-3 text-xs">
        {hovered ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-fg">
            <span className="font-semibold">{hovered.day.label}</span>
            <span className="bk-tabular font-mono text-emerald-700">
              {hovered.day.count.toLocaleString("id-ID")} {unitLabel}
            </span>
            {(hovered.day.outgoing !== undefined || hovered.day.incoming !== undefined) && (
              <span className="bk-tabular text-fg-muted">
                Keluar: {(hovered.day.outgoing ?? 0).toLocaleString("id-ID")} · Masuk:{" "}
                {(hovered.day.incoming ?? 0).toLocaleString("id-ID")}
              </span>
            )}
          </div>
        ) : (
          <span className="text-fg-faint">
            Arahkan kursor ke kotak tanggal untuk melihat detail aktivitas harian.
          </span>
        )}
        <span className="bk-tabular font-mono text-[11px] text-fg-faint">
          Puncak: {maxCount.toLocaleString("id-ID")} {unitLabel}/hari
        </span>
      </div>
    </div>
  );
}
