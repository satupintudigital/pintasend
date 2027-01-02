import type { ReactNode } from "react";
import {
  columnFilteringFeature,
  columnVisibilityFeature,
  createFilteredRowModel,
  createPaginatedRowModel,
  createSortedRowModel,
  filterFns,
  globalFilteringFeature,
  rowPaginationFeature,
  rowSelectionFeature,
  rowSortingFeature,
  sortFns,
  tableFeatures,
  type CellData,
  type ColumnDef,
  type OnChangeFn,
  type ReactTable,
  type RowData,
  type SortingState,
  type TableFeatures,
  type TableState,
} from "@tanstack/react-table";

declare module "@tanstack/table-core" {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  interface ColumnMeta<TFeatures extends TableFeatures, TData extends RowData, TValue extends CellData = CellData> {
    exportable?: boolean;
    /** Hide column from screen UI and column menu while keeping it in CSV/XLSX export. */
    exportOnly?: boolean;
    exportHeader?: string;
    exportValue?: (row: TData) => unknown;
    numeric?: boolean;
    align?: "left" | "center" | "right";
    sticky?: boolean;
    headerClassName?: string;
    cellClassName?: string;
  }
}

export const dataTableFeatures = tableFeatures({
  columnVisibilityFeature,
  columnFilteringFeature,
  globalFilteringFeature,
  rowSortingFeature,
  rowPaginationFeature,
  rowSelectionFeature,
  filterFns,
  sortFns,
  filteredRowModel: createFilteredRowModel(),
  sortedRowModel: createSortedRowModel(),
  paginatedRowModel: createPaginatedRowModel(),
});

export type DataTableFeatures = typeof dataTableFeatures;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type DataTableColumnDef<TData extends RowData, TValue = any> = ColumnDef<
  DataTableFeatures,
  TData,
  TValue
>;

export type DataTableInstance<TData extends RowData> = ReactTable<
  DataTableFeatures,
  TData,
  TableState<DataTableFeatures>
>;

export interface DataTableMobileCardMeta {
  selected: boolean;
  toggle: () => void;
}

export interface DataTableBulkContext<TData extends RowData> {
  selectedRows: TData[];
  clearSelection: () => void;
}

export interface DataTableProps<TData extends RowData> {
  tableId: string;
  mode: "client" | "server";
  data: TData[];
  columns: DataTableColumnDef<TData>[];
  getRowId: (row: TData) => string;

  exportFilename?: string;
  exportSheetName?: string;
  onExportAll?: (format: "csv" | "xlsx") => Promise<TData[]> | Promise<void>;

  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  onRefresh?: () => Promise<void> | void;
  lastUpdated?: Date | string | null;

  searchValue?: string;
  onSearchChange?: (q: string) => void;
  searchPlaceholder?: string;
  filterControls?: ReactNode;
  hasActiveFilters?: boolean;
  onResetFilters?: () => void;

  sorting?: SortingState;
  onSortingChange?: OnChangeFn<SortingState>;

  page?: number;
  pageSize?: number;
  totalCount?: number;
  onPageChange?: (page: number) => void;
  onPageSizeChange?: (size: number) => void;
  pageSizeOptions?: number[];

  bulkActions?: (ctx: DataTableBulkContext<TData>) => ReactNode;
  renderMobileCard?: (row: TData, meta: DataTableMobileCardMeta) => ReactNode;
  /** Optional dynamic row background/highlight classes based on row data. */
  rowClassName?: (row: TData) => string | undefined;
  /** Visual cell padding density. Defaults to "default". */
  density?: "default" | "compact";

  emptyTitle?: string;
  emptyDescription?: string;
  emptyAction?: ReactNode;
  className?: string;
}
