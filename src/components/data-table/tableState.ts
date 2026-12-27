import type { ColumnVisibilityState } from "@tanstack/react-table";
import type { ExportColumn } from "@/lib/tableExport";

export function columnVisibilityStorageKey(tableId: string): string {
  return `ps:table:${tableId}:cols`;
}

export function buildPageItems(currentPage: number, totalPages: number): Array<number | "ellipsis"> {
  if (totalPages <= 0) return [];
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, i) => i + 1);
  }

  const page = Math.min(Math.max(1, currentPage), totalPages);
  const items: Array<number | "ellipsis"> = [];

  if (page <= 3) {
    items.push(1, 2, 3, "ellipsis", totalPages);
    return items;
  }

  if (page >= totalPages - 2) {
    items.push(1, "ellipsis", totalPages - 2, totalPages - 1, totalPages);
    return items;
  }

  items.push(1, "ellipsis", page - 1, page, page + 1, "ellipsis", totalPages);
  return items;
}

export interface ExportableColumnDescriptor<T> {
  id: string;
  header: string;
  isVisible: boolean;
  exportable?: boolean;
  getValue: (row: T) => unknown;
}

export function resolveVisibleExportColumns<T>(
  columns: ExportableColumnDescriptor<T>[],
): ExportColumn<T>[] {
  return columns
    .filter((col) => col.isVisible && col.exportable !== false)
    .map((col) => ({
      header: col.header || col.id,
      getValue: col.getValue,
    }));
}

export function parseVisibilityState(raw: string | null): ColumnVisibilityState {
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {};
    }
    const result: ColumnVisibilityState = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (typeof value === "boolean") {
        result[key] = value;
      }
    }
    return result;
  } catch {
    return {};
  }
}

export function serializeVisibilityState(state: ColumnVisibilityState): string {
  return JSON.stringify(state);
}
