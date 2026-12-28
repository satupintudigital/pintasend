# Design Spec: Pipeline OCR Vision 3-Tahap, Konfigurasi Tenant & OCR Setup Wizard

**Tanggal:** 2026-12-28  
**Status:** Draft (menunggu review user sebelum `writing-plans`)  
**Pendekatan Terpilih:** Opsi A — *Sync Fast-Path* + Neon `BYTEA` Embedding + D1 Retry Queue + Reuse Pola AI Setup Wizard  
**Prasyarat:** Fase 1 OCR Gate (`docs/superpowers/specs/2026-12-28-ocr-gate-design.md`, sudah terdeploy)  
**Referensi Bisnis:** `docs/pricing/2026-12-28-campus-pricing-and-reseller-blueprint.md`

---

## 1. Tujuan & Non-Goals

### Tujuan
1. Mengaktifkan eksekusi pipeline OCR gambar otomatis untuk **WhatsApp Gateway** dan **Livechat** melalui satu engine terpusat (`src/lib/ocr/pipeline.ts`).
2. Mendukung 3 tier add-on OCR sesuai Fase 1:
   - **`ocr_basic`** (termasuk Demo 14 Hari): `gemini-3.5-flash-lite` (`thinkingLevel: "minimal"`) + cek duplikat SHA-256 gratis.
   - **`ocr_standard`**: `gemini-4-helium` (`thinkingLevel: "minimal"`) + cek duplikat SHA-256 gratis.
   - **`ocr_smart`**: pipeline 3-tahap (`gemini-embedding-2` pre-filter & kemiripan visual → `gemini-3.5-flash-lite` minimal → eskalasi selektif `gemini-4-helium` minimal dengan fallback `503`/timeout).
3. Menyediakan **konfigurasi OCR per tenant (`OcrTenantConfig`)** dan **OCR Setup Wizard 5-langkah** di dashboard (`/ocr`) agar setiap tenant dari berbagai lini bisnis dapat menentukan tujuan analisa, daftar field ekstraksi, aturan eskalasi, *system prompt* (dengan generator AI), *reply templates*, dan mode balasan.
4. Menyimpan binary gambar OCR melalui object storage S3-compatible default yang aktif saat ini (**Cloudflare R2 `PINTSEND_MEDIA`** via `src/lib/r2.ts` + `src/lib/storage.ts`), terisolasi di wrapper `src/lib/ocr/storage.ts` agar siap dialihkan saat fitur *storage management* multi-provider dibuat berikutnya.
5. Menutup seluruh temuan review minor Fase 1: raster allowlist ketat + tolak mimetype konflik di `isOcrImageMedia`, verifikasi *magic bytes* & SSRF guard di Livechat, clamp `autoReplyUsedToday >= 0`, pelaporan `used` aktual saat denial di `reserveOcrSlot`, dan header `Cache-Control: no-store` pada `GET /api/bot/ocr-status`.

### Non-Goals (Di Luar Lingkup Fase 2)
- UI/adapter manajemen multi-provider S3 eksternal di superadmin (dikerjakan pada fase *storage management* terpisah setelah Fase 2 selesai).
- Perubahan harga publik katalog atau pengaktifan checkout mandiri SKU OCR (`priceMonthly` tetap diatur terpisah pada rollout komersial).
- Dukungan media non-gambar (`video`, `audio`, `voice`, `document`/PDF, `sticker`) — seluruhnya tetap diblokir saat percakapan belum di-claim operator.
- Wallet Prepaid AI 1:1, bobot `aiWeight` chat AI, atau rekonsiliasi komisi reseller.

---

## 2. Arsitektur Modul (`src/lib/ocr/*`, asiklik)

```text
addonKeys.ts (leaf)
  └── ocr/presets.ts (leaf: tipe, preset bisnis, defaults)
  └── ocr/mediaGuard.ts (leaf: allowlist raster, magic bytes, SSRF guard)
  └── ocr/geminiVision.ts (multimodal + embedding client, pure cosine helpers)
  └── ocr/storage.ts (wrapper PINTSEND_MEDIA via r2.ts + storage.ts)
  └── ocr/config.ts (Neon + KV cache OcrTenantConfig, wizard progress, prompt builder)
  └── ocr/fingerprint.ts (SHA-256, OcrFingerprint CRUD, 3-signal duplicate check)
  └── ocr/gate.ts (Fase 1 + tightening isOcrImageMedia & denial reporting)
  └── ocr/retryQueue.ts (D1 OcrRetryJob + workSignal("ai-retry"))
  └── ocr/pipeline.ts (orkestrator runOcrPipeline)
        ├── src/app/api/webhooks/gateway/route.ts
        ├── src/app/api/public/livechat/messages/route.ts
        ├── src/app/api/ocr/*
        └── src/app/api/internal/ocr-retry/process/route.ts
```

Catatan batas desain:
- **Wrapper object storage (`src/lib/ocr/storage.ts`):** semua pembacaan/penulisan binary OCR wajib lewat `putOcrBinary`, `getOcrBinary`, dan `deleteOcrBinary` yang memanggil `putMediaObject` / `getMediaObject` / `deleteMediaObject` (`src/lib/r2.ts`) dan `recordMediaAsset(..., source: "ocr")` (`src/lib/storage.ts`).
- **Format object key:** `<tenantId>/ocr/<YYYY-MM>/<sha256_prefix_12>-<recordId>.<ext>`.
- **Kuota storage penuh (soft-skip):** sebelum menyimpan permanen, panggil `checkStorageQuota(tenantId, bytes.byteLength)`. Jika kuota penuh (atau gagal cek), OCR **tetap dijalankan** dan binary tidak disimpan permanen (`r2Key = null`, `storageSkippedReason = "quota_exceeded"` atau `"storage_error"`). Jika binary tidak tersimpan, retry otomatis berbasis `r2Key` tidak dijadwalkan bila Tahap 2 gagal.
- **Retensi 90 hari:** `OcrFingerprint` dan `MediaAsset (source = "ocr")` mengikuti retensi 90 hari. Pembersihan `OcrFingerprint` berumur > 90 hari dijalankan bersama fungsi cleanup harian (`cleanupExpiredOcrFingerprints(tenantId, 90)`).

---

## 3. Model Data

### 3.1 Neon PostgreSQL — `OcrTenantConfig`
File migrasi: `prisma/migrations/2026-12-28-ocr-pipeline-and-config.sql` (idempoten) + padanan model di `prisma/schema.prisma`.

```sql
CREATE TABLE IF NOT EXISTS "OcrTenantConfig" (
  "tenantId"              TEXT PRIMARY KEY REFERENCES "Tenant"(id) ON DELETE CASCADE,
  "isActive"              BOOLEAN NOT NULL DEFAULT false,
  "businessPreset"        TEXT NOT NULL DEFAULT 'dokumen_umum',
  "businessName"          TEXT NOT NULL DEFAULT '',
  "purpose"               TEXT NOT NULL DEFAULT '',
  "systemPrompt"          TEXT NOT NULL DEFAULT '',
  "fieldsJson"            TEXT NOT NULL DEFAULT '[]',
  "escalationRulesJson"   TEXT NOT NULL DEFAULT '{}',
  "replyTemplatesJson"    TEXT NOT NULL DEFAULT '{}',
  "replyMode"             TEXT NOT NULL DEFAULT 'hybrid',
  "referenceFieldKey"     TEXT,
  "minDocSimilarity"      REAL NOT NULL DEFAULT 0.35,
  "dupEmbeddingThreshold" REAL NOT NULL DEFAULT 0.995,
  "anchorEmbedding"       BYTEA,
  "wizardStep"            INT NOT NULL DEFAULT 1,
  "wizardCompletedAt"     TIMESTAMPTZ,
  "wizardDismissedAt"     TIMESTAMPTZ,
  "updatedAt"             TIMESTAMPTZ NOT NULL DEFAULT now()
);
```

Aturan validasi field config:
- `businessPreset`: `"kampus_ukt" | "toko_transfer" | "klinik_resep" | "dokumen_umum" | "custom"`.
- `replyMode`: `"hybrid" | "template" | "silent_internal"`.
- `systemPrompt`: maks `2500` karakter.
- `purpose`: maks `500` karakter.
- `fieldsJson`: array `OcrFieldDef` maks `15` item; `key` cocok `/^[a-z][a-z0-9_]{0,39}$/` unik; `type` ∈ `["string", "number", "date", "boolean", "enum"]`; bila `enum`, `options` non-kosong maks `12` string.
- `referenceFieldKey`: `null` atau harus cocok dengan salah satu `key` di `fieldsJson`.
- `minDocSimilarity`: angka finite dalam rentang `[0.1, 0.95]` (default `0.35`).
- `dupEmbeddingThreshold`: angka finite dalam rentang `[0.85, 0.9999]` (default `0.995`).
- `escalationRulesJson`:
  ```ts
  export interface OcrEscalationRules {
    escalateOnMissingRequired: boolean; // default true
    escalateOnLowConfidence: boolean;   // default true
    minConfidence: number;              // 0.1..0.99, default 0.8
    escalateOnNoteKeywords: string[];   // maks 20 kata, default preset
    numericCheck?: {
      field: string;
      expectedMin?: number | null;
      expectedMax?: number | null;
    } | null;
  }
  ```
- `replyTemplatesJson`:
  ```ts
  export interface OcrReplyTemplates {
    valid: string;
    needsReview: string;
    duplicate: string;
    nonDocument: string;
    failed: string;
  }
  ```
- `anchorEmbedding`: vektor `768 × float32` (`3072` bytes) hasil `gemini-embedding-2` dari ringkasan `${businessName} - ${purpose} - field: ${fieldLabels}`. Dihitung otomatis saat `PUT /api/ocr/config` jika teks anchor berubah atau `isActive === true` dan `anchorEmbedding` masih `null`. Jika API embedding gagal saat simpan config, config tetap tersimpan dengan `anchorEmbedding = null` (Tahap 1 akan melewati filter `minDocSimilarity` hingga berhasil dihitung ulang).
- **Cache KV:** key `ocr:cfg:${tenantId}`, TTL `60` detik, di-invalidate saat `PUT /api/ocr/config`.

### 3.2 Neon PostgreSQL — `OcrFingerprint`

```sql
CREATE TABLE IF NOT EXISTS "OcrFingerprint" (
  "id"             TEXT PRIMARY KEY,
  "tenantId"       TEXT NOT NULL REFERENCES "Tenant"(id) ON DELETE CASCADE,
  "conversationId" TEXT,
  "messageId"      TEXT,
  "sha256"         TEXT NOT NULL,
  "referenceKey"   TEXT,
  "embedding"      BYTEA,
  "r2Key"          TEXT,
  "mimeType"       TEXT,
  "status"         TEXT NOT NULL,
  "confidence"     REAL,
  "summaryJson"    TEXT,
  "reason"         TEXT,
  "tier"           TEXT NOT NULL,
  "modelUsed"      TEXT NOT NULL,
  "createdAt"      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS "OcrFingerprint_tenant_sha256_idx"
  ON "OcrFingerprint" ("tenantId", "sha256");
CREATE INDEX IF NOT EXISTS "OcrFingerprint_tenant_ref_idx"
  ON "OcrFingerprint" ("tenantId", "referenceKey")
  WHERE "referenceKey" IS NOT NULL;
CREATE INDEX IF NOT EXISTS "OcrFingerprint_tenant_created_idx"
  ON "OcrFingerprint" ("tenantId", "createdAt" DESC);
```

- `sha256` sengaja **bukan** constraint `UNIQUE` agar pengiriman gambar duplikat tetap tercatat sebagai baris audit berstatus `"duplicate"`.
- `referenceKey` dinormalisasi (`.trim().toUpperCase().replace(/[^A-Z0-9-]/g, "")`, kosong → `null`, maks `80` char).
- `status`: `"valid" | "needs_review" | "duplicate" | "non_document"`.
- `summaryJson`: objek JSON terstruktur `{ extracted: Record<string, unknown>, note: string, anomalies: string[], duplicateOfId?: string | null, visualSimilarity?: number | null, docSimilarity?: number | null, escalated?: boolean, fallbackUsed?: boolean, storageSkippedReason?: string | null }` (maks `4000` char).

### 3.3 Cloudflare D1 Chat — `OcrRetryJob`
File migrasi: `prisma/migrations/d1-2026-12-28-ocr-retry-jobs.sql` (ditambahkan juga ke `prisma/d1-chat-schema.sql`).

```sql
CREATE TABLE IF NOT EXISTS "OcrRetryJob" (
  "id"               TEXT PRIMARY KEY,
  "tenantId"         TEXT NOT NULL,
  "conversationId"   TEXT NOT NULL,
  "channelType"      TEXT NOT NULL,
  "externalThreadId" TEXT NOT NULL,
  "deviceId"         TEXT,
  "messageId"        TEXT,
  "r2Key"            TEXT NOT NULL,
  "mimeType"         TEXT NOT NULL,
  "tier"             TEXT NOT NULL,
  "periodKey"        TEXT NOT NULL,
  "lastStatusCode"   INTEGER,
  "lastError"        TEXT,
  "status"           TEXT NOT NULL DEFAULT 'pending',
  "retryCount"       INTEGER NOT NULL DEFAULT 0,
  "scheduledAt"      TEXT NOT NULL,
  "createdAt"        TEXT NOT NULL,
  "updatedAt"        TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS "OcrRetryJob_status_scheduled_idx"
  ON "OcrRetryJob" ("status", "scheduledAt");
```

- Menggunakan sinyal `markWorkSignal("ai-retry", scheduledAtMs)` yang sudah ada di `src/lib/workSignal.ts` (tidak perlu mengubah `workers/shared/work.js`).
- Binary **tidak** disimpan di D1; saat job berjalan, binary dibaca kembali dari `PINTSEND_MEDIA` memakai `r2Key`.

### 3.4 Enum `AI_FEATURES` (`src/lib/ai/modelAliases.ts`)
Tambahkan `"ocr_vision"` dan `"ocr_embedding"` ke `AI_FEATURES` agar pencatatan biaya/token lewat `recordAiUsage` ke tabel `AiUsageLog` terpisah jelas per tahap.

---

## 4. Validasi Media & Keamanan (`src/lib/ocr/mediaGuard.ts` + tightening Fase 1)

1. **Allowlist raster & mimetype konsisten:**
   - `ALLOWED_OCR_MIMETYPES = new Set(["image/jpeg", "image/jpg", "image/png", "image/webp", "image/heic", "image/heif"])`.
   - `isOcrImageMedia(input)` di `src/lib/ocr/gate.ts`:
     - Jika `mimetype` ada dan tidak kosong: wajib termasuk `ALLOWED_OCR_MIMETYPES` (menolak `image/svg+xml`, `application/pdf`, `text/html`, dsb. sekalipun `type === "image"`).
     - Jika `mimetype` kosong: wajib `type === "image"`.
2. **Deteksi *magic bytes* (`detectImageMimeFromBytes(bytes: Uint8Array): string | null`):**
   - JPEG: `FF D8 FF` → `"image/jpeg"`
   - PNG: `89 50 4E 47 0D 0A 1A 0A` → `"image/png"`
   - WebP: `RIFF` (`0..3`) + `WEBP` (`8..11`) → `"image/webp"`
   - HEIC/HEIF: `ftyp` (`4..7`) diikuti brand `heic`, `heix`, `hevc`, `hevx`, `mif1`, `msf1`, `heis` (`8..11`) → `"image/heic"`
   - Selain itu kembalikan `null` (tolak `unsupported_media`).
3. **Batas ukuran:** `MAX_OCR_IMAGE_BYTES = 5 * 1024 * 1024` (5 MB). Pembacaan stream wajib berhenti begitu melewati batas (mencegah OOM di Worker).
4. **SSRF Guard (`fetchSafeExternalImage(url: string, opts?)`):** khusus fetch `mediaUrl` Livechat:
   - Wajib `https:` (tolak `http:`, `file:`, `data:`, `javascript:`).
   - Tolak hostname literal/IP privat: `localhost`, `*.local`, `*.internal`, `127.*`, `10.*`, `192.168.*`, `172.16-31.*`, `169.254.*`, `0.*`, `[::1]`, `[fc*`, `[fd*`, `[fe80:*`, `metadata.google.internal`.
   - `redirect: "error"` (tidak mengikuti redirect 3xx).
   - Timeout default `8000 ms`.
   - Verifikasi `Content-Type` header (bila bukan octet-stream, wajib ada di `ALLOWED_OCR_MIMETYPES`) **dan** wajib lolos `detectImageMimeFromBytes` dari byte aktual.
5. **Perbaikan minor Fase 1 di `src/lib/ocr/gate.ts` & `ocr-status`:**
   - Clamp `const safeAutoReplyUsed = Math.max(0, autoReplyUsedToday)`.
   - Pada `reserveOcrSlot`, saat `UPDATE` mengembalikan 0 baris (kuota penuh), baca nilai `used` aktual dari `OcrQuotaCounter` (fallback ke `effectiveMax` bila gagal) untuk akurasi tampilan.
   - Tambahkan header `Cache-Control: no-store` pada `GET /api/bot/ocr-status`.

---

## 5. Client Gemini Multimodal & Embedding (`src/lib/ocr/geminiVision.ts`)

1. **Konstanta model default (bisa dioverride env bila diperlukan):**
   - `OCR_MODEL_BASIC = process.env.OCR_MODEL_BASIC || "gemini-3.5-flash-lite"`
   - `OCR_MODEL_STANDARD = process.env.OCR_MODEL_STANDARD || "gemini-4-helium"`
   - `OCR_MODEL_ESCALATION = process.env.OCR_MODEL_ESCALATION || "gemini-4-helium"`
   - `OCR_MODEL_EMBEDDING = process.env.OCR_MODEL_EMBEDDING || "gemini-embedding-2"`
   - `OCR_EMBEDDING_DIMS = 768`
   - Kunci API diambil lewat `resolveProviderApiKey("google")` dari `src/lib/ai/providers/registry.ts` (tidak pernah membaca/log secret mentah).
2. **`callGeminiVisionJson<T>(input)`:**
   - Endpoint: `POST https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`.
   - Payload:
     ```json
     {
       "systemInstruction": { "parts": [{ "text": "..." }] },
       "contents": [
         {
           "role": "user",
           "parts": [
             { "text": "<USER_UNTRUSTED_TEXT>...</USER_UNTRUSTED_TEXT>" },
             { "inlineData": { "mimeType": "image/jpeg", "data": "<base64>" } }
           ]
         }
       ],
       "generationConfig": {
         "temperature": 0.1,
         "maxOutputTokens": 512,
         "responseMimeType": "application/json",
         "thinkingConfig": { "thinkingLevel": "minimal" }
       }
     }
     ```
   - `AbortController` timeout per panggilan (`10_000 ms` untuk `3.5-flash-lite`, `12_000 ms` untuk `helium`).
   - Kembalikan `{ ok, data, model, usage, latencyMs, statusCode, error }`.
3. **`embedGeminiContent(input)`:**
   - Menerima `text?: string` dan/atau `image?: { mimeType: string; base64: string }`.
   - Endpoint: `POST https://generativelanguage.googleapis.com/v1beta/models/${OCR_MODEL_EMBEDDING}:embedContent?key=${apiKey}`.
   - Body: `{ content: { parts }, outputDimensionality: 768 }`.
   - Timeout default `5_000 ms`.
4. **Helper vektor:**
   - `floatArrayToBuffer(vec: number[]): Buffer` (`Float32Array` little-endian, `768 * 4 = 3072` bytes).
   - `bufferToFloatArray(buf: Buffer | Uint8Array): Float32Array`.
   - `cosineSimilarity(a: ArrayLike<number>, b: ArrayLike<number>): number` (mengembalikan `0` bila panjang berbeda atau norm `0`).

---

## 6. Alur Eksekusi Pipeline 3-Tahap (`src/lib/ocr/pipeline.ts`)

### 6.1 Signature Utama
```ts
export interface RunOcrPipelineInput {
  tenantId: string;
  conversationId: string;
  channelType: string; // "whatsapp_baileys" | "livechat"
  externalThreadId: string;
  deviceId?: string | null;
  messageId?: string | null;
  caption?: string | null;
  declaredType?: string | null;
  declaredMimetype?: string | null;
  /** Salah satu sumber byte gambar: */
  fetchBytes: () => Promise<{ bytes: Uint8Array; contentType?: string | null }>;
  /** Flag retry: bila true, slot kuota sudah direservasi sebelumnya (atau dicek ulang). */
  preReservedPeriodKey?: string | null;
  preSavedR2Key?: string | null;
  isRetry?: boolean;
  now?: Date;
}

export interface RunOcrPipelineResult {
  handled: boolean;
  status:
    | "valid"
    | "needs_review"
    | "duplicate"
    | "non_document"
    | "not_configured"
    | "denied"
    | "unsupported_media"
    | "retry_enqueued"
    | "failed";
  tier: OcrTier | null;
  reason?: string;
  fingerprintId?: string | null;
  r2Key?: string | null;
  internalNote: string;
  replyText: string | null;
  replyMode: OcrReplyMode | null;
  shouldPassToAi: boolean;
  aiContextSummary?: string | null;
  needsOperatorAttention: boolean;
  modelUsed?: string | null;
  escalated?: boolean;
  fallbackUsed?: boolean;
  extracted?: Record<string, unknown> | null;
}
```

### 6.2 Urutan Langkah
1. **Cek Gate (`checkOcrAccess`):** kecuali `isRetry` dengan `preReservedPeriodKey` aktif, pastikan tenant berhak (`allowed: true`). Jika ditolak (`quota_exceeded`, `addon_required`, `trial_expired`, `tenant_inactive`, `tenant_suspended`, `gate_error`) → kembalikan `status: "denied"` tanpa memotong kuota.
2. **Muat `OcrTenantConfig`:** jika tidak ada atau `!config.isActive` → kembalikan `status: "not_configured"`, `replyText: "Analisa gambar otomatis belum diaktifkan untuk akun ini. Silakan ketik *Hubungi Operator* untuk bantuan manual."`, `needsOperatorAttention: true` tanpa memotong kuota.
3. **Fetch & Validasi Binary (`mediaGuard`):** panggil `fetchBytes()`, validasi `<= 5 MB` & `detectImageMimeFromBytes`. Jika gagal/mismatch → kembalikan `status: "unsupported_media"` tanpa memotong kuota.
4. **Hitung `sha256` & Reservasi Kuota (`reserveOcrSlot`):** jika bukan `isRetry`, panggil `reserveOcrSlot(tenantId, { media: { type: "image", mimetype: detectedMime } })`. Jika ditolak → kembalikan `status: "denied"`.
5. **Simpan Binary ke `PINTSEND_MEDIA` (`ocr/storage.ts`):** bila `preSavedR2Key` kosong, simpan binary (soft-skip jika kuota storage penuh).
6. **Tahap 1 — Pre-filter & Duplicate Check:**
   - **Semua tier:** cek `findDuplicateBySha256(tenantId, sha256, 90)`. Jika ketemu → **short-circuit** `status: "duplicate"`, `modelUsed: "sha256"`, simpan `OcrFingerprint`, tulis internal note & reply `duplicate`, biaya Vision **Rp 0**.
   - **Khusus `ocr_smart`:** panggil `embedGeminiContent({ image })` (timeout `5 dtk`). Catat `AiUsageLog` dengan `feature: "ocr_embedding"`.
     - Jika `config.anchorEmbedding` tersedia dan `cosineSimilarity(imgVec, anchorVec) < config.minDocSimilarity` → **short-circuit** `status: "non_document"`, `modelUsed: OCR_MODEL_EMBEDDING`, simpan `OcrFingerprint`, tulis internal note & reply `nonDocument`, biaya Vision **Rp 0**.
     - Bandingkan `imgVec` dengan embedding `OcrFingerprint` tenant dalam 90 hari (batas `LIMIT 3000` terbaru). Jika `maxSim >= config.dupEmbeddingThreshold` (`0.995`) → set `possibleVisualDuplicate = true` beserta `bestDuplicateId`.
     - Bila `embedGeminiContent` gagal/timeout → log warning dan lanjut ke Tahap 2 (fail-open untuk pre-filter agar layanan OCR tetap berjalan).
7. **Tahap 2 — Ekstraksi Terstruktur Utama:**
   - Pilih model: `tier === "standard" ? OCR_MODEL_STANDARD : OCR_MODEL_BASIC`.
   - Bangun prompt terstruktur dari `config.systemPrompt`, `config.purpose`, `config.fieldsJson`, `config.escalationRulesJson`, serta `caption` pengirim (dibungkus `<USER_UNTRUSTED_TEXT>` + `sanitizeTextForAi`).
   - Output JSON wajib mengikuti bentuk:
     ```json
     {
       "isTargetDocument": true,
       "confidence": 0.92,
       "extracted": { "...": "..." },
       "note": "ringkasan singkat Bahasa Indonesia",
       "anomalies": []
     }
     ```
   - Catat `AiUsageLog` (`feature: "ocr_vision"`).
   - **Bila Tahap 2 gagal (`!ok`):**
     - Jika `!isRetry` & error retryable (`408/429/500/502/503/504`) & `r2Key` tersedia → **pertahankan reservasi slot kuota** (tidak memanggil `releaseOcrSlot` dulu agar retry tidak bocor kuota), antrekan ke `OcrRetryJob` (delay `5 menit`, simpan `periodKey` yang sudah direservasi, sinyal `workSignal("ai-retry")`), kembalikan `status: "retry_enqueued"`, `replyText: "Terima kasih, gambar Anda sedang dalam antrean pengecekan. Mohon tunggu sebentar atau ketik *Hubungi Operator* bila mendesak."`.
     - Jika error non-retryable, `r2Key` tidak tersedia, atau `isRetry` sudah mencapai batas (`retryCount >= 2`) → panggil `releaseOcrSlot(tenantId, periodKey)`, kembalikan `status: "failed"`, `replyText: config.replyTemplates.failed`, `needsOperatorAttention: true`.
8. **Evaluasi Aturan Bisnis & `referenceKey`:**
   - Jika `result.isTargetDocument === false` → set `status = "non_document"`.
   - Cek duplikat `referenceKey` (bila `config.referenceFieldKey` terekstrak): panggil `findDuplicateByReferenceKey(tenantId, normalizedRef, 90)`. Jika ketemu → `status = "duplicate"` (override status).
   - Cek aturan eskalasi dari `config.escalationRulesJson`:
     - field `required` kosong/null (`escalateOnMissingRequired`),
     - `confidence < minConfidence` (`escalateOnLowConfidence`),
     - keyword anomali cocok pada `note` / `caption` / string nilai field (`escalateOnNoteKeywords`),
     - `numericCheck` gagal (`value < expectedMin` atau `value > expectedMax`),
     - `possibleVisualDuplicate === true` (sinyal *"mirip dokumen sebelumnya, cek potensi edit"*).
9. **Tahap 3 — Eskalasi Selektif (khusus `ocr_smart`):**
   - Jika `tier === "smart"`, `status !== "duplicate"`, dan minimal satu trigger aktif (`isTargetDocument === false && confidence < minConfidence`, atau salah satu aturan eskalasi pada langkah 8 aktif):
     - Panggil `OCR_MODEL_ESCALATION` (`gemini-4-helium`, `thinkingLevel: "minimal"`, timeout `10 dtk`) dengan gambar + instruksi verifikasi ulang atas anomali yang terdeteksi.
     - Catat `AiUsageLog` (`feature: "ocr_vision"`).
     - Jika berhasil → gunakan hasil Tahap 3, `escalated = true`, evaluasi ulang status/aturan bisnis & `referenceKey`.
     - Jika gagal (`503`/timeout/dll.) → **fallback langsung ke hasil Tahap 2**, set `fallbackUsed = true`, paksa `status = "needs_review"`, tambah catatan *"Verifikasi lanjutan dilewati karena layanan sedang sibuk"*.
10. **Finalisasi Status & Output:**
    - Bila tidak duplikat/non-dokumen dan ada anomali tersisa → `"needs_review"`; selain itu `"valid"`.
    - Simpan baris `OcrFingerprint` (termasuk `embedding` bila ada dari Tahap 1).
    - Bentuk **`internalNote`** terformat rapi untuk operator: status, tier & model, confidence, `referenceKey` (bila ada), daftar field terekstrak, alasan anomali/duplikat, info `r2Key`/storage skip, dan flag escalation/fallback.
    - Bentuk `replyText` dari `config.replyTemplatesJson` (substitusi aman placeholder `{{note}}` & `{{reference}}` saja — tanpa eval) & tentukan `replyMode`:
      - `"silent_internal"`: `replyText = null`, `shouldPassToAi = false`.
      - `"template"`: `replyText = template`, `shouldPassToAi = false`.
      - `"hybrid"`: `shouldPassToAi = true` (route pemanggil hanya meneruskan ke `maybeRunAiAutoReply` bila tenant mengaktifkan `ai_chat_assistant` & tidak `botPaused`; jika tidak aktif, kirim `replyText` deterministik!).
    - `needsOperatorAttention = status !== "valid"`.

---

## 7. Integrasi Kanal Masuk

### 7.1 Webhook WhatsApp (`src/app/api/webhooks/gateway/route.ts`)
Pada blok `if (isMedia && conv && conv.assignedAgentId === null)`:
- Non-gambar (`!isOcrImageMedia`) → tetap blokir dengan `MEDIA_BLOCKED_AI_MESSAGE` (cooldown 5 menit).
- Gambar → panggil `runOcrPipeline` dengan `fetchBytes: async () => { const res = await gateway.getMedia(sessionId, replyChatId, externalMessageId); ... }`.
  - `denied` (`quota_exceeded`) → kirim `OCR_QUOTA_EXCEEDED_MESSAGE` (cooldown 5 menit).
  - `denied` (alasan lain) → kirim `MEDIA_BLOCKED_AI_MESSAGE` (cooldown 5 menit).
  - `unsupported_media` → kirim `MEDIA_BLOCKED_AI_MESSAGE` (cooldown 5 menit).
  - `not_configured` → kirim `OCR_NOT_CONFIGURED_MESSAGE` (cooldown 5 menit).
  - Status hasil OCR (`valid` / `needs_review` / `duplicate` / `non_document` / `retry_enqueued` / `failed`):
    - Selalu simpan `internalNote` ke `MessageLog` (`isInternalNote: true`, `senderType: "system"`, `direction: "incoming"` atau konvensi internal note eksisting).
    - Jika `shouldPassToAi` dan `ai_chat_assistant` aktif dan `!conv.botPaused` → panggil `maybeRunAiAutoReply` dengan `incomingText` berisi caption + blok ter-sanitasi `[HASIL OCR TERVERIFIKASI: status=..., ringkasan=...]`. Jika AI tidak menangani (`!handled`), fallback kirim `replyText`.
    - Selain itu, bila `replyText` non-null → kirim via `gateway.sendText` & catat `MessageLog` (`senderType: "bot"`).

### 7.2 Livechat (`src/app/api/public/livechat/messages/route.ts`)
Pada blok `if ((mediaUrl !== null || msgType !== "text") && !convCheck?.assignedAgentId)`:
- Non-gambar (`!isOcrImageMedia`) atau `mediaUrl` kosong → tetap `403 MEDIA_BLOCKED`.
- Gambar → simpan pesan masuk via `recordLivechatInboundMessage` **hanya setelah** gate check lolos (`checkOcrAccess` allowed) agar tidak ada pesan liar dari tenant tanpa hak OCR.
- Jalankan `runOcrPipeline` dengan `fetchBytes: () => fetchSafeExternalImage(mediaUrl)` (SSRF guard + magic bytes).
- Bila `denied` → balas `403` sesuai kode (`OCR_QUOTA_EXCEEDED` / `OCR_BLOCKED`) dengan `corsHeaders`.
- Bila `unsupported_media` → balas `403 { code: "MEDIA_BLOCKED" }` dengan `corsHeaders`.
- Bila selesai diproses → simpan `internalNote` (`isInternalNote: true`), jalankan hybrid AI / kirim template balasan keluar ke percakapan Livechat, dan kembalikan `200`/`201` dengan payload pesan + ringkasan status OCR (`ocrStatus: result.status`) sehingga widget langsung menampilkan balasan.

### 7.3 Retry Worker (`POST /api/internal/ocr-retry/process`)
- Auth: header internal cron secret (pola identik `/api/internal/ai-retry/process`).
- Memanggil `processDueOcrRetryJobs(20)`: mengambil job `pending` yang `scheduledAt <= now`, cek ulang status percakapan (jika sudah di-claim operator / sudah ada balasan operator → batalkan job dan panggil `releaseOcrSlot(job.tenantId, job.periodKey)`), ambil binary dari `PINTSEND_MEDIA` via `getOcrBinary(job.r2Key)`, jalankan `runOcrPipeline({ ..., isRetry: true, preReservedPeriodKey: job.periodKey, preSavedR2Key: job.r2Key })`, lalu kirim internal note + balasan WA/Livechat bila selesai. Maks `retryCount = 2` (jika tetap gagal → `status = "failed"` dan panggil `releaseOcrSlot(job.tenantId, job.periodKey)`).

---

## 8. OCR Setup Wizard (5 Langkah) & API Routes

### 8.1 Halaman Dashboard `/ocr`
Mengikuti gaya UI dan pola state `src/lib/ai/setupWizard.ts`:
- Menampikan banner/status langganan dari `GET /api/bot/ocr-status` (tier aktif, kuota terpakai, info Demo 14 Hari + overflow `2×` bila applicable). Jika tenant belum punya akses OCR, tampilkan state terkunci/upgrade yang rapi (tanpa error).
- Jika tenant punya akses dan belum selesai wizard → tampilkan **Wizard 5 Langkah** secara langsung (dan bisa dibuka ulang dari tab *"Konfigurasi"* setelah aktif):
  1. **Lini Bisnis & Preset:** pilih `Kampus (UKT / PMB)`, `Toko Online (Bukti Transfer)`, `Klinik / Asuransi (Resep & Kwitansi)`, `Dokumen Umum`, atau `Kustom`. Mengisi template default langkah 2–3.
  2. **Tujuan & Daftar Field:** isi nama usaha, tujuan OCR, tambah/hapus field (maks 15, pilih tipe & `required`), pilih `referenceFieldKey` (anti-duplikat), serta keyword anomali.
  3. **System Prompt & Balasan:** tombol **"Buat Otomatis dengan AI"** (`POST /api/ocr/config/generate-prompt`) menghasilkan *system prompt* dan 5 template balasan sesuai profil bisnis & field; user dapat mengedit manual dan memilih `replyMode` (`hybrid` / `template` / `silent_internal`).
  4. **Uji Gambar Sample (Dry-Run):** upload 1 gambar contoh (`<= 5 MB`) → `POST /api/ocr/config/test` menampilkan JSON hasil ekstraksi, confidence, status, model yang akan dipakai, dan perkiraan biaya per gambar (tanpa potong kuota utama dan tanpa simpan permanen ke S3).
  5. **Aktivasi:** ringkasan pengaturan + tombol **"Aktifkan OCR"** → `PUT /api/ocr/config` dengan `isActive: true, wizardCompleted: true` (otomatis hitung `anchorEmbedding`).
- Tab kedua: **Riwayat OCR** (`GET /api/ocr/records`) menampilkan daftar analisa 90 hari terakhir dengan filter status (`valid`, `needs_review`, `duplicate`, `non_document`), tier/model, preview field, dan link preview gambar S3/R2 yang diautentikasi per tenant.

### 8.2 Spesifikasi API Routes
Semua route tenant memakai `requireSession` / `auth()` dengan pemeriksaan role (`owner`, `tenant_admin`, `platform_admin` untuk mutasi config; `operator`/`member` boleh baca riwayat) dan **selalu** memakai `session.user.tenantId` (dilarang menerima `tenantId` dari query/body).

| Method & Path | Fungsi | Guard & Catatan |
|---|---|---|
| `GET /api/bot/ocr-status` | Status entitlement + kuota + kesiapan config | Tambah `Cache-Control: no-store`, `pipelineReady: true`, `configured`, `isActive`, `wizardCompleted`. |
| `GET /api/ocr/config` | Ambil `OcrTenantConfig` + daftar `presets` | Auth tenant; mengembalikan default `dokumen_umum` bila baris belum ada. |
| `PUT /api/ocr/config` | Simpan config + update progress wizard + hitung `anchorEmbedding` | Validasi ketat semua field; invalidasi KV `ocr:cfg:${tenantId}`. |
| `POST /api/ocr/config/generate-prompt` | Generate `systemPrompt` & `replyTemplates` via LLM | Rate-limit KV `10/jam/tenant`; catat `AiUsageLog (feature: "ocr_vision")`. |
| `POST /api/ocr/config/test` | Dry-run analisa 1 gambar sample memakai config draft | Multipart `<= 5 MB`, wajib lolos `mediaGuard`, rate-limit KV `5/jam/tenant`, tidak simpan ke S3/DB & tidak potong `OcrQuotaCounter`. |
| `GET /api/ocr/records` | Daftar `OcrFingerprint` tenant (pagination + filter status) | Auth tenant; default limit 50, maks 100. |
| `GET /api/ocr/records/[id]/media` | Proxy preview binary gambar dari `PINTSEND_MEDIA` | Auth tenant + cek `row.tenantId === session.user.tenantId` (anti-IDOR), `404` bila `r2Key` null/hilang, `Cache-Control: private, max-age=300`. |
| `POST /api/internal/ocr-retry/process` | Proses antrean `OcrRetryJob` D1 | Internal cron secret guard (pola `/api/internal/ai-retry/process`). |

---

## 9. Pengujian (Vitest)

1. **`src/lib/ocr/mediaGuard.test.ts`**: magic bytes JPEG/PNG/WebP/HEIC, tolak SVG/PDF/HTML/mismatch, batas 5 MB, SSRF guard (IP privat/loopback/metadata/non-https/redirect).
2. **`src/lib/ocr/presets.test.ts`**: validitas schema & default 4 preset bisnis.
3. **`src/lib/ocr/config.test.ts`**: validasi `PUT` (batas 15 field, regex key, `referenceFieldKey`, rentang threshold), wizard step 1..5, KV cache invalidation, prompt generator builder.
4. **`src/lib/ocr/geminiVision.test.ts`**: payload `thinkingLevel: "minimal"` & `maxOutputTokens: 512`, parse `usageMetadata`, `embedGeminiContent`, konversi `floatArrayToBuffer ↔ bufferToFloatArray`, `cosineSimilarity`.
5. **`src/lib/ocr/fingerprint.test.ts`**: normalisasi `referenceKey`, SHA-256 exact match, threshold cosine (`0.9908` < `0.995` tidak dianggap duplikat otomatis; `>= 0.995` memicu `possibleVisualDuplicate`), cleanup 90 hari.
6. **`src/lib/ocr/pipeline.test.ts`**:
   - Tier `basic`, `standard`, `smart` memilih model yang tepat.
   - SHA-256 duplicate short-circuit (0 biaya Vision).
   - `anchorEmbedding` `< 0.35` short-circuit `non_document` (0 biaya Vision).
   - `ocr_smart` eskalasi `helium` saat low confidence / missing required / keyword anomali / visual duplicate.
   - Fallback `503`/timeout di Tahap 3 kembali ke hasil Tahap 2 (`fallbackUsed: true`, `needs_review`).
   - Error total Tahap 2 memanggil `releaseOcrSlot` + enqueue `OcrRetryJob` (jika `r2Key` ada).
   - Kuota storage penuh (soft-skip) tetap menjalankan OCR tanpa crash.
   - Mode `hybrid` vs `template` vs `silent_internal`.
7. **`src/lib/ocr/retryQueue.test.ts`**: enqueue + process + cancel jika percakapan sudah ditangani operator + max retry 2.
8. **`src/lib/ocr/gate.test.ts`**: update test untuk raster allowlist ketat, clamp `autoReplyUsedToday >= 0`, dan actual `used` pada denial `reserveOcrSlot`.
9. **Route tests:** `ocr-status` (`pipelineReady: true`, `Cache-Control: no-store`), `ocr/config`, `ocr/config/generate-prompt`, `ocr/config/test` (rate-limit + dry-run), `ocr/records`, `ocr/records/[id]/media` (IDOR check), regresi WA webhook & Livechat.

---

## 10. Checklist Migrasi & Rollout

1. Jalankan migrasi Neon: `prisma/migrations/2026-12-28-ocr-pipeline-and-config.sql` (`OcrTenantConfig` + `OcrFingerprint`).
2. Jalankan migrasi D1 Chat: `prisma/migrations/d1-2026-12-28-ocr-retry-jobs.sql` (`OcrRetryJob`).
3. Sinkronkan `prisma/schema.prisma` dan `prisma/d1-chat-schema.sql`.
4. Tambahkan `OCR_PIPELINE` endpoint internal ke jadwal cron worker yang sudah memicu `/api/internal/ai-retry/process` (atau panggil berurutan di handler `ai-retry` cron).
5. Verifikasi `npm test` (Vitest) pada seluruh test OCR & route terdampak + `npx tsc --noEmit` + build & deploy Cloudflare Worker.
6. Uji end-to-end dengan tenant uji: aktifkan add-on `ocr_smart` → selesaikan Wizard 5 langkah (`/ocr`) → tes gambar sample → kirim bukti transfer WA & Livechat → cek Internal Note, `OcrFingerprint`, `AiUsageLog`, dan preview gambar S3/R2.
