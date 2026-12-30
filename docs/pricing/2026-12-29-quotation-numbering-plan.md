# Draft Plan — Penomoran Quotation Otomatis

Tanggal: 29 Desember 2026
Status: sebagian sudah dikerjakan (endpoint nomor + tombol di template)

## 1. Format yang Diikuti Saat Ini

Format nomor mengikuti 2 contoh yang sudah ada:

- `SPD/QTE-MSN/2026/10/0143` — penawaran Managed Services Jaringan (ITSI).
- `SPD/QTE-PACS/2026/09/0142` — penawaran Imagestro PACS.

Pola: `SPD/QTE-{KODE_PRODUK}/{YYYY}/{MM}/{NNNN}`

Arti tiap bagian:

| Bagian | Isi |
| :--- | :--- |
| `SPD` | PT Satu Pintu Digital |
| `QTE` | Quotation / penawaran |
| `{KODE_PRODUK}` | Kode produk, contoh `MSN`, `PACS` |
| `{YYYY}` | Tahun nomor dibuat |
| `{MM}` | Bulan nomor dibuat (2 digit) |
| `{NNNN}` | Urutan 4 digit |

Nomor urut terlihat berjalan global antar produk. Contoh: PACS `0142`, MSN `0143`, lalu PACS `0148` dan `0150`–`0153`.

## 2. 3 Script HTML yang Ada Saat Ini

| Script HTML | Kode produk | Nomor contoh |
| :--- | :--- | :--- |
| `company-profile/proposals/penawaran-managed-services-jaringan-universitas.html` | `MSN` | `SPD/QTE-MSN/2026/10/0143` |
| `company-profile/proposals/penawaran-imagestro-*.html` | `PACS` | `SPD/QTE-PACS/2026/09/0142` |
| `wavio/docs/pricing/2026-12-29-pintasend-campus-proposal-template.html` | `PTS` (usulan) | placeholder `SPD/QTE-PTS/2026/12/0154` |

Catatan: nomor di semua HTML itu masih ditulis manual. Tidak ada script yang membuat nomor.

## 3. Kondisi Client-Portal Sekarang

- `worker/src/routes/quotations.ts` baris 123 membuat nomor `QTE-YYYYMMDD-XXXX`.
- `worker/src/routes/custom-packages.ts` baris 1100 membuat nomor yang sama.
- `worker/src/utils/numbers.ts` (`nextSequentialNumber`) hanya menaikkan 4 digit terakhir dari prefix yang sama.
- `portal_products` punya `invoice_prefix` (contoh `IMAG`, `KHNZ`), tetapi belum ada kode untuk quotation.
- `ui/src/pages/crm/QuotationPdfSheet.jsx` hanya menampilkan `quotation.quotation_number` dari API.
- `quotation_number` di database bertipe `VARCHAR(24)`. Nomor format baru panjangnya 24 karakter untuk kode 3 huruf.

## 4. Rencana Perubahan (Simple)

### A. Database (`client-portal/worker/migrations/`)

1. Tambah migrasi baru (mis. `0068_portal_product_quote_prefix.sql`):
   - Kolom `quote_prefix VARCHAR(6)` di `portal_products`.
   - CHECK `quote_prefix ~ '^[A-Z]{2,6}$'`.
2. Perluas `portal_quotations.quotation_number` dari `VARCHAR(24)` ke `VARCHAR(32)`.
3. Isi `quote_prefix` produk yang ada:
   - `imagestro` → `PACS`
   - `managed-services-jaringan` → `MSN`
   - `pintasend` → `PTS` (produk ini perlu didaftarkan dulu di `portal_products`)

### B. Worker

1. Ubah `quotations.ts` (`POST /api/portal/quotations`):
   - Ambil `quote_prefix` dari `portal_products` berdasarkan `product_id`.
   - Buat prefix `SPD/QTE-{quote_prefix}/{YYYY}/{MM}/`.
   - Panggil `nextSequentialNumber`.
   - Kalau `quote_prefix` kosong, tolak dengan pesan jelas atau pakai fallback yang disepakati.
2. Ubah `custom-packages.ts` (baris ~1100) dengan cara yang sama.
3. Ubah `nextSequentialNumber` atau buat helper khusus quotation:
   - Ambil nomor terakhir yang cocok `SPD/QTE-%`.
   - Ambil 4 digit terakhir, tambah 1, lalu tulis ulang.
   - Nomor lama `QTE-YYYYMMDD-XXXX` tidak ikut dihitung.
4. Tangani benturan nomor saat dua request bersamaan: retry sekali saat error unique `23505`, atau pakai lock. Ini bisa ditunda kalau volume masih kecil, tetapi harus dicatat.
5. Response create/list/public quotation sudah memuat `quotation_number`. Email dan `QuotationPdfSheet.jsx` ikut otomatis. Tidak perlu ubah UI.

### C. Nomor Awal

- Nomor manual yang sudah terpakai: `0142`–`0153`.
- Set nomor awal sistem ke `0154` agar tidak ada nomor yang terulang.
- Cara sederhana: simpan nomor terakhir di tabel counter atau isi data awal sesuai kesepakatan.

### D. Template HTML PintaSend

1. Placeholder nomor sudah diubah ke `SPD/QTE-PTS/2026/12/0154`.
2. Next (opsional): isi nomor dari client-portal.
   - Opsi 1: halaman `CrmQuotations.jsx` menambah tombol "Buka Template PintaSend" yang mengirim `quotation_number` lewat query string, mis. `?nomor=...&kampus=...`.
   - Opsi 2: template membaca nomor dari link/ID quotation lewat endpoint publik. Ini perlu izin CORS untuk origin template.
3. HTML tidak membuat nomor sendiri. HTML hanya menampilkan nomor dari client-portal.

## 5. Langkah Uji

1. Test worker: create quotation untuk produk `imagestro` → nomor `SPD/QTE-PACS/{YYYY}/{MM}/0154`.
2. Test worker: create quotation dari custom package → format sama.
3. Cek nomor tampil sama di list, public link, email, dan lembar PDF.
4. Cek quotation lama dengan format `QTE-YYYYMMDD-XXXX` tetap bisa dibuka.
5. Cek cetak template PintaSend tetap 5 halaman A4.

## 6. Keputusan yang Sudah Diambil

- Kode produk PintaSend: `PTS`.
- Nomor urut global untuk semua produk (sesuai contoh).
- Nomor awal sistem: `0154` (setelah nomor manual terakhir `0153`).
- Nomor kosong dari file yang ditemukan: `0144`–`0147` dan `0149`.

## 7. Sudah Diimplementasikan (Sederhana)

- Helper `worker/src/utils/quotation-number.ts`: format `SPD/QTE-{KODE}/{YYYY}/{MM}/{NNNN}`.
- Endpoint publik `GET /api/portal/public/next-quotation-number?product=pintasend` untuk mengambil nomor berikutnya.
- `POST /api/portal/quotations` dan konversi custom package memakai format nomor baru.
- Migrasi `0068_portal_quotation_number_format.sql` memperlebar `quotation_number` ke `VARCHAR(32)`.
- Template HTML punya tombol `Generate Nomor` yang memanggil endpoint tersebut.

Catatan: kolom `quote_prefix` per produk belum ditambahkan. Mapping kode produk masih di kode worker (`imagestro` → `PACS`, `managed-services-jaringan` → `MSN`, `pintasend` → `PTS`).
