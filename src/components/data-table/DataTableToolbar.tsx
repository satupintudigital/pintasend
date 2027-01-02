"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  ArrowCounterClockwise,
  Columns,
  DownloadSimple,
  FileCsv,
  FileXls,
  MagnifyingGlass,
  X,
} from "@phosphor-icons/react";
import type { RowData } from "@tanstack/react-table";
import { Button } from "@/components/ui/Button";
import { Checkbox } from "@/components/ui/controls";
import { RefreshButton } from "@/components/ui/RefreshButton";
import type { DataTableInstance } from "./types";

export interface DataTableToolbarProps<TData extends RowData> {
  table: DataTableInstance<TData>;
  searchValue: string;
  onSearchChange: (q: string) => void;
  searchPlaceholder?: string;
  filterControls?: ReactNode;
  hasActiveFilters?: boolean;
  onResetFilters?: () => void;
  onExportVisible: (format: "csv" | "xlsx") => void;
  onExportAll?: (format: "csv" | "xlsx") => Promise<void> | void;
  exporting?: boolean;
  onRefresh?: () => Promise<void> | void;
  refreshing?: boolean;
  lastUpdated?: Date | string | null;
}

function getColumnLabel(column: {
  id: string;
  columnDef: { header?: unknown; meta?: { exportHeader?: string } };
}): string {
  if (column.columnDef.meta?.exportHeader) return column.columnDef.meta.exportHeader;
  if (typeof column.columnDef.header === "string" && column.columnDef.header.trim()) {
    return column.columnDef.header;
  }
  return column.id;
}

export function DataTableToolbar<TData extends RowData>({
  table,
  searchValue,
  onSearchChange,
  searchPlaceholder = "Cari data...",
  filterControls,
  hasActiveFilters = false,
  onResetFilters,
  onExportVisible,
  onExportAll,
  exporting = false,
  onRefresh,
  refreshing = false,
  lastUpdated = null,
}: DataTableToolbarProps<TData>) {
  const [inputValue, setInputValue] = useState(searchValue);
  const [prevSearchProp, setPrevSearchProp] = useState(searchValue);
  const [openMenu, setOpenMenu] = useState<"columns" | "export" | null>(null);

  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const menuContainerRef = useRef<HTMLDivElement | null>(null);

  if (prevSearchProp !== searchValue) {
    setPrevSearchProp(searchValue);
    setInputValue(searchValue);
  }

  useEffect(() => {
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, []);

  useEffect(() => {
    if (!openMenu) return;

    function handlePointerDown(event: MouseEvent) {
      if (menuContainerRef.current && !menuContainerRef.current.contains(event.target as Node)) {
        setOpenMenu(null);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpenMenu(null);
      }
    }

    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [openMenu]);

  function handleSearchInput(next: string) {
    setInputValue(next);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      onSearchChange(next);
    }, 300);
  }

  function handleClearSearch() {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    setInputValue("");
    onSearchChange("");
  }

  const hideableColumns = table
    .getAllLeafColumns()
    .filter(
      (col) => col.id !== "__select" && !col.columnDef.meta?.exportOnly && col.getCanHide(),
    );

  return (
    <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
        <div className="relative w-full sm:w-64">
          <MagnifyingGlass
            size={15}
            weight="bold"
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-fg-faint"
            aria-hidden="true"
          />
          <input
            type="search"
            value={inputValue}
            onChange={(e) => handleSearchInput(e.target.value)}
            placeholder={searchPlaceholder}
            aria-label={searchPlaceholder}
            className="h-9 w-full rounded-full border border-line bg-surface pl-9 pr-8 text-xs text-fg placeholder:text-fg-faint transition-colors focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20"
          />
          {inputValue ? (
            <button
              type="button"
              onClick={handleClearSearch}
              aria-label="Hapus pencarian"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-0.5 text-fg-faint transition-colors hover:bg-surface-2 hover:text-fg"
            >
              <X size={13} weight="bold" aria-hidden="true" />
            </button>
          ) : null}
        </div>

        {filterControls}

        {hasActiveFilters && onResetFilters ? (
          <Button variant="ghost" size="sm" onClick={onResetFilters}>
            <ArrowCounterClockwise size={13} weight="bold" aria-hidden="true" />
            Reset filter
          </Button>
        ) : null}
      </div>

      <div ref={menuContainerRef} className="flex flex-wrap items-center gap-2">
        <div className="relative">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setOpenMenu((prev) => (prev === "columns" ? null : "columns"))}
            aria-expanded={openMenu === "columns"}
            aria-haspopup="menu"
          >
            <Columns size={14} weight="bold" aria-hidden="true" />
            Kolom
          </Button>

          {openMenu === "columns" ? (
            <div
              role="menu"
              aria-label="Tampilkan kolom"
              className="absolute right-0 z-30 mt-2 w-56 rounded-2xl border border-line bg-surface p-2 shadow-lg"
            >
              <div className="border-b border-line-soft px-2.5 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-fg-faint">
                Tampilkan kolom
              </div>
              <div className="mt-1 max-h-64 space-y-0.5 overflow-y-auto">
                {hideableColumns.map((column) => (
                  <label
                    key={column.id}
                    className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-xs text-fg transition-colors hover:bg-surface-2"
                  >
                    <Checkbox
                      checked={column.getIsVisible()}
                      onChange={column.getToggleVisibilityHandler()}
                    />
                    <span className="truncate">{getColumnLabel(column)}</span>
                  </label>
                ))}
              </div>
            </div>
          ) : null}
        </div>

        <div className="relative">
          <Button
            variant="outline"
            size="sm"
            loading={exporting}
            onClick={() => setOpenMenu((prev) => (prev === "export" ? null : "export"))}
            aria-expanded={openMenu === "export"}
            aria-haspopup="menu"
          >
            <DownloadSimple size={14} weight="bold" aria-hidden="true" />
            Ekspor
          </Button>

          {openMenu === "export" ? (
            <div
              role="menu"
              aria-label="Menu ekspor"
              className="absolute right-0 z-30 mt-2 w-56 rounded-2xl border border-line bg-surface p-1.5 shadow-lg"
            >
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setOpenMenu(null);
                  onExportVisible("csv");
                }}
                className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium text-fg transition-colors hover:bg-surface-2"
              >
                <FileCsv size={16} weight="duotone" className="shrink-0 text-emerald-600" aria-hidden="true" />
                <span>Ekspor CSV (tampil)</span>
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setOpenMenu(null);
                  onExportVisible("xlsx");
                }}
                className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium text-fg transition-colors hover:bg-surface-2"
              >
                <FileXls size={16} weight="duotone" className="shrink-0 text-emerald-600" aria-hidden="true" />
                <span>Ekspor XLSX (tampil)</span>
              </button>

              {onExportAll ? (
                <>
                  <div className="my-1 border-t border-line-soft" />
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setOpenMenu(null);
                      void onExportAll("csv");
                    }}
                    className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium text-fg transition-colors hover:bg-surface-2"
                  >
                    <FileCsv size={16} weight="fill" className="shrink-0 text-accent" aria-hidden="true" />
                    <span>Ekspor semua (CSV)</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setOpenMenu(null);
                      void onExportAll("xlsx");
                    }}
                    className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium text-fg transition-colors hover:bg-surface-2"
                  >
                    <FileXls size={16} weight="fill" className="shrink-0 text-accent" aria-hidden="true" />
                    <span>Ekspor semua (XLSX)</span>
                  </button>
                </>
              ) : null}
            </div>
          ) : null}
        </div>

        {onRefresh ? (
          <RefreshButton
            onRefresh={onRefresh}
            loading={refreshing}
            lastUpdated={lastUpdated}
            size="sm"
          />
        ) : null}
      </div>
    </div>
  );
}
