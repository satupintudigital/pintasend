"use client";

import { useId, useMemo, useState } from "react";

export interface SparklinePoint {
  label: string;
  value: number;
  secondaryValue?: number;
  secondaryLabel?: string;
}

export interface InteractiveSparklineProps {
  data: SparklinePoint[];
  height?: number;
  strokeColor?: string;
  fillColor?: string;
  valueFormat?: (value: number) => string;
  valueLabel?: string;
  className?: string;
  ariaLabel?: string;
}

const defaultFormat = (v: number) => v.toLocaleString("id-ID");

export function InteractiveSparkline({
  data,
  height = 44,
  strokeColor = "var(--color-accent-bright)",
  fillColor = "var(--color-accent)",
  valueFormat = defaultFormat,
  valueLabel,
  className = "",
  ariaLabel = "Grafik tren ringkas",
}: InteractiveSparklineProps) {
  const gradId = useId().replace(/:/g, "");
  const [activeIndex, setActiveIndex] = useState<number | null>(null);

  const width = 180;
  const padX = 4;
  const padY = 5;

  const computed = useMemo(() => {
    if (!data || data.length === 0) return null;
    const values = data.map((d) => (Number.isFinite(d.value) ? d.value : 0));
    const max = Math.max(...values, 1);
    const min = Math.min(...values, 0);
    const span = Math.max(max - min, 1);
    const innerW = width - padX * 2;
    const innerH = height - padY * 2;

    const coords = data.map((d, i) => {
      const val = Number.isFinite(d.value) ? d.value : 0;
      const x = data.length === 1 ? width / 2 : padX + (i / (data.length - 1)) * innerW;
      const y = padY + (1 - (val - min) / span) * innerH;
      return { x, y, item: d, val };
    });

    const linePath = coords
      .map((pt, i) => {
        if (i === 0) return `M ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`;
        const prev = coords[i - 1];
        const cx = (prev.x + pt.x) / 2;
        return `C ${cx.toFixed(1)} ${prev.y.toFixed(1)}, ${cx.toFixed(1)} ${pt.y.toFixed(1)}, ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`;
      })
      .join(" ");

    const first = coords[0];
    const last = coords[coords.length - 1];
    const areaPath = `${linePath} L ${last.x.toFixed(1)} ${height} L ${first.x.toFixed(1)} ${height} Z`;

    return { coords, linePath, areaPath };
  }, [data, height]);

  if (!computed) {
    return (
      <div
        className={`flex items-center justify-center rounded-lg bg-surface-2/60 text-[10px] text-fg-faint ${className}`}
        style={{ height }}
      >
        —
      </div>
    );
  }

  const active = activeIndex !== null ? computed.coords[activeIndex] : null;
  const tooltipLeftPct = active ? Math.min(82, Math.max(18, (active.x / width) * 100)) : 50;

  return (
    <div
      className={`relative select-none ${className}`}
      onMouseLeave={() => setActiveIndex(null)}
    >
      {/* Floating Tooltip */}
      {active && (
        <div
          role="status"
          aria-live="polite"
          className="pointer-events-none absolute -top-11 z-30 -translate-x-1/2 whitespace-nowrap rounded-lg border border-line bg-surface px-2.5 py-1 text-[11px] shadow-md shadow-fg/10 transition-[left] duration-100 ease-out"
          style={{ left: `${tooltipLeftPct}%` }}
        >
          <p className="font-mono text-[10px] leading-tight text-fg-faint">
            {active.item.label}
          </p>
          <p className="bk-tabular font-semibold leading-tight text-fg">
            {valueLabel ? `${valueLabel}: ` : ""}
            {valueFormat(active.val)}
          </p>
          {active.item.secondaryValue !== undefined && (
            <p className="bk-tabular text-[10px] leading-tight text-fg-muted">
              {active.item.secondaryLabel ?? "Lainnya"}:{" "}
              {valueFormat(active.item.secondaryValue)}
            </p>
          )}
        </div>
      )}

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="block w-full overflow-visible"
        style={{ height }}
        role="img"
        aria-label={ariaLabel}
        preserveAspectRatio="none"
      >
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={fillColor} stopOpacity="0.22" />
            <stop offset="100%" stopColor={fillColor} stopOpacity="0.01" />
          </linearGradient>
        </defs>

        <path d={computed.areaPath} fill={`url(#${gradId})`} />
        <path
          d={computed.linePath}
          fill="none"
          stroke={strokeColor}
          strokeWidth={1.75}
          strokeLinecap="round"
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
        />

        {active && (
          <>
            <line
              x1={active.x}
              y1={0}
              x2={active.x}
              y2={height}
              stroke={strokeColor}
              strokeOpacity={0.35}
              strokeWidth={1}
              strokeDasharray="2 2"
              vectorEffect="non-scaling-stroke"
            />
            <circle
              cx={active.x}
              cy={active.y}
              r={3.5}
              fill="var(--color-surface)"
              stroke={strokeColor}
              strokeWidth={2}
              vectorEffect="non-scaling-stroke"
            />
          </>
        )}

        {/* Interactive hit targets */}
        {computed.coords.map((pt, i) => {
          const stepW =
            computed.coords.length === 1
              ? width
              : (width - padX * 2) / Math.max(computed.coords.length - 1, 1);
          const rectX = Math.max(0, pt.x - stepW / 2);
          return (
            <rect
              key={`${pt.item.label}-${i}`}
              x={rectX}
              y={0}
              width={stepW}
              height={height}
              fill="transparent"
              className="cursor-crosshair focus:outline-none"
              tabIndex={0}
              aria-label={`${pt.item.label}: ${valueFormat(pt.val)}`}
              onMouseEnter={() => setActiveIndex(i)}
              onFocus={() => setActiveIndex(i)}
              onBlur={() => setActiveIndex(null)}
            />
          );
        })}
      </svg>
    </div>
  );
}
