import { describe, expect, it } from "vitest";
import { buildPageItems, columnVisibilityStorageKey, resolveVisibleExportColumns } from "./tableState";

describe("DataTable tableState helpers", () => {
  it("builds ellipsis page items cleanly", () => {
    expect(buildPageItems(1, 5)).toEqual([1, 2, 3, 4, 5]);
    expect(buildPageItems(1, 10)).toEqual([1, 2, 3, "ellipsis", 10]);
    expect(buildPageItems(5, 10)).toEqual([1, "ellipsis", 4, 5, 6, "ellipsis", 10]);
    expect(buildPageItems(10, 10)).toEqual([1, "ellipsis", 8, 9, 10]);
  });

  it("formats localStorage key deterministically", () => {
    expect(columnVisibilityStorageKey("platform-tenants")).toBe("ps:table:platform-tenants:cols");
  });

  it("filters out hidden and non-exportable columns", () => {
    const cols = resolveVisibleExportColumns([
      { id: "select", header: "", isVisible: true, exportable: false, getValue: () => "" },
      { id: "name", header: "Nama", isVisible: true, exportable: true, getValue: (r: { name: string }) => r.name },
      { id: "secret", header: "Hidden", isVisible: false, exportable: true, getValue: () => "x" },
    ]);
    expect(cols.map((c) => c.header)).toEqual(["Nama"]);
  });
});
