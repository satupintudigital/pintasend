# Desain: Menu Billing / Invoice Tenant & Filter/Pagination Komprehensif AI Usage

**Tanggal:** 2026-12-18
**Status:** Draft untuk Review

## 1. Tujuan
1. **Menu Terpisah `/billing` (`Billing & Invoice`):** Memudahkan tenant (`owner` & `tenant_admin`) memantau seluruh tagihan yang ada — baik yang sudah dibayar, belum dibayar, maupun kedaluwarsa/gagal — lengkap dengan filter status, pencarian, pagination, aksi bayar, dan modal detail/cetak invoice.
2. **Filter Daily / Monthly & Pagination Komprehensif di `/bot` (Tab AI Usage):** Memungkinkan tenant memantau pemakaian LLM dan estimasi biaya secara granular berdasarkan periode (`Harian`, `Bulanan`, `Rentang Tanggal`, `Semua`), fitur AI, status panggilan (`success`/`error`), pencarian teks, rekap harian, serta pagination server-side.

---

## 2. Desain Menu & Halaman `/billing` (`Billing & Invoice`)

### 2.1. Navigasi & Akses
- Tambah item menu **Billing & Invoice** (`/billing`, ikon `Receipt`) pada grup `Akun` di [SidebarNav.tsx](file:///E:/Project/Satu%20Pintu%20Digital/wavio/src/components/dashboard/SidebarNav.tsx) untuk role `owner` & `tenant_admin` (sejajar dengan `Langganan` `/langganan`).
- Halaman baru `src/app/(app)/billing/page.tsx` dengan guard role (`owner` / `tenant_admin`), merender `BillingInvoicesPanel`.

### 2.2. API `GET /api/billing/invoices`
- Lokasi: `src/app/api/billing/invoices/route.ts`
- Guard: `owner` atau `tenant_admin` milik tenant tersebut.
- Query params:
  - `status`: `"all" | "unpaid" | "paid" | "expired"` (default `"all"`)
  - `kind`: `"all" | "first_subscription" | "renewal_subscription" | "addon" | "topup" | "monthly_invoice"` (default `"all"`)
  - `search`: string opsional (mencocokkan `id`, `invoiceNumber`, `planName`, atau deskripsi item)
  - `page`: number (default `1`)
  - `pageSize`: number (`10 | 20 | 50`, default `10`)
- Sumber data terpadu (tanpa tabel baru — memanfaatkan tabel `Order` dan `Invoice` yang sudah ada di Neon):
  - **`Order`** (order checkout/perpanjangan/add-on/topup):
    - Mapping status: `paid` → `"paid"`, `pending` → `"unpaid"`, `expired` / `failed` / `cancelled` → `"expired"`.
  - **`Invoice`** (registri tagihan bulanan periodik):
    - Mapping status: `paid` → `"paid"`, `unpaid` / `open` / `pending` → `"unpaid"`, lainnya → `"expired"`.
    - Deduplikasi/penandaan yang jelas antara `Order` dan `Invoice` (`source: "order" | "invoice"`, `invoiceNumber`: format `INV-YYYYMM-...` atau `ORD-...`).
- Response JSON:
  - `summary`: `{ unpaidCount, unpaidAmount, paidCount, paidAmount, totalCount }` (dihitung dari seluruh tagihan tenant sebelum filter status/pagination agar kartu metrik selalu akurat)
  - `items`: daftar tagihan terpaginasi dengan `{ id, invoiceNumber, source, kind, title, items, amount, status, payMethod, payCode, checkoutUrl, paidAt, expiresAt, periodStart, periodEnd, createdAt }`
  - `pagination`: `{ page, pageSize, total, totalPages }`

### 2.3. UI `BillingInvoicesPanel`
- Lokasi: `src/components/dashboard/BillingInvoicesPanel.tsx`
- Komponen:
  - **3 Kartu Ringkasan:** Belum Dibayar (nominal + jumlah), Sudah Dibayar (nominal + jumlah), Total Tagihan.
  - **Toolbar Filter:** Tab status (`Semua`, `Belum Dibayar`, `Sudah Dibayar`, `Kedaluwarsa/Gagal`), dropdown jenis tagihan, search input, pemilih ukuran halaman.
  - **Tabel Tagihan:** Nomor Invoice, Jenis/Deskripsi, Periode/Tanggal, Nominal, Metode Bayar, Status Badge, dan Aksi (`Bayar Sekarang` jika `unpaid` + `checkoutUrl` / `/checkout?orderId=...`, serta `Detail / Cetak` untuk membuka modal rincian item + tombol cetak).

---

## 3. Desain Filter & Pagination Komprehensif di `/bot` (Tab AI Usage)

### 3.1. Backend `getAiUsageSummary` & `GET /api/bot/ai-usage`
Lokasi: [knowledgeStore.ts](file:///E:/Project/Satu%20Pintu%20Digital/wavio/src/lib/ai/knowledgeStore.ts) dan [route.ts](file:///E:/Project/Satu%20Pintu%20Digital/wavio/src/app/api/bot/ai-usage/route.ts).

- **Query Params baru:**
  - `period`: `"daily" | "monthly" | "custom" | "all"` (default `"monthly"` jika `month` ada atau `"all"` jika tidak ditentukan; UI akan default ke `"monthly"` bulan berjalan dengan opsi cepat ke `Harian` / `Semua`)
  - `date`: `YYYY-MM-DD` (dipakai saat `period = "daily"`, default hari ini UTC/WIB)
  - `month`: `YYYY-MM` (dipakai saat `period = "monthly"`, default bulan berjalan)
  - `startDate` & `endDate`: `YYYY-MM-DD` (dipakai saat `period = "custom"`)
  - `feature`: `"all" | "auto_reply" | "playground" | "template_generate" | "chat_audit"`
  - `status`: `"all" | "success" | "error"`
  - `search`: string opsional (mencocokkan `inputPreview`, `outputPreview`, atau nama kontak/user — case-insensitive)
  - `page`: number (default `1`)
  - `pageSize`: number (`10 | 20 | 50 | 100`, default `20`)

- **Konsistensi D1 & Neon:**
  - Filter periode (`createdAt >= startIso AND createdAt < endIso`), `feature`, `status`, dan `search` diterapkan ke:
    1. Query `totals` (total calls, token in, token out, total token)
    2. Query `byFeatureRows` (ringkasan per fitur & estimasi biaya — tetap memakai snapshot `costUsd`/`costIdr` jika non-null)
    3. Query `dailyBreakdown` (agregasi per hari `DATE(createdAt)` — untuk menampilkan rekap harian saat mode `monthly` / `custom`)
    4. Query `recentLogs` (`LIMIT` & `OFFSET`) + `COUNT(*)` untuk `pagination: { page, pageSize, total, totalPages }`.

- **Keamanan:**
  - Seluruh nama model tetap memakai alias (`resolveMaskedModel`), error tetap disanitasi (`sanitizeAiErrorForTenant`), dan pencarian `search` menggunakan parameterized query.

### 3.2. UI Tab AI Usage di `AiKnowledgePanel.tsx`
Lokasi: [AiKnowledgePanel.tsx](file:///E:/Project/Satu%20Pintu%20Digital/wavio/src/components/bot/AiKnowledgePanel.tsx)

- **Filter Bar Komprehensif:**
  - Segmented control mode periode: `Harian` | `Bulanan` | `Rentang Tanggal` | `Semua`
  - Kontrol tanggal dinamis sesuai mode (`<input type="date">`, `<input type="month">`, atau dua `<input type="date">`)
  - Dropdown `Fitur` (`Semua Fitur`, `Auto-Reply`, `Playground`, `Template Generator`, `Chat Audit`)
  - Dropdown `Status` (`Semua Status`, `Sukses`, `Error`)
  - Input `Cari pesan / kontak...` (debounced / enter) + tombol `Reset Filter`
- **Ringkasan & Rekap Harian:**
  - Kartu/tabel `Ringkasan Token & Estimasi Billing AI` mencerminkan periode & filter aktif.
  - Saat mode `Bulanan` atau `Rentang Tanggal` dan `dailyBreakdown.length > 0`, tampilkan bagian ringkas **Rekap Pemakaian Harian** (Tanggal, Calls, Token In, Token Out, Total Token, Est. Biaya).
- **Histori Pemanggilan AI + Pagination:**
  - Pemilih baris per halaman (`10`, `20`, `50`, `100`), indikator `Menampilkan X–Y dari Z log`, serta tombol `Sebelumnya` / nomor halaman / `Berikutnya`.

---

## 4. Pengujian & Verifikasi
1. Unit test `GET /api/billing/invoices` (filter status unpaid/paid/expired, search, pagination, role guard).
2. Unit test `getAiUsageSummary` untuk filter `daily`, `monthly`, `custom`, `feature`, `status`, `search`, `dailyBreakdown`, dan `pagination` (D1 & Neon).
3. Lint (`npx eslint`), Vitest, build & deploy Cloudflare Workers, dan smoke check endpoint live.
