# Knowledge Base Spreadsheet/CSV Import Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Mengimplementasikan fitur import massal Knowledge Base AI Assistant dari file `.xlsx` atau `.csv` beserta sample template yang dapat diunduh langsung (`.xlsx` 2 sheet & `.csv` UTF-8 BOM), preview validasi per baris, skip+warning untuk duplikat & batas kuota, serta integrasi di tab Knowledge Base dan AI Setup Wizard.

**Architecture:** Parsing `.xlsx` / `.csv` dan pembuatan sample template dilakukan di modul pure-TS menggunakan `fflate` (~8 KB, 0 dependency, tanpa `DOMParser` agar bisa diuji di Node Vitest dan jalan di browser tanpa membebani bundle Cloudflare Workers). Penyimpanan massal dijalankan lewat `POST /api/bot/knowledge/import` yang memvalidasi Zod, mengecek judul eksisting & kuota FAQ paket, melakukan klasifikasi ulang di server, menyimpan baris `ready` dalam 1 multi-row `INSERT`, dan menghapus cache KV `tenant:cfg:{tenantId}:ai_kb_active` satu kali.

**Tech Stack:** Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS v4, Phosphor Icons, Zod v4, Neon PostgreSQL, Cloudflare KV, `fflate`, Vitest.

## Global Constraints

- File maks **2 MB** (`MAX_IMPORT_FILE_BYTES = 2 * 1024 * 1024`).
- Total uncompressed bytes XML `.xlsx` maks **10 MB** (`MAX_XLSX_UNCOMPRESSED_BYTES = 10 * 1024 * 1024`).
- Maks **200 baris data** per import (`MAX_KB_IMPORT_ROWS = 200`).
- Kolom template: `judul` (wajib, 1–200 char), `kategori` (opsional, default `"Umum"`, maks 60 char), `kata_kunci` (opsional, default `""`, maks 500 char), `konten` (wajib, 1–5000 char), `aktif` (opsional, default `true`).
- Duplikat judul (case-insensitive `trim().toLowerCase()`, baik terhadap DB maupun antar baris dalam file) dan baris yang melebihi sisa kuota FAQ paket harus **di-skip dengan warning** (bukan menggagalkan seluruh file).
- File `.xls` (legacy binary Excel 97–2003) ditolak dengan pesan ramah agar *Save As* ke `.xlsx` atau `.csv`.
- Permission wajib: `hasPermission(principal, "bot:manage")` (`401` bila belum login/tanpa tenant, `403` bila tidak berwenang).
- Hemat Neon CU: tidak ada loop `INSERT` satu per satu; gunakan 1 multi-row `INSERT` dan 1 `kvDelete`.
- Jangan ubah skema database (`KnowledgeEntry` tetap Neon-only).

---

### Task 1: Pasang `fflate` & Buat Generator Sample Template (`knowledgeTemplate.ts`)

**Files:**
- Modify: `package.json`, `package-lock.json` (via `npm install fflate`)
- Create: `src/lib/ai/knowledgeTemplate.ts`
- Test: `src/lib/ai/knowledgeTemplate.test.ts`

**Interfaces:**
- Produces:
  - `KB_TEMPLATE_HEADERS`: `readonly ["judul", "kategori", "kata_kunci", "konten", "aktif"]`
  - `KB_TEMPLATE_CSV_FILENAME`: `"template-knowledge-base-pintasend.csv"`
  - `KB_TEMPLATE_XLSX_FILENAME`: `"template-knowledge-base-pintasend.xlsx"`
  - `KB_TEMPLATE_SAMPLES`: `readonly KbTemplateSampleRow[]` (5 contoh bisnis Indonesia)
  - `buildKnowledgeCsvTemplate(): string` (UTF-8 BOM + CRLF + RFC4180 escaped)
  - `buildKnowledgeXlsxTemplate(): Uint8Array` (OOXML `.xlsx` 2 sheet: `Template KB` & `Panduan Pengisian`, header bold + fill lembut + lebar kolom + freeze row 1)

- [ ] **Step 1: Install `fflate`**

Run: `npm install fflate`
Expected: `package.json` menambahkan `"fflate"` pada `dependencies` tanpa error.

- [ ] **Step 2: Write the failing test `src/lib/ai/knowledgeTemplate.test.ts`**

```ts
import { strFromU8, unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import {
  buildKnowledgeCsvTemplate,
  buildKnowledgeXlsxTemplate,
  KB_TEMPLATE_HEADERS,
  KB_TEMPLATE_SAMPLES,
} from "./knowledgeTemplate";

describe("knowledgeTemplate", () => {
  it("exposes 5 sample rows and expected headers", () => {
    expect(KB_TEMPLATE_HEADERS).toEqual(["judul", "kategori", "kata_kunci", "konten", "aktif"]);
    expect(KB_TEMPLATE_SAMPLES.length).toBe(5);
    for (const row of KB_TEMPLATE_SAMPLES) {
      expect(row.judul.length).toBeGreaterThan(0);
      expect(row.konten.length).toBeGreaterThan(0);
    }
  });

  it("builds a UTF-8 BOM CSV template with CRLF and escaped quotes", () => {
    const csv = buildKnowledgeCsvTemplate();
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("judul,kategori,kata_kunci,konten,aktif\r\n");
    expect(csv).toContain("Jam Operasional");
    expect(csv).toContain("Garansi & Pengembalian");
  });

  it("builds a valid OOXML xlsx archive containing Template KB and Panduan Pengisian sheets", () => {
    const bytes = buildKnowledgeXlsxTemplate();
    expect(bytes).toBeInstanceOf(Uint8Array);
    // ZIP magic bytes: PK\x03\x04
    expect(bytes[0]).toBe(0x50);
    expect(bytes[1]).toBe(0x4b);

    const files = unzipSync(bytes);
    expect(files["[Content_Types].xml"]).toBeDefined();
    expect(files["xl/workbook.xml"]).toBeDefined();
    expect(files["xl/styles.xml"]).toBeDefined();
    expect(files["xl/worksheets/sheet1.xml"]).toBeDefined();
    expect(files["xl/worksheets/sheet2.xml"]).toBeDefined();

    const workbookXml = strFromU8(files["xl/workbook.xml"]);
    expect(workbookXml).toContain('name="Template KB"');
    expect(workbookXml).toContain('name="Panduan Pengisian"');

    const sheet1Xml = strFromU8(files["xl/worksheets/sheet1.xml"]);
    expect(sheet1Xml).toContain("Jam Operasional");
    expect(sheet1Xml).toContain("Daftar Harga &amp; Paket");
  });
});
```

- [ ] **Step 3: Run test to verify it fails**

Run: `npx vitest run src/lib/ai/knowledgeTemplate.test.ts`
Expected: FAIL — cannot resolve `./knowledgeTemplate`.

- [ ] **Step 4: Implement `src/lib/ai/knowledgeTemplate.ts`**

Buat generator pure-TS dengan:
- `xmlEscape(str)` untuk `& < > " '` serta menghapus karakter kontrol XML ilegal (`\x00-\x08`, `\x0B`, `\x0C`, `\x0E-\x1F`).
- `csvEscape(str)` untuk RFC4180 (bungkus dengan `"` bila mengandung `,`, `"`, `\n`, `\r`).
- `KB_TEMPLATE_HEADERS` dan 5 `KB_TEMPLATE_SAMPLES` (Jam Operasional, Daftar Harga & Paket, Cara Pemesanan, Pengiriman & Ongkir, Garansi & Pengembalian).
- `KB_TEMPLATE_GUIDE_ROWS` menjelaskan 5 kolom (`judul`, `kategori`, `kata_kunci`, `konten`, `aktif`), wajib/opsional, contoh nilai, alias yang diterima, serta aturan skip duplikat & batas kuota FAQ paket & batas 200 baris / 2 MB.
- `buildSheetXml({ rows, colWidths, freezeTopRow, headerStyleIndex, bodyStyleIndex })` menggunakan `t="inlineStr"` (sederhana, valid di Excel / Google Sheets / LibreOffice, tidak perlu `sharedStrings.xml`).
- `buildKnowledgeXlsxTemplate()` memanggil `zipSync` dengan:
  - `[Content_Types].xml`
  - `_rels/.rels`
  - `xl/workbook.xml`
  - `xl/_rels/workbook.xml.rels`
  - `xl/styles.xml` (style 0 = default wrap top, style 1 = header bold + fill hijau lembut `#E6F4EF` + border bawah tipis, style 2 = body wrap top)
  - `xl/worksheets/sheet1.xml` (`Template KB`)
  - `xl/worksheets/sheet2.xml` (`Panduan Pengisian`)

- [ ] **Step 5: Run test to verify it passes**

Run: `npx vitest run src/lib/ai/knowledgeTemplate.test.ts`
Expected: PASS (3/3 tests).

- [ ] **Step 6: Commit Task 1**

```bash
git add package.json package-lock.json src/lib/ai/knowledgeTemplate.ts src/lib/ai/knowledgeTemplate.test.ts
git commit -m "feat(kb): add fflate and KB CSV/XLSX sample template generator"
```

---

### Task 2: Buat Pure Parser & Row Classifier (`knowledgeImport.ts`)

**Files:**
- Create: `src/lib/ai/knowledgeImport.ts`
- Test: `src/lib/ai/knowledgeImport.test.ts`

**Interfaces:**
- Consumes: `fflate` (`unzipSync`, `strFromU8`), `KB_TEMPLATE_HEADERS` (opsional untuk pesan error)
- Produces:
  - Constants:
    - `MAX_IMPORT_FILE_BYTES = 2 * 1024 * 1024`
    - `MAX_XLSX_UNCOMPRESSED_BYTES = 10 * 1024 * 1024`
    - `MAX_KB_IMPORT_ROWS = 200`
    - `MAX_KB_TITLE_LENGTH = 200`
    - `MAX_KB_CATEGORY_LENGTH = 60`
    - `MAX_KB_KEYWORDS_LENGTH = 500`
    - `MAX_KB_CONTENT_LENGTH = 5000`
  - Types:
    - `ParsedKnowledgeRow`: `{ rowNumber: number; title: string; category: string; keywords: string; content: string; isActive: boolean; parseError?: string }`
    - `KnowledgeImportStatus`: `"ready" | "duplicate_db" | "duplicate_file" | "over_quota" | "invalid"`
    - `ClassifiedKnowledgeRow`: `ParsedKnowledgeRow & { status: KnowledgeImportStatus; reason?: string }`
    - `KnowledgeImportSummary`: `{ total: number; ready: number; skippedDuplicate: number; skippedQuota: number; skippedInvalid: number }`
    - `KnowledgeParseResult`: `{ ok: true; format: "csv" | "xlsx"; sheetName?: string; rows: ParsedKnowledgeRow[] } | { ok: false; error: string }`
  - Functions:
    - `normalizeKnowledgeTitle(title: string): string`
    - `parseKnowledgeCsv(text: string): KnowledgeParseResult`
    - `parseKnowledgeXlsx(bytes: Uint8Array): KnowledgeParseResult`
    - `parseKnowledgeFile(filename: string, bytes: Uint8Array): KnowledgeParseResult`
    - `classifyImportRows(rows: ParsedKnowledgeRow[], existingTitles: Iterable<string>, remainingQuota: number | null): { rows: ClassifiedKnowledgeRow[]; summary: KnowledgeImportSummary }`

- [ ] **Step 1: Write the failing test `src/lib/ai/knowledgeImport.test.ts`**

Tulis test yang mencakup:
1. Round-trip: `buildKnowledgeXlsxTemplate()` → `parseKnowledgeFile("template.xlsx", bytes)` menghasilkan tepat 5 baris valid lengkap dengan `title`, `category`, `keywords`, `content`, `isActive`.
2. Round-trip: `buildKnowledgeCsvTemplate()` → `parseKnowledgeFile("template.csv", utf8Bytes)` menghasilkan tepat 5 baris valid.
3. CSV delimiter `;` (Excel Indonesia), UTF-8 BOM, cell multi-baris di dalam tanda kutip ganda, escaped `""`, dan baris kosong diabaikan.
4. Normalisasi alias header (`Pertanyaan`, `Grup`, `Tags`, `Jawaban`, `Status`) dan nilai `aktif` (`ya`/`tidak`/`aktif`/`nonaktif`/`1`/`0`/`true`/`false`, nilai tak dikenal → `parseError`).
5. Penolakan `.xls` lama dengan pesan *Save As*, penolakan file > 2 MB, penolakan header wajib hilang (`judul`/`konten`), dan zip-bomb guard (`parseKnowledgeXlsx` menolak file corrupt/terlalu besar saat uncompressed).
6. XML `sharedStrings.xml` (termasuk rich-text `<r><t>`), `inlineStr`, numeric, boolean, sparse cell ref (`A1`, `D1`), serta XML entity decoding (`&amp;`, `&lt;`, `&gt;`, `&quot;`, `&apos;`, `&#10;`, `&#x2013;`).
7. `classifyImportRows`: deteksi `duplicate_db` (case-insensitive + trim), `duplicate_file`, `over_quota`, `invalid` (judul kosong / terlalu panjang / parseError), dan `ready` dengan hitungan `summary` akurat.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/lib/ai/knowledgeImport.test.ts`
Expected: FAIL — cannot resolve `./knowledgeImport`.

- [ ] **Step 3: Implement `src/lib/ai/knowledgeImport.ts`**

Implementasikan modul pure-TS tanpa `DOMParser`:
- `decodeXmlEntities(s)` mendukung `&amp;`, `&lt;`, `&gt;`, `&quot;`, `&apos;`, `&#NNN;`, `&#xHHH;`.
- `extractXmlText(fragment)` mengambil teks dari `<t ...>...</t>` (termasuk multi `<r><t>` untuk rich text dan `<t xml:space="preserve">`).
- `colRefToIndex(ref)` mengonversi `"A1"` → `0`, `"AA2"` → `26`.
- `readZipEntrySafe(files, path)` + filter `unzipSync(bytes, { filter: (f) => ... })` agar zip-bomb dihentikan *sebelum* mengalokasi memori besar (`totalUncompressed <= MAX_XLSX_UNCOMPRESSED_BYTES`).
- `resolveFirstSheetPath(files)` membaca `xl/workbook.xml` + `xl/_rels/workbook.xml.rels` (fallback `xl/worksheets/sheet1.xml`).
- `parseCsvRows(text, delimiter)` RFC4180 state machine yang mendukung newline dalam kutip ganda & `""`.
- `detectCsvDelimiter(text)` menghitung kemunculan `,` vs `;` di luar tanda kutip pada baris pertama.
- `mapTableToKnowledgeRows(table)` menemukan indeks kolom lewat alias (`title`, `category`, `keywords`, `content`, `isActive`), mengabaikan baris kosong sepenuhnya, membatasi maks `MAX_KB_IMPORT_ROWS` (bila > 200 baris data kembalikan error jelas), dan memvalidasi panjang & status `aktif`.
- `classifyImportRows(rows, existingTitles, remainingQuota)`:
  - Gunakan `Set<string>` dari `normalizeKnowledgeTitle`.
  - Cek berurutan: `parseError` / panjang / kosong → `invalid`; ada di `existingSet` → `duplicate_db`; ada di `seenInFile` → `duplicate_file`; `remainingQuota !== null && readyCount >= remainingQuota` → `over_quota`; selain itu `ready`.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/lib/ai/knowledgeImport.test.ts`
Expected: PASS (semua test hijau).

- [ ] **Step 5: Commit Task 2**

```bash
git add src/lib/ai/knowledgeImport.ts src/lib/ai/knowledgeImport.test.ts
git commit -m "feat(kb): add pure CSV/XLSX parser and import row classifier"
```

---

### Task 3: Bulk Store Method + API Route (`GET /api/bot/knowledge` & `POST /api/bot/knowledge/import`)

**Files:**
- Modify: `src/lib/ai/knowledgeStore.ts` (tambah `bulkCreateKnowledgeEntries`)
- Modify: `src/app/api/bot/knowledge/route.ts` (tambah `quota` pada `GET`)
- Create: `src/app/api/bot/knowledge/import/route.ts`
- Test: `src/app/api/bot/knowledge/import/route.test.ts`

**Interfaces:**
- Consumes: `classifyImportRows`, `ParsedKnowledgeRow`, `KnowledgeImportStatus`, `MAX_KB_IMPORT_ROWS`, `MAX_KB_TITLE_LENGTH`, `MAX_KB_CATEGORY_LENGTH`, `MAX_KB_KEYWORDS_LENGTH`, `MAX_KB_CONTENT_LENGTH`, `checkFaqQuota`
- Produces:
  - `BulkImportKnowledgeResult`:
    ```ts
    export interface KnowledgeImportWarning {
      rowNumber: number;
      title: string;
      status: Exclude<KnowledgeImportStatus, "ready">;
      reason: string;
    }
    export interface BulkImportKnowledgeResult {
      inserted: KnowledgeEntryRecord[];
      summary: {
        total: number;
        imported: number;
        skippedDuplicate: number;
        skippedQuota: number;
        skippedInvalid: number;
      };
      warnings: KnowledgeImportWarning[];
      quota: { used: number; max: number | null };
    }
    ```
  - `bulkCreateKnowledgeEntries(input: { tenantId: string; entries: ParsedKnowledgeRow[]; createdBy?: string | null }): Promise<BulkImportKnowledgeResult>`
  - `POST /api/bot/knowledge/import` → `{ ok: true, data: { inserted, summary, warnings }, quota }`

- [ ] **Step 1: Write the failing test `src/app/api/bot/knowledge/import/route.test.ts`**

Mock `@/lib/auth`, `@/lib/abac`, `@/lib/ai/knowledgeStore` (untuk test route) — plus test langsung untuk `bulkCreateKnowledgeEntries` dengan mock `@/lib/db`, `@/lib/quota`, `@/lib/cache/kv` di file test yang sama atau terpisah (`src/lib/ai/knowledgeStore.test.ts`).
Cakupan wajib:
1. `401` tanpa sesi / tanpa `tenantId`.
2. `403` saat `hasPermission(principal, "bot:manage")` false.
3. `400` payload kosong / `entries` bukan array / > 200 baris / tipe field salah.
4. `200` campuran baris valid, duplikat DB, duplikat di file, dan melebihi kuota: hanya baris `ready` yang di-insert dalam **1 multi-row `INSERT`**, `kvDelete` dipanggil **1x**, `summary` dan `warnings` akurat.
5. `200` ketika semua baris di-skip (`imported: 0`): tidak memanggil `INSERT` dan tidak memanggil `kvDelete`, namun tetap mengembalikan `warnings` lengkap.

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/app/api/bot/knowledge/import/route.test.ts src/lib/ai/knowledgeStore.test.ts`
Expected: FAIL — `route.ts` belum ada / `bulkCreateKnowledgeEntries` belum diekspor.

- [ ] **Step 3: Implement `bulkCreateKnowledgeEntries` in `src/lib/ai/knowledgeStore.ts`**

- Query 1: `SELECT LOWER(TRIM(title)) AS norm_title FROM "KnowledgeEntry" WHERE "tenantId" = $1`
- Query 2: `const quota = await checkFaqQuota(input.tenantId)`
- Hitung `const existingTitles = new Set(existingRows.map((r) => r.norm_title))`
- Hitung `const remainingQuota = quota.max === null ? null : Math.max(0, quota.max - existingRows.length)`
- Jalankan `classifyImportRows(input.entries, existingTitles, remainingQuota)`.
- Untuk semua baris `status === "ready"`, lakukan **1** `INSERT INTO "KnowledgeEntry" (id, "tenantId", title, category, content, keywords, "isActive", "createdBy") VALUES ... RETURNING id, "tenantId", title, category, content, keywords, "isActive", "createdBy", "createdAt", "updatedAt"`.
- Bila `inserted.length > 0`, panggil `await kvDelete(aiKbActiveCacheKey(input.tenantId))`.
- Kembalikan `{ inserted, summary, warnings, quota: { used: existingRows.length + inserted.length, max: quota.max } }`.

- [ ] **Step 4: Update `GET /api/bot/knowledge/route.ts` to include `quota`**

Panggil `checkFaqQuota(principal.tenantId)` secara paralel (`Promise.all`) dengan `listKnowledgeEntries(principal.tenantId, false)` dan sertakan `quota: { used: quota.used, max: quota.max }` pada response JSON `GET`.

- [ ] **Step 5: Implement `src/app/api/bot/knowledge/import/route.ts`**

Gunakan Zod (`z.object({ entries: z.array(entrySchema).min(1).max(MAX_KB_IMPORT_ROWS) })`).
Catatan: untuk string `title`/`category`/`keywords`/`content`, validasi `z.string().max(...)` (biarkan server `classifyImportRows` menangani string kosong sebagai `invalid` skip+warning bila dikirim, sementara tipe salah / >200 baris tetap `400`).
Kembalikan:
```ts
return Response.json({
  ok: true,
  data: {
    inserted: result.inserted,
    summary: result.summary,
    warnings: result.warnings,
  },
  quota: result.quota,
});
```

- [ ] **Step 6: Run tests to verify they pass**

Run: `npx vitest run src/app/api/bot/knowledge/import/route.test.ts src/lib/ai/knowledgeStore.test.ts`
Expected: PASS (semua test hijau).

- [ ] **Step 7: Commit Task 3**

```bash
git add src/lib/ai/knowledgeStore.ts src/lib/ai/knowledgeStore.test.ts src/app/api/bot/knowledge/route.ts src/app/api/bot/knowledge/import/route.ts src/app/api/bot/knowledge/import/route.test.ts
git commit -m "feat(kb): add bulk KB import endpoint and return FAQ quota on GET"
```

---

### Task 4: Buat Komponen Modal Reusable `KnowledgeImportModal.tsx`

**Files:**
- Create: `src/components/bot/KnowledgeImportModal.tsx`

**Interfaces:**
- Consumes:
  - `buildKnowledgeCsvTemplate`, `buildKnowledgeXlsxTemplate`, `KB_TEMPLATE_CSV_FILENAME`, `KB_TEMPLATE_XLSX_FILENAME`
  - `parseKnowledgeFile`, `classifyImportRows`, `MAX_IMPORT_FILE_BYTES`, `MAX_KB_IMPORT_ROWS`
  - `POST /api/bot/knowledge/import` & `GET /api/bot/knowledge`
- Produces:
  ```ts
  export interface KnowledgeImportQuota {
    used: number;
    max: number | null;
  }
  export interface KnowledgeImportModalProps {
    open: boolean;
    onClose: () => void;
    existingTitles: string[];
    quota: KnowledgeImportQuota | null;
    onImported: (inserted: KnowledgeEntryRecord[], quota: KnowledgeImportQuota | null) => void;
  }
  ```

- [ ] **Step 1: Implement `src/components/bot/KnowledgeImportModal.tsx`**

Desain 3 tahap responsif (`bg-surface`, `border-line`, `text-fg`, `text-fg-muted`, `accent`, `rounded-2xl`, `bk-tabular`, aksesibel dengan `role="dialog"`, `aria-modal="true"`, tutup via `Escape` / klik backdrop saat tidak sedang uploading):
- **Tahap 1 — Upload & Template:**
  - Strip status **Sisa Kuota FAQ** (`used / max` atau `Tanpa batas`). Bila `remaining === 0`, tampilkan banner peringatan amber + `<Link href="/langganan">Upgrade paket</Link>`.
  - Kartu **Download Sample Template** dengan 2 tombol: **Excel (.xlsx)** (`buildKnowledgeXlsxTemplate`) dan **CSV (.csv)** (`buildKnowledgeCsvTemplate`), memakai Blob download helper dengan `URL.revokeObjectURL`.
  - Ringkasan kolom wajib (`judul`, `konten`) dan opsional (`kategori`, `kata_kunci`, `aktif`).
  - Dropzone drag-and-drop & `<input type="file" accept=".xlsx,.csv" />` (pesan error inline bila file `.xls`, terlalu besar, atau format/header salah).
- **Tahap 2 — Preview & Validasi:**
  - 4 chip ringkasan: `Siap`, `Duplikat (skip)`, `Kuota (skip)`, `Error (skip)`.
  - Banner warning amber bila `skipped > 0` (dengan tautan `/langganan` bila `skippedQuota > 0`).
  - Filter tabs: `Semua`, `Siap`, `Skip / Warning`.
  - Tabel preview scroll horizontal + vertikal (`max-h-[42vh]`) menampilkan: `Baris`, `Judul`, `Kategori`, `Aktif`, `Status / Alasan`.
  - Footer: `Ganti File`, `Batal`, `Import X Entri` (disabled bila `ready === 0` atau `submitting`).
- **Tahap 3 — Ringkasan Hasil:**
  - Banner hijau bila `imported > 0` (atau amber bila `imported === 0`).
  - Info kuota terbaru (`used / max`).
  - Daftar rincian warning jika `warnings.length > 0`.
  - Tombol `Selesai`.
- Bila prop `quota` bernilai `null` saat modal dibuka, fetch ringan `GET /api/bot/knowledge` sekali untuk mengambil `quota` & `existingTitles` terbaru.

- [ ] **Step 2: Typecheck**

Run: `npx tsc --noEmit`
Expected: 0 errors.

- [ ] **Step 3: Commit Task 4**

```bash
git add src/components/bot/KnowledgeImportModal.tsx
git commit -m "feat(kb): add reusable KnowledgeImportModal with template download and preview"
```

---

### Task 5: Integrasikan ke `AiKnowledgePanel.tsx` & `AiSetupWizard.tsx` + Verifikasi Akhir

**Files:**
- Modify: `src/components/bot/AiKnowledgePanel.tsx`
- Modify: `src/components/bot/AiSetupWizard.tsx`

**Interfaces:**
- Consumes: `KnowledgeImportModal`, `type KnowledgeImportQuota`

- [ ] **Step 1: Wire `KnowledgeImportModal` into `AiKnowledgePanel.tsx`**

- Simpan state `kbQuota` (`useState<KnowledgeImportQuota | null>(null)`) dari response `GET /api/bot/knowledge` (`kbRes.quota`).
- Simpan state `showImportModal` (`useState(false)`).
- Tambah tombol **"Import Excel / CSV"** (ikon `UploadSimple`) di header kartu `Tambah Pengetahuan Baru` (hanya saat `canManage`) dan/atau saat `entries.length === 0`.
- Pada `onImported(inserted, nextQuota)`: prepend `inserted` ke `entries`, update `kbQuota`, dan set `msg` ringkas bila ada entri yang masuk.
- Tampilkan info kuota tipis di header `Daftar Pengetahuan` bila `kbQuota` tersedia (`X / Y kuota terpakai`).

- [ ] **Step 2: Wire `KnowledgeImportModal` into `AiSetupWizard.tsx`**

- Tambah `UploadSimple` dari `@phosphor-icons/react` dan import `KnowledgeImportModal`.
- Tambah state `showImportModal` dan `kbQuota`.
- Pada `step === 3`, tambah tombol **"Import Excel / CSV"** di kanan header `Tambah Pengetahuan Singkat` (sejajar `flex items-start justify-between gap-3`).
- Pada `onImported(inserted, nextQuota)`: prepend ke `entries` (mapping ke `WizardEntry`), update `kbQuota`, set `msg`.

- [ ] **Step 3: Verify typecheck, tests, and static UI checks**

Run:
1. `npx tsc --noEmit`
2. `npx vitest run src/lib/ai/knowledgeTemplate.test.ts src/lib/ai/knowledgeImport.test.ts src/lib/ai/knowledgeStore.test.ts src/app/api/bot/knowledge/import/route.test.ts`
3. `& "C:\Users\synar\.gemini\skills\impeccable\bin\impeccable.cmd" detect src/components/bot/KnowledgeImportModal.tsx src/components/bot/AiKnowledgePanel.tsx src/components/bot/AiSetupWizard.tsx` (jika binary tersedia; bila tidak, skip dengan catatan).

Expected: `tsc --noEmit` 0 error, seluruh test vitest PASS.

- [ ] **Step 4: Commit Task 5**

```bash
git add src/components/bot/AiKnowledgePanel.tsx src/components/bot/AiSetupWizard.tsx
git commit -m "feat(kb): wire spreadsheet/CSV import modal into Knowledge Base tab and Setup Wizard"
```
