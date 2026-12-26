import { strToU8, zipSync } from "fflate";

export const KB_TEMPLATE_HEADERS = [
  "judul",
  "kategori",
  "kata_kunci",
  "konten",
  "aktif",
] as const;

export const KB_TEMPLATE_CSV_FILENAME = "template-knowledge-base-pintasend.csv";
export const KB_TEMPLATE_XLSX_FILENAME = "template-knowledge-base-pintasend.xlsx";

export interface KbTemplateSampleRow {
  judul: string;
  kategori: string;
  kata_kunci: string;
  konten: string;
  aktif: string;
}

export const KB_TEMPLATE_SAMPLES: readonly KbTemplateSampleRow[] = [
  {
    judul: "Jam Operasional",
    kategori: "Umum",
    kata_kunci: "jam, buka, tutup, operasional, weekend",
    konten:
      "Layanan pelanggan dan pengiriman kami beroperasi Senin–Sabtu pukul 09.00–17.00 WIB. Pesanan yang masuk di luar jam operasional atau hari Minggu akan diproses pada hari kerja berikutnya.",
    aktif: "ya",
  },
  {
    judul: "Daftar Harga & Paket",
    kategori: "Produk",
    kata_kunci: "harga, biaya, paket, tarif, promo",
    konten:
      "Tersedia tiga pilihan paket: Starter (Rp150.000/bulan), Growth (Rp350.000/bulan), dan Business (Rp750.000/bulan). Pembelian tahunan mendapatkan diskon 20% dan gratis konsultasi onboarding.",
    aktif: "ya",
  },
  {
    judul: "Cara Pemesanan",
    kategori: "Transaksi",
    kata_kunci: "pesan, order, beli, checkout, bayar",
    konten:
      "Pilih produk atau paket yang diinginkan, kirimkan nama lengkap beserta alamat email aktif, lalu lakukan pembayaran melalui QRIS atau transfer bank (BCA/Mandiri). Bukti bayar akan diverifikasi otomatis dalam 5 menit.",
    aktif: "ya",
  },
  {
    judul: "Pengiriman & Ongkir",
    kategori: "Pengiriman",
    kata_kunci: "kirim, ongkir, kurir, ekspedisi, estimasi",
    konten:
      "Pengiriman barang fisik menggunakan JNE, J&T, dan SiCepat dari gudang Jakarta Selatan. Estimasi tiba 1–2 hari kerja untuk Jabodetabek dan 2–5 hari kerja untuk luar kota; gratis ongkir untuk belanja minimal Rp300.000.",
    aktif: "ya",
  },
  {
    judul: "Garansi & Pengembalian",
    kategori: "Layanan",
    kata_kunci: "garansi, retur, refund, tukar, rusak",
    konten:
      "Produk dilindungi garansi tukar baru 7 hari sejak diterima apabila cacat produksi atau salah kirim. Sertakan video unboxing tanpa jeda dan hubungi admin maksimal 7x24 jam setelah paket tiba.",
    aktif: "ya",
  },
] as const;

const KB_TEMPLATE_GUIDE_HEADERS = [
  "Kolom",
  "Wajib",
  "Batas / Default",
  "Alias yang Diterima",
  "Keterangan & Contoh",
] as const;

const KB_TEMPLATE_GUIDE_ROWS: ReadonlyArray<readonly string[]> = [
  [
    "judul",
    "Wajib",
    "1–200 karakter",
    "judul, title, pertanyaan, question, topik, topic, nama",
    "Judul atau topik FAQ. Baris dengan judul duplikat (tidak peka huruf besar/kecil) akan di-skip dengan peringatan. Contoh: Jam Operasional",
  ],
  [
    "kategori",
    "Opsional",
    'Default "Umum", maks 60 karakter',
    "kategori, category, grup, group, bagian",
    "Pengelompokan FAQ agar mudah dikelola. Contoh: Umum, Produk, Transaksi, Pengiriman, Layanan",
  ],
  [
    "kata_kunci",
    "Opsional",
    'Default "", maks 500 karakter',
    "kata_kunci, katakunci, keywords, keyword, tags, tag, label",
    "Kata kunci dipisahkan koma untuk membantu pencarian AI. Contoh: harga, paket, promo",
  ],
  [
    "konten",
    "Wajib",
    "1–5000 karakter",
    "konten, content, isi, jawaban, answer, deskripsi, detail",
    "Jawaban lengkap yang menjadi referensi asisten AI saat membalas pelanggan.",
  ],
  [
    "aktif",
    "Opsional",
    "Default ya (true)",
    "aktif, active, status, is_active, enabled",
    "Aktif: ya, yes, true, 1, aktif (atau kosong). Nonaktif: tidak, no, false, 0, nonaktif.",
  ],
  [
    "Batas Import",
    "Info",
    "Maks 2 MB / 200 baris",
    "Format: .xlsx atau .csv",
    "File .xls lama (Excel 97–2003) perlu di-Save As ke .xlsx atau .csv. Baris melebihi sisa kuota FAQ paket akan di-skip otomatis.",
  ],
];

const ILLEGAL_XML_CONTROL_CHARS = /[\x00-\x08\x0B\x0C\x0E-\x1F]/g;

function xmlEscape(value: string): string {
  return value
    .replace(ILLEGAL_XML_CONTROL_CHARS, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function csvEscape(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

function sampleRowToCells(row: KbTemplateSampleRow): string[] {
  return [row.judul, row.kategori, row.kata_kunci, row.konten, row.aktif];
}

export function buildKnowledgeCsvTemplate(): string {
  const rows: string[][] = [
    [...KB_TEMPLATE_HEADERS],
    ...KB_TEMPLATE_SAMPLES.map(sampleRowToCells),
  ];
  const body = rows.map((cols) => cols.map(csvEscape).join(",")).join("\r\n");
  return `\uFEFF${body}\r\n`;
}

function columnIndexToLetter(index: number): string {
  let n = index;
  let result = "";
  while (n >= 0) {
    result = String.fromCharCode((n % 26) + 65) + result;
    n = Math.floor(n / 26) - 1;
  }
  return result;
}

interface SheetXmlOptions {
  rows: ReadonlyArray<ReadonlyArray<string>>;
  colWidths: readonly number[];
  freezeTopRow: boolean;
  headerStyleIndex: number;
  bodyStyleIndex: number;
  tabSelected?: boolean;
}

function buildSheetXml(options: SheetXmlOptions): string {
  const {
    rows,
    colWidths,
    freezeTopRow,
    headerStyleIndex,
    bodyStyleIndex,
    tabSelected = false,
  } = options;

  const sheetViewAttrs = tabSelected
    ? 'tabSelected="1" workbookViewId="0"'
    : 'workbookViewId="0"';

  const paneXml = freezeTopRow
    ? '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>'
    : "";

  const colsXml = colWidths
    .map(
      (width, i) =>
        `<col min="${i + 1}" max="${i + 1}" width="${width}" customWidth="1"/>`,
    )
    .join("");

  const rowsXml = rows
    .map((cells, rowIdx) => {
      const rowNum = rowIdx + 1;
      const styleIdx = rowIdx === 0 ? headerStyleIndex : bodyStyleIndex;
      const cellsXml = cells
        .map((cellValue, colIdx) => {
          const ref = `${columnIndexToLetter(colIdx)}${rowNum}`;
          const escaped = xmlEscape(cellValue);
          return `<c r="${ref}" t="inlineStr" s="${styleIdx}"><is><t xml:space="preserve">${escaped}</t></is></c>`;
        })
        .join("");
      return `<row r="${rowNum}">${cellsXml}</row>`;
    })
    .join("");

  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    `<sheetViews><sheetView ${sheetViewAttrs}>${paneXml}</sheetView></sheetViews>` +
    `<cols>${colsXml}</cols>` +
    `<sheetData>${rowsXml}</sheetData>` +
    "</worksheet>"
  );
}

const CONTENT_TYPES_XML =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
  '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
  '<Default Extension="xml" ContentType="application/xml"/>' +
  '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
  '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
  '<Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
  '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
  "</Types>";

const ROOT_RELS_XML =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
  '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
  "</Relationships>";

const WORKBOOK_XML =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ' +
  'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
  "<sheets>" +
  '<sheet name="Template KB" sheetId="1" r:id="rId1"/>' +
  '<sheet name="Panduan Pengisian" sheetId="2" r:id="rId2"/>' +
  "</sheets>" +
  "</workbook>";

const WORKBOOK_RELS_XML =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
  '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' +
  '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>' +
  '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
  "</Relationships>";

const STYLES_XML =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
  '<fonts count="2">' +
  '<font><sz val="11"/><color rgb="FF0F172A"/><name val="Calibri"/></font>' +
  '<font><b/><sz val="11"/><color rgb="FF0F172A"/><name val="Calibri"/></font>' +
  "</fonts>" +
  '<fills count="3">' +
  '<fill><patternFill patternType="none"/></fill>' +
  '<fill><patternFill patternType="gray125"/></fill>' +
  '<fill><patternFill patternType="solid"><fgColor rgb="FFE6F4EF"/></patternFill></fill>' +
  "</fills>" +
  '<borders count="2">' +
  "<border><left/><right/><top/><bottom/><diagonal/></border>" +
  '<border><left/><right/><top/><bottom style="thin"><color rgb="FFB7DDD0"/></bottom><diagonal/></border>' +
  "</borders>" +
  '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
  '<cellXfs count="3">' +
  '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>' +
  '<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>' +
  '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>' +
  "</cellXfs>" +
  '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
  "</styleSheet>";

export function buildKnowledgeXlsxTemplate(): Uint8Array {
  const sheet1Xml = buildSheetXml({
    rows: [[...KB_TEMPLATE_HEADERS], ...KB_TEMPLATE_SAMPLES.map(sampleRowToCells)],
    colWidths: [28, 16, 32, 64, 10],
    freezeTopRow: true,
    headerStyleIndex: 1,
    bodyStyleIndex: 2,
    tabSelected: true,
  });

  const sheet2Xml = buildSheetXml({
    rows: [[...KB_TEMPLATE_GUIDE_HEADERS], ...KB_TEMPLATE_GUIDE_ROWS],
    colWidths: [18, 12, 28, 42, 62],
    freezeTopRow: true,
    headerStyleIndex: 1,
    bodyStyleIndex: 2,
  });

  return zipSync({
    "[Content_Types].xml": strToU8(CONTENT_TYPES_XML),
    "_rels/.rels": strToU8(ROOT_RELS_XML),
    "xl/workbook.xml": strToU8(WORKBOOK_XML),
    "xl/_rels/workbook.xml.rels": strToU8(WORKBOOK_RELS_XML),
    "xl/styles.xml": strToU8(STYLES_XML),
    "xl/worksheets/sheet1.xml": strToU8(sheet1Xml),
    "xl/worksheets/sheet2.xml": strToU8(sheet2Xml),
  });
}
