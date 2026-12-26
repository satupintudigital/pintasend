import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import {
  classifyImportRows,
  MAX_IMPORT_FILE_BYTES,
  MAX_KB_CATEGORY_LENGTH,
  MAX_KB_CONTENT_LENGTH,
  MAX_KB_IMPORT_ROWS,
  MAX_KB_KEYWORDS_LENGTH,
  MAX_KB_TITLE_LENGTH,
  MAX_XLSX_UNCOMPRESSED_BYTES,
  normalizeKnowledgeTitle,
  parseKnowledgeCsv,
  parseKnowledgeFile,
  parseKnowledgeXlsx,
  type ParsedKnowledgeRow,
} from "./knowledgeImport";
import {
  buildKnowledgeCsvTemplate,
  buildKnowledgeXlsxTemplate,
  KB_TEMPLATE_SAMPLES,
} from "./knowledgeTemplate";

describe("knowledgeImport", () => {
  describe("round-trip with knowledgeTemplate", () => {
    it("parses buildKnowledgeXlsxTemplate() back into all 5 sample rows", () => {
      const bytes = buildKnowledgeXlsxTemplate();
      const result = parseKnowledgeFile("template-knowledge-base-pintasend.xlsx", bytes);

      expect(result.ok).toBe(true);
      if (!result.ok) return;

      expect(result.format).toBe("xlsx");
      expect(result.sheetName).toBe("Template KB");
      expect(result.rows).toHaveLength(5);

      result.rows.forEach((row, index) => {
        const expected = KB_TEMPLATE_SAMPLES[index]!;
        expect(row.rowNumber).toBe(index + 2);
        expect(row.title).toBe(expected.judul);
        expect(row.category).toBe(expected.kategori);
        expect(row.keywords).toBe(expected.kata_kunci);
        expect(row.content).toBe(expected.konten);
        expect(row.isActive).toBe(true);
        expect(row.parseError).toBeUndefined();
      });
    });

    it("parses buildKnowledgeCsvTemplate() back into all 5 sample rows", () => {
      const csv = buildKnowledgeCsvTemplate();
      const bytes = new TextEncoder().encode(csv);
      const result = parseKnowledgeFile("template-knowledge-base-pintasend.csv", bytes);

      expect(result.ok).toBe(true);
      if (!result.ok) return;

      expect(result.format).toBe("csv");
      expect(result.rows).toHaveLength(5);

      result.rows.forEach((row, index) => {
        const expected = KB_TEMPLATE_SAMPLES[index]!;
        expect(row.rowNumber).toBe(index + 2);
        expect(row.title).toBe(expected.judul);
        expect(row.category).toBe(expected.kategori);
        expect(row.keywords).toBe(expected.kata_kunci);
        expect(row.content).toBe(expected.konten);
        expect(row.isActive).toBe(true);
        expect(row.parseError).toBeUndefined();
      });
    });
  });

  describe("CSV parsing", () => {
    it("handles semicolon delimiter, UTF-8 BOM, multi-line quoted cells, escaped quotes, and empty rows", () => {
      const csv = [
        "\uFEFFjudul;kategori;kata_kunci;konten;aktif",
        '"Jam ""Operasional""";Umum;"jam; buka";"Baris 1',
        'Baris 2";ya',
        ";;;;",
        "   ;  ;  ;  ;  ",
        "Retur Produk;;;;tidak",
        "",
      ].join("\r\n");

      const result = parseKnowledgeCsv(csv);
      expect(result.ok).toBe(true);
      if (!result.ok) return;

      expect(result.format).toBe("csv");
      expect(result.rows).toHaveLength(2);

      expect(result.rows[0]).toEqual({
        rowNumber: 2,
        title: 'Jam "Operasional"',
        category: "Umum",
        keywords: "jam; buka",
        content: "Baris 1\nBaris 2",
        isActive: true,
      });

      expect(result.rows[1]).toEqual({
        rowNumber: 6,
        title: "Retur Produk",
        category: "Umum",
        keywords: "",
        content: "",
        isActive: false,
      });
    });

    it("supports header aliases and aktif boolean variants with parseError on unknown value", () => {
      const csv = [
        "Pertanyaan,Grup,Tags,Jawaban,Status",
        "Q1,Billing,bayar,Jawaban 1,ya",
        "Q2,Billing,bayar,Jawaban 2,YES",
        "Q3,Billing,bayar,Jawaban 3,true",
        "Q4,Billing,bayar,Jawaban 4,1",
        "Q5,Billing,bayar,Jawaban 5,aktif",
        "Q6,Billing,bayar,Jawaban 6,tidak",
        "Q7,Billing,bayar,Jawaban 7,no",
        "Q8,Billing,bayar,Jawaban 8,false",
        "Q9,Billing,bayar,Jawaban 9,0",
        "Q10,Billing,bayar,Jawaban 10,nonaktif",
        "Q11,Billing,bayar,Jawaban 11,",
        "Q12,Billing,bayar,Jawaban 12,mungkin",
      ].join("\n");

      const result = parseKnowledgeCsv(csv);
      expect(result.ok).toBe(true);
      if (!result.ok) return;

      expect(result.rows).toHaveLength(12);
      expect(result.rows.slice(0, 5).every((r) => r.isActive === true && !r.parseError)).toBe(true);
      expect(result.rows.slice(5, 10).every((r) => r.isActive === false && !r.parseError)).toBe(true);
      expect(result.rows[10]?.isActive).toBe(true);
      expect(result.rows[10]?.parseError).toBeUndefined();
      expect(result.rows[11]?.parseError).toBeTruthy();
    });

    it("rejects CSV missing required headers (judul or konten)", () => {
      const missingKonten = parseKnowledgeCsv("judul,kategori\nTes,Umum\n");
      expect(missingKonten.ok).toBe(false);
      if (!missingKonten.ok) {
        expect(missingKonten.error.toLowerCase()).toContain("konten");
      }

      const missingJudul = parseKnowledgeCsv("kategori,konten\nUmum,Isi\n");
      expect(missingJudul.ok).toBe(false);
      if (!missingJudul.ok) {
        expect(missingJudul.error.toLowerCase()).toContain("judul");
      }
    });

    it("rejects files with more than MAX_KB_IMPORT_ROWS data rows", () => {
      const lines = ["judul,konten"];
      for (let i = 1; i <= MAX_KB_IMPORT_ROWS + 1; i++) {
        lines.push(`Judul ${i},Konten ${i}`);
      }
      const result = parseKnowledgeCsv(lines.join("\n"));
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error).toContain(String(MAX_KB_IMPORT_ROWS));
      }
    });
  });

  describe("XLSX parsing & file guards", () => {
    it("parses sharedStrings (including rich-text), inlineStr, str, boolean, numeric, sparse cells, custom sheet rel, and XML entities", () => {
      const workbookXml =
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ' +
        'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
        "<sheets>" +
        '<sheet name="Data Utama" sheetId="1" r:id="rIdCustom"/>' +
        "</sheets>" +
        "</workbook>";

      const workbookRelsXml =
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rIdCustom" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/custom-sheet.xml"/>' +
        "</Relationships>";

      const sharedStringsXml =
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="4" uniqueCount="4">' +
        "<si><t>judul</t></si>" +
        "<si><t>konten</t></si>" +
        "<si><r><t>Harga &amp; </t></r><r><t>Promo &lt;2026&gt;</t></r></si>" +
        '<si><t xml:space="preserve">Diskon &quot;50%&quot; &#10; Paket &#x2013; Hemat &apos;A&apos;</t></si>' +
        "</sst>";

      const sheetXml =
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
        "<sheetData>" +
        '<row r="1">' +
        '<c r="A1" t="s"><v>0</v></c>' +
        '<c r="B1" t="inlineStr"><is><t>kategori</t></is></c>' +
        '<c r="D1" t="s"><v>1</v></c>' +
        '<c r="AA1" t="str"><v>aktif</v></c>' +
        "</row>" +
        '<row r="2">' +
        '<c r="A2" t="s"><v>2</v></c>' +
        '<c r="D2" t="s"><v>3</v></c>' +
        '<c r="AA2" t="b"><v>0</v></c>' +
        "</row>" +
        '<row r="4">' +
        '<c r="A4" t="inlineStr"><is><t>Kode Pos</t></is></c>' +
        '<c r="B4" t="inlineStr"><is><t>Pengiriman</t></is></c>' +
        '<c r="D4"><v>12345</v></c>' +
        '<c r="AA4" t="b"><v>1</v></c>' +
        "</row>" +
        "</sheetData>" +
        "</worksheet>";

      const xlsx = zipSync({
        "xl/workbook.xml": strToU8(workbookXml),
        "xl/_rels/workbook.xml.rels": strToU8(workbookRelsXml),
        "xl/sharedStrings.xml": strToU8(sharedStringsXml),
        "xl/worksheets/custom-sheet.xml": strToU8(sheetXml),
      });

      const result = parseKnowledgeXlsx(xlsx);
      expect(result.ok).toBe(true);
      if (!result.ok) return;

      expect(result.format).toBe("xlsx");
      expect(result.sheetName).toBe("Data Utama");
      expect(result.rows).toHaveLength(2);

      expect(result.rows[0]).toEqual({
        rowNumber: 2,
        title: "Harga & Promo <2026>",
        category: "Umum",
        keywords: "",
        content: "Diskon \"50%\" \n Paket \u2013 Hemat 'A'",
        isActive: false,
      });

      expect(result.rows[1]).toEqual({
        rowNumber: 4,
        title: "Kode Pos",
        category: "Pengiriman",
        keywords: "",
        content: "12345",
        isActive: true,
      });
    });

    it("rejects legacy .xls files with a friendly Save As message", () => {
      const result = parseKnowledgeFile("lama.xls", new Uint8Array([0xd0, 0xcf, 0x11, 0xe0]));
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error).toContain(".xls");
        expect(result.error.toLowerCase()).toContain("save as");
      }
    });

    it("rejects files larger than MAX_IMPORT_FILE_BYTES", () => {
      const oversized = new Uint8Array(MAX_IMPORT_FILE_BYTES + 1);
      const result = parseKnowledgeFile("big.csv", oversized);
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error).toContain("2 MB");
      }
    });

    it("rejects corrupt XLSX bytes", () => {
      const corrupt = new Uint8Array([1, 2, 3, 4, 5, 6]);
      const result = parseKnowledgeXlsx(corrupt);
      expect(result.ok).toBe(false);
    });

    it("blocks XLSX zip bombs exceeding MAX_XLSX_UNCOMPRESSED_BYTES", () => {
      const hugeText = "A".repeat(MAX_XLSX_UNCOMPRESSED_BYTES + 1024);
      const hugeSheet =
        '<?xml version="1.0" encoding="UTF-8"?>' +
        '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>' +
        `<row r="1"><c r="A1" t="inlineStr"><is><t>${hugeText}</t></is></c></row>` +
        "</sheetData></worksheet>";

      const bombBytes = zipSync({
        "xl/workbook.xml": strToU8(
          '<?xml version="1.0"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheets><sheet name="Sheet1" sheetId="1"/></sheets></workbook>',
        ),
        "xl/worksheets/sheet1.xml": strToU8(hugeSheet),
      });

      expect(bombBytes.byteLength).toBeLessThan(MAX_IMPORT_FILE_BYTES);
      const result = parseKnowledgeXlsx(bombBytes);
      expect(result.ok).toBe(false);
    });
  });

  describe("normalizeKnowledgeTitle & classifyImportRows", () => {
    it("normalizes title by trimming and lowercasing", () => {
      expect(normalizeKnowledgeTitle("  Jam Operasional  ")).toBe("jam operasional");
    });

    it("classifies invalid, duplicate_db, duplicate_file, over_quota, and ready with accurate summary", () => {
      const rows: ParsedKnowledgeRow[] = [
        {
          rowNumber: 2,
          title: "  Jam Operasional ",
          category: "Umum",
          keywords: "",
          content: "Sudah ada di DB",
          isActive: true,
        },
        {
          rowNumber: 3,
          title: "Promo Baru",
          category: "Produk",
          keywords: "promo",
          content: "Diskon akhir tahun",
          isActive: true,
        },
        {
          rowNumber: 4,
          title: "promo baru",
          category: "Produk",
          keywords: "",
          content: "Duplikat dalam file",
          isActive: true,
        },
        {
          rowNumber: 5,
          title: "",
          category: "Umum",
          keywords: "",
          content: "Judul kosong",
          isActive: true,
        },
        {
          rowNumber: 6,
          title: "Valid Kedua",
          category: "Umum",
          keywords: "",
          content: "Melebihi kuota karena remainingQuota = 1",
          isActive: true,
        },
        {
          rowNumber: 7,
          title: "Status Salah",
          category: "Umum",
          keywords: "",
          content: "Ada parseError",
          isActive: true,
          parseError: "Nilai kolom aktif tidak valid",
        },
        {
          rowNumber: 8,
          title: "T".repeat(MAX_KB_TITLE_LENGTH + 1),
          category: "Umum",
          keywords: "",
          content: "Judul kepanjangan",
          isActive: true,
        },
        {
          rowNumber: 9,
          title: "Kategori Kepanjangan",
          category: "C".repeat(MAX_KB_CATEGORY_LENGTH + 1),
          keywords: "",
          content: "Konten ok",
          isActive: true,
        },
        {
          rowNumber: 10,
          title: "Keyword Kepanjangan",
          category: "Umum",
          keywords: "K".repeat(MAX_KB_KEYWORDS_LENGTH + 1),
          content: "Konten ok",
          isActive: true,
        },
        {
          rowNumber: 11,
          title: "Konten Kepanjangan",
          category: "Umum",
          keywords: "",
          content: "X".repeat(MAX_KB_CONTENT_LENGTH + 1),
          isActive: true,
        },
      ];

      const { rows: classified, summary } = classifyImportRows(
        rows,
        ["jam operasional"],
        1,
      );

      expect(classified.map((r) => r.status)).toEqual([
        "duplicate_db",
        "ready",
        "duplicate_file",
        "invalid",
        "over_quota",
        "invalid",
        "invalid",
        "invalid",
        "invalid",
        "invalid",
      ]);

      expect(summary).toEqual({
        total: 10,
        ready: 1,
        skippedDuplicate: 2,
        skippedQuota: 1,
        skippedInvalid: 6,
      });

      for (const row of classified) {
        if (row.status !== "ready") {
          expect(row.reason).toBeTruthy();
        }
      }
    });

    it("allows unlimited ready rows when remainingQuota is null", () => {
      const rows: ParsedKnowledgeRow[] = [
        { rowNumber: 2, title: "A", category: "Umum", keywords: "", content: "Isi A", isActive: true },
        { rowNumber: 3, title: "B", category: "Umum", keywords: "", content: "Isi B", isActive: true },
      ];
      const { rows: classified, summary } = classifyImportRows(rows, [], null);
      expect(classified.every((r) => r.status === "ready")).toBe(true);
      expect(summary).toEqual({
        total: 2,
        ready: 2,
        skippedDuplicate: 0,
        skippedQuota: 0,
        skippedInvalid: 0,
      });
    });
  });
});
