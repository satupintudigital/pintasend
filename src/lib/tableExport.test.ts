import { unzipSync, strFromU8 } from "fflate";
import { describe, expect, it } from "vitest";
import { buildCsvString, buildXlsxBytes } from "./tableExport";

describe("tableExport", () => {
  const columns = [
    { header: "Nama", getValue: (r: { name: string; amount: number }) => r.name },
    { header: "Jumlah", getValue: (r: { name: string; amount: number }) => r.amount },
  ];

  it("builds UTF-8 BOM RFC4180 CSV with formula-injection guard", () => {
    const csv = buildCsvString(columns, [
      { name: 'Toko "A", Jaya', amount: 1000 },
      { name: "=SUM(A1)", amount: 2 },
    ]);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain('"Toko ""A"", Jaya",1000');
    expect(csv).toContain("'=SUM(A1),2");
  });

  it("builds a valid OOXML XLSX zip containing headers and row values", () => {
    const bytes = buildXlsxBytes(columns, [{ name: "Budi", amount: 50000 }], "Laporan");
    const files = unzipSync(bytes);
    expect(files["[Content_Types].xml"]).toBeDefined();
    expect(files["xl/workbook.xml"]).toBeDefined();
    expect(files["xl/worksheets/sheet1.xml"]).toBeDefined();
    const sheet = strFromU8(files["xl/worksheets/sheet1.xml"]);
    expect(sheet).toContain("Nama");
    expect(sheet).toContain("Budi");
    expect(sheet).toContain("50000");
  });
});
