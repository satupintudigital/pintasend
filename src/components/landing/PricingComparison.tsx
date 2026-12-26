"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  CaretDown,
  CaretUp,
  Check,
  MagnifyingGlass,
  Minus,
  X,
} from "@phosphor-icons/react";
import {
  buildPlanComparison,
  type ComparisonCell,
  type ComparisonPlanInput,
} from "@/lib/planComparison";

interface PricingComparisonProps {
  open: boolean;
  onClose: () => void;
  plans: ComparisonPlanInput[];
}

function CellValue({ value }: { value: ComparisonCell }) {
  if (value === true) {
    return (
      <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-fg text-surface">
        <Check size={12} weight="bold" aria-label="Termasuk" />
      </span>
    );
  }
  if (value === false || value == null) {
    return <Minus size={16} className="text-fg-faint" aria-label="Tidak tersedia" />;
  }
  return <span className="bk-tabular text-sm text-fg">{value}</span>;
}

export function PricingComparison({ open, onClose, plans }: PricingComparisonProps) {
  const [query, setQuery] = useState("");
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});

  const comparison = useMemo(() => buildPlanComparison(plans), [plans]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);

  useEffect(() => {
    if (!open) {
      setQuery("");
      setCollapsed({});
    }
  }, [open]);

  if (!open) return null;

  const q = query.trim().toLowerCase();
  const sections = comparison.sections
    .map((section) => ({
      ...section,
      rows: section.rows.filter(
        (row) =>
          !q ||
          section.title.toLowerCase().includes(q) ||
          row.label.toLowerCase().includes(q) ||
          (row.hint ?? "").toLowerCase().includes(q),
      ),
    }))
    .filter((section) => section.rows.length > 0);

  const planCount = comparison.plans.length;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-0 backdrop-blur-sm sm:items-center sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pricing-comparison-title"
      onClick={onClose}
    >
      <div
        className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-t-2xl border border-line bg-surface shadow-2xl sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Head */}
        <div className="relative flex flex-col gap-3 border-b border-line px-4 py-4 sm:flex-row sm:items-center sm:gap-4 sm:px-6">
          <h2
            id="pricing-comparison-title"
            className="shrink-0 pr-10 font-display text-base font-semibold text-fg sm:pr-0 sm:text-lg"
          >
            Perbandingan fitur tiap paket
          </h2>
          <div className="relative flex-1">
            <MagnifyingGlass
              size={18}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-fg-faint"
            />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Cari fitur di sini..."
              aria-label="Cari fitur"
              className="w-full rounded-full border border-line bg-ink-2 py-2 pl-10 pr-4 text-sm text-fg placeholder:text-fg-faint focus:border-accent focus:outline-none"
            />
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup"
            className="absolute right-4 top-4 inline-flex h-9 w-9 items-center justify-center rounded-full text-fg-muted transition-colors hover:bg-ink-2 hover:text-fg sm:static sm:h-10 sm:w-10"
          >
            <X size={20} />
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-auto px-4 py-4 sm:px-6">
          {sections.length === 0 ? (
            <p className="py-10 text-center text-sm text-fg-muted">
              Tidak ada fitur yang cocok dengan &ldquo;{query.trim()}&rdquo;.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table
                className="w-full min-w-[640px] border-separate border-spacing-0 text-left"
                style={{ minWidth: Math.max(640, 240 + planCount * 150) }}
              >
                <thead>
                  <tr>
                    <th className="sticky left-0 z-20 border-b border-line bg-surface px-3 py-3 text-xs font-medium text-fg-faint">
                      Fitur
                    </th>
                    {comparison.plans.map((p) => (
                      <th
                        key={p.id}
                        className="border-b border-line px-3 py-3 text-center align-bottom"
                      >
                        <span className="block font-display text-sm font-semibold text-fg">
                          {p.name}
                        </span>
                        <span className="mt-0.5 block font-mono text-[10px] uppercase tracking-wider text-fg-faint">
                          {p.kind === "prepaid" ? "Prabayar" : "Langganan"}
                        </span>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {sections.map((section) => {
                    const isCollapsed = !q && collapsed[section.title];
                    return (
                      <FragmentSection
                        key={section.title}
                        title={section.title}
                        colSpan={planCount + 1}
                        collapsed={!!isCollapsed}
                        onToggle={() =>
                          setCollapsed((c) => ({ ...c, [section.title]: !c[section.title] }))
                        }
                      >
                        {section.rows.map((row) => (
                          <tr key={row.label} className="align-top">
                            <td className="sticky left-0 z-10 border-b border-line-soft bg-surface px-3 py-3">
                              <span className="block text-sm text-fg">{row.label}</span>
                              {row.hint && (
                                <span className="mt-0.5 block text-xs leading-relaxed text-fg-faint">
                                  {row.hint}
                                </span>
                              )}
                            </td>
                            {row.values.map((value, i) => (
                              <td
                                key={comparison.plans[i]?.id ?? i}
                                className="border-b border-line-soft px-3 py-3 text-center"
                              >
                                <CellValue value={value} />
                              </td>
                            ))}
                          </tr>
                        ))}
                      </FragmentSection>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          <p className="mt-4 text-xs leading-relaxed text-fg-faint">
            Unlimited = tanpa batas. MAU adalah jumlah kontak unik yang berinteraksi dengan
            tenant dalam satu bulan kalender (WIB). Batas mengikuti katalog paket yang aktif.
          </p>
        </div>
      </div>
    </div>
  );
}

function FragmentSection({
  title,
  colSpan,
  collapsed,
  onToggle,
  children,
}: {
  title: string;
  colSpan: number;
  collapsed: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  return (
    <>
      <tr>
        <td colSpan={colSpan} className="sticky left-0 border-b border-line bg-ink-2 px-3 py-0">
          <button
            type="button"
            onClick={onToggle}
            aria-expanded={!collapsed}
            className="flex w-full items-center gap-2 py-3 text-left font-mono text-[11px] font-semibold uppercase tracking-[0.15em] text-fg-muted transition-colors hover:text-fg"
          >
            {collapsed ? <CaretDown size={14} /> : <CaretUp size={14} />}
            {title}
          </button>
        </td>
      </tr>
      {!collapsed && children}
    </>
  );
}
