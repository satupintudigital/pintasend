# AI Intent & Insights Dashboard (`/insights`) — Design Spec

**Date:** 2027-01-01
**Status:** Draft (Menunggu Review User)
**Parent Spec:** `docs/superpowers/specs/2026-12-17-barantum-gap-closure-spec.md`

---

## 1. Tujuan & Nilai Bisnis
Memberikan dashboard analitik berbasis AI di halaman khusus **`/insights`** yang mengubah riwayat percakapan pelanggan (WhatsApp & Livechat) menjadi **insight yang berdampak langsung ke operasional dan penjualan tenant**:
- Topik / **user intent paling sering ditanyakan** beserta contoh pesan asli dan drill-down ke `/inbox?conv=<id>`.
- **Heatmap jam sibuk (7 hari × 24 jam WIB)** dan deteksi jam lonjakan handoff untuk membantu penjadwalan shift operator.
- **Knowledge Base Gaps**: pertanyaan yang sering muncul namun belum terjawab baik oleh AI atau berujung handoff, lengkap dengan aksi **1-klik "Tambah ke Knowledge Base"** (draft otomatis dari AI, tetap direview sebelum disimpan).
- **Sentimen & keluhan utama**, ringkasan eksekutif bisnis, dan rekomendasi aksi prioritas.
- **Model bisnis jelas:** setiap generate baru dikenakan biaya default **5 AI kredit** (dapat diatur global & per-tenant oleh Superadmin; **0 kredit dipotong** jika gagal atau data tidak cukup). Hasil disimpan sebagai **riwayat snapshot** agar tenant tidak perlu membayar ulang untuk membuka hasil periode yang sama.

---

## 2. Arsitektur Hybrid (Deterministik D1 SQL + LLM Sampling)

Memisahkan hitungan angka dari penalaran bahasa agar akurat 100%, hemat token, aman timeout Cloudflare Workers, dan bebas halusinasi angka:

1. **Lapisan Deterministik (0 token, 100% data dalam periode di D1 `pintasend-chat`):**
   - Query `MessageLog` (`isInternalNote = 0`), `Conversation`, `ChannelAccount`, `AgentWaitingQueue`, `CsatResponse`, dan `MarketingLead` strictly scoped by `tenantId` dan `[periodStart, periodEnd]`.
   - Kalkulasi metrik:
     - Total percakapan, total pesan masuk pelanggan, total pesan keluar, kontak unik baru vs berulang.
     - **Heatmap 7×24 WIB (UTC+7)**: konversi timestamp UTC → WIB di helper murni TypeScript (`+7 * 3600_000` ms) agar bebas quirk timezone SQLite dan mudah di-unit-test.
     - 3 jam tersibuk (`peakHours`) dan 3 slot dengan rasio *waiting/handoff* tertinggi (`handoffPeakSlots`).
     - Tren harian (`dailyTrend[]`) untuk `InteractiveSparkline`.
     - Distribusi kanal (`channelBreakdown[]`), rasio **AI resolved vs handoff operator** (`AgentWaitingQueue` / `botPaused`), rata-rata *first response time* (detik), rata-rata skor CSAT (`CsatResponse`), dan jumlah prospek (`MarketingLead`).
2. **Lapisan AI LLM (`feature: "ai_insights"`, timeout `30_000 ms`):**
   - Dipanggil melalui `callLlmJson` (`src/lib/ai/modelRouter.ts`) hanya jika guard data minimum & kredit lolos.
   - **Strategi Sampling (Workers-safe):**
     - Maksimal **250 percakapan** paling representatif dalam periode.
     - Urutan prioritas:
       1. Percakapan yang sudah memiliki `ConversationSummary` (menggunakan `intent` + `summaryText`, hemat token drastis).
       2. Percakapan yang memicu handoff / masuk `AgentWaitingQueue` / status `pending`.
       3. Percakapan lainnya yang disampel merata lintas hari dalam periode.
     - Untuk percakapan tanpa `ConversationSummary`: ambil maks. **3 pesan masuk pertama pelanggan** × `240` karakter per pesan.
     - Total prompt input dibatasi **`<= 40_000` karakter**.
   - **Prompt-Injection Guard:** seluruh teks pelanggan disanitasi `sanitizeTextForAi`, netralisasi tag penutup literal `</USER_UNTRUSTED_TEXT>`, lalu dibungkus `<USER_UNTRUSTED_TEXT>...</USER_UNTRUSTED_TEXT>`.
   - **Anti-Halusinasi Citation Guard:** setiap `sampleConversationIds` dari output LLM difilter terhadap `Set<string>` ID percakapan nyata yang dimasukkan ke prompt. ID fiktif atau tidak dikenal otomatis dibuang sebelum disimpan.

---

## 3. Data Model & Migrasi

### 3.1 Neon PostgreSQL (`AiPricingRule`)
File migrasi: `prisma/migrations/2027-01-01-ai-insights-credit-cost.sql` (dan sinkronisasi `prisma/schema.prisma`):
```sql
ALTER TABLE "AiPricingRule"
  ADD COLUMN IF NOT EXISTS "aiInsightsCreditCost" DOUBLE PRECISION;

UPDATE "AiPricingRule"
SET "aiInsightsCreditCost" = 5
WHERE "tenantId" IS NULL AND "aiInsightsCreditCost" IS NULL;
```
- Global row (`tenantId IS NULL`): default **`5`**.
- Tenant override: `NULL` = ikut tarif global; `0` = gratis; `> 0` = tarif khusus (dibulatkan 2 desimal, clamp `[0, 50]`).

### 3.2 D1 `pintasend-chat` (`AiInsightSnapshot` & `AiInsightLock`)
File migrasi: `prisma/d1-migrations/2027-01-01-ai-insight-snapshots.sql` (dan sinkronisasi `prisma/d1-chat-schema.sql`):
```sql
CREATE TABLE IF NOT EXISTS "AiInsightSnapshot" (
  "id" TEXT PRIMARY KEY,
  "tenantId" TEXT NOT NULL,
  "periodStart" TEXT NOT NULL,
  "periodEnd" TEXT NOT NULL,
  "rangeDays" INTEGER NOT NULL,
  "metricsJson" TEXT NOT NULL,
  "aiInsightsJson" TEXT NOT NULL,
  "sampleCount" INTEGER NOT NULL DEFAULT 0,
  "totalConversations" INTEGER NOT NULL DEFAULT 0,
  "totalMessages" INTEGER NOT NULL DEFAULT 0,
  "creditCost" REAL NOT NULL DEFAULT 5,
  "model" TEXT,
  "createdByUserId" TEXT,
  "createdAt" TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS "idx_ai_insight_tenant_created"
  ON "AiInsightSnapshot" ("tenantId", "createdAt" DESC);

CREATE TABLE IF NOT EXISTS "AiInsightLock" (
  "tenantId" TEXT PRIMARY KEY,
  "holderId" TEXT NOT NULL,
  "expiresAt" TEXT NOT NULL,
  "createdAt" TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
```
- `AiInsightLock` mencegah *double-charge* bila user menekan tombol Generate dua kali secara bersamaan (TTL `45_000 ms`, dilepas di blok `finally` hanya jika `holderId` cocok).
- Data tidak pernah ditulis ke Neon selain log pemakaian AI (`AiUsageLog` via `recordAiUsage`).

---

## 4. Aturan Kredit, Kuota & Guard Kegagalan

1. **Konstanta & Normalisasi (`src/lib/ai/modelAliases.ts`):**
   - Tambahkan `"ai_insights"` ke `AI_FEATURES`.
   - `DEFAULT_AI_INSIGHTS_CREDIT_COST = 5`.
   - Reuse helper normalisasi kredit desimal (`[0, 50]`, 2 desimal, empty/`null` → `null`).
   - Tambahkan `aiInsightsCreditCost` ke `AiPricingRule`, `EffectiveAiPricing`, SQL read/write `upsertAiPricingRule`, dan audit diff.
   - Pastikan nilai `undefined` saat partial update tidak menimpa tarif tersimpan menjadi `null` tanpa sengaja.
2. **Quota Accounting (`src/lib/quota.ts`):**
   - Perbarui 4 query `COUNT/SUM` di `src/lib/quota.ts` (D1 & Neon) menjadi:
     `feature IN ('auto_reply', 'chat_summary', 'ai_insights')`.
   - `checkAiCreditBalance(tenantId, creditCost)` dipakai sebelum memanggil LLM:
     - Akun **Demo 14 Hari** diperbolehkan mencoba selama sisa kuota harian ≥ `creditCost` (mis. ≥ 5).
     - Akun berbayar diperbolehkan selama sisa kuota bulanan ≥ `creditCost` (atau `max === null` / unlimited).
3. **Urutan Guard pada `generateTenantInsights`:**
   1. Validasi periode: preset `7`, `30`, `90` hari atau custom rentang `[startDate, endDate]` dengan `1 <= rangeDays <= 90` dan `end >= start`.
   2. Akuisisi atomik `AiInsightLock` (gagal → return `code: "already_running"` / HTTP `409`).
   3. Hitung metrik deterministik & cek data minimum: jika `totalIncomingMessages < 5` atau `totalConversations === 0` → return `code: "insufficient_data"` (HTTP `422`, **0 kredit dipotong**, LLM tidak dipanggil).
   4. Resolve `creditCost` via `resolveEffectiveAiPricing(tenantId)`.
   5. Jika `creditCost > 0`: cek `checkAiCreditBalance(tenantId, creditCost)` (gagal → `code: "quota_exceeded"` / HTTP `402`).
   6. Cek `checkTenantSpendCap(tenantId)` (gagal → `code: "spend_cap_exceeded"` / HTTP `402`).
   7. Panggil `callLlmJson` dengan `feature: "ai_insights"`.
   8. Bila LLM gagal / timeout / JSON gagal disanitasi → `recordAiUsage(..., feature: "ai_insights", status: "error", weight: 0)` dan return `code: "llm_failed"` (HTTP `502`, **0 kredit dipotong**).
   9. Bila sukses → simpan `AiInsightSnapshot` ke D1 dan `recordAiUsage(..., feature: "ai_insights", status: "success", weight: creditCost)`.
   10. Lepas `AiInsightLock` di `finally`.

---

## 5. Kontrak JSON `metricsJson` & `aiInsightsJson`

### 5.1 `InsightMetrics` (`metricsJson`)
```ts
export interface InsightMetrics {
  rangeDays: number;
  periodStart: string;
  periodEnd: string;
  totalConversations: number;
  totalIncomingMessages: number;
  totalOutgoingMessages: number;
  uniqueContacts: number;
  returningContacts: number;
  handoffCount: number;
  handoffRatePct: number;
  avgFirstResponseSec: number | null;
  csatAvg: number | null;
  csatCount: number;
  leadCount: number;
  /** Matriks 7 baris (0=Senin .. 6=Minggu) × 24 kolom (0..23 WIB). */
  heatmap7x24: number[][];
  /** Matriks handoff/waiting 7×24 WIB untuk menyorot slot rawan kekurangan operator. */
  handoffHeatmap7x24: number[][];
  peakHours: Array<{ dayIndex: number; hour: number; label: string; count: number }>;
  handoffPeakSlots: Array<{ dayIndex: number; hour: number; label: string; count: number }>;
  dailyTrend: Array<{ date: string; conversations: number; incomingMessages: number; handoffs: number }>;
  channelBreakdown: Array<{ channelType: string; conversations: number; sharePct: number }>;
}
```

### 5.2 `AiInsightPayload` (`aiInsightsJson`)
```ts
export interface SuggestedKbDraft {
  title: string;      // <= 120 char
  category: string;   // <= 40 char
  content: string;    // <= 1200 char
  keywords: string;   // <= 240 char (comma-separated)
}

export interface AiInsightPayload {
  executiveSummary: string; // <= 800 char
  topIntents: Array<{
    name: string;                  // <= 80 char
    countEstimate: number;         // >= 1
    sharePct: number;              // 0..100
    sentiment: "positive" | "neutral" | "negative";
    resolutionQuality: "good" | "mixed" | "gap";
    sampleQuestions: string[];     // max 3 x 180 char
    sampleConversationIds: string[]; // max 5, tervalidasi terhadap input nyata
    impactNote: string;            // <= 240 char
  }>; // max 10
  sentimentSummary: {
    positivePct: number;
    neutralPct: number;
    negativePct: number;
    topComplaints: string[];       // max 5 x 200 char
  };
  knowledgeGaps: Array<{
    topic: string;                 // <= 80 char
    question: string;              // <= 240 char
    frequencyEstimate: number;     // >= 1
    reason: string;                // <= 240 char
    suggestedKb: SuggestedKbDraft;
    sampleConversationIds: string[]; // max 5, tervalidasi terhadap input nyata
  }>; // max 8
  peakHourInsight: string;         // <= 400 char
  actionRecommendations: Array<{
    priority: "high" | "medium";
    title: string;                 // <= 100 char
    detail: string;                // <= 320 char
    expectedImpact: string;        // <= 200 char
  }>; // max 6
}
```
Seluruh angka di-clamp ke range valid, teks di-trim & di-slice sesuai batas karakter, dan `sampleConversationIds` disaring hanya ID yang valid di tenant+periode input. Jika `topIntents` kosong dan `executiveSummary` kosong setelah sanitasi, hasil dianggap tidak valid (`llm_failed`, 0 kredit dipotong).

---

## 6. Hak Akses (RBAC) & API Routes

| Role | Lihat `/insights` & Snapshot | Generate Baru (`POST /api/insights/generate`) | Hapus Snapshot (`DELETE /api/insights/[id]`) |
| :--- | :---: | :---: | :---: |
| `member` | Tidak (`403`, menu disembunyikan) | Tidak (`403`) | Tidak (`403`) |
| `supervisor` | Ya (*read-only*) | Tidak (`403`) | Tidak (`403`) |
| `tenant_admin` | Ya | Ya (potong kredit) | Ya |
| `owner` | Ya | Ya (potong kredit) | Ya |
| Superadmin *impersonate* | Ya (*read-only*) | **Tidak (`403`)** — cegah potong kredit tenant tanpa sengaja | **Tidak (`403`)** |

Guard helper `canViewInsights(principal)` dan `canGenerateInsights(principal, isImpersonating)` ditempatkan di `src/lib/ai/insightsEngine.ts` (atau `insightsAccess.ts`).

### Endpoints
1. **`GET /api/insights`**
   - Return: `{ ok: true, data: { snapshots: SnapshotMeta[], latest: AiInsightSnapshotRecord | null, creditCost: number, canGenerate: boolean, isImpersonating: boolean, quota: { used: number, max: number | null, remaining: number | null } | null } }`.
   - `snapshots` dibatasi 30 terbaru (tanpa `metricsJson`/`aiInsightsJson` penuh agar payload ringan).
2. **`GET /api/insights/[id]`**
   - Return detail penuh 1 snapshot strictly matching `id` AND `tenantId`. Tidak ditemukan → `404`.
3. **`POST /api/insights/generate`**
   - Body: `{ rangeDays?: 7 | 30 | 90; startDate?: string; endDate?: string }`.
   - Error mapping: `403` (role/impersonate), `409` (`already_running`), `422` (`insufficient_data` / invalid range), `402` (`quota_exceeded` / `spend_cap_exceeded`), `502` (`llm_failed`).
   - Sukses (`201`): `{ ok: true, data: snapshot, creditCost }`.
4. **`DELETE /api/insights/[id]`**
   - Strict `id` AND `tenantId`. Sukses → `{ ok: true }`. Tidak ditemukan → `404`.
5. **Superadmin Pricing & Routing:**
   - Update `src/app/api/platform/llm-pricing/route.ts` untuk menerima `aiInsightsCreditCost` (validasi numerik `[0, 50]` atau `null`).
   - Update `LlmGlobalPricingCard.tsx`, `LlmTenantPricingCard.tsx` (`step="0.01"`), dan `LlmFeatureRoutesCard.tsx` (tambahkan `{ key: "ai_insights", label: "AI Intent & Insights" }`).
   - Update label/filter `ai_insights` di `AiUsagePanel.tsx` dan `statusMeta.ts`.

---

## 7. Desain Halaman `/insights` & Integrasi UI

- **Navigasi:** tambahkan menu **`AI Insights`** (`/insights`, ikon `Sparkle` atau `ChartLineUp`) di [SidebarNav.tsx](file:///E:/Project/Satu%20Pintu%20Digital/wavio/src/components/dashboard/SidebarNav.tsx) dengan `area: "bot"` (otomatis tampil untuk `supervisor`, `tenant_admin`, `owner`; disembunyikan untuk `member`).
- **Header & Kontrol:**
  - Judul halaman + badge tarif dinamis (mis. `5 AI Kredit / Generate`, atau `Gratis` bila diset `0`).
  - Selector periode (`7 Hari`, `30 Hari`, `90 Hari`) + tombol **Generate Insight**.
  - Klik **Generate Insight** membuka dialog konfirmasi ringan (`ConfirmDialog` / `FormDialog`) yang menampilkan periode terpilih, biaya kredit, dan sisa kuota sebelum memotong kredit.
  - Saat mode *impersonate* atau `supervisor`: tombol Generate disembunyikan/disabled dengan catatan singkat *Mode Read-Only*.
  - Selector **Riwayat Snapshot** (ganti snapshot lama tanpa bayar ulang) + tombol **Hapus Snapshot** (khusus `canGenerate` via `HoldToDeleteButton` / konfirmasi).
  - Tombol **Export CSV** (di-build murni di client dari `topIntents` + `knowledgeGaps` dengan CSV escaping formula-injection-safe) dan **Cetak / PDF** (`window.print()` + kelas Tailwind `print:` agar layout laporan bersih).
- **Komponen Visual (tanpa tambah library chart baru):**
  1. **Baris KPI** (`KpiCard` + `InteractiveSparkline`): Total Percakapan, Pesan Masuk, Jam Tersibuk (WIB), Rasio Handoff AI→Operator, Avg First Response, dan CSAT / Leads.
  2. **Ringkasan Eksekutif & Rekomendasi Aksi Prioritas** (`high` / `medium`).
  3. **Heatmap Jam Sibuk 7×24 WIB** (komponen baru `HourlyHeatmap.tsx` berbasis CSS grid + tooltip interaktif saat hover/focus, dengan toggle **Volume Chat** vs **Antrean/Handoff**).
  4. **Top User Intents**: daftar bar horizontal proporsional + filter sentimen (`Semua`, `Positif`, `Netral`, `Negatif`) + contoh pertanyaan + chip link **Lihat Chat** → `/inbox?conv=<id>` (memanfaatkan deep-link yang sudah ada di [InboxWorkspace.tsx](file:///E:/Project/Satu%20Pintu%20Digital/wavio/src/components/inbox/InboxWorkspace.tsx#L238)).
  5. **Knowledge Base Gaps (Actionable)**: setiap item memiliki tombol **"+ Tambah ke Knowledge Base"** yang membuka modal `FormDialog` terisi draft AI (`title`, `category`, `content`, `keywords`, `directReplyEnabled: false`) → user bisa edit & simpan langsung ke `POST /api/bot/knowledge` (yang otomatis menjalankan `evaluateDirectReplySuitability` di server).
     - Tombol **"+ Tambah ke Knowledge Base"** hanya ditampilkan untuk user yang memiliki izin `bot:manage` dan bukan mode *impersonate* (note: `supervisor` juga punya `bot:manage` untuk KB, sementara `impersonate` tetap read-only).
  6. **Sentimen & Keluhan Utama** + **Distribusi Kanal**.
- **Empty State:** jika belum pernah generate snapshot, tampilkan penjelasan nilai fitur (3 poin singkat: *Intent Pelanggan*, *Jam Sibuk WIB*, *Gap Knowledge Base*) + CTA **Generate Insight Pertama (5 AI Kredit)** (jika `canGenerate`).

---

## 8. Error Handling & Keamanan
- **Isolasi Multi-Tenant:** seluruh query D1 & Neon (`AiInsightSnapshot`, `AiInsightLock`, `MessageLog`, `Conversation`, `ConversationSummary`, `CsatResponse`, `MarketingLead`) wajib menyertakan filter `tenantId`.
- **CSV Formula Injection Guard:** saat export CSV di client, prefix nilai yang dimulai `=`, `+`, `-`, `@`, `\t`, atau `\r` dengan apostrof `'`.
- **Prompt-Injection Guard:** `sanitizeTextForAi` + escape `</USER_UNTRUSTED_TEXT>` + instruksi sistem tegas agar teks pelanggan diperlakukan murni sebagai data.
- **Impersonation Protection:** Superadmin yang sedang impersonate tidak bisa men-generate atau menghapus snapshot (tidak menyentuh kredit/data tenant secara tak sengaja).

---

## 9. Strategi Testing
1. `src/lib/ai/insightsEngine.test.ts`:
   - Agregasi 7×24 WIB heatmap (verifikasi konversi UTC→WIB lintas tengah malam & pergantian hari).
   - Sampling & pemangkasan prompt `<= 40_000` char, prioritas `ConversationSummary` lalu `handoff`.
   - Sanitasi JSON output LLM & anti-halusinasi filter `sampleConversationIds`.
   - Netralisasi `</USER_UNTRUSTED_TEXT>`.
   - Guard: `already_running`, `insufficient_data` (0 call LLM, 0 credit), `quota_exceeded`, `spend_cap_exceeded`, `llm_failed` (`recordAiUsage` dengan `status: "error", weight: 0`), sukses (`weight: creditCost`).
2. `src/lib/ai/modelAliases.test.ts` & `src/lib/quota.test.ts`:
   - `ai_insights` di `AI_FEATURES` dan `DEFAULT_AI_INSIGHTS_CREDIT_COST = 5`.
   - Normalisasi override tenant (`null` inherit global, `0` gratis, desimal 2 digit).
   - `countAiReplies*` menghitung `feature IN ('auto_reply', 'chat_summary', 'ai_insights')`.
3. `src/app/api/insights/route.test.ts` & `src/app/api/insights/generate/route.test.ts` & `src/app/api/insights/[id]/route.test.ts`:
   - RBAC: `member` `403`, `supervisor` `GET` `200` / `POST` `403` / `DELETE` `403`, `owner`/`tenant_admin` full access, `impersonate` `POST`/`DELETE` `403`.
   - Strict `tenantId` isolation (akses snapshot tenant lain → `404`).
   - Error HTTP code mapping (`409`, `422`, `402`, `502`).
4. `src/app/api/platform/llm-pricing/route.test.ts`:
   - Save & read `aiInsightsCreditCost` global dan override tenant.
5. `src/components/insights/insightsHelpers.test.ts`:
   - Helper format jam WIB, export CSV formula-injection guard, color intensity scale heatmap.

---

## 10. Scope & Batasan v1 (Di Luar Scope)
- Jadwal laporan otomatis mingguan/bulanan (cron) & pengiriman via email/WhatsApp → fase berikutnya.
- Klasifikasi intent real-time per pesan masuk saat webhook berjalan → fase berikutnya.
- Export `.xlsx` / `.pdf` server-side → v1 menggunakan Export CSV client + `window.print()` stylesheet rapi.
