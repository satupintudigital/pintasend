# Design Spec — Izin Granular 12 Fitur per Model LLM (`allowedFeatures`), Routing Lengkap, dan Integrasi OCR

**Tanggal:** 2 Januari 2027  
**Status:** Siap untuk review akhir & eksekusi  
**Target halaman:** `/platform/llm-models` (`LlmModelMappingPanel`, `LlmFeatureRoutesCard`)  
**Latar belakang:** Saat ini `LlmModelMapping` tidak memiliki daftar kapabilitas/izin fitur, sehingga `/api/bot/ai-models` menampilkan semua model `isActive = true` ke dropdown Chat Asisten (`/bot`). Akibatnya, `Insight Pro` (`gemini-4-helium`) terpaksa disetel `isActive = false` agar tidak bocor ke `/bot`, sementara `LlmFeatureRoutesCard` baru menampilkan 8 dari 12 fitur di `AI_FEATURES` dan pipeline OCR masih membaca model dari env `OCR_MODEL_*`.

---

## 1. Tujuan & Non-Tujuan

### Tujuan
1. Menambahkan **checklist granular 12 fitur (`allowedFeatures`, sesuai `AI_FEATURES`) langsung pada setiap model LLM** di `/platform/llm-models` agar admin bebas menentukan secara spesifik fitur apa saja yang boleh memakai model tersebut.
2. Mengisolasi dropdown Chat Asisten (`/api/bot/ai-models`) berdasarkan `isActive && modelSupportsFeature(m, "auto_reply")` sehingga **`Insight Pro` (`gemini-4-helium`) dapat disetel `isActive = true`** untuk `["ai_insights", "ocr_vision"]` tanpa muncul di `/bot`.
3. Menampilkan **seluruh 12 fitur `AI_FEATURES`** di `LlmFeatureRoutesCard` dan memfilter dropdown **Model Utama / Fallback** agar hanya menampilkan model aktif yang mengizinkan fitur tersebut.
4. Menyambungkan pipeline OCR (`src/lib/ocr/pipeline.ts`) agar membaca model dari `AiFeatureModelRoute` / `LlmModelMapping` (`ocr_vision` & `ocr_embedding`) dengan fallback aman ke env `OCR_MODEL_*`.

### Non-Tujuan
- Tidak menghapus `AiFeatureModelRoute` — `allowedFeatures` menentukan model **mana yang boleh**, sedangkan `AiFeatureModelRoute` tetap menentukan model **default & fallback** saat >1 model diizinkan pada fitur yang sama.
- Tidak mengubah rumus biaya `pricingCalc.ts`, diskon `AI_WALLET_PREPAID_DISCOUNT`, atau waterfall billing AI Insight.

---

## 2. Daftar Granular 12 Fitur (`AI_FEATURES` — Single Source of Truth)

Langsung memakai konstanta `AI_FEATURES` yang sudah ada di `src/lib/ai/modelAliases.ts` (tanpa enum duplikat!), dikelompokkan secara visual di UI agar tetap mudah dipindai:

| Grup Visual di UI | Feature Key (`AiFeatureKey`) | Label UI |
|---|---|---|
| **Chat & Bot** | `auto_reply` | Auto Reply WA / Livechat |
| **Chat & Bot** | `auto_reply_planner` | Planner Auto Reply |
| **Chat & Bot** | `playground` | Playground Simulasi AI |
| **Chat & Bot** | `faq_instant` | FAQ Instan |
| **Generator** | `system_prompt_generate` | Generator System Prompt |
| **Generator** | `campaign_generate` | Generator Campaign Broadcast |
| **Generator** | `template_generate` | Generator Template Pesan |
| **Analitik & QA** | `ai_insights` | AI Intent & Insights |
| **Analitik & QA** | `chat_summary` | Ringkasan Chat Operator |
| **Analitik & QA** | `chat_audit` | Audit Chat QA |
| **OCR** | `ocr_vision` | OCR Vision (Analisa Gambar) |
| **OCR** | `ocr_embedding` | OCR Embedding (Filter & Duplikat) |

Default aman untuk model lama / field `allowedFeaturesJson` yang rusak (10 fitur teks non-OCR):
```ts
export const DEFAULT_TEXT_AI_FEATURES: readonly AiFeatureKey[] = [
  "auto_reply",
  "auto_reply_planner",
  "playground",
  "faq_instant",
  "system_prompt_generate",
  "campaign_generate",
  "template_generate",
  "ai_insights",
  "chat_summary",
  "chat_audit",
];
```

Helper pure di `src/lib/ai/modelAliases.ts`:
- `AI_FEATURE_META`: metadata `{ key, label, group, hint? }[]` untuk 12 fitur (dipakai bersama oleh `LlmModelMappingPanel.tsx` & `LlmFeatureRoutesCard.tsx`).
- `parseAllowedFeatures(raw: unknown, fallback?: readonly AiFeatureKey[]): AiFeatureKey[]` (mendukung JSON string maupun array, filter ke `AI_FEATURES`, deduplikasi).
- `modelSupportsFeature(model: { allowedFeaturesJson?: string | null; allowedFeatures?: readonly string[] }, feature: AiFeatureKey): boolean`.

---

## 3. Schema & Migrasi Database (Neon PostgreSQL)

Tambah kolom pada `model LlmModelMapping` di `prisma/schema.prisma`:
```prisma
model LlmModelMapping {
  // ...kolom existing
  allowedFeaturesJson String @default("[\"auto_reply\",\"auto_reply_planner\",\"playground\",\"faq_instant\",\"system_prompt_generate\",\"campaign_generate\",\"template_generate\",\"ai_insights\",\"chat_summary\",\"chat_audit\"]")
}
```

Migrasi idempoten `prisma/migrations/2027-01-02-llm-model-allowed-features.sql`:
- `ALTER TABLE "LlmModelMapping" ADD COLUMN IF NOT EXISTS "allowedFeaturesJson" TEXT NOT NULL DEFAULT '["auto_reply","auto_reply_planner","playground","faq_instant","system_prompt_generate","campaign_generate","template_generate","ai_insights","chat_summary","chat_audit"]';`
- Backfill model existing:
  - `gemini-3.1-flash-lite` (`Basic LLM`): 11 fitur non-embedding (`DEFAULT_TEXT_AI_FEATURES` + `"ocr_vision"`).
  - `gemini-3.5-flash-lite` (`Medium LLM`): 11 fitur non-embedding (`DEFAULT_TEXT_AI_FEATURES` + `"ocr_vision"`).
  - `gemini-4-helium` (`Insight Pro`): **`["ai_insights","ocr_vision"]`** dan **`"isActive" = true`** (tidak bocor ke `/bot` karena tanpa `"auto_reply"`!).

---

## 4. Perubahan API & Backend

1. **`src/lib/ai/modelAliases.ts`**:
   - Tambah `allowedFeaturesJson` di `MODEL_MAPPING_COLUMNS`, `LlmModelMapping`, `createLlmModelMapping`, dan `updateLlmModelMapping`.
   - Tambah `allowedFeatures?: AiFeatureKey[]` di return shape helper bila perlu, dan tetap invalidasi `MODEL_MAPPINGS_CACHE_KEY` saat create/update.
2. **`src/app/api/platform/llm-models/route.ts` (`POST`) & `[id]/route.ts` (`PATCH`)**:
   - Terima opsional `allowedFeatures: AiFeatureKey[]`.
   - Validasi setiap elemen termasuk `AI_FEATURES` (tolak nilai tak dikenal dengan HTTP `400`).
   - Tolak array kosong `[]` dengan HTTP `400` (*"Pilih minimal satu fitur AI untuk model ini."*).
   - Tolak `PATCH` yang menghapus `"auto_reply"` dari model dengan `isDefault === true` (HTTP `400`: *"Model default wajib mengizinkan fitur Auto Reply WA / Livechat."*).
   - Return `allowedFeatures` (hasil parse) bersama `allowedFeaturesJson`.
3. **`src/app/api/platform/llm-routes/route.ts` (`PUT`)**:
   - Validasi bahwa `modelId` (dan `fallbackModelId` bila diisi) aktif dan `modelSupportsFeature(m, feature) === true` — jika tidak cocok, return HTTP `400` dengan pesan jelas.
4. **`src/app/api/bot/ai-models/route.ts` (`GET`)**:
   - Filter `.filter((m) => m.isActive && modelSupportsFeature(m, "auto_reply"))`.
5. **`src/lib/ai/modelRouter.ts`**:
   - Pada `resolveLlmTarget`, bila `input.feature` ada dan resolving jatuh ke default/first-active (step 5–6), prioritaskan model aktif yang memenuhi `modelSupportsFeature(m, input.feature)`.
   - Pastikan fallback chain (`pickFallback`) hanya mengambil model aktif; jika `input.feature` diset dan fallback eksplisit `input.fallbackModelId` tidak diberikan, filter fallback berdasarkan `modelSupportsFeature(candidate, input.feature)`.
6. **`src/lib/ocr/pipeline.ts`**:
   - Tambah helper `resolveOcrRuntimeModels()` membaca `listAiFeatureModelRoutes()` + `listLlmModelMappings()` (sudah KV-cached):
     - **`ocr_embedding`**: `route.ocr_embedding.primary` (jika aktif & mengizinkan `ocr_embedding`), else env `OCR_MODEL_EMBEDDING` (`gemini-embedding-2`).
     - **`ocr_vision`:**
       - `basic`: `route.ocr_vision.primary` (jika aktif & mengizinkan `ocr_vision`), else env `OCR_MODEL_BASIC` (`gemini-3.5-flash-lite`).
       - `standard` / `escalation`: `route.ocr_vision.fallback` (jika aktif & mengizinkan `ocr_vision`), else env `OCR_MODEL_STANDARD` / `OCR_MODEL_ESCALATION` (`gemini-4-helium`).
   - Jika route belum diset di DB, perilaku OCR 100% identik dengan sebelumnya.

---

## 5. Perubahan UI (`/platform/llm-models`)

1. **`src/components/platform/llm/LlmModelMappingPanel.tsx`**:
   - Pada form **Tambah Model Baru** dan editor/dialog **Edit Model**, tambahkan seksi checklist granular **"Digunakan untuk (Fitur AI)"** yang dikelompokkan dalam 4 grup visual (*Chat & Bot*, *Generator*, *Analitik & QA*, *OCR*) dari `AI_FEATURE_META`, lengkap dengan tombol mini *"Pilih semua"* / *"Reset"*.
   - Di kolom tabel model, tampilkan badge ringkas jumlah/ringkasan fitur (mis. `11/12 fitur`, atau badge nama fitur bila ≤3 seperti `AI Insight`, `OCR Vision`).
   - Kirim `allowedFeatures` pada `POST /api/platform/llm-models` dan `PATCH /api/platform/llm-models/[id]`, serta sertakan di `snapshot(m)`.
2. **`src/components/platform/llm/LlmFeatureRoutesCard.tsx`**:
   - Render **seluruh 12 fitur** dari `AI_FEATURE_META` (termasuk `auto_reply_planner`, `faq_instant`, `ocr_vision`, `ocr_embedding`).
   - Filter dropdown **Model Utama** & **Model Fallback** per baris hanya menampilkan model `isActive` dengan `modelSupportsFeature(m, f.key)`.
   - Jika belum ada model yang mendukung sebuah fitur (mis. `ocr_embedding`), tampilkan hint *"Belum ada model — memakai env default"*.

---

## 6. Error Handling & Edge Cases

- **Model lama / JSON korup:** `parseAllowedFeatures` jatuh aman ke `DEFAULT_TEXT_AI_FEATURES`.
- **Admin menghapus `"auto_reply"` dari model `isDefault`:** ditolak HTTP `400` di backend dan checkbox di-disable dengan tooltip di UI.
- **Admin memetakan model embedding ke `auto_reply` / `ai_insights`:** ditolak HTTP `400` di `PUT /api/platform/llm-routes` dan tidak muncul di dropdown UI.
- **BYOK:** tidak terpengaruh `allowedFeatures` platform.
- **`insightsEngine.ts`:** mode `deep` tetap memanggil `INSIGHT_PRO_MODEL_ID`; karena kini `isActive = true`, tidak lagi bergantung pada status non-aktif.

---

## 7. Strategi Testing

1. `modelAliases.test.ts`: `parseAllowedFeatures` (valid, JSON string, corrupt, empty, unknown filtered), `modelSupportsFeature`, `createLlmModelMapping` & `updateLlmModelMapping`.
2. `ai-models/route.test.ts`: model `isActive = true` tanpa `"auto_reply"` (mis. `Insight Pro`) tidak muncul di `/api/bot/ai-models`.
3. `modelRouter.test.ts`: `resolveLlmTarget` memprioritaskan model yang mengizinkan `input.feature` dan menyaring fallback.
4. `ocr/pipeline.test.ts`: `resolveOcrRuntimeModels()` membaca route `ocr_vision` / `ocr_embedding` dan fallback ke env `OCR_MODEL_*`.
5. `platform/llm-models` & `llm-routes` route tests: array kosong → 400, fitur invalid → 400, hapus `auto_reply` dari model default → 400, route mismatch → 400.
6. Verifikasi akhir: `vitest`, `eslint`, `tsc --noEmit`, migrasi Neon, deploy, dan validasi live `/api/bot/ai-models` & `/platform/llm-models`.
