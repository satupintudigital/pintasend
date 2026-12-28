# Design Spec: OCR Gate (Entitlement + Atomic Quota)

**Tanggal:** 2026-12-28  
**Status:** Draft (menunggu review user sebelum `writing-plans`)  
**Pendekatan Terpilih:** Opsi 2 — Reuse `TenantAddon` + `tenantConfig.ts` + tabel counter atomik `OcrQuotaCounter` (Neon PostgreSQL) + modul terpusat `src/lib/ocr/gate.ts`  
**Referensi Bisnis:** `docs/pricing/2026-12-28-campus-pricing-and-reseller-blueprint.md`

---

## 1. Tujuan & Non-Goals

### Tujuan
1. Mencegah tenant yang **tidak** membeli add-on OCR (dan bukan Demo 14 Hari yang masih berlaku) mengakses pemrosesan gambar otomatis di WhatsApp Gateway maupun Livechat.
2. Mendukung **3 tier add-on OCR** sesuai blueprint (`ocr_basic`, `ocr_standard`, `ocr_smart`) secara **berdiri sendiri** (tidak mewajibkan add-on `ai_chat_assistant`).
3. Mengizinkan tenant **Demo 14 Hari** mencoba **`ocr_basic`** dengan batas **10 OCR/hari WIB** (`periodKey = "trial:YYYY-MM-DD"`). Jika 10 OCR dasar habis, pemakaian OCR tambahan **memakai sisa kuota `Plan.maxAiRepliesPerDay` (50 balasan AI/hari WIB) dengan bobot `2×`** (1 OCR overflow = 2 balasan AI harian; maksimal 35 OCR/hari bila 0 chat AI biasa).
4. Menyediakan **kuota atomik anti-race condition** (`OcrQuotaCounter`) agar *burst* gambar paralel tidak pernah melampaui batas kuota.
5. Menegakkan perilaku **fail-closed** di seluruh jalur: error DB, error KV, atau cache malformed wajib menolak akses (`allowed: false, reason: "gate_error"`).

### Non-Goals (Di Luar Lingkup Fase Ini)
- Implementasi pipeline Gemini Vision / `gemini-embedding-2` / `gemini-3.5-flash-lite` / `gemini-4-helium` (dikerjakan di fase berikutnya setelah gate aktif).
- Perubahan harga publik di landing page atau checkout mandiri untuk SKU OCR (`priceMonthly` diset `NULL` / *grant-only* sampai pipeline Vision siap go-live).
- Penambahan bobot `aiWeight`, Wallet Prepaid 1:1, atau pencatatan komisi reseller.
- Membuka dukungan non-gambar (`video`, `audio`, `voice`, `document`/PDF, `sticker`) — seluruhnya tetap diblokir saat percakapan belum di-claim operator.

---

## 2. Model Data & Perubahan Skema

### 2.1 Add-On Keys (`src/lib/addonKeys.ts`)
Tambahkan 3 key baru ke `ADDON_KEYS`, `KNOWN_ADDON_KEYS`, dan `ADDON_KEY_LABELS`:

| Key | Label | Deskripsi | Kuota | `periodKey` |
|---|---|---|---|---|
| `ocr_basic` | `OCR Basic` | Analisa gambar otomatis (tier Basic, mis. bukti bayar). | `1.000` gambar / bulan WIB | `YYYY-MM` |
| `ocr_standard` | `OCR Standard` | Analisa gambar otomatis (tier Standard). | `500` gambar / bulan WIB | `YYYY-MM` |
| `ocr_smart` | `OCR Smart` | Analisa gambar otomatis 3-tahap (filter, deteksi duplikat, eskalasi). | `1.000` gambar / bulan WIB | `YYYY-MM` |

Konstanta yang diekspor dari `src/lib/addonKeys.ts`:
- `OCR_BASIC_ADDON_KEY = "ocr_basic"`
- `OCR_STANDARD_ADDON_KEY = "ocr_standard"`
- `OCR_SMART_ADDON_KEY = "ocr_smart"`
- `OCR_TIER_PRIORITY = ["smart", "standard", "basic"] as const`
- `export type OcrTier = (typeof OCR_TIER_PRIORITY)[number]`
- `OCR_TIER_QUOTAS: Record<OcrTier, number> = { basic: 1000, standard: 500, smart: 1000 }`
- `DEMO_OCR_TIER: OcrTier = "basic"`
- `DEMO_OCR_DAILY_QUOTA = 10`
- `DEMO_OCR_OVERFLOW_AI_WEIGHT = 2`
- `DEMO_OCR_PERIOD_PREFIX = "trial:"` (digabung `currentDateKeyWib(now)` → `"trial:YYYY-MM-DD"`)

### 2.2 Katalog `Addon` (`prisma/migrations/2026-12-28-addon-ocr-tiers.sql` & `prisma/seed.ts`)
- Insert 3 baris idempoten (`ON CONFLICT (key) DO UPDATE`) ke tabel `"Addon"` dengan **`"priceMonthly" = NULL`** dan **`"isActive" = true`**:
  - `10000000-0000-7000-8000-000000000009` → `ocr_basic`
  - `10000000-0000-7000-8000-000000000010` → `ocr_standard`
  - `10000000-0000-7000-8000-000000000011` → `ocr_smart`
- Karena `priceMonthly = NULL`, route `POST /api/billing/orders` yang sudah ada otomatis menolak pembelian mandiri (grant manual oleh `platform_admin` via `POST /api/platform/tenants/[id]/addons` langsung berfungsi karena membaca whitelist `ADDON_KEYS`).
- Di `src/lib/landingAddons.ts`, tambahkan mapping generalisasi ketiga key ke grup `ai_ocr` (`name: "AI OCR"`, `tagline: "Analisa dan verifikasi gambar otomatis."`).

### 2.3 Tabel Counter Atomik (`prisma/schema.prisma` + migrasi SQL)
Tambahkan tabel `OcrQuotaCounter` di Neon PostgreSQL:

```sql
CREATE TABLE IF NOT EXISTS "OcrQuotaCounter" (
  "tenantId"  TEXT NOT NULL REFERENCES "Tenant"(id) ON DELETE CASCADE,
  "periodKey" TEXT NOT NULL,
  "used"      INT  NOT NULL DEFAULT 0,
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY ("tenantId", "periodKey")
);
```

Padanan Prisma model:

```prisma
model OcrQuotaCounter {
  tenantId  String
  tenant    Tenant   @relation(fields: [tenantId], references: [id], onDelete: Cascade)
  periodKey String
  used      Int      @default(0)
  updatedAt DateTime @default(now()) @updatedAt

  @@id([tenantId, periodKey])
}
```

Aturan `periodKey`:
- `source === "addon"`: bulan kalender WIB dari `currentMonthKey()` (contoh `"2026-12"`).
- `source === "demo_trial"`: `"trial:" + currentDateKeyWib(now)` (contoh `"trial:2026-12-28"`, di-reset tiap pukul 00:00 WIB).
- Saat tenant Demo upgrade ke add-on OCR berbayar, `source` berpindah ke `"addon"` dan `periodKey` berpindah ke `YYYY-MM` (kuota bulanan penuh sesuai tier).

Aturan **Overflow Demo 14 Hari** (hanya untuk `source === "demo_trial"`):
- `10` OCR pertama hari itu (`used = 1..10`) menggunakan kuota dasar OCR harian (`0` unit AI).
- Mulai OCR ke-11 (`used > 10`), setiap 1 OCR menghitung **`2` unit balasan AI harian** terhadap `Plan.maxAiRepliesPerDay` (nilai DB saat ini: `50`/hari WIB, sesuai `prisma/migrations/2026-12-26-demo-trial-remove-monthly-cap.sql`).
- Rumus batas dinamis harian Demo:
  ```ts
  overflowSlots = maxAiRepliesPerDay !== null && maxAiRepliesPerDay > 0
    ? Math.floor(Math.max(0, maxAiRepliesPerDay - autoReplyUsedToday) / DEMO_OCR_OVERFLOW_AI_WEIGHT)
    : 0;
  maxOcrAllowedToday = DEMO_OCR_DAILY_QUOTA + overflowSlots;
  ```
- Sinkronisasi ke `src/lib/quota.ts`:
  - Ekspor `countRawAiRepliesToday(tenantId, now?)` (query `AiUsageLog` `feature = 'auto_reply'`, tanpa overflow OCR) agar `gate.ts` tidak melakukan *double counting*.
  - `checkAiReplyQuota` pada cabang kuota harian (`cfg.maxAiRepliesPerDay != null`) menghitung `used = countRawAiRepliesToday(tenantId) + countDemoOcrOverflowAiUnitsToday(tenantId)`.
  - `countDemoOcrOverflowAiUnitsToday(tenantId, now?)` membaca `OcrQuotaCounter.used` untuk `trial:YYYY-MM-DD` dan mengembalikan `Math.max(0, used - DEMO_OCR_DAILY_QUOTA) * DEMO_OCR_OVERFLOW_AI_WEIGHT`.
  - Jika pembacaan `OcrQuotaCounter` gagal saat cek `checkAiReplyQuota`, kembalikan `0` agar auto-reply teks tidak lumpuh (sementara `gate.ts` tetap **fail-closed** untuk OCR).
  - *Catatan race window:* *burst* paralel sesama OCR dikunci penuh oleh SQL atomik `OcrQuotaCounter`. Persaingan lintas-fitur (`auto_reply` di `AiUsageLog` vs `ocr_vision` di `OcrQuotaCounter`) pada milidetik yang sama bisa selisih maks 1–2 unit AI pada trial Demo dan diterima karena risikonya sangat kecil.

Catatan audit biaya: saat pipeline Gemini Vision dibangun nanti, log pemakaian/biaya tetap ditulis ke tabel **`AiUsageLog`** dengan `feature = 'ocr_vision'` (0 tabel log baru).

---

## 3. Perubahan `src/lib/tenantConfig.ts`

1. Perluas `TenantAddonConfig` dengan field opsional (untuk kompatibilitas cache lama selama masa transisi 60 detik):
   ```ts
   ocrBasic?: boolean;
   ocrStandard?: boolean;
   ocrSmart?: boolean;
   ```
   Perluas juga `TenantPlanConfig` dengan `maxAiRepliesPerDay?: number | null` (diambil dari `p."maxAiRepliesPerDay"` di query gabungan `fetchFromNeon` yang sama) untuk perhitungan overflow harian Demo tanpa query `Plan` ekstra pada hot path.
2. Default `EMPTY_CONFIG.addons` mengisi `ocrBasic: false`, `ocrStandard: false`, `ocrSmart: false` dan `EMPTY_CONFIG.plan` mengisi `maxAiRepliesPerDay: null`.
3. Perluas query tunggal `fetchFromNeon(tenantId)` dengan 3 subquery `EXISTS(...)` memakai `tenantAddonActiveWhere("a")` dan konstanta dari `src/lib/addonKeys.ts`.
4. Cache KV lama yang tidak memuat properti `ocrBasic`/`ocrStandard`/`ocrSmart` wajib dievaluasi sebagai `false` (fail-closed) di resolver.
5. `invalidateTenantConfig(tenantId)` tidak berubah — otomatis terpanggil saat platform admin grant/revoke add-on atau billing mengaktifkan order.

---

## 4. Modul Terpusat `src/lib/ocr/gate.ts`

### 4.1 Tipe Data
```ts
export type OcrAccessSource = "addon" | "demo_trial";

export type OcrGateReason =
  | "ok"
  | "tenant_inactive"
  | "tenant_suspended"
  | "trial_expired"
  | "unsupported_media"
  | "addon_required"
  | "quota_exceeded"
  | "gate_error";

export interface OcrEntitlement {
  tier: OcrTier | null;
  source: OcrAccessSource | null;
  maxQuota: number;
  baseQuota: number;
  periodKey: string | null;
}

export interface OcrAccessResult {
  allowed: boolean;
  tier: OcrTier | null;
  source: OcrAccessSource | null;
  used: number;
  max: number;
  baseQuota: number;
  overflowUsed: number;
  overflowAiUnits: number;
  periodKey: string | null;
  reason: OcrGateReason;
}

export interface OcrMediaInput {
  type?: string | null;
  mimetype?: string | null;
}
```

### 4.2 Kontrak Fungsi

1. **`isOcrImageMedia(input: OcrMediaInput): boolean`**
   - Mengembalikan `true` jika `input.type?.trim().toLowerCase() === "image"` **atau** `input.mimetype?.trim().toLowerCase().startsWith("image/")`.
   - Selain itu mengembalikan `false` (`video`, `audio`, `voice`, `document`, `sticker`, `application/pdf`, kosong).

2. **`resolveTenantOcrEntitlement(addons, activation, now?): OcrEntitlement`**
   - Prioritas add-on berbayar (dicek berurutan, mengambil 1 tier tertinggi, tidak menggabungkan kuota):
     1. `addons.ocrSmart === true` → `{ tier: "smart", source: "addon", maxQuota: 1000, baseQuota: 1000, periodKey: currentMonthKey(now) }`
     2. `addons.ocrStandard === true` → `{ tier: "standard", source: "addon", maxQuota: 500, baseQuota: 500, periodKey: currentMonthKey(now) }`
     3. `addons.ocrBasic === true` → `{ tier: "basic", source: "addon", maxQuota: 1000, baseQuota: 1000, periodKey: currentMonthKey(now) }`
   - Fallback Demo 14 Hari (`isDemo = activation.planId === DEMO_PLAN_ID || Boolean(activation.trialEndsAt)`):
     - Jika `isDemo && !activation.trialExpired` → `{ tier: "basic", source: "demo_trial", maxQuota: DEMO_OCR_DAILY_QUOTA, baseQuota: DEMO_OCR_DAILY_QUOTA, periodKey: "trial:" + currentDateKeyWib(now) }`. *(Nilai `maxQuota` aktual diperluas dengan `overflowSlots` dari `Plan.maxAiRepliesPerDay` pada langkah `checkOcrAccess` / `reserveOcrSlot`.)*
   - Selain itu → `{ tier: null, source: null, maxQuota: 0, baseQuota: 0, periodKey: null }`.
   - Tidak memeriksa `addons.aiChatAssistant` (OCR berdiri sendiri).

3. **`checkOcrAccess(tenantId, opts?): Promise<OcrAccessResult>`** *(read-only, tidak memotong kuota)*
   - Jika `opts?.media` dikirim dan `!isOcrImageMedia(opts.media)` → langsung `{ allowed: false, ..., reason: "unsupported_media" }` tanpa query DB.
   - Ambil `getTenantConfig(tenantId)` dan `getTenantActivation(tenantId, { includePlanId: true })` secara paralel (`Promise.all`).
   - Urutan evaluasi status tenant:
     1. `activation.suspendedAt !== null` → `allowed: false, reason: "tenant_suspended"`.
     2. `activation.trialExpired` → `allowed: false, reason: "trial_expired"`.
     3. `activation.pending` → `allowed: false, reason: "tenant_inactive"`.
   - Panggil `resolveTenantOcrEntitlement(cfg.addons, activation, opts?.now)`.
     - Jika `tier === null` atau `periodKey === null` → `allowed: false, reason: "addon_required"`.
   - Jika `source === "demo_trial"`, hitung `effectiveMax`:
     - Baca `Plan.maxAiRepliesPerDay` untuk `tenantId` (dari `cfg.plan.maxAiRepliesPerDay` atau query DB `Plan` bila tidak ada di cache lama) dan `autoReplyUsedToday = await countRawAiRepliesToday(tenantId, opts?.now)`.
     - `overflowSlots = maxAiRepliesPerDay !== null && maxAiRepliesPerDay > 0 ? Math.floor(Math.max(0, maxAiRepliesPerDay - autoReplyUsedToday) / DEMO_OCR_OVERFLOW_AI_WEIGHT) : 0`.
     - `effectiveMax = DEMO_OCR_DAILY_QUOTA + overflowSlots`.
     - *(Jika `source === "addon"`, `effectiveMax = entitlement.maxQuota`.)*
   - Jika `effectiveMax <= 0` → `allowed: false, reason: "quota_exceeded"`.
   - Baca `used` dari `OcrQuotaCounter` (`SELECT "used" FROM "OcrQuotaCounter" WHERE "tenantId" = $1 AND "periodKey" = $2`; tidak ada baris = `0`).
   - Hitung `overflowUsed = source === "demo_trial" ? Math.max(0, used - DEMO_OCR_DAILY_QUOTA) : 0` dan `overflowAiUnits = overflowUsed * DEMO_OCR_OVERFLOW_AI_WEIGHT`.
   - Jika `used >= effectiveMax` → `allowed: false, reason: "quota_exceeded"`.
   - Selain itu → `allowed: true, reason: "ok"`.
   - **Fail-closed:** blok `try/catch` menangkap semua error dan mengembalikan `{ allowed: false, tier: null, source: null, used: 0, max: 0, baseQuota: 0, overflowUsed: 0, overflowAiUnits: 0, periodKey: null, reason: "gate_error" }`.

4. **`reserveOcrSlot(tenantId, opts?): Promise<OcrAccessResult>`** *(atomik, dipakai pipeline Vision sebelum memanggil provider)*
   - Menjalankan validasi yang sama seperti `checkOcrAccess` (termasuk `media`, status tenant, dan perhitungan `effectiveMax` untuk Demo overflow) — jika gagal, langsung kembalikan hasil penolakan tanpa menyentuh `OcrQuotaCounter`.
   - Jika `effectiveMax <= 0`, kembalikan `quota_exceeded` **sebelum** menjalankan SQL `INSERT` (mencegah baris `used = 1` tercipta).
   - Jalankan 1 statement SQL atomik di Neon PostgreSQL dengan `$3 = effectiveMax`:
     ```sql
     INSERT INTO "OcrQuotaCounter" ("tenantId", "periodKey", "used", "updatedAt")
     VALUES ($1, $2, 1, now())
     ON CONFLICT ("tenantId", "periodKey")
     DO UPDATE SET "used" = "OcrQuotaCounter"."used" + 1, "updatedAt" = now()
     WHERE "OcrQuotaCounter"."used" < $3
     RETURNING "used"
     ```
   - Jika query mengembalikan baris → `{ allowed: true, ..., used: Number(row.used), max: effectiveMax, overflowUsed, overflowAiUnits, reason: "ok" }`.
   - Jika query tidak mengembalikan baris → `{ allowed: false, ..., used: effectiveMax, max: effectiveMax, reason: "quota_exceeded" }`.
   - **Fail-closed:** error SQL mengembalikan `allowed: false, reason: "gate_error"`.

5. **`releaseOcrSlot(tenantId, periodKey): Promise<number | null>`** *(kompensasi jika pemanggilan Vision gagal)*
   - Jalankan:
     ```sql
     UPDATE "OcrQuotaCounter"
     SET "used" = GREATEST("used" - 1, 0), "updatedAt" = now()
     WHERE "tenantId" = $1 AND "periodKey" = $2
     RETURNING "used"
     ```
   - Mengembalikan nilai `used` terbaru atau `null` bila baris tidak ada / error.

---

## 5. Integrasi Jalur Masuk & Konstanta Pesan

### 5.1 Konstanta Pesan (`src/lib/ai/inputGuard.ts`)
- Pertahankan `MEDIA_BLOCKED_AI_MESSAGE` dan `LIVECHAT_MEDIA_BLOCKED_ERROR` apa adanya.
- Tambahkan konstanta baru:
  - `OCR_QUOTA_EXCEEDED_MESSAGE`: `"Maaf Kak, kuota analisa gambar otomatis Anda sudah habis. Silakan ketik *Hubungi Operator* agar tim kami membantu pengecekan secara manual."`
  - `OCR_PENDING_PIPELINE_MESSAGE`: `"Terima kasih, gambar Anda sudah kami terima. Fitur analisa gambar otomatis sedang disiapkan; silakan ketik *Hubungi Operator* jika memerlukan verifikasi cepat."`
  - `LIVECHAT_OCR_QUOTA_EXCEEDED_ERROR`: `"Kuota analisa gambar otomatis telah habis. Silakan minta terhubung ke operator untuk mengirim gambar."`
  - `LIVECHAT_OCR_PENDING_PIPELINE_ERROR`: `"Analisa gambar otomatis sedang disiapkan untuk akun ini. Silakan minta terhubung ke operator untuk mengirim gambar."`

### 5.2 Webhook WhatsApp (`src/app/api/webhooks/gateway/route.ts`)
Pada blok `if (isMedia && conv && conv.assignedAgentId === null)`:
- Jika `isOcrImageMedia({ type: d.type, mimetype })` bernilai `false` → pertahankan blokir eksisting dengan `MEDIA_BLOCKED_AI_MESSAGE`.
- Jika `true` → panggil `checkOcrAccess(device.tenantId, { media: { type: d.type, mimetype } })`:
  - `allowed: false && reason === "quota_exceeded"` → kirim `OCR_QUOTA_EXCEEDED_MESSAGE` (cooldown KV 5 menit `media-guard:${tenantId}:${conv.id}`).
  - `allowed: false` (alasan lain: `addon_required`, `trial_expired`, `tenant_inactive`, `tenant_suspended`, `gate_error`) → kirim `MEDIA_BLOCKED_AI_MESSAGE` (cooldown KV 5 menit).
  - `allowed: true` → **tidak memotong kuota** (pipeline Vision belum aktif) dan kirim `OCR_PENDING_PIPELINE_MESSAGE` (cooldown KV 5 menit) agar pengirim mendapat kepastian dan tidak terjadi *silent drop*.

### 5.3 Livechat (`src/app/api/public/livechat/messages/route.ts`)
Pada blok `if ((mediaUrl !== null || msgType !== "text") && !convCheck?.assignedAgentId)` (semua response 403 tetap menyertakan `headers: corsHeaders`):
- Jika `!isOcrImageMedia({ type: msgType, mimetype: null })` → tetap `403 { error: LIVECHAT_MEDIA_BLOCKED_ERROR, code: "MEDIA_BLOCKED" }`.
- Jika gambar → panggil `checkOcrAccess(claims.tenantId, { media: { type: msgType } })`:
  - `allowed: false && reason === "quota_exceeded"` → `403 { error: LIVECHAT_OCR_QUOTA_EXCEEDED_ERROR, code: "OCR_QUOTA_EXCEEDED" }`.
  - `allowed: false` (alasan lain) → `403 { error: LIVECHAT_MEDIA_BLOCKED_ERROR, code: "OCR_BLOCKED" }`.
  - `allowed: true` → **tidak memotong kuota**; balas `403 { error: LIVECHAT_OCR_PENDING_PIPELINE_ERROR, code: "OCR_PIPELINE_PENDING" }` sampai pipeline Vision livechat diaktifkan pada fase berikutnya. *(Tidak ada perubahan kontrak penyimpanan pesan yang tidak terpakai.)*

### 5.4 Endpoint Status (`GET /api/bot/ocr-status`)
- Auth: wajib session (`auth()`), jika tidak ada → `401`. Ambil `tenantId` dari `session.user.tenantId`; jika kosong → `403`. Jika user bukan owner/tenant_admin/operator/platform_admin di tenant tersebut, tetap dibatasi hanya tenant miliknya sendiri (membaca `session.user.tenantId` saja, tidak menerima `tenantId` dari query param).
- Panggil `checkOcrAccess(tenantId)` (tanpa parameter `media`).
- Kembalikan JSON `200`:
  ```json
  {
    "allowed": true,
    "tier": "smart",
    "source": "addon",
    "used": 12,
    "max": 1000,
    "baseQuota": 1000,
    "overflowUsed": 0,
    "overflowAiUnits": 0,
    "periodKey": "2026-12",
    "reason": "ok",
    "pipelineReady": false
  }
  ```

---

## 6. Rencana Pengujian (Vitest)

1. **`src/lib/addonKeys.test.ts`**: verifikasi 3 key OCR ada di `ADDON_KEYS` & `KNOWN_ADDON_KEYS`, `isGrantableAddonKey` bernilai `true`, dan `OCR_TIER_QUOTAS` / `DEMO_OCR_DAILY_QUOTA` / `DEMO_OCR_OVERFLOW_AI_WEIGHT` sesuai.
2. **`src/lib/landingAddons.test.ts`**: verifikasi `ocr_basic`, `ocr_standard`, `ocr_smart` tergabung menjadi satu entri `ai_ocr`.
3. **`src/lib/ocr/gate.test.ts`**:
   - Prioritas tier (`smart > standard > basic`) saat tenant punya beberapa add-on sekaligus.
   - Berdiri sendiri (berhasil saat `aiChatAssistant: false`).
   - Demo 14 Hari mendapat `basic`, `baseQuota: 10`, `periodKey: "trial:YYYY-MM-DD"`, dan ditolak saat `trialExpired: true`.
   - Demo overflow `2×`:
     - `0` chat AI → `max = 10 + floor(50/2) = 35`.
     - `40` chat AI → `max = 10 + floor(10/2) = 15`.
     - `49` chat AI → sisa `1` unit AI `< 2` → `max = 10` (tidak boleh meminjam slot ke-50 secara parsial).
     - `used = 12` → `overflowUsed = 2`, `overflowAiUnits = 4`.
     - `maxAiRepliesPerDay = null` pada Demo → `max = 10` (tanpa overflow tak terbatas).
   - Non-demo tanpa add-on → `addon_required`.
   - Tenant `pending` → `tenant_inactive`; tenant `suspended` → `tenant_suspended`.
   - Filter media: `image`, `image/jpeg`, `image/png` lolos; `video`, `audio`, `document`, `application/pdf` ditolak `unsupported_media`.
   - `reserveOcrSlot`: atomic insert/increment sukses, SQL tanpa baris → `quota_exceeded`, `effectiveMax <= 0` tidak memanggil SQL `INSERT`.
   - `releaseOcrSlot`: decrement floor `0`, mengembalikan `null` bila error.
   - Fail-closed saat `getTenantConfig`, `getTenantActivation`, atau `queryOne` melempar exception → `reason: "gate_error"`.
4. **`src/lib/quota.test.ts`**: verifikasi `checkAiReplyQuota` cabang harian (`maxAiRepliesPerDay = 50`) menjumlahkan `overflowAiUnitsToday` (mis. `30` auto-reply + `12` OCR Demo = `30 + (2 × 2) = 34 / 50`; dan saat `overflow` membuat total `>= 50`, `ok: false`).
5. **`src/app/api/bot/ocr-status/route.test.ts`**: `401` tanpa session, `403` tanpa `tenantId`, `200` dengan payload lengkap termasuk `baseQuota`, `overflowUsed`, `overflowAiUnits`, dan `pipelineReady: false`.
6. **Regresi webhook WA & Livechat**: pastikan test yang ada tetap hijau serta tambahkan kasus minimal untuk: gambar non-entitled diblokir, gambar kuota habis mendapat pesan kuota habis, non-image tetap diblokir, dan gambar entitled di WA tidak memanggil `reserveOcrSlot`.

---

## 7. Checklist Migrasi & Rollout

1. Jalankan migrasi SQL `prisma/migrations/2026-12-28-addon-ocr-tiers.sql` (seed 3 `Addon` dengan `priceMonthly = NULL` + `CREATE TABLE IF NOT EXISTS "OcrQuotaCounter"`).
2. Sinkronkan `prisma/seed.ts` dan `prisma/schema.prisma`.
3. Pastikan `npm test` (Vitest) pada seluruh file terdampak lulus dan `npx tsc --noEmit` bebas error.
4. Uji manual lewat platform admin: grant `ocr_basic` / `ocr_smart` ke tenant uji, cek `GET /api/bot/ocr-status`, revoke kembali, pastikan cache ter-invalidate.
