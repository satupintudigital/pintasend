# Desain Fitur: Import Knowledge Base AI Assistant (Spreadsheet `.xlsx` / `.csv`) + Sample Template

- **Tanggal:** 2026-12-26
- **Status:** Draft untuk review user
- **Pendekatan Terpilih:** Opsi A — Parse di browser (`.xlsx` & `.csv` via `fflate` + parser XML/CSV pure-TS) + bulk JSON API (`POST /api/bot/knowledge/import`), serta generator sample template client-side (`.xlsx` 2 sheet & `.csv`).

## 1. Tujuan & Ruang Lingkup

Memungkinkan tenant (role dengan permission `bot:manage`: Supervisor, Admin Tenant, Owner) mengimpor banyak entri Knowledge Base (`KnowledgeEntry`) sekaligus dari file spreadsheet **`.xlsx`** atau **`.csv`**, lengkap dengan:

1. **Sample template siap pakai** (`.xlsx` berisi 2 sheet: *Template KB* & *Panduan Pengisian*, serta `.csv` UTF-8 BOM) yang dapat diunduh langsung dari modal import.
2. **Preview tabel sebelum simpan** yang menandai status setiap baris (*Siap*, *Duplikat DB*, *Duplikat di File*, *Melebihi Kuota*, *Error*).
3. **Skip + warning untuk duplikat & kelebihan kuota** (bukan menggagalkan seluruh file).
4. **Ditempatkan di 2 lokasi** menggunakan komponen modal yang sama:
   - Tab **Knowledge Base** (`src/components/bot/AiKnowledgePanel.tsx`)
   - **AI Setup Wizard langkah 3** (`src/components/bot/AiSetupWizard.tsx`)

### Di Luar Ruang Lingkup (YAGNI)
- File biner legacy `.xls` (Excel 97–2003) tidak diparse; sistem menampilkan pesan ramah agar user *Save As* ke `.xlsx` atau `.csv`.
- Update/overwrite entri eksisting saat judul duplikat (diputuskan: **skip + warning**).
- Import dari URL eksternal / Google Sheets OAuth.
- Perubahan skema database `KnowledgeEntry` (semua kolom sudah tersedia di Neon; `KnowledgeEntry` tetap Neon-only dengan cache KV `tenant:cfg:{tenantId}:ai_kb_active`).

## 2. Arsitektur & Unit Modular

| File | Tanggung Jawab | Dependensi |
|---|---|---|
| `src/lib/ai/knowledgeTemplate.ts` | Sumber tunggal definisi header (`judul`, `kategori`, `kata_kunci`, `konten`, `aktif`), 5 sample rows bisnis Indonesia, panduan pengisian, `buildKnowledgeCsvTemplate()`, `buildKnowledgeXlsxTemplate()` | `fflate` (`zipSync`, `strToU8`) |
| `src/lib/ai/knowledgeImport.ts` | Pure parser & classifier (tanpa `DOMParser` sehingga jalan identik di browser & Vitest Node): `parseKnowledgeFile(filename, bytes)`, `parseKnowledgeCsv(text)`, `parseKnowledgeXlsx(bytes)`, `classifyImportRows(rows, existingTitles, remainingQuota)` | `fflate` (`unzipSync`, `strFromU8`) |
| `src/lib/ai/knowledgeStore.ts` | Tambah `bulkCreateKnowledgeEntries({ tenantId, entries, createdBy })`: 1 query ambil judul eksisting, cek kuota FAQ, klasifikasi ulang di server, 1 multi-row `INSERT`, 1 invalidasi cache KV | `@/lib/db`, `@/lib/quota`, `@/lib/cache/kv`, `classifyImportRows` |
| `src/app/api/bot/knowledge/route.ts` | Tambah field `quota: { used, max }` pada response `GET` agar UI menampilkan sisa kuota akurat sebelum upload | `checkFaqQuota` |
| `src/app/api/bot/knowledge/import/route.ts` | Endpoint `POST` bulk import JSON (auth + `bot:manage`, validasi Zod, panggil `bulkCreateKnowledgeEntries`, kembalikan `{ inserted, summary, warnings, quota }`) | `abac`, `zod`, `knowledgeStore` |
| `src/components/bot/KnowledgeImportModal.tsx` | Modal reusable 3 tahap: (1) Download Template & Upload File, (2) Preview Tabel & Filter Warning, (3) Ringkasan Hasil Import | `knowledgeTemplate`, `knowledgeImport` |
| `src/components/bot/AiKnowledgePanel.tsx` | Tombol `"Import Excel / CSV"` di tab `kb` + sinkronisasi `entries` dan `quota` setelah import | `KnowledgeImportModal` |
| `src/components/bot/AiSetupWizard.tsx` | Tombol `"Import Excel / CSV"` di langkah 3 + sinkronisasi `entries` dan `quota` setelah import | `KnowledgeImportModal` |

## 3. Spesifikasi Format Kolom & Validasi

| Kolom Template | Wajib | Alias Header (lowercase, abaikan spasi/`_`/`-`) | Default / Batas |
|---|---|---|---|
| `judul` | Ya | `judul`, `title`, `pertanyaan`, `question`, `topik`, `topic`, `nama` | trim, 1–200 karakter |
| `kategori` | Tidak | `kategori`, `category`, `grup`, `group`, `bagian` | `"Umum"`, maks 60 karakter |
| `kata_kunci` | Tidak | `katakunci`, `keywords`, `keyword`, `tags`, `tag`, `label` | `""`, maks 500 karakter |
| `konten` | Ya | `konten`, `content`, `isi`, `jawaban`, `answer`, `deskripsi`, `detail` | trim, 1–5.000 karakter |
| `aktif` | Tidak | `aktif`, `active`, `status`, `isactive`, `enabled` | `true` (`ya`/`yes`/`true`/`1`/`aktif` → `true`; `tidak`/`no`/`false`/`0`/`nonaktif` → `false`; kosong → `true`; selain itu → `invalid`) |

### Batas Keamanan & Performa
- Ukuran file maks **2 MB** (`MAX_IMPORT_FILE_BYTES`).
- Total ukuran dekompresi XML di dalam `.xlsx` maks **10 MB** (`MAX_XLSX_UNCOMPRESSED_BYTES`) untuk mencegah zip-bomb.
- Maks **200 baris data** per file import (`MAX_KB_IMPORT_ROWS`), sejalan dengan `LIMIT 200` pada `listKnowledgeEntries`.
- Pemisah CSV dideteksi otomatis antara `,` dan `;` dari baris header (mendukung Excel locale Indonesia).
- CSV parser mendukung penuh RFC4180 multi-baris (newline di dalam tanda kutip ganda) dan escape `""`, serta menghapus UTF-8 BOM `\uFEFF`.
- XML reader `.xlsx` mendekode entity XML standar (`&amp;`, `&lt;`, `&gt;`, `&quot;`, `&apos;`, `&#...;`, `&#x...;`), membaca `xl/workbook.xml` + `xl/_rels/workbook.xml.rels` untuk memilih sheet pertama (fallback `xl/worksheets/sheet1.xml`), mendukung `sharedStrings.xml` (termasuk rich-text `<r><t>`), `inlineStr`, `str`, `b`, dan numeric/general, serta mengonversi referensi kolom sparse (`A1`, `C2`, ...) ke array rapat.
- Baris kosong sepenuhnya (semua sel whitespace) dilewati otomatis tanpa dihitung sebagai error.

## 4. Klasifikasi Baris, Duplikat, Kuota & API

### Status Klasifikasi (`classifyImportRows`)
Setiap baris diberi `rowNumber` (nomor baris 1-based di spreadsheet, header = baris 1, data pertama = baris 2) dan tepat satu status:
1. `invalid` — `judul` kosong / >200 char, `konten` kosong / >5.000 char, `kategori` >60 char, `kata_kunci` >500 char, atau nilai kolom `aktif` tidak dikenali.
2. `duplicate_db` — `normalizeTitle(judul)` (`trim().toLowerCase()`) sudah ada di tabel `KnowledgeEntry` milik tenant.
3. `duplicate_file` — `normalizeTitle(judul)` sudah muncul pada baris valid sebelumnya dalam file yang sama.
4. `over_quota` — baris valid & unik, tetapi sisa kuota FAQ paket (`max - used`, jika `max !== null`) sudah `0`.
5. `ready` — siap di-insert ke database.

### Kontrak API

**`GET /api/bot/knowledge`** — menambahkan properti `quota`:
```json
{
  "ok": true,
  "canManage": true,
  "data": [ /* KnowledgeEntryRecord[] */ ],
  "quota": { "used": 4, "max": 10 }
}
```
(`max: null` berarti tanpa batas.)

**`POST /api/bot/knowledge/import`**
- Auth: `401` jika belum login / tidak punya tenant; `403` jika tidak punya `bot:manage`.
- Body (divalidasi Zod):
  ```json
  {
    "entries": [
      {
        "rowNumber": 2,
        "title": "Jam Operasional",
        "category": "Umum",
        "keywords": "jam, buka, operasional",
        "content": "Kami buka Senin–Sabtu pukul 09.00–17.00 WIB.",
        "isActive": true
      }
    ]
  }
  ```
  `entries` wajib array panjang `1..200`. Payload invalid mengembalikan `400`.
- Proses di server (`bulkCreateKnowledgeEntries`):
  1. `SELECT LOWER(TRIM(title)) AS title FROM "KnowledgeEntry" WHERE "tenantId" = $1` (1 query — sekaligus dipakai sebagai sumber jumlah `used` aktual bila `checkFaqQuota` perlu menghitung sisa kuota, atau dipasangkan dengan `checkFaqQuota(tenantId)` agar formula `Plan.maxFaq + bonus add-on` tetap satu sumber kebenaran).
  2. Hitung `remainingQuota = quota.max === null ? null : Math.max(0, quota.max - existingTitles.length)`.
  3. Jalankan `classifyImportRows(entries, existingTitleSet, remainingQuota)`.
  4. Jika ada baris `ready`, jalankan **1 multi-row `INSERT INTO "KnowledgeEntry" (id, "tenantId", title, category, content, keywords, "isActive", "createdBy") VALUES ... RETURNING ...`** dan **1 `kvDelete(aiKbActiveCacheKey(tenantId))`**.
  5. Kembalikan `200 OK` (termasuk bila `imported === 0` karena semua di-skip, agar modal dapat merender ringkasan warning lengkap per baris):
     ```json
     {
       "ok": true,
       "data": {
         "inserted": [ /* KnowledgeEntryRecord[] */ ],
         "summary": {
           "total": 5,
           "imported": 3,
           "skippedDuplicate": 1,
           "skippedQuota": 1,
           "skippedInvalid": 0
         },
         "warnings": [
           { "rowNumber": 4, "title": "Jam Operasional", "status": "duplicate_db", "reason": "Judul sudah ada di Knowledge Base." }
         ]
       },
       "quota": { "used": 7, "max": 10 }
     }
     ```
- Error database/tak terduga → `500` `{ error: "Gagal mengimpor Knowledge Base" }`.

## 5. Sample Template (`.xlsx` & `.csv`)

5 contoh data realistis bisnis Indonesia pada `KB_TEMPLATE_SAMPLES`:
1. **Jam Operasional** (`Umum`, `jam, buka, tutup, operasional, weekend`)
2. **Daftar Harga & Paket** (`Produk`, `harga, biaya, paket, tarif, promo`)
3. **Cara Pemesanan** (`Transaksi`, `pesan, order, beli, checkout, bayar`)
4. **Pengiriman & Ongkir** (`Pengiriman`, `kirim, ongkir, kurir, ekspedisi, estimasi`)
5. **Garansi & Pengembalian** (`Layanan`, `garansi, retur, refund, tukar, rusak`)

- `template-knowledge-base-pintasend.csv`: UTF-8 BOM + CRLF + RFC4180 escaping.
- `template-knowledge-base-pintasend.xlsx`: OOXML valid 2 sheet (`Template KB` dengan header tebal, warna latar lembut, lebar kolom disetel, freeze row 1; dan `Panduan Pengisian` berisi aturan kolom, alias, nilai `aktif`, aturan skip duplikat & kuota).

## 6. Desain UI/UX (`KnowledgeImportModal.tsx`)

Mengikuti token desain aplikasi (`bg-surface`, `bg-surface-2`, `border-line`, `text-fg`, `text-fg-muted`, `accent`, `rounded-2xl`, `bk-tabular`).

- **Tahap 1 — Upload & Template:**
  - Info **Sisa Kuota FAQ** (mis. `4 / 10 terpakai — tersisa 6 slot`, atau `Tanpa batas`). Bila sisa `0`, tampilkan peringatan amber + tautan ke `/langganan`.
  - Kartu download template dengan 2 tombol: **Download Excel (.xlsx)** & **Download CSV (.csv)** + ringkasan kolom wajib/opsional.
  - Dropzone / tombol pilih file `.xlsx` atau `.csv` (validasi ukuran/ekstensi instan).
- **Tahap 2 — Preview & Validasi:**
  - Ringkasan angka (chip): *Total*, *Siap Import*, *Duplikat (skip)*, *Melebihi Kuota (skip)*, *Error (skip)*.
  - Banner warning amber bila ada baris yang akan di-skip (termasuk tautan `/langganan` jika ada `over_quota`).
  - Filter tab cepat: `Semua`, `Siap`, `Skip / Warning`.
  - Tabel preview scroll responsif (`Baris`, `Judul`, `Kategori`, `Aktif`, `Status / Alasan`).
  - Footer: tombol `Ganti File`, `Batal`, dan `Import X Entri` (disabled jika `X === 0` atau sedang menyimpan).
- **Tahap 3 — Ringkasan Hasil:**
  - Banner sukses (atau amber bila 0 baris masuk), jumlah berhasil ditambahkan & sisa kuota terbaru.
  - Daftar rincian warning per baris yang di-skip (jika ada).
  - Tombol `Selesai` (menutup modal).

## 7. Strategi Pengujian & Verifikasi

1. **Unit test `src/lib/ai/knowledgeImport.test.ts`:**
   - Generate `.xlsx` dari `buildKnowledgeXlsxTemplate()` lalu parse balik dengan `parseKnowledgeFile()` (round-trip verification semua 5 baris & header).
   - Generate `.csv` dari `buildKnowledgeCsvTemplate()` lalu parse balik.
   - CSV dengan delimiter `;`, BOM, cell multi-baris dalam tanda kutip, escaped `""`, dan baris kosong diabaikan.
   - Normalisasi alias header (`Pertanyaan` → `title`, `Jawaban` → `content`, `Tags` → `keywords`, `Status` → `isActive`).
   - Penolakan file `.xls` lama, header wajib hilang, ukuran file berlebih, dan zip-bomb guard.
   - `classifyImportRows`: deteksi `duplicate_db`, `duplicate_file`, `over_quota`, `invalid`, dan `ready`.
2. **Route test `src/app/api/bot/knowledge/import/route.test.ts`:**
   - `401` tanpa sesi, `403` tanpa `bot:manage`, `400` payload invalid / >200 baris.
   - Campuran baris valid, duplikat DB, dan melebihi kuota → insert hanya baris `ready` dalam 1 batch `INSERT`, invalidate cache KV 1x, dan kembalikan `summary` + `warnings` akurat.
   - Semua baris di-skip → `200 OK` dengan `imported: 0` dan `warnings` lengkap tanpa memanggil `INSERT` atau `kvDelete`.
3. **Verifikasi akhir:** `npx tsc --noEmit`, `npx vitest run src/lib/ai/knowledgeImport.test.ts src/app/api/bot/knowledge/import/route.test.ts src/lib/ai/knowledgeStore.test.ts`, dan `npx impeccable detect` pada file UI yang diubah.
