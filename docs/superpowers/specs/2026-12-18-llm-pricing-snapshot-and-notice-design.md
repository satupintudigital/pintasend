# Desain: Snapshot Harga LLM & Notifikasi Perubahan Tarif ke Tenant

**Tanggal:** 2026-12-18
**Status:** Draft untuk Review

## 1. Latar Belakang & Tujuan
Saat ini `AiUsageLog` hanya menyimpan `model`, `promptTokens`, `candidatesTokens`, dan `totalTokens`, sedangkan estimasi biaya (`estimatedCostUsd`, `estimatedCostIdr`) dihitung dinamis setiap kali tenant membuka tab AI Usage. Akibatnya, setiap pembaruan harga LLM, kurs USD/IDR, atau markup di Platform Admin akan mengubah angka biaya pada seluruh histori usage lama.

Fitur ini bertujuan:
1. **Mengunci biaya per-request (`AiUsageLog` snapshot):** Perubahan harga di masa depan tidak memengaruhi catatan usage maupun tagihan (billing) yang sudah terjadi sebelumnya.
2. **Notifikasi penyesuaian harga ke tenant:** Saat platform admin memperbarui tarif yang berdampak pada tenant, tenant menerima banner informasi saat membuka tab **AI Usage** dengan opsi dismiss (`Saya Mengerti / Tutup`) hingga ada perubahan berikutnya.
3. **Menjaga kerahasiaan vendor/model:** Seluruh informasi tarif dan notifikasi ke tenant tetap menggunakan alias model (mis. `Basic LLM`), bukan nama model/provider internal.

---

## 2. Desain Schema & Migrasi Database

### 2.1. Penambahan Kolom Snapshot di `AiUsageLog` (Neon PostgreSQL & Cloudflare D1)
Tambahkan 3 kolom nullable pada `AiUsageLog`:
- `costUsd` (`DOUBLE PRECISION` di Postgres / `REAL` di D1)
- `costIdr` (`INTEGER`)
- `pricingSnapshotJson` (`TEXT`) — JSON ringkas berisi `{ source: "tenant" | "global" | "default", modelDisplay: string, inputPer1MUsd: number, outputPer1MUsd: number, usdToIdrRate: number, markupPercent: number }`.

> Kolom dibuat nullable agar baris `AiUsageLog` lama tetap valid (backward-compatible) dan menggunakan kalkulasi fallback saat `costUsd IS NULL`.

### 2.2. Tabel Log Perubahan Harga & Status Acknowledge (Neon PostgreSQL)
1. **`AiPricingChangeLog`**
   - `id` (`TEXT PRIMARY KEY`)
   - `scope` (`TEXT NOT NULL`) — `"global" | "tenant" | "model"`
   - `tenantId` (`TEXT` nullable — terisi jika `scope = "tenant"`)
   - `modelDisplay` (`TEXT` nullable — alias model jika `scope = "model"`)
   - `summaryText` (`TEXT NOT NULL`) — ringkasan perubahan yang aman dibaca tenant (tanpa nama vendor/model asli)
   - `previousJson` (`TEXT`)
   - `nextJson` (`TEXT`)
   - `createdAt` (`TIMESTAMPTZ NOT NULL DEFAULT NOW()`)
   - Index: `("tenantId", "createdAt" DESC)` dan `("scope", "createdAt" DESC)`

2. **`AiPricingNoticeAck`**
   - `tenantId` (`TEXT PRIMARY KEY`)
   - `lastAckChangeId` (`TEXT NOT NULL`)
   - `ackByUserId` (`TEXT`)
   - `ackAt` (`TIMESTAMPTZ NOT NULL DEFAULT NOW()`)

---

## 3. Alur Data & Logika Bisnis

### 3.1. Pencatatan Snapshot saat Pemanggilan AI (`recordAiUsage`)
Di [gemini.ts](file:///E:/Project/Satu%20Pintu%20Digital/wavio/src/lib/ai/gemini.ts):
1. Sebelum menulis ke `AiUsageLog` (D1 maupun Neon), panggil helper `computeUsageCostSnapshot(tenantId, model, promptTokens, candidatesTokens)`:
   - Memuat `listLlmModelMappings()` (cached di KV) dan `resolveEffectiveAiPricing(tenantId)` (di-cache singkat di KV `platform:ai:effective_pricing:${tenantId}`, TTL 300s, dan di-invalidate saat rule berubah).
   - Menghitung `estimateAiTokenCost(...)`.
   - Menghasilkan `{ costUsd, costIdr, pricingSnapshotJson }`.
2. Jika lookup pricing gagal (best-effort), fallback tetap aman menggunakan tarif default agar pencatatan usage tidak pernah gagal.
3. `INSERT` ke `AiUsageLog` (D1 & Neon) menyertakan `costUsd`, `costIdr`, dan `pricingSnapshotJson`.

### 3.2. Pembacaan Ringkasan & Histori (`getAiUsageSummary`)
Di [knowledgeStore.ts](file:///E:/Project/Satu%20Pintu%20Digital/wavio/src/lib/ai/knowledgeStore.ts):
- **Total & Agregasi per-fitur:**
  - Setiap baris dengan `costUsd IS NOT NULL` dijumlahkan langsung dari `costUsd` dan `costIdr` yang tersimpan.
  - Baris lama dengan `costUsd IS NULL` dihitung dengan `estimateAiTokenCost(...)` menggunakan tarif aktif saat ini sebagai fallback.
- **Histori 50 log terbaru:**
  - Menggunakan `row.costUsd` dan `row.costIdr` jika non-null; fallback ke `estimateAiTokenCost(...)` jika `NULL`.

### 3.3. Pencatatan Perubahan Harga di Platform Admin
1. `upsertAiPricingRule` / `deleteTenantAiPricingRule` ([modelAliases.ts](file:///E:/Project/Satu%20Pintu%20Digital/wavio/src/lib/ai/modelAliases.ts)):
   - Bandingkan nilai lama vs nilai baru (`usdToIdrRate`, `markupPercent`, `overrideInputPer1MUsd`, `overrideOutputPer1MUsd`).
   - Jika ada perubahan tarif, insert ke `AiPricingChangeLog` dengan `scope = "global"` (jika `tenantId === null`) atau `scope = "tenant"` (jika `tenantId !== null`), serta invalidate KV cache `platform:ai:effective_pricing:*` (atau per tenant / global version key).
2. `updateLlmModelMapping` ([modelAliases.ts](file:///E:/Project/Satu%20Pintu%20Digital/wavio/src/lib/ai/modelAliases.ts)):
   - Jika `inputCostPer1MUsd` atau `outputCostPer1MUsd` berubah pada model yang `isActive = true`, insert ke `AiPricingChangeLog` dengan `scope = "model"` dan `modelDisplay = updated.displayName` (bukan `realModel`).

### 3.4. Evaluasi Notifikasi untuk Tenant (`GET /api/bot/ai-usage` & `POST /api/bot/ai-usage/ack-pricing`)
- `getLatestPricingNoticeForTenant(tenantId)`:
  - Cek apakah tenant memiliki Custom Rule (`AiPricingRule` dengan `tenantId`).
  - Ambil perubahan terbaru di `AiPricingChangeLog`:
    - Jika tenant punya Custom Rule: relevan bila `scope = 'tenant' AND tenantId = $1`, atau (`scope = 'model'` jika rule tenant tidak mengisi `overrideInputPer1MUsd` & `overrideOutputPer1MUsd`).
    - Jika tenant tidak punya Custom Rule: relevan bila `scope = 'global'`, atau (`scope = 'model'` jika Global Rule tidak mengisi `overrideInputPer1MUsd` & `overrideOutputPer1MUsd`).
  - Bandingkan `latestChange.id` dengan `AiPricingNoticeAck.lastAckChangeId` untuk `tenantId`.
  - Jika belum di-ack (dan `latestChange.id !== ack?.lastAckChangeId`), sertakan `pricingNotice: { changeId, scope, summaryText, createdAt }` di response `GET /api/bot/ai-usage`.
- `POST /api/bot/ai-usage/ack-pricing`:
  - Memvalidasi autentikasi tenant (`requireAuth` / `getTenantPrincipal`), lalu `UPSERT` ke `AiPricingNoticeAck` untuk `tenantId` dengan `lastAckChangeId` dan `ackByUserId`.

---

## 4. UI Tab AI Usage
Di [AiKnowledgePanel.tsx](file:///E:/Project/Satu%20Pintu%20Digital/wavio/src/components/bot/AiKnowledgePanel.tsx):
- Saat `usage.pricingNotice` ada, tampilkan banner informasi di bagian atas tab **AI Usage**:
  - Judul: **Penyesuaian Tarif Layanan AI**
  - Isi: tanggal berlaku (`createdAt`), `summaryText` (perubahan tarif/kurs/markup), serta keterangan eksplisit bahwa **riwayat pemakaian dan tagihan sebelumnya tidak berubah**.
  - Tombol **"Saya Mengerti"**: memanggil `POST /api/bot/ai-usage/ack-pricing`, lalu menyembunyikan banner dari state lokal.

---

## 5. Pengujian & Verifikasi
1. Unit test snapshot biaya di `recordAiUsage` & `getAiUsageSummary` (memastikan perubahan harga setelah log tercatat tidak mengubah biaya log lama, sedangkan log baru memakai harga baru).
2. Unit test evaluasi `getLatestPricingNoticeForTenant` (Global vs Tenant Custom Rule vs Model change, dan status setelah ack).
3. Lint (`npx eslint`), Vitest, migrasi D1 & Neon, build & deploy Cloudflare Workers, dan smoke check endpoint.
