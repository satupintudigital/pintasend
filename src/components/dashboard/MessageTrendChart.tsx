"use client";

import { useState } from "react";
import { FilterChips } from "@/components/ui/FilterChips";
import type { DayTrend } from "@/lib/dashboard";

type SeriesFilter = "all" | "outgoing" | "incoming";

const FILTER_OPTIONS: ReadonlyArray<{ value: SeriesFilter; label: string }> = [
  { value: "all", label: "Semua" },
  { value: "outgoing", label: "Keluar" },
  { value: "incoming", label: "Masuk" },
];

export function MessageTrendChart({ data }: { data: DayTrend[] }) {
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
  const [filter, setFilter] = useState<SeriesFilter>("all");

  const showOutgoing = filter === "all" || filter === "outgoing";
  const showIncoming = filter === "all" || filter === "incoming";

  const maxVal = Math.max(
    ...data.map((d) =>
      Math.max(showIncoming ? d.incoming : 0, showOutgoing ? d.outgoing : 0, 1),
    ),
    10,
  );
  const totalOutgoing = data.reduce((acc, d) => acc + d.outgoing, 0);
  const totalIncoming = data.reduce((acc, d) => acc + d.incoming, 0);

  return (
    <div className="flex h-full flex-col justify-between rounded-2xl border border-line bg-surface p-5 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-base font-semibold text-fg">
            Aktivitas Pesan (7 Hari)
          </h2>
          <p className="mt-0.5 text-xs text-fg-muted bk-tabular">
            Total {totalOutgoing.toLocaleString("id-ID")} keluar ·{" "}
            {totalIncoming.toLocaleString("id-ID")} masuk
          </p>
        </div>

        <FilterChips
          options={FILTER_OPTIONS}
          value={filter}
          onChange={setFilter}
          ariaLabel="Filter arah pesan"
          size="sm"
        />
      </div>

      {/* Legend */}
      <div className="mt-3 flex items-center gap-4 text-[11px] font-medium text-fg-muted">
        {showOutgoing && (
          <span className="flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-accent" /> Keluar
          </span>
        )}
        {showIncoming && (
          <span className="flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-sky-400" /> Masuk
          </span>
        )}
      </div>

      {/* Chart visualization */}
      <div className="mt-4 flex h-48 items-end gap-2 sm:gap-4">
        {data.map((item, idx) => {
          const outHeight = Math.max(4, (item.outgoing / maxVal) * 100);
          const inHeight = Math.max(4, (item.incoming / maxVal) * 100);
          const isHovered = hoveredIndex === idx;

          return (
            <div
              key={item.isoDate}
              className="group relative flex h-full flex-1 cursor-pointer flex-col items-center justify-end"
              onMouseEnter={() => setHoveredIndex(idx)}
              onMouseLeave={() => setHoveredIndex(null)}
            >
              {/* Tooltip */}
              {isHovered && (
                <div className="pointer-events-none absolute -top-12 z-20 whitespace-nowrap rounded-lg border border-line bg-surface px-2.5 py-1.5 text-[11px] shadow-lg shadow-fg/10">
                  <p className="font-semibold text-fg">{item.date}</p>
                  {showOutgoing && (
                    <p className="bk-tabular text-emerald-700">
                      Keluar: {item.outgoing.toLocaleString("id-ID")}
                    </p>
                  )}
                  {showIncoming && (
                    <p className="bk-tabular text-sky-700">
                      Masuk: {item.incoming.toLocaleString("id-ID")}
                    </p>
                  )}
                </div>
              )}

              {/* Bars */}
              <div className="flex h-36 w-full items-end justify-center gap-1 sm:gap-1.5">
                {showOutgoing && (
                  <div
                    className={`w-full max-w-[14px] rounded-t-md transition-all duration-300 ease-out ${
                      isHovered ? "bg-accent-bright" : "bg-accent/80 hover:bg-accent"
                    }`}
                    style={{ height: `${outHeight}%` }}
                  />
                )}
                {showIncoming && (
                  <div
                    className={`w-full max-w-[14px] rounded-t-md transition-all duration-300 ease-out ${
                      isHovered ? "bg-sky-500" : "bg-sky-400/80 hover:bg-sky-400"
                    }`}
                    style={{ height: `${inHeight}%` }}
                  />
                )}
              </div>

              {/* Day Label */}
              <span className="mt-2 block truncate text-[11px] font-medium text-fg-faint group-hover:text-fg">
                {item.date.split(" ")[0]}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
