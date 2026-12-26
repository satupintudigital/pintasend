import { strFromU8, unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import {
  buildKnowledgeCsvTemplate,
  buildKnowledgeXlsxTemplate,
  KB_TEMPLATE_CSV_FILENAME,
  KB_TEMPLATE_HEADERS,
  KB_TEMPLATE_SAMPLES,
  KB_TEMPLATE_XLSX_FILENAME,
} from "./knowledgeTemplate";

describe("knowledgeTemplate", () => {
  it("exposes 5 sample rows, expected headers, and filenames", () => {
    expect(KB_TEMPLATE_HEADERS).toEqual(["judul", "kategori", "kata_kunci", "konten", "aktif"]);
    expect(KB_TEMPLATE_CSV_FILENAME).toBe("template-knowledge-base-pintasend.csv");
    expect(KB_TEMPLATE_XLSX_FILENAME).toBe("template-knowledge-base-pintasend.xlsx");
    expect(KB_TEMPLATE_SAMPLES.length).toBe(5);
    for (const row of KB_TEMPLATE_SAMPLES) {
      expect(row.judul.length).toBeGreaterThan(0);
      expect(row.konten.length).toBeGreaterThan(0);
    }
  });

  it("builds a UTF-8 BOM CSV template with CRLF and RFC4180 escaping", () => {
    const csv = buildKnowledgeCsvTemplate();
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("judul,kategori,kata_kunci,konten,aktif\r\n");
    expect(csv).toContain("Jam Operasional");
    expect(csv).toContain("Garansi & Pengembalian");
    expect(csv).toContain('"jam, buka, tutup, operasional, weekend"');
  });

  it("builds a valid OOXML xlsx archive containing Template KB and Panduan Pengisian sheets", () => {
    const bytes = buildKnowledgeXlsxTemplate();
    expect(bytes).toBeInstanceOf(Uint8Array);
    // ZIP magic bytes: PK\x03\x04
    expect(bytes[0]).toBe(0x50);
    expect(bytes[1]).toBe(0x4b);
    expect(bytes[2]).toBe(0x03);
    expect(bytes[3]).toBe(0x04);

    const files = unzipSync(bytes);
    expect(files["[Content_Types].xml"]).toBeDefined();
    expect(files["_rels/.rels"]).toBeDefined();
    expect(files["xl/_rels/workbook.xml.rels"]).toBeDefined();
    expect(files["xl/workbook.xml"]).toBeDefined();
    expect(files["xl/styles.xml"]).toBeDefined();
    expect(files["xl/worksheets/sheet1.xml"]).toBeDefined();
    expect(files["xl/worksheets/sheet2.xml"]).toBeDefined();

    const workbookXml = strFromU8(files["xl/workbook.xml"]);
    expect(workbookXml).toContain('name="Template KB"');
    expect(workbookXml).toContain('name="Panduan Pengisian"');

    const stylesXml = strFromU8(files["xl/styles.xml"]);
    expect(stylesXml).toContain("FFE6F4EF");

    const sheet1Xml = strFromU8(files["xl/worksheets/sheet1.xml"]);
    expect(sheet1Xml).toContain("Jam Operasional");
    expect(sheet1Xml).toContain("Daftar Harga &amp; Paket");
    expect(sheet1Xml).toContain('ySplit="1"');

    const sheet2Xml = strFromU8(files["xl/worksheets/sheet2.xml"]);
    expect(sheet2Xml).toContain("Alias yang Diterima");
    expect(sheet2Xml).toContain("Batas Import");
  });
});
