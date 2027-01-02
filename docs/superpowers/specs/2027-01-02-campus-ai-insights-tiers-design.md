# Design Spec — AI Insight 2-Mode (Standar & Mendalam), Kuota Gratis Bulanan, dan Fallback AI Wallet / Pay-per-Use

**Tanggal:** 2 Januari 2027  
**Status:** Draft untuk review user  
**Target segmen:** Paket Kampus (`Kampus Starter`, `Kampus Pro (Mocha Plus)`) — arsitektur generik berbasis kolom `Plan` sehingga dapat diperluas ke paket UMKM kapan saja.  
**Prasyarat yang sudah live:**
- `Plan.catalogScope` & `Tenant.catalogScope` (`prisma/migrations/2027-01-02-tenant-plan-catalog-scope.sql`)
- `LlmModelMapping` **`Insight Pro`** (`gemini-4-helium`, modal `$1.50/$7.50`, jual `$25.00/$60.00`, `aiWeight: 28`, sementara `isActive = false`) & `AiFeatureModelRoute` `ai_insights` → `Medium LLM` / fallback `Basic LLM` (`prisma/migrations/2027-01-02-insight-pro-model-mapping.sql`)
- Perbaikan `filterAllowedConversationIds` (strip prefix `#`), `INSIGHTS_TIMEOUT_MS = 60_000`, `LOCK_TTL_MS = 130_000`, dan pencatatan `thoughtsTokenCount` di `src/lib/ai/providers/google.ts`.

---

## 1. Tujuan & Non-Tujuan

### Tujuan
1. Menyediakan **2 mode AI Insight** di halaman `/insights`:
   - **Standar** (`gemini-3.5-flash-lite`, ~5 detik): ringkasan rutin, intent utama, celah FAQ cepat.
   - **Mendalam** (`gemini-4-helium`, `thinkingLevel: "minimal"`, ~39 detik): analisis PMB/akademik lebih tajam (intent lebih detail, referensi ID bersih, gap FAQ siap pakai).
2. Menambahkan **kuota gratis bulanan per paket (bulan kalender WIB)** yang tidak memotong kredit AI chat maupun saldo Wallet:
   - `Kampus Starter`: **3× Standar**, **0× Mendalam**
   - `Kampus Pro (Mocha Plus)`: **3× Standar**, **1× Mendalam**
   - Paket lain (`umkm` / `Demo 14 Hari`): **0× Standar**, **0× Mendalam** *(default — mengikuti aturan lama)*.
3. Menyediakan **waterfall penagihan otomatis** setelah kuota gratis habis:
   - **Standar:** potong **5 kredit AI paket** → jika kredit AI habis, potong **AI Wallet `−35%`** → jika saldo Wallet tidak cukup, masuk **Pay-per-Use** *(tarif token penuh, dijaga `Monthly AI Spend Cap`)*.
   - **Mendalam:** langsung potong **AI Wallet `−35%`** → jika saldo Wallet tidak cukup, masuk **Pay-per-Use** *(tarif token penuh, dijaga `Monthly AI Spend Cap`)*; **tidak memakan kuota kredit AI chat** karena HPP-nya ~27× balasan chat normal.
4. Menampilkan sisa kuota gratis, estimasi biaya, dan sumber tagihan aktual (`included_free`, `plan_credit`, `ai_wallet`, `pay_per_use`, `sandbox`) secara transparan di `/insights`, `/langganan`, dan tabel perbandingan paket.

### Non-Tujuan
- Tidak menambahkan `gemini-4-hydrogen` (`MINIMAL` ditolak HTTP 400; `default` timeout >120 dtk).
- Tidak menjadikan `gemini-4-helium (default)` (HPP `Rp 2.971`, ~79 dtk) bagian dari kuota paket — tetap jalur **BYOK** atau proyek khusus.
- Tidak mengubah rumus `pricingCalc.ts` maupun diskon global `AI_WALLET_PREPAID_DISCOUNT = 0.35`.
- Tidak mengubah model dropdown `/bot` chat auto-reply — `gemini-4-helium` tetap **tidak** muncul di `/api/bot/ai-models`.

---

## 2. Dasar Unit Economics & Benchmark Live (ITSI, 45 Percakapan)

Acuan parameter live Neon (`2 Januari 2027`): `baseFx = Rp 18.499/USD` (BCA e-rate), `fxBuffer = 5%` (`sellFx = Rp 19.424/USD`), `markup = 45%`, `AI_WALLET_PREPAID_DISCOUNT = 0.35`.

| Mode | Model | Latensi | Token Aktual *(In/Out)* | **HPP Asli** | **AI Wallet `−35%`** | **Pay-per-Use** | **Net PT** *(Wallet, res. 10%)* |
|---|---|---:|---|---:|---:|---:|---:|
| **Standar** | `gemini-3.5-flash-lite` (`$7.50/$15.00`) | 5,25 dtk | `4.619 / 2.084` | **Rp 122** | **Rp 1.206** | **Rp 1.856** | **80,9%** |
| **Mendalam** | `gemini-4-helium minimal` (`$25.00/$60.00`) | 39,01 dtk | `4.594 / 3.534` | **Rp 618** | **Rp 5.985** | **Rp 9.207** | **80,7%** |

**Beban HPP kuota gratis per bulan per kampus (skenario aktual ITSI):**
- `Kampus Starter` (`3× Standar`): **`Rp 366 / bln`** (0,04% dari Rp 999.000)
- `Kampus Pro` (`3× Standar + 1× Mendalam`): **`Rp 984 / bln`** (0,07% dari Rp 1.499.000)

---

## 3. Perubahan Schema & Migrasi Data

### 3.1 Neon PostgreSQL (`prisma/schema.prisma` + migrasi baru)
Tambah 2 kolom pada model `Plan`:
```prisma
model Plan {
  // ...kolom yang sudah ada
  includedInsightsStandardPerMonth Int @default(0)
  includedInsightsDeepPerMonth     Int @default(0)
}
```
Migrasi idempoten `prisma/migrations/2027-01-02-plan-insight-quotas.sql`:
- `ALTER TABLE "Plan" ADD COLUMN IF NOT EXISTS "includedInsightsStandardPerMonth" INTEGER NOT NULL DEFAULT 0;`
- `ALTER TABLE "Plan" ADD COLUMN IF NOT EXISTS "includedInsightsDeepPerMonth" INTEGER NOT NULL DEFAULT 0;`
- Backfill paket kampus:
  - `Kampus Starter` (`00000000-0000-7000-8000-000000000105`): `standard = 3`, `deep = 0`
  - `Kampus Pro (Mocha Plus)` (`00000000-0000-7000-8000-000000000106`): `standard = 3`, `deep = 1`
- Note: kolom `LlmModelMapping.isActive` pada `gemini-4-helium` **tetap `false`** agar tidak tampil di `/api/bot/ai-models`. Jalur **Mendalam** menyelesaikan target modelnya lewat lookup `realModel = 'gemini-4-helium'` / `id = '00000000-0000-7000-8000-000000000903'` secara internal (atau filter khusus `excludeFromChatPicker` jika nanti `isActive` diaktifkan). **Keputusan eksplisit:** tambah helper internal `resolveInsightTarget(mode)` sehingga `gemini-4-helium` tetap `isActive = false` di picker chat umum.

### 3.2 Cloudflare D1 (`prisma/d1-chat-schema.sql` + `prisma/d1-migrations/2027-01-02-ai-insight-mode-billing.sql`)
Tambah kolom pada `"AiInsightSnapshot"`:
- `"mode" TEXT NOT NULL DEFAULT 'standard'` (`'standard' | 'deep'`)
- `"billingSource" TEXT NOT NULL DEFAULT 'plan_credit'` (`'included_free' | 'plan_credit' | 'ai_wallet' | 'pay_per_use' | 'sandbox'`)
- `"walletChargedIdr" INTEGER NOT NULL DEFAULT 0`
- `"monthKey" TEXT` *(format `YYYY-MM` WIB, untuk indeks kuota gratis bulanan)*

Tambah indeks:
```sql
CREATE INDEX IF NOT EXISTS "idx_ai_insight_quota_month"
  ON "AiInsightSnapshot" ("tenantId", "scope", "mode", "billingSource", "monthKey");
```
*(Counter kuota gratis bulanan dihitung langsung dari `"AiInsightSnapshot"` dengan `scope = 'tenant' AND mode = ? AND billingSource = 'included_free' AND monthKey = ?` — satu sumber kebenaran, tanpa tabel counter tambahan, dan otomatis tidak bertambah bila LLM gagal karena snapshot hanya ditulis setelah parse sukses.)*

---

## 4. Kontrak API & Alur Eksekusi

### 4.1 Parameter `thinkingLevel` & Target Eksplisit pada Layer LLM
1. **`src/lib/ai/providers/types.ts`**: tambah opsional `thinkingLevel?: "minimal" | "low" | "medium" | "high"` di `LlmJsonRequest`.
2. **`src/lib/ai/providers/google.ts`**: jika `request.thinkingLevel` terisi, sertakan `thinkingConfig: { thinkingLevel: request.thinkingLevel }` pada `generationConfig`.
3. **`src/lib/ai/modelRouter.ts`**:
   - Tambah opsional `thinkingLevel?: LlmJsonRequest["thinkingLevel"]` di `CallLlmJsonInput` dan teruskan ke `executeLlmTarget`.
   - Tambah opsional `ignoreBotPrimary?: boolean` dan `includeInactiveModelId?: boolean` di `ResolveLlmTargetInput` agar `ai_insights` **tidak tertimpa** oleh `AiBotConfig.primaryModelId` milik chat bot, dan mode `deep` dapat memanggil `gemini-4-helium` (`00000000-0000-7000-8000-000000000903`) tanpa membukanya di `/api/bot/ai-models`.
4. **Target per mode di `insightsEngine.ts`**:
   - **`standard`**: `feature: "ai_insights"`, `ignoreBotPrimary: true`, `timeoutMs: 60_000`, `maxAttempts: 1` → menghasilkan `Medium LLM` (`gemini-3.5-flash-lite`), fallback `Basic LLM` (`gemini-3.1-flash-lite`).
   - **`deep`**: `modelId: INSIGHT_PRO_MODEL_ID` (`00000000-0000-7000-8000-000000000903`), `includeInactiveModelId: true`, `ignoreBotPrimary: true`, `thinkingLevel: "minimal"`, `timeoutMs: 65_000`, `maxAttempts: 1` → fallback **`Medium LLM`** (`gemini-3.5-flash-lite`, bila `503`/timeout) dan catat model aktual yang sukses!

### 4.2 Urutan Waterfall Billing (`resolveInsightBillingPlan`)
Dihitung **sebelum** memanggil LLM (read-only pre-flight check), untuk `scope === "tenant"`:

1. **`isSandbox === true`**: `billingSource = "sandbox"`, `creditCost = 0`, tidak cek kuota/wallet/spend cap.
2. **Cek kuota gratis bulanan (`monthKey = currentWibMonth()`)**:
   - Baca `includedStandard = plan.includedInsightsStandardPerMonth ?? 0` dan `includedDeep = plan.includedInsightsDeepPerMonth ?? 0` dari Neon (`Tenant LEFT JOIN Plan`).
   - Hitung `usedFree` di D1 (`COUNT(*)` dari `AiInsightSnapshot` untuk `tenantId`, `scope = 'tenant'`, `mode`, `billingSource = 'included_free'`, `monthKey`).
   - Jika `usedFree < includedLimit` → **`billingSource = "included_free"`**, `creditCost = 0`, tidak dipotong kredit/wallet dan tidak terhalang `spend_cap_exceeded`.
3. **Jika kuota gratis habis — mode `standard`**:
   - Cek `checkAiCreditBalance(tenantId, standardCreditCost)` (default `5` kredit).
   - Jika cukup → **`billingSource = "plan_credit"`**, `creditCost = standardCreditCost`.
   - Jika tidak cukup → cek `getAiWalletBalance(tenantId)` dan estimasi biaya `standard` (`computeEstimatedInsightCharge(promptChars, "standard")`, berbasis `Math.ceil(promptChars / 4)` input token + `2.100` output token, atau floor `Rp 1.500`).
     - Jika saldo cukup → **`billingSource = "ai_wallet"`**, `creditCost = 0`.
     - Jika saldo tidak cukup → cek `checkTenantSpendCap(tenantId)`:
       - Jika masih dalam batas Spend Cap → **`billingSource = "pay_per_use"`**, `creditCost = 0`.
       - Jika Spend Cap terlampaui → return `402` (`spend_cap_exceeded`).
4. **Jika kuota gratis habis — mode `deep`**:
   - **Lewati** `plan_credit` (tidak memakan kuota chat).
   - Cek `getAiWalletBalance(tenantId)` terhadap estimasi biaya `deep` (`computeEstimatedInsightCharge(promptChars, "deep")`, berbasis `Math.ceil(promptChars / 4)` input token + `3.600` output token, atau floor `Rp 6.000`).
     - Jika saldo cukup → **`billingSource = "ai_wallet"`**, `creditCost = 0`.
     - Jika saldo tidak cukup → cek `checkTenantSpendCap(tenantId)`:
       - Jika masih dalam batas Spend Cap → **`billingSource = "pay_per_use"`**, `creditCost = 0`.
       - Jika Spend Cap terlampaui → return `402` (`spend_cap_exceeded`).

### 4.3 Debit Aktual Setelah LLM Sukses
Penagihan hanya dijalankan **setelah** LLM mengembalikan JSON valid dan lolos `sanitizeAiInsightPayload`:
- `billingSource === "included_free"`: `weight = 0`, `walletChargedIdr = 0`.
- `billingSource === "plan_credit"`: `weight = standardCreditCost` (default `5`), `walletChargedIdr = 0`.
- `billingSource === "ai_wallet"`:
  - Hitung `rawCostIdr` aktual dari token usage melalui `computeTokenCostBreakdown`.
  - Hitung `chargedIdr = computeDiscountedAiChargeIdr(rawCostIdr)` (`−35%`).
  - Panggil `debitAiWallet({ tenantId, amountIdr: chargedIdr, reason: "ai_reply", feature: "ai_insights", rawCostIdr, discountPercent: AI_WALLET_PREPAID_DISCOUNT * 100, realCostIdr, refId: \`insight:${snapshotId}\` })` secara atomik & idempoten.
  - **Edge case:** jika token aktual melampaui saldo wallet saat debit (race condition / prompt lebih panjang dari estimasi), debit sebanyak saldo yang tersedia? **Keputusan eksplisit:** hindari partial debit agar ledger tetap 1:1 — jika `debitAiWallet` mengembalikan `insufficient: true`, catat sisa sebagai `pay_per_use` (`walletChargedIdr = 0`, `billingSource = "pay_per_use"`, `weight = 0`) dan pastikan `bumpMonthlyAiSpendCache` tetap menaikkan spend cap sebesar `rawCostIdr`.
- `billingSource === "pay_per_use"`: `weight = 0`, `walletChargedIdr = 0`; `recordAiUsage` otomatis mencatat `costIdr` penuh dan memanggil `bumpMonthlyAiSpendCache(tenantId, costIdr)`.
- **Jika LLM gagal / JSON invalid:** tidak ada debit wallet, tidak ada kredit terpotong, tidak ada snapshot tersimpan (kuota gratis **tidak** berkurang).
- **Jika `mode === "deep"` jatuh ke fallback `gemini-3.5-flash-lite`:** hitung `rawCostIdr` berdasarkan **model aktual yang sukses (`Medium LLM`)**, bukan tarif `Insight Pro`, sehingga tenant tidak pernah ditagih lebih mahal saat fallback terjadi.

### 4.4 Update Response API
- **`GET /api/insights`**: tambahkan objek `insightBilling`:
  ```json
  {
    "monthKey": "2027-01",
    "aiWalletBalanceIdr": 100000,
    "standard": {
      "included": 3,
      "usedFree": 1,
      "remainingFree": 2,
      "creditCost": 5,
      "nextBillingSource": "included_free",
      "estimatedWalletIdr": 1206,
      "estimatedPpuIdr": 1856
    },
    "deep": {
      "included": 1,
      "usedFree": 0,
      "remainingFree": 1,
      "creditCost": null,
      "nextBillingSource": "included_free",
      "estimatedWalletIdr": 5985,
      "estimatedPpuIdr": 9207
    }
  }
  ```
- **`POST /api/insights/generate`**: terima parameter opsional `mode?: "standard" | "deep"` (default `"standard"`, nilai selain itu → HTTP `422 invalid_mode`). Response `201` menyertakan `mode`, `billingSource`, `walletChargedIdr`, `creditCost`.
- **`GET /api/billing/my` & `src/lib/catalog.ts`**: sertakan `includedInsightsStandardPerMonth` dan `includedInsightsDeepPerMonth` di `PublicPlan` dan `MyPlan` sehingga muncul di kartu paket kampus & tabel perbandingan fitur.

---

## 5. Perubahan UI

1. **`src/components/insights/InsightsDashboard.tsx`**:
   - Toggle / pill pemilih mode **Standar (~5 dtk)** vs **Mendalam (~40 dtk)** sebelum tombol *Buat Analisis*.
   - Badge informatif di sebelah tombol berdasarkan `insightBilling[mode].nextBillingSource`:
     - `included_free` → `"Gratis (sisa X/Y bulan ini)"`
     - `plan_credit` → `"5 Kredit AI"`
     - `ai_wallet` → `"Estimasi ~Rp X dari AI Wallet (−35%)"`
     - `pay_per_use` → `"Estimasi ~Rp X (Pay-per-Use)"`
   - Saat `mode === "deep"` berjalan, tampilkan indikator progres yang jujur (`"Analisis mendalam membutuhkan ±35–50 detik…"`).
   - Pada riwayat snapshot, tampilkan badge kecil mode (`Standar` / `Mendalam`) & sumber bayar (`Gratis`, `Kredit`, `Wallet`, `PPU`).
2. **`src/lib/catalog.ts` & `src/lib/planComparison.ts`**:
   - Tambah baris fitur kartu paket kampus jika `includedInsightsStandardPerMonth > 0` atau `includedInsightsDeepPerMonth > 0`:
     - `Kampus Starter`: `"Gratis 3× AI Insight Standar/bln"`
     - `Kampus Pro`: `"Gratis 3× AI Insight Standar + 1× Mendalam/bln"`
   - Tambah baris di tabel perbandingan `buildPlanComparison` saat minimal satu plan memiliki kuota AI Insight > 0.
3. **`src/components/platform/PlansTable.tsx` & `src/lib/platform.ts`**:
   - Tambah 2 input opsional (`AI Insight Standar/bln` & `AI Insight Mendalam/bln`) di dialog Create/Edit Plan.

---

## 6. Error Handling & Edge Cases

- **Double click / tab ganda:** tetap dilindungi `AiInsightLock` (`LOCK_TTL_MS = 130_000`) → `409 already_running`.
- **Impersonasi superadmin (`scope = "sandbox"`):** tidak mengurangi kuota gratis tenant, tidak memotong kredit/wallet tenant, dan boleh mencoba kedua mode (`standard` & `deep`).
- **Perbedaan fallback model pada mode `deep`:** jika `gemini-4-helium` mengembalikan `503`/timeout lalu fallback ke `gemini-3.5-flash-lite` berhasil, tagihan memakai tarif aktual `Medium LLM` dan metadata snapshot menyimpan `model = "gemini-3.5-flash-lite"`.
- **Spend Cap belum diatur (`null`):** mode `pay_per_use` tetap diizinkan sesuai perilaku `checkTenantSpendCap` existing.
- **Role guard:** `member` / `supervisor` tetap tidak boleh memicu `POST /api/insights/generate` (`403`).
- **Anti-leak whitelabel:** UI tenant **tidak** pernah menampilkan nama model internal (`gemini-3.5-flash-lite` / `gemini-4-helium`), hanya label **"Standar"** dan **"Mendalam"**.

---

## 7. Strategi Testing

1. **Unit test `insightsEngine.test.ts`:**
   - `resolveInsightBillingPlan` untuk semua kombinasi: `included_free`, `plan_credit`, `ai_wallet`, `pay_per_use`, `spend_cap_exceeded`, dan `sandbox`.
   - Mode `deep` melewati `plan_credit` dan tidak memotong kuota kredit chat.
   - Fallback model `deep` → `standard` menagih berdasarkan tarif model aktual.
   - Race condition `debitAiWallet` returning `insufficient: true` tidak melakukan partial debit dan jatuh ke `pay_per_use`.
   - LLM gagal tidak menulis snapshot, tidak memotong kuota gratis, tidak mendebit wallet.
2. **Unit test `modelRouter.test.ts` & `providers.test.ts`:**
   - `ignoreBotPrimary: true` mengabaikan `AiBotConfig.primaryModelId`.
   - `includeInactiveModelId: true` hanya mengizinkan model yang diminta eksplisit.
   - `thinkingConfig.thinkingLevel` dikirim ke Gemini REST payload saat ditentukan dan dihilangkan saat kosong.
3. **Route test `insights-routes.test.ts`:**
   - Validasi `mode` (`"standard" | "deep"` ok, lainnya `422`).
   - `GET /api/insights` mengembalikan `insightBilling`.
4. **Catalog & comparison tests (`catalog.test.ts`, `planComparison.test.ts`):**
   - Kuota gratis `3× Standar` / `3× Standar + 1× Mendalam` tampil di fitur paket & tabel perbandingan.
5. **Verifikasi akhir sebelum deploy:** `vitest` (suite terkait), `eslint`, `npx tsc --noEmit`, migrasi Neon & D1, lalu smoke test live `GET /api/insights` & `POST /api/insights/generate` (sandbox).
