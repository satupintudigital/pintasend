"use client";

import type { ReactNode } from "react";
import { FileCsv, FileXls, X } from "@phosphor-icons/react";
import { Button } from "@/components/ui/Button";

export interface DataTableBulkBarProps {
  selectedCount: number;
  onExportSelected: (format: "csv" | "xlsx") => void;
  onClearSelection: () => void;
  children?: ReactNode;
}

export function DataTableBulkBar({
  selectedCount,
  onExportSelected,
  onClearSelection,
  children,
}: DataTableBulkBarProps) {
  if (selectedCount <= 0) return null;

  return (
    <div
      role="region"
      aria-label="Aksi massal"
      className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-accent/25 bg-accent/5 px-4 py-2.5"
    >
      <div className="flex flex-wrap items-center gap-2.5">
        <span className="bk-tabular inline-flex items-center rounded-full bg-accent px-2.5 py-0.5 text-xs font-semibold text-accent-ink">
          {selectedCount} dipilih
        </span>
        <Button variant="outline" size="sm" onClick={() => onExportSelected("csv")}>
          <FileCsv size={14} weight="duotone" className="text-emerald-600" aria-hidden="true" />
          Ekspor Terpilih (CSV)
        </Button>
        <Button variant="outline" size="sm" onClick={() => onExportSelected("xlsx")}>
          <FileXls size={14} weight="duotone" className="text-emerald-600" aria-hidden="true" />
          Ekspor Terpilih (XLSX)
        </Button>
        {children}
      </div>

      <Button variant="ghost" size="sm" onClick={onClearSelection}>
        <X size={13} weight="bold" aria-hidden="true" />
        Batal
      </Button>
    </div>
  );
}
