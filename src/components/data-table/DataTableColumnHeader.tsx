"use client";

import { ArrowDown, ArrowsDownUp, ArrowUp } from "@phosphor-icons/react";
import type { Column, RowData } from "@tanstack/react-table";
import type { DataTableFeatures } from "./types";

export interface DataTableColumnHeaderProps<TData extends RowData, TValue = unknown> {
  column: Column<DataTableFeatures, TData, TValue>;
  title: string;
  align?: "left" | "center" | "right";
  className?: string;
}

const ALIGN_CLASSES: Record<"left" | "center" | "right", string> = {
  left: "justify-start text-left",
  center: "justify-center text-center",
  right: "justify-end text-right",
};

export function DataTableColumnHeader<TData extends RowData, TValue = unknown>({
  column,
  title,
  align = "left",
  className = "",
}: DataTableColumnHeaderProps<TData, TValue>) {
  if (!column.getCanSort()) {
    return (
      <div className={`flex items-center ${ALIGN_CLASSES[align]} ${className}`}>
        <span>{title}</span>
      </div>
    );
  }

  const sorted = column.getIsSorted();

  return (
    <button
      type="button"
      onClick={column.getToggleSortingHandler()}
      className={`group -mx-1.5 inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 transition-colors hover:bg-line/50 hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/35 ${ALIGN_CLASSES[align]} ${className}`}
      aria-label={`Urutkan berdasarkan ${title}`}
    >
      <span>{title}</span>
      {sorted === "asc" ? (
        <ArrowUp size={13} weight="bold" className="shrink-0 text-accent" aria-hidden="true" />
      ) : sorted === "desc" ? (
        <ArrowDown size={13} weight="bold" className="shrink-0 text-accent" aria-hidden="true" />
      ) : (
        <ArrowsDownUp
          size={13}
          weight="regular"
          className="shrink-0 text-fg-faint opacity-70 transition-opacity group-hover:opacity-100"
          aria-hidden="true"
        />
      )}
    </button>
  );
}
