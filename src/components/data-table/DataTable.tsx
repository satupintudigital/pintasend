"use client";

import { useCallback, useMemo, useState } from "react";
import {
  FlexRender,
  useTable,
  type Column,
  type OnChangeFn,
  type PaginationState,
  type RowData,
  type RowSelectionState,
  type SortingState,
} from "@tanstack/react-table";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorBanner } from "@/components/ui/ErrorBanner";
import { TableSkeleton } from "@/components/ui/Skeleton";
import { Checkbox } from "@/components/ui/controls";
import { notify } from "@/lib/notify";
import { buildCsvString, buildXlsxBytes, downloadBlob } from "@/lib/tableExport";
import { DataTableBulkBar } from "./DataTableBulkBar";
import { DataTablePagination } from "./DataTablePagination";
import { DataTableToolbar } from "./DataTableToolbar";
import { resolveVisibleExportColumns } from "./tableState";
import {
  dataTableFeatures,
  type DataTableColumnDef,
  type DataTableFeatures,
  type DataTableProps,
} from "./types";
import { usePersistedColumnVisibility } from "./usePersistedColumnVisibility";

const DEFAULT_PAGE_SIZE_OPTIONS = [10, 20, 50, 100];

function getHeaderLabel<TData extends RowData>(
  column: Column<DataTableFeatures, TData, unknown>,
): string {
  const metaHeader = column.columnDef.meta?.exportHeader;
  if (metaHeader) return metaHeader;
  if (typeof column.columnDef.header === "string" && column.columnDef.header.trim()) {
    return column.columnDef.header;
  }
  return column.id;
}

function extractValueForRow<TData extends RowData>(
  column: Column<DataTableFeatures, TData, unknown>,
  row: TData,
  rowIndex: number,
): unknown {
  const meta = column.columnDef.meta;
  if (meta?.exportValue) {
    return meta.exportValue(row);
  }
  const def = column.columnDef as {
    accessorFn?: (originalRow: TData, index: number) => unknown;
    accessorKey?: string;
  };
  if (typeof def.accessorFn === "function") {
    return def.accessorFn(row, rowIndex);
  }
  if (typeof def.accessorKey === "string") {
    const parts = def.accessorKey.split(".");
    let current: unknown = row;
    for (const part of parts) {
      if (current == null || typeof current !== "object") return "";
      current = (current as Record<string, unknown>)[part];
    }
    return current;
  }
  return "";
}

function alignClass(align?: "left" | "center" | "right", numeric?: boolean): string {
  const resolved = align ?? (numeric ? "right" : "left");
  if (resolved === "right") return "text-right";
  if (resolved === "center") return "text-center";
  return "text-left";
}

export function DataTable<TData extends RowData>({
  tableId,
  mode,
  data,
  columns,
  getRowId,
  exportFilename,
  exportSheetName = "Data",
  onExportAll,
  loading = false,
  error = null,
  onRetry,
  onRefresh,
  lastUpdated = null,
  searchValue,
  onSearchChange,
  searchPlaceholder = "Cari data...",
  filterControls,
  hasActiveFilters = false,
  onResetFilters,
  sorting: controlledSorting,
  onSortingChange: controlledOnSortingChange,
  page: controlledPage,
  pageSize: controlledPageSize,
  totalCount: controlledTotalCount,
  onPageChange: controlledOnPageChange,
  onPageSizeChange: controlledOnPageSizeChange,
  pageSizeOptions = DEFAULT_PAGE_SIZE_OPTIONS,
  bulkActions,
  renderMobileCard,
  rowClassName,
  density = "default",
  emptyTitle = "Belum ada data",
  emptyDescription = "Data akan muncul di sini setelah ditambahkan.",
  emptyAction,
  className = "",
}: DataTableProps<TData>) {
  const isServer = mode === "server";

  const [internalSearch, setInternalSearch] = useState("");
  const [internalSorting, setInternalSorting] = useState<SortingState>([]);
  const [internalPagination, setInternalPagination] = useState<PaginationState>({
    pageIndex: 0,
    pageSize: pageSizeOptions[0] ?? 10,
  });
  const [rowSelection, setRowSelection] = useState<RowSelectionState>({});
  const [exporting, setExporting] = useState(false);

  const { columnVisibility, setColumnVisibility } = usePersistedColumnVisibility(tableId);

  const effectiveSearch = searchValue !== undefined ? searchValue : internalSearch;
  const effectiveSorting = controlledSorting !== undefined ? controlledSorting : internalSorting;

  const effectivePagination: PaginationState = useMemo(
    () => ({
      pageIndex:
        controlledPage !== undefined ? Math.max(0, controlledPage - 1) : internalPagination.pageIndex,
      pageSize: controlledPageSize !== undefined ? controlledPageSize : internalPagination.pageSize,
    }),
    [controlledPage, controlledPageSize, internalPagination.pageIndex, internalPagination.pageSize],
  );

  const handleSearchChange = useCallback(
    (next: string) => {
      if (onSearchChange) {
        onSearchChange(next);
      } else {
        setInternalSearch(next);
      }
      if (controlledOnPageChange) {
        controlledOnPageChange(1);
      } else {
        setInternalPagination((prev) => ({ ...prev, pageIndex: 0 }));
      }
    },
    [onSearchChange, controlledOnPageChange],
  );

  const handleSortingChange: OnChangeFn<SortingState> = useCallback(
    (updater) => {
      if (controlledOnSortingChange) {
        controlledOnSortingChange(updater);
      } else {
        setInternalSorting(updater);
      }
    },
    [controlledOnSortingChange],
  );

  const handlePaginationChange: OnChangeFn<PaginationState> = useCallback(
    (updater) => {
      const next = typeof updater === "function" ? updater(effectivePagination) : updater;
      if (next.pageSize !== effectivePagination.pageSize) {
        if (controlledOnPageSizeChange) {
          controlledOnPageSizeChange(next.pageSize);
        }
        if (controlledOnPageChange) {
          controlledOnPageChange(1);
        }
        if (!controlledOnPageSizeChange || !controlledOnPageChange) {
          setInternalPagination({ pageIndex: 0, pageSize: next.pageSize });
        }
        return;
      }
      if (controlledOnPageChange) {
        controlledOnPageChange(next.pageIndex + 1);
      } else {
        setInternalPagination(next);
      }
    },
    [controlledOnPageChange, controlledOnPageSizeChange, effectivePagination],
  );

  const selectionColumn = useMemo<DataTableColumnDef<TData>>(
    () => ({
      id: "__select",
      enableHiding: false,
      enableSorting: false,
      enableGlobalFilter: false,
      meta: {
        exportable: false,
        align: "center",
        headerClassName: "w-10 px-3",
        cellClassName: "w-10 px-3",
      },
      header: ({ table: tbl }) => (
        <Checkbox
          checked={tbl.getIsAllPageRowsSelected()}
          indeterminate={tbl.getIsSomePageRowsSelected() && !tbl.getIsAllPageRowsSelected()}
          onChange={tbl.getToggleAllPageRowsSelectedHandler()}
          aria-label="Pilih semua baris di halaman ini"
        />
      ),
      cell: ({ row }) => (
        <Checkbox
          checked={row.getIsSelected()}
          disabled={!row.getCanSelect()}
          onChange={row.getToggleSelectedHandler()}
          aria-label={`Pilih baris ${row.id}`}
        />
      ),
    }),
    [],
  );

  const allColumns = useMemo<DataTableColumnDef<TData>[]>(
    () => [selectionColumn, ...columns],
    [selectionColumn, columns],
  );

  const table = useTable({
    features: dataTableFeatures,
    data,
    columns: allColumns,
    getRowId: (row) => getRowId(row),
    enableRowSelection: true,
    manualPagination: isServer,
    manualSorting: isServer,
    manualFiltering: isServer,
    rowCount: isServer ? (controlledTotalCount ?? data.length) : undefined,
    state: {
      sorting: effectiveSorting,
      globalFilter: isServer ? "" : effectiveSearch,
      columnVisibility,
      rowSelection,
      pagination: effectivePagination,
    },
    onSortingChange: handleSortingChange,
    onColumnVisibilityChange: setColumnVisibility,
    onRowSelectionChange: setRowSelection,
    onPaginationChange: handlePaginationChange,
  });

  const rows = table.getRowModel().rows;
  const selectedRows = table.getSelectedRowModel().rows.map((r) => r.original);
  const effectiveTotalCount = isServer
    ? (controlledTotalCount ?? data.length)
    : table.getFilteredRowModel().rows.length;

  const baseFilename = exportFilename ?? tableId;

  const runExport = useCallback(
    (format: "csv" | "xlsx", targetRows: TData[], suffix: string) => {
      const exportCols = resolveVisibleExportColumns(
        table.getAllLeafColumns().map((col) => ({
          id: col.id,
          header: getHeaderLabel(col),
          isVisible: col.columnDef.meta?.exportOnly ? true : col.getIsVisible(),
          exportable: col.id !== "__select" && col.columnDef.meta?.exportable !== false,
          getValue: (row: TData) => extractValueForRow(col, row, 0),
        })),
      );

      if (exportCols.length === 0) {
        notify.warning("Tidak ada kolom yang dapat diekspor");
        return;
      }

      const filename = `${baseFilename}${suffix}.${format}`;
      if (format === "csv") {
        const csv = buildCsvString(exportCols, targetRows);
        downloadBlob(csv, filename, "text/csv;charset=utf-8");
      } else {
        const bytes = buildXlsxBytes(exportCols, targetRows, exportSheetName);
        downloadBlob(
          bytes,
          filename,
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        );
      }
      notify.success(`Berhasil mengekspor ${targetRows.length} baris ke ${format.toUpperCase()}`);
    },
    [table, baseFilename, exportSheetName],
  );

  const handleExportVisible = useCallback(
    (format: "csv" | "xlsx") => {
      runExport(
        format,
        rows.map((r) => r.original),
        "",
      );
    },
    [runExport, rows],
  );

  const handleExportSelected = useCallback(
    (format: "csv" | "xlsx") => {
      runExport(format, selectedRows, "-terpilih");
    },
    [runExport, selectedRows],
  );

  const handleExportAll = useCallback(
    async (format: "csv" | "xlsx") => {
      if (!onExportAll) return;
      setExporting(true);
      try {
        const result = await onExportAll(format);
        if (Array.isArray(result)) {
          runExport(format, result, "-semua");
        }
      } catch (err) {
        notify.error(
          "Gagal mengekspor semua data",
          err instanceof Error ? err.message : undefined,
        );
      } finally {
        setExporting(false);
      }
    },
    [onExportAll, runExport],
  );

  const clearSelection = useCallback(() => {
    setRowSelection({});
  }, []);

  const isFiltered = Boolean(hasActiveFilters || effectiveSearch.trim().length > 0);
  const handleResetAll = useCallback(() => {
    if (effectiveSearch) {
      handleSearchChange("");
    }
    if (onResetFilters) {
      onResetFilters();
    }
  }, [effectiveSearch, handleSearchChange, onResetFilters]);

  const headerGroups = table.getHeaderGroups();

  return (
    <div className={`space-y-3 ${className}`}>
      <DataTableToolbar
        table={table}
        searchValue={effectiveSearch}
        onSearchChange={handleSearchChange}
        searchPlaceholder={searchPlaceholder}
        filterControls={filterControls}
        hasActiveFilters={isFiltered}
        onResetFilters={onResetFilters ? handleResetAll : effectiveSearch ? () => handleSearchChange("") : undefined}
        onExportVisible={handleExportVisible}
        onExportAll={onExportAll ? handleExportAll : undefined}
        exporting={exporting}
        onRefresh={onRefresh}
        refreshing={loading}
        lastUpdated={lastUpdated}
      />

      <DataTableBulkBar
        selectedCount={selectedRows.length}
        onExportSelected={handleExportSelected}
        onClearSelection={clearSelection}
      >
        {bulkActions ? bulkActions({ selectedRows, clearSelection }) : null}
      </DataTableBulkBar>

      {error ? (
        <ErrorBanner message={error} onRetry={onRetry} />
      ) : loading ? (
        <TableSkeleton rows={Math.min(effectivePagination.pageSize, 6)} columns={Math.max(4, columns.length)} />
      ) : rows.length === 0 ? (
        <EmptyState
          variant={isFiltered ? "filtered" : "empty"}
          title={isFiltered ? "Tidak ada hasil yang cocok" : emptyTitle}
          description={
            isFiltered
              ? "Coba ubah kata kunci pencarian atau reset filter untuk melihat semua data."
              : emptyDescription
          }
          onReset={isFiltered ? handleResetAll : undefined}
          action={!isFiltered ? emptyAction : undefined}
        />
      ) : (
        <div className="overflow-hidden rounded-2xl border border-line bg-surface">
          {renderMobileCard ? (
            <div className="divide-y divide-line-soft md:hidden">
              {rows.map((row) => (
                <div key={row.id} className="p-4">
                  {renderMobileCard(row.original, {
                    selected: row.getIsSelected(),
                    toggle: () => row.toggleSelected(),
                  })}
                </div>
              ))}
            </div>
          ) : null}

          <div className={renderMobileCard ? "hidden overflow-x-auto md:block" : "overflow-x-auto"}>
            <table className="w-full border-collapse text-left text-sm">
              <thead className="sticky top-0 z-10 bg-surface-2">
                {headerGroups.map((headerGroup) => (
                  <tr key={headerGroup.id} className="border-b border-line">
                    {headerGroup.headers.map((header, idx) => {
                      const meta = header.column.columnDef.meta;
                      if (meta?.exportOnly) return null;
                      const isStickyFirstData =
                        !renderMobileCard && (meta?.sticky || idx === 1);
                      const cellPad = density === "compact" ? "px-3 py-2.5" : "px-4 py-3";

                      return (
                        <th
                          key={header.id}
                          scope="col"
                          className={`whitespace-nowrap ${cellPad} text-xs font-semibold uppercase tracking-wide text-fg-muted ${alignClass(
                            meta?.align,
                            meta?.numeric,
                          )} ${
                            isStickyFirstData ? "sticky left-0 z-20 bg-surface-2" : ""
                          } ${meta?.headerClassName ?? ""}`}
                        >
                          {header.isPlaceholder ? null : <FlexRender header={header} />}
                        </th>
                      );
                    })}
                  </tr>
                ))}
              </thead>
              <tbody className="divide-y divide-line-soft">
                {rows.map((row) => {
                  const customRowCls = rowClassName?.(row.original);
                  return (
                    <tr
                      key={row.id}
                      data-state={row.getIsSelected() ? "selected" : undefined}
                      className={`transition-colors duration-150 ${
                        customRowCls
                          ? customRowCls
                          : row.getIsSelected()
                            ? "bg-accent/5 hover:bg-accent/10"
                            : "bg-surface hover:bg-ink-2/70"
                      }`}
                    >
                      {row.getVisibleCells().map((cell, idx) => {
                        const meta = cell.column.columnDef.meta;
                        if (meta?.exportOnly) return null;
                        const isStickyFirstData =
                          !renderMobileCard && (meta?.sticky || idx === 1);
                        const cellPad = density === "compact" ? "px-3 py-2.5" : "px-4 py-3";

                        return (
                          <td
                            key={cell.id}
                            className={`${cellPad} text-fg ${alignClass(
                              meta?.align,
                              meta?.numeric,
                            )} ${meta?.numeric ? "bk-tabular" : ""} ${
                              isStickyFirstData
                                ? "sticky left-0 z-[5] bg-surface"
                                : ""
                            } ${meta?.cellClassName ?? ""}`}
                          >
                            <FlexRender cell={cell} />
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <DataTablePagination
            page={effectivePagination.pageIndex + 1}
            pageSize={effectivePagination.pageSize}
            totalCount={effectiveTotalCount}
            onPageChange={(nextPage) =>
              handlePaginationChange({
                pageIndex: Math.max(0, nextPage - 1),
                pageSize: effectivePagination.pageSize,
              })
            }
            onPageSizeChange={(nextSize) =>
              handlePaginationChange({
                pageIndex: 0,
                pageSize: nextSize,
              })
            }
            pageSizeOptions={pageSizeOptions}
          />
        </div>
      )}
    </div>
  );
}
