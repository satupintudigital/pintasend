# Desain Perbaikan Menyeluruh Paket Pro Kampus, Payment 3/6/12 Bulan, AI Wallet, BYOK & OCR Overage

**Tanggal:** 29 Desember 2026  
**Status:** Menunggu review & persetujuan user  
**Referensi:**
- Proposal ITSI: `SPD/QTE-PTS/2026/12/0154` (`docs/pricing/2026-12-29-pintasend-campus-proposal-template.html`)
- Blueprint bisnis & unit economics: `docs/pricing/2026-12-28-campus-pricing-and-reseller-blueprint.md`
- Panduan BD/Marketing: `docs/pricing/2026-12-29-pintasend-campus-sales-marketing-guideline.md`

---

## 1. Tujuan & Keputusan Bisnis yang Sudah Dikunci

Memastikan PintaSend siap menjual dan mengaktifkan **Paket Pro Kampus (`Mocha Plus` — Rp 1.499.000/bln)** secara penuh, termasuk skema **pembayaran di muka 3 / 6 / 12 bulan** (prioritas langsung: kontrak **12 bulan = Rp 14.990.000**), dengan seluruh bug/flaw audit tertutup dan proteksi margin AI/OCR aktif.

**Keputusan terkunci:**
1. **Biaya aktivasi & fitur bawaan Kampus:** Paket Kampus bebas biaya aktivasi Rp 350.000 (`waiveActivationFee: true`). Fitur bawaan (`remove_watermark`, `campaign`, `ai_chat_assistant`) diaktifkan otomatis melalui **flag kolom di tabel `Plan`**, bukan grant add-on manual.
2. **AI Wallet 1:1 + Diskon Prepaid −35%:** Top-up saldo Rupiah 1:1 (`Rp 99.000 = saldo Rp 99.000`). Saat kuota AI paket (berbobot `aiWeight`) habis, pemakaian berikutnya otomatis memotong saldo **AI Wallet** dengan **diskon tarif −35%** dari tarif jual normal (`Math.round(costIdr * 0.65)`). Jika saldo tidak cukup, fallback aman ke bot keyword/menu (tanpa piutang/tagihan bocor).
3. **OCR Overage lewat AI Wallet:** Ketika kuota bulanan OCR (Basic 1.000 / Standard 500 / Smart 1.000) habis, gambar berikutnya **tetap diproses** dengan memotong saldo **AI Wallet** secara atomik sesuai tarif overage (`Basic: Rp 250`, `Standard: Rp 1.000`, `Smart: Rp 500`). Jika saldo tidak cukup → hard-block aman (`quota_exceeded`), tanpa piutang.
4. **BYOK (Rp 249.000/bln):** Mendukung seluruh adapter provider yang sudah ada (`google`, `openai`, `anthropic`, `deepseek`, `groq`, `custom` OpenAI-compatible). API key milik tenant dienkripsi AES-256-GCM menggunakan helper Web Crypto yang ada (`src/lib/storage/crypto.ts`).

---

## 2. Arsitektur 4 Subsistem (Dekomposisi Implementasi)

| Subsistem | Tujuan Utama | File Kunci |
|---|---|---|
| **A. Bug Fixes, Test Health & Proposal** | Menutup semua bug audit, memperbaiki 14 test Vitest & `guard:sql`, serta memperbaiki redaksi Hal. 5 template PDF | `workers/campaign-dispatch/worker.js`, `src/lib/addonKeys.ts`, `src/lib/ai/spendCap.ts`, `src/lib/ocr/pipeline.ts`, `workers/sql-schema.test.ts`, `docs/pricing/2026-12-29-pintasend-campus-proposal-template.html` |
| **B. Katalog Kampus, Flag Plan & Stacking Add-on** | Sinkronisasi SKU `Plan`/`Addon`, flag entitlement langsung di `Plan`, dan `TenantAddon.quantity` agar add-on kuota bisa ditumpuk | `prisma/schema.prisma`, `prisma/migrations/2026-12-29-campus-pro-billing.sql`, `prisma/seed.ts`, `src/lib/tenantConfig.ts`, `src/lib/quota.ts`, `src/lib/storage.ts`, `src/lib/platform.ts`, `src/lib/catalog.ts` |
| **C. Sistem Payment 3 / 6 / 12 Bulan + Tripay** | Engine termin (`3` bayar 3, `6` bayar 5 gratis 1, `12` bayar 10 gratis 2), `Invoice` multi-bulan, `planPeriodEnd` presisi WIB, anti-renewal prematur, filter channel VA otomatis > Rp 10 jt | `src/lib/billingTerms.ts`, `src/lib/billing.ts`, `src/lib/billingRenewal.ts`, `src/app/api/billing/orders/route.ts`, `src/app/checkout/page.tsx`, `src/components/dashboard/SubscriptionDashboard.tsx`, `src/components/dashboard/BillingInvoicesPanel.tsx`, `src/components/platform/OrdersTable.tsx` |
| **D. `aiWeight`, AI Wallet 1:1, BYOK & OCR Overage** | Pembobotan model pada kuota paket, dompet saldo Rupiah atomik 1:1 + ledger idempoten, API key terenkripsi per tenant, pemotongan overage OCR atomik | `src/lib/ai/wallet.ts`, `src/lib/ai/byok.ts`, `src/lib/ai/modelAliases.ts`, `src/lib/ai/modelRouter.ts`, `src/lib/ai/autoResponder.ts`, `src/lib/ocr/gate.ts`, `src/lib/ocr/pipeline.ts`, `src/app/api/bot/byok/route.ts`, `src/app/api/billing/wallet/route.ts`, UI `/ai-usage`, `/bot`, `/langganan` |

---

## 3. Rincian Desain per Subsistem

### Subsistem A — Bug Fixes, Test Health & Koreksi Template Proposal

1. **`workers/campaign-dispatch/worker.js`:**
   - Perbarui query `remove_watermark` agar memeriksa masa berlaku add-on **dan** flag `Plan.includesWatermarkRemoval`:
     ```sql
     SELECT 1 FROM "Tenant" t
     LEFT JOIN "Plan" p ON p.id = t."planId"
     WHERE t.id = $1
       AND (
         COALESCE(p."includesWatermarkRemoval", false) = true
         OR EXISTS (
           SELECT 1 FROM "TenantAddon" a
           WHERE a."tenantId" = t.id
             AND a.key = 'remove_watermark'
             AND a.active = true
             AND (a."activeUntil" IS NULL OR a."activeUntil" > now())
         )
       )
     LIMIT 1
     ```
   - Naikkan `MAX_GAP_MS` atau dokumentasikan dengan jelas di UI Campaign bila jeda dibatasi wall-clock Free Plan Cloudflare Workers; pastikan `CAMPAIGN_DAILY_CAP` dan behavior jeda tercatat eksplisit di UI Campaign (tanpa mengubah batas keamanan worker di luar kapasitas wall-clock 30 detik).
2. **`src/lib/addonKeys.ts`:**
   - Tambahkan `"campaign"` dan `"byok"` ke `ADDON_KEYS` dan `KNOWN_ADDON_KEYS`.
   - Export konstanta tunggal:
     - `BYOK_ADDON_KEY = "byok"`
     - `AI_WALLET_PREPAID_DISCOUNT = 0.35` (diskon −35% sesuai proposal Hal. 4)
     - `OCR_OVERAGE_PRICE_IDR: Record<OcrTier, number> = { basic: 250, standard: 1000, smart: 500 }`
3. **`src/lib/ai/spendCap.ts` & `src/lib/ocr/pipeline.ts`:**
   - Perbaiki `bumpMonthlyAiSpendCache`: jika KV snapshot belum ada (`updatedAt === null && spentIdr === 0`), **tetap tulis** `{ spentIdr: Math.round(deltaIdr), updatedAt: now }` agar pemakaian pertama sebelum cron tidak hilang dari Spend Cap.
   - Tambahkan pengecekan `checkTenantSpendCap(input.tenantId)` di awal `runOcrPipeline` (setelah gate akses, sebelum memanggil Vision/Embedding) agar OCR tidak menembus batas biaya AI bulanan tenant. Untuk dry-run admin, tetap jaga spend cap.
4. **Perbaikan 14 test Vitest & `workers/sql-schema.test.ts`:**
   - Tambahkan dokumentasi endpoint `POST /v1/hooks/{token}` di `src/lib/openapi/` agar `coverage.test.ts` hijau.
   - Selaraskan `modelRouter.test.ts`, `demoPersonaSwitch.test.ts`, `conversationStore.test.ts`, `inbox-routes.test.ts`, dan `webhooks/gateway/route.test.ts` dengan implementasi terbaru D1/KV/async sync.
   - Investigasi dan perbaiki penyebab HTTP `500` pada `GET /api/platform/orders/export` (`platformOrdersApproval.test.ts`).
   - Perbaiki `workers/sql-schema.test.ts` dengan `DEALLOCATE` / nama prepared statement unik per koneksi atau `pg` query parameter tanpa tabrakan `[42P05]` di pooler Neon.
5. **Template Proposal HTML (`docs/pricing/2026-12-29-pintasend-campus-proposal-template.html`):**
   - Koreksi bullet **Syarat Nomor WhatsApp** di Hal. 5: pisahkan dengan tegas antara syarat **jalur perangkat tertaut saat ini** (nomor resmi kampus, tetap aktif di HP, tidak sedang diblokir) vs **jalur resmi Meta Cloud API** (opsional/terpisah: tidak aktif di aplikasi WA pribadi/Business dan bisa menerima OTP SMS/telepon).
   - Pastikan blok tanda tangan memiliki petunjuk field penandatangan/jabatan yang jelas agar tidak tercetak kosong.
   - Catat harga OCR overage konsisten (`Rp 250 / Rp 1.000 / Rp 500` per gambar — atau sesuaikan copy `Standard` menjadi `lebih Rp 1.000/gambar` agar deterministik dan cocok 100% dengan sistem billing).

---

### Subsistem B — Katalog Kampus, Flag Plan & Stacking Add-on

#### Perubahan Skema (`prisma/migrations/2026-12-29-campus-pro-billing.sql`)

```sql
-- 1. Flag fitur bawaan di Plan (tanpa perlu grant add-on manual)
ALTER TABLE "Plan"
  ADD COLUMN IF NOT EXISTS "includesWatermarkRemoval" BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS "includesCampaign" BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS "includesAiAssistant" BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS "waiveActivationFee" BOOLEAN NOT NULL DEFAULT FALSE;

-- 2. Stacking add-on kuota (extra_ai_500, extra_faq_50, extra_storage_5gb/10gb)
ALTER TABLE "TenantAddon"
  ADD COLUMN IF NOT EXISTS "quantity" INTEGER NOT NULL DEFAULT 1;

-- 3. Multi-month billing fields pada Order & Invoice
ALTER TABLE "Order"
  ADD COLUMN IF NOT EXISTS "termMonths" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS "paidMonths" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS "bonusMonths" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "walletAmountIdr" INTEGER;

ALTER TABLE "Invoice"
  ADD COLUMN IF NOT EXISTS "termMonths" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS "paidMonths" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS "bonusMonths" INTEGER NOT NULL DEFAULT 0;

-- 4. Bobot model AI untuk proteksi kuota paket
ALTER TABLE "LlmModelMapping"
  ADD COLUMN IF NOT EXISTS "aiWeight" INTEGER NOT NULL DEFAULT 1;

ALTER TABLE "AiUsageLog"
  ADD COLUMN IF NOT EXISTS "weight" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS "walletChargedIdr" INTEGER NOT NULL DEFAULT 0;
-- (Kolom "weight" dan "walletChargedIdr" juga di-mirror ke prisma/d1-chat-schema.sql via d1-migration.)

-- 5. AI Wallet 1:1 (Rupiah) + Ledger idempoten
CREATE TABLE IF NOT EXISTS "TenantAiWallet" (
  "tenantId" TEXT PRIMARY KEY REFERENCES "Tenant"("id") ON DELETE CASCADE,
  "balanceIdr" INTEGER NOT NULL DEFAULT 0 CHECK ("balanceIdr" >= 0),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "AiWalletLedger" (
  "id" TEXT PRIMARY KEY,
  "tenantId" TEXT NOT NULL REFERENCES "Tenant"("id") ON DELETE CASCADE,
  "orderId" TEXT,
  "deltaIdr" INTEGER NOT NULL,
  "rawCostIdr" INTEGER,
  "discountPercent" DOUBLE PRECISION,
  "realCostIdr" INTEGER,
  "reason" TEXT NOT NULL, -- topup | ai_reply | ocr_overage | refund | admin_adjust
  "feature" TEXT,
  "refId" TEXT UNIQUE,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS "AiWalletLedger_tenant_created_idx"
  ON "AiWalletLedger" ("tenantId", "createdAt" DESC);

-- 6. BYOK terenkripsi per tenant
CREATE TABLE IF NOT EXISTS "TenantByokConfig" (
  "tenantId" TEXT PRIMARY KEY REFERENCES "Tenant"("id") ON DELETE CASCADE,
  "provider" TEXT NOT NULL, -- google | openai | anthropic | deepseek | groq | custom
  "model" TEXT NOT NULL,
  "baseUrl" TEXT,
  "apiKeyEnc" TEXT NOT NULL,
  "apiKeyMasked" TEXT NOT NULL,
  "isActive" BOOLEAN NOT NULL DEFAULT TRUE,
  "lastTestStatus" TEXT, -- ok | error
  "lastTestAt" TIMESTAMPTZ,
  "lastTestError" TEXT,
  "updatedByUserId" TEXT,
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```

#### Katalog Paket & Add-on Resmi (`prisma/seed.ts` & Migrasi Idempoten)

| Paket | ID Statis | `priceMonthly` | `isPublic` | Limit Utama | Flag Bawaan |
|---|---|---:|:-:|---|---|
| **Kampus Starter (Mocha)** | `00000000-0000-7000-8000-000000000105` | Rp 999.000 | `false` *(tampil di link/checkout kampus)* | 5 user, 2 WA, 25k pesan, 2k kontak, 3k MAU, 2.000 AI, 2.048 MB, 30 FAQ | `delay`, `campaign`, `aiAssistant`, `waiveActivation` |
| **Kampus Pro (Mocha Plus) ★** | `00000000-0000-7000-8000-000000000106` | Rp 1.499.000 | `false` *(tampil di link/checkout kampus)* | 5 user, 2 WA, 25k pesan, 2k kontak, 3k MAU, **2.500 AI**, **7.168 MB**, **80 FAQ** | `delay`, **`watermarkRemoval`**, `campaign`, `aiAssistant`, `waiveActivation` |

*Catatan:* Paket publik UMKM (`Espresso`, `Latte`, `Mocha` Rp 899rb/999rb) tetap tidak terganggu *price anchor*-nya. Checkout kampus tetap dapat menerima `planId` Kampus yang `isActive = true` via endpoint billing dengan validasi katalog khusus `getBillingCatalog()` (mencakup semua plan aktif yang boleh dijual, termasuk `isPublic = false` non-demo; sedangkan `/api/public/catalog` untuk landing publik tetap hanya menampilkan `isPublic = true` + mengembalikan info termin 3/6/12 bulan bila diminta via `?scope=campus` atau `?plan=<id>`).

**Harga Add-on di `Addon`:**
- `random_delay`: Rp 49.000
- `remove_watermark`: Rp 149.000
- `extra_storage_5gb`: Rp 75.000
- `extra_storage_10gb`: Rp 125.000
- `extra_ai_500`: Rp 99.000
- `extra_faq_50`: Rp 49.000
- `ocr_basic`: Rp 149.000
- `ocr_standard`: Rp 299.000
- `ocr_smart`: Rp 399.000
- `byok`: Rp 249.000
- `campaign`: `priceMonthly: null` (grant manual / otomatis via flag `Plan`)
- `ai_chat_assistant`: `priceMonthly: null` (grant manual / otomatis via flag `Plan`)

#### Aturan Stacking `TenantAddon.quantity`
- Untuk add-on boolean (`remove_watermark`, `random_delay`, `campaign`, `ai_chat_assistant`, `ocr_*`, `byok`): `quantity` selalu `1`.
- Untuk add-on kuota (`extra_ai_500`, `extra_faq_50`, `extra_storage_5gb`, `extra_storage_10gb`): pembelian berikutnya menambah `quantity` (`COALESCE("TenantAddon"."quantity", 0) + $qty`), sehingga kuota di `quota.ts` dan `storage.ts` dihitung dengan `SUM(quantity)` bukan `COUNT(*)`.
- `getTenantConfig(tenantId)` menggabungkan flag `Plan` **OR** `TenantAddon` aktif:
  - `addons.removeWatermark = plan.includesWatermarkRemoval || hasAddon('remove_watermark')`
  - `addons.campaign = plan.includesCampaign || hasAddon('campaign')`
  - `addons.aiChatAssistant = plan.includesAiAssistant || hasAddon('ai_chat_assistant')`
  - `addons.byok = hasAddon('byok')`

---

### Subsistem C — Sistem Payment 3 / 6 / 12 Bulan + Tripay

#### Modul Murni `src/lib/billingTerms.ts`
Single source of truth untuk kalkulasi termin & tanggal akhir periode WIB:

| `termMonths` | `paidMonths` | `bonusMonths` | Label | Contoh Pro (Rp 1.499.000/bln) |
|---:|---:|---:|---|---:|
| `1` | `1` | `0` | 1 Bulan (UMKM) | Rp 1.499.000 |
| `3` | `3` | `0` | 3 Bulan (Minimal Kampus) | **Rp 4.497.000** |
| `6` | `5` | `1` | 6 Bulan (Bayar 5, Gratis 1) | **Rp 7.495.000** |
| `12` | `10` | `2` | 12 Bulan (Bayar 10, Gratis 2 · Hemat 17%) | **Rp 14.990.000** |

**Aturan kalkulasi tanggal (`computeTermPeriodEnd(startDate, termMonths)`):**
- Berbasis timezone `Asia/Jakarta` (WIB).
- Untuk `termMonths === 1`, tetap kompatibel dengan `periodEndForStart` (akhir bulan kalender WIB).
- Untuk `termMonths` ∈ `{3, 6, 12}`, akhir periode = `+termMonths` bulan dari `startDate` (contoh: mulai `29 Des 2026` dengan `12 bulan` → `29 Des 2027 23:59:59 WIB`, atau dikunci ke tanggal kalender yang sama dengan *clamp* akhir bulan mis. `31 Jan` + 1 bln → `28 Feb`).
- **Paket Kampus (`waiveActivationFee === true`)** tidak boleh memilih `termMonths === 1` di checkout self-serve (minimal **3 bulan** sesuai proposal).
- **Add-on yang di-bundle saat `first_subscription` / `renewal_subscription`:** dikalikan `paidMonths` yang sama (atau tetap bisa dibeli terpisah per bulan lewat `kind: "addon"`).

#### Perubahan Alur Order, Invoice & Renewal
1. **`POST /api/billing/orders`:**
   - Terima field opsional `termMonths` (`1 | 3 | 6 | 12`) dan `walletAmountIdr` (untuk `kind: "ai_wallet_topup"`).
   - Validasi seluruh harga & `amount` **server-side** (`plan.priceMonthly * term.paidMonths`).
   - Tolak `first_subscription` dengan `waiveActivationFee === true` bila `termMonths < 3`.
   - Tidak menambahkan item `Biaya aktivasi Rp 350.000` bila `plan.waiveActivationFee === true`.
   - **Validasi batas kanal Tripay di server & UI:** Untuk `amount > 10_000_000` (seperti Pro 12 bulan Rp 14.990.000), tolak `QRIS2`, `DANA`, `OVO`, `SHOPEEPAY`, `ALFAMART` dengan pesan ramah dan arahkan ke **Virtual Account** (`BCAVA`, `BRIVA`, `MANDIRIVA`).
2. **`finalizePaidOrder` (`src/lib/billing.ts`):**
   - Simpan `planPeriodEnd = order.periodEnd` (mis. +12 bulan penuh!) ke `Tenant` dan replika D1.
   - Jika order berasal dari `first_subscription` atau `renewal_subscription`, buat/perbarui baris `Invoice` berstatus `paid` dengan `termMonths`, `paidMonths`, `bonusMonths`, `periodStart`, `periodEnd`, `priceMonthly: order.amount` (snapshot total kontrak terbayar).
   - Jika `order.kind === "ai_wallet_topup"`, jalankan `creditAiWallet({ tenantId, amountIdr: order.walletAmountIdr, orderId: order.id, refId: order.id })` secara **idempoten** (unique `refId`).
   - Invalidasi `invalidateTenantConfig(tenantId)` dan `invalidateAiQuotaCache(tenantId)`.
3. **`ensureCurrentPeriod` (`src/lib/billingRenewal.ts`):**
   - Guard existing `if (tenant.planPeriodEnd && new Date(tenant.planPeriodEnd) >= now) return { invoiceCreated: false, orderCreated: false };` tetap mencegah invoice bulanan prematur selama 12 bulan berjalan!
   - Jika `planPeriodEnd` sudah lewat, `nextMonthPeriod` harus mulai dari **hari setelah `planPeriodEnd`**, bukan meloncat salah bulan.
4. **UI Checkout & Langganan:**
   - `/checkout`: tampilkan pemilih **Termin (3 / 6 / 12 Bulan)** untuk paket kampus (dan 1/3/6/12 atau 1 bln untuk UMKM) lengkap dengan badge **"Gratis 1 bulan"** / **"Gratis 2 bulan · Hemat 17%"**, rincian tanggal aktif sampai kapan, serta auto-switch ke `BCAVA` & disable kanal QRIS/E-Wallet/Retail ketika `total > Rp 10.000.000`.
   - `/langganan`: tampilkan badge **Termin aktif**, sisa masa berlaku (`planPeriodEnd`), saldo **AI Wallet** + tombol **Top-Up AI Wallet (1:1 · Hemat 35%)**, status add-on OCR/BYOK, dan link beli/perpanjang 3/6/12 bulan.
   - `/platform/orders` & `/billing`: tampilkan label termin (`12 bln (bayar 10 + 2 gratis)`) dan jenis `ai_wallet_topup` (`Top-Up AI Wallet`).

---

### Subsistem D — `aiWeight`, AI Wallet 1:1 (−35%), BYOK & OCR Overage

#### 1. Bobot Model (`aiWeight`) pada Kuota Paket
- Kolom `LlmModelMapping.aiWeight` (`INT DEFAULT 1`, min `1`, max `50`).
- **Acuan default** (sesuai blueprint §5):
  - `Basic` (`$0.25/$1.50`), `Medium` (`$0.30/$2.50`) → `1×`
  - `Pro` (`$2.50/$10.00`) → `6×`
  - `Flagship` (`$3.00/$15.00`) → `8×`
  - `Ultra` (`$5.00/$25.00`) → `13×`
- **Hitung pemakaian kuota AI (`src/lib/quota.ts`):**
  - Simpan snapshot `aiWeight` (atau hitung dari `pricingSnapshotJson` / join `LlmModelMapping`, default `1` untuk log lama) saat `recordAiUsage`.
  - `countAiRepliesThisMonth` menjumlahkan `SUM(weight)` untuk baris `feature = 'auto_reply' AND status = 'success' AND walletChargedIdr = 0` (atau tambahkan `weight` integer di `AiUsageLog` + mirror D1 agar query 1 agregasi super cepat tanpa JSON parse!).
  - Untuk tenant tanpa BYOK, `/api/bot/ai-models` menampilkan `aiWeight` (contoh: `1×`, `6×`) dan estimasi sisa balasan, serta dapat menyembunyikan model yang tidak diberi flag reseller.

#### 2. AI Wallet 1:1 (`src/lib/ai/wallet.ts`)
- Top-up minimal Rp 50.000 (atau mengikuti `AI_WALLET_MIN_TOPUP_IDR = 50000`, `1:1` tanpa bonus semu → `Rp 99.000 = saldo Rp 99.000`).
- Operasi atomik di PostgreSQL Neon (tanpa transaksi multi-step `BEGIN/COMMIT`, memakai guard `WHERE`):
  ```sql
  UPDATE "TenantAiWallet"
  SET "balanceIdr" = "balanceIdr" - $2, "updatedAt" = NOW()
  WHERE "tenantId" = $1 AND "balanceIdr" >= $2
  RETURNING "balanceIdr"
  ```
  Lalu catat baris `AiWalletLedger` dengan `refId` unik (idempoten).
- **Urutan pemotongan saat `auto_reply` berjalan (`autoResponder.ts`):**
  1. Jika tenant punya add-on **`byok` aktif + `TenantByokConfig` aktif**: lewati kuota paket & lewati pemotongan AI Wallet (HPP PT = Rp 0).
  2. Jika kuota AI paket masih cukup (`usedWeight + modelWeight <= maxQuota`): pakai kuota paket (`walletCharged = false`).
  3. Jika kuota paket habis: cek `TenantAiWallet.balanceIdr >= estimatedChargeIdr` di mana `estimatedChargeIdr = Math.round(rawCostIdr * (1 - 0.35))` (`−35%`).
     - Jika cukup → jalankan LLM → debit aktual `Math.max(1, Math.round(actualCostIdr * 0.65))` dari wallet & catat `AiWalletLedger` (`reason: 'ai_reply'`, simpan `rawCostIdr`, `discountPercent: 35`, `realCostIdr` untuk audit profit reseller).
     - Jika saldo kurang → fallback aman ke bot keyword/menu (tanpa error ke pelanggan akhir).
- **Spend Cap tetap berjalan** sebagai rem darurat di atas AI Wallet maupun kuota paket.

#### 3. BYOK — Bring Your Own Key (`src/lib/ai/byok.ts` & `/api/bot/byok`)
- Hak akses: hanya `owner` atau `tenant_admin` (`platform_admin` boleh view status tanpa menampilkan plaintext key), dan wajib memiliki add-on **`byok`** aktif (bisa dibeli Rp 249.000/bln atau di-grant manual).
- Field konfigurasi: `provider` (`google | openai | anthropic | deepseek | groq | custom`), `model` (string nama model sesuai provider), `baseUrl` (wajib `https://` bila `custom`), `apiKey` (dienkripsi AES-256-GCM via `encryptStorageSecret`, hanya dikembalikan dalam bentuk masked `sk-••••abcd`).
- Endpoint:
  - `GET /api/bot/byok` → status add-on + config masked (never plaintext).
  - `PUT /api/bot/byok` → validasi + simpan key terenkripsi.
  - `POST /api/bot/byok/test` → uji panggilan JSON ringan (`maxTokens: 32`) dengan key tenant; simpan `lastTestStatus`/`lastTestAt`/`lastTestError`.
  - `DELETE /api/bot/byok` → nonaktifkan/hapus config.
- Routing di `modelRouter.ts` / `registry.ts`: saat `byok` aktif untuk tenant tersebut (fitur `auto_reply`, `playground`, `system_prompt_generate`, `chat_audit`), override target dengan key & provider tenant (tanpa fallback diam-diam ke key PT jika key tenant error — kembalikan error BYOK yang jelas agar biaya API PT tetap Rp 0).

#### 4. OCR Overage Billing (`src/lib/ocr/gate.ts` & `src/lib/ocr/pipeline.ts`)
- Ketika `used >= baseQuota` pada tier add-on berbayar (`ocr_basic` / `ocr_standard` / `ocr_smart`):
  - Hitung biaya overage per gambar: `basic = Rp 250`, `standard = Rp 1.000`, `smart = Rp 500`.
  - Coba **debit atomik** dari `TenantAiWallet` (`refId = ocr_overage:{tenantId}:{periodKey}:{messageId/uuid}`) **sebelum** menjalankan Vision API.
    - Jika debit berhasil → izinkan proses OCR (`isOverage: true`, `overageChargeIdr`).
    - Jika proses OCR berakhir gagal non-retryable / `non_document` gagal sistem → **refund atomik** ke `TenantAiWallet` (`reason: 'refund'`) bersamaan dengan `releaseOcrSlot`.
    - Jika saldo `TenantAiWallet` tidak cukup → tolak dengan `reason: "quota_exceeded"` (pesan ramah agar admin top-up AI Wallet atau hubungi operator).
- Untuk masa Demo 14 Hari (`demo_trial`), perilaku overflow eksisting tidak diubah.

---

## 4. Strategi Pengujian & Verifikasi Akhir

1. **Unit tests baru** untuk:
   - `billingTerms.test.ts` (kalkulasi 1/3/6/12 bulan, clamp tanggal akhir bulan WIB, validasi minimal 3 bulan kampus, bebas biaya aktivasi).
   - `billing.test.ts` (order 12 bulan Pro = Rp 14.990.000, tolak QRIS > Rp 10 jt, `finalizePaidOrder` men-set `planPeriodEnd` +12 bulan & Invoice multi-bulan, `TenantAddon.quantity` stacking, `ai_wallet_topup` idempoten).
   - `wallet.test.ts` (debit atomik gagal saat saldo kurang, diskon −35% akurat, refund idempoten, `realCostIdr` tersimpan).
   - `byok.test.ts` (enkripsi/dekripsi, masking, `byok` tidak fallback ke key platform saat error).
   - `ocr/gate.test.ts` & `ocr/pipeline.test.ts` (overage dipotong dari AI Wallet, hard-block bila saldo habis, refund saat gagal).
   - `quota.test.ts` (bobot `aiWeight`, stacking `TenantAddon.quantity`).
   - `workers/campaign-dispatch` watermark expiration (`activeUntil` lampau vs NULL vs masa depan).
2. **Perbaikan 14 test eksisting + `workers/sql-schema.test.ts`** hingga seluruh suite hijau.
3. **Verifikasi akhir wajib (fresh run):**
   - `npx tsc --noEmit` (exit 0)
   - `npm test` (0 failures)
   - `npm run guard:sql` (0 failures)
   - `npm run build` (exit 0, memastikan Next.js 16 + OpenNext aman)

---

## 5. Risiko & Hal di Luar Ruang Lingkup Saat Ini

- **Tidak termasuk dalam perubahan ini:** WhatsApp Official Cloud API (`whatsapp_cloud`), SSO Google/Microsoft, hierarki multi-fakultas, Semantic RAG PDF, dan komisi/ledger payout reseller (dicatat terpisah pada roadmap riset kampus).
- **Perhatian produksi:** Jangan jalankan `prisma/seed.ts` di production (guard `NODE_ENV` tetap dipertahankan). Untuk DB produksi Neon & D1, jalankan migrasi SQL `2026-12-29-campus-pro-billing.sql` dan `d1-migrations` secara eksplisit setelah backup/verifikasi.
