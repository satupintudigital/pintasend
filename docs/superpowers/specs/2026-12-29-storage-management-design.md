# Desain Sistem Storage Management Multi-Provider PintaSend

- **Tanggal:** 2026-12-29
- **Status:** Draft Disetujui (menunggu review dokumen akhir sebelum rencana implementasi)
- **Scope:** Registry provider S3 global (superadmin), adapter zero-dependency Web Crypto SigV4, folder kanonis multi-tenant, URL *opaque* `/api/media/a/<assetId>`, auto-save gambar preview Lightbox, integrasi OCR + semua jalur upload/read/delete, serta tool migrasi batch antar provider.

---

## 1. Latar Belakang & Masalah

Kondisi repositori saat ini:
1. Layer objek (`src/lib/r2.ts`) terikat langsung ke binding Cloudflare R2 `PINTSEND_MEDIA`. Tidak ada abstraksi provider S3 eksternal maupun registry multi-provider.
2. Tabel `MediaAsset` (`prisma/schema.prisma`) hanya memiliki `r2Key` (UNIQUE) tanpa `storageId` (UUIDv7 provider) atau `objectKey` terpisah. Mengganti default storage akan memutus akses ke data lama.
3. Struktur path objek belum seragam:
   - `src/lib/sendMessage.ts`: `<tenantId>/<uuidv7>-<filename>`
   - `src/app/api/inbox/attachments/route.ts`: `<tenantId>/inbox/<uuidv7>-<filename>`
   - `src/app/api/inbox/conversations/[id]/messages/[messageId]/media/route.ts`: `<tenantId>/<Channel>/<Kontak>/<YYYY-MM>/<shortId>-<ts>_<nama>.<ext>`
   - `src/lib/ocr/storage.ts`: `<tenantId>/ocr/<YYYY-MM>/<sha12>-<recordId>.<ext>`
4. Proxy publik `src/app/api/media/[...key]/route.ts` memaparkan `tenantId` dan path folder di URL serta hanya membaca dari `PINTSEND_MEDIA`.
5. Saat fitur OCR aktif, gambar masuk langsung disimpan via `putOcrBinary` (`src/lib/ocr/pipeline.ts`), namun pada chat non-OCR, `GET /api/inbox/conversations/[id]/messages/[messageId]/media` hanya mem-proxy dari Gateway Baileys; penyimpanan ke S3 baru terjadi jika operator menekan tombol *Simpan ke Storage* (`POST`) atau *Unduh Rapi*.

---

## 2. Keputusan Produk & Arsitektur (Terkunci)

| Topik | Keputusan |
| --- | --- |
| Strategi penyajian file | **Proxy penuh melalui `/api/media/...`**. Bucket S3 tetap privat; pengguna tidak pernah melihat domain, bucket, atau jenis provider penyimpanan. |
| Auto-save chat (non-OCR) | Otomatis saat operator membuka **Lightbox** khusus **`image/*`**, dengan **soft-skip** bila kuota tenant penuh atau terjadi error storage (tidak pernah memblokir pratinjau). |
| Auto-save OCR | Tetap otomatis langsung saat gambar diterima di webhook WhatsApp & Livechat (`putOcrBinary` → `StorageRouter`). |
| Cakupan superadmin | **Registry provider S3 global** + ganti default aktif + **tool migrasi/copy batch antar provider** (di `/platform/storage`). BYO-S3 per tenant di luar cakupan fase ini. |
| Format URL publik | **URL *opaque* `/api/media/a/<mediaAssetId>`** (UUIDv7 `MediaAsset.id`) + fallback kompatibel `/api/media/<legacyKey>` untuk URL lama di `MessageLog`. |
| Client S3 | **Zero-dependency Web Crypto AWS SigV4** (`src/lib/storage/s3Client.ts`) — tidak menambah `@aws-sdk/client-s3` atau `aws4fetch` agar bundle Worker tetap kecil. |

---

## 3. Skema Database (Neon PostgreSQL & Mirror D1)

Konstanta sistem untuk provider bawaan Cloudflare R2:
- `SYSTEM_R2_STORAGE_ID = "01900000-0000-7000-8000-000000000001"` (UUIDv7 deterministik sehingga backfill idempoten).
- `SYSTEM_R2_SLUG = "cloudflare-r2-default"`.

### 3.1 Tabel Baru: `StorageProvider` (Neon)

```sql
CREATE TABLE IF NOT EXISTS "StorageProvider" (
  id                  TEXT PRIMARY KEY,
  slug                TEXT NOT NULL UNIQUE,
  name                TEXT NOT NULL,
  kind                TEXT NOT NULL CHECK (kind IN ('r2_binding', 's3_compatible')),
  "isSystem"          BOOLEAN NOT NULL DEFAULT false,
  "isDefault"         BOOLEAN NOT NULL DEFAULT false,
  "isActive"          BOOLEAN NOT NULL DEFAULT true,
  endpoint            TEXT,
  region              TEXT NOT NULL DEFAULT 'auto',
  bucket              TEXT,
  "keyPrefix"         TEXT,
  "forcePathStyle"    BOOLEAN NOT NULL DEFAULT true,
  "accessKeyId"       TEXT,
  "secretAccessKeyEnc" TEXT,
  "lastTestStatus"    TEXT CHECK ("lastTestStatus" IN ('ok', 'error') OR "lastTestStatus" IS NULL),
  "lastTestAt"        TIMESTAMPTZ,
  "lastTestError"     TEXT,
  "createdAt"         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt"         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS "StorageProvider_single_default_idx"
  ON "StorageProvider"("isDefault") WHERE "isDefault" = true;
```

Seed idempoten:
```sql
INSERT INTO "StorageProvider" (id, slug, name, kind, "isSystem", "isDefault", "isActive")
VALUES ('01900000-0000-7000-8000-000000000001', 'cloudflare-r2-default', 'Cloudflare R2 (PINTSEND_MEDIA)', 'r2_binding', true, true, true)
ON CONFLICT (slug) DO NOTHING;
```

Catatan invariants:
- Baris `isSystem = true` tidak boleh dihapus dan tidak boleh diubah `kind`-nya.
- `isDefault = true` mengharuskan `isActive = true`.
- Menetapkan default baru dijalankan dalam 1 transaksi Neon (clear `isDefault` lama → set `isDefault` baru).
- Provider dengan `MediaAsset` aktif tidak boleh dihapus (`ON DELETE RESTRICT` + cek API mengembalikan HTTP `409`).

### 3.2 Perluasan Tabel: `MediaAsset` (Neon + Mirror D1)

Kolom baru di Neon (seluruhnya idempoten + backfill dari `r2Key`):
- `storageId TEXT NOT NULL REFERENCES "StorageProvider"(id) ON DELETE RESTRICT` (diisi `SYSTEM_R2_STORAGE_ID` untuk seluruh baris lama sebelum diberi constraint `NOT NULL`).
- `objectKey TEXT NOT NULL` (diisi dari `r2Key` untuk baris lama).
- `legacyKey TEXT` (NULL untuk upload baru; diisi nilai `r2Key`/`objectKey` lama saat migrasi melakukan normalisasi key sehingga link `/api/media/<legacyKey>` tetap bisa di-resolve).
- `sha256 TEXT` (opsional, lowercase hex 64 karakter; dipakai OCR dan verifikasi migrasi).
- `sourceMessageId TEXT` (opsional, ID baris `MessageLog` untuk mencegah duplikasi auto-save/manual-save dari dua operator sekaligus).

Constraint & Index baru di Neon:
- `CREATE UNIQUE INDEX IF NOT EXISTS "MediaAsset_storage_object_uidx" ON "MediaAsset"("storageId", "objectKey");`
- `CREATE INDEX IF NOT EXISTS "MediaAsset_storage_created_idx" ON "MediaAsset"("storageId", "createdAt" DESC);`
- `CREATE INDEX IF NOT EXISTS "MediaAsset_legacy_key_idx" ON "MediaAsset"("legacyKey") WHERE "legacyKey" IS NOT NULL;`
- `CREATE INDEX IF NOT EXISTS "MediaAsset_tenant_source_msg_idx" ON "MediaAsset"("tenantId", "sourceMessageId") WHERE "sourceMessageId" IS NOT NULL;`

Kolom `r2Key` **dipertahankan** untuk kompatibilitas mundur selama masa transisi. Untuk baris baru, `r2Key` diisi dengan `objectKey` (atau `<storageId>:<objectKey>` bila ada risiko bentrok — lihat aturan migrasi §7: bila key unik `r2Key` sudah dipakai di provider lain, simpan `<storageId>:<objectKey>` di `r2Key` atau perpanjang hanya bila diperlukan; secara praktis karena setiap path kanonis memuat `<assetId>` UUIDv7 atau `<recordId>` UUIDv7, `objectKey` selalu unik secara global).

Mirror D1 (`pintasend-chat`): tambah kolom nullable `storageId`, `objectKey`, `legacyKey`, `sha256`, `sourceMessageId` pada tabel `MediaAsset` dan `mediaAssetId`, `storageId` pada tabel `OcrRetryJob`. Neon tetap menjadi sumber kebenaran utama untuk storage provider, migrasi, kuota, dan lookup aset.

### 3.3 Tabel Baru: `StorageMigrationJob` & `StorageMigrationItem` (Neon)

```sql
CREATE TABLE IF NOT EXISTS "StorageMigrationJob" (
  id                TEXT PRIMARY KEY,
  "sourceStorageId" TEXT NOT NULL REFERENCES "StorageProvider"(id) ON DELETE RESTRICT,
  "targetStorageId" TEXT NOT NULL REFERENCES "StorageProvider"(id) ON DELETE RESTRICT,
  "filterTenantId"  TEXT REFERENCES "Tenant"(id) ON DELETE SET NULL,
  "normalizeKeys"   BOOLEAN NOT NULL DEFAULT true,
  status            TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'running', 'paused', 'completed', 'completed_with_errors', 'cancelled')),
  "totalCount"      INTEGER NOT NULL DEFAULT 0,
  "copiedCount"     INTEGER NOT NULL DEFAULT 0,
  "skippedCount"    INTEGER NOT NULL DEFAULT 0,
  "failedCount"     INTEGER NOT NULL DEFAULT 0,
  "copiedBytes"     BIGINT NOT NULL DEFAULT 0,
  "sourceCleanedAt" TIMESTAMPTZ,
  "lockedUntil"     TIMESTAMPTZ,
  "lastError"       TEXT,
  "createdByUserId" TEXT,
  "createdAt"       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt"       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "finishedAt"      TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS "StorageMigrationItem" (
  id                TEXT PRIMARY KEY,
  "jobId"           TEXT NOT NULL REFERENCES "StorageMigrationJob"(id) ON DELETE CASCADE,
  "mediaAssetId"    TEXT NOT NULL,
  "sourceStorageId" TEXT NOT NULL,
  "sourceKey"       TEXT NOT NULL,
  "targetStorageId" TEXT NOT NULL,
  "targetKey"       TEXT NOT NULL,
  "sizeBytes"       INTEGER NOT NULL DEFAULT 0,
  status            TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'copied', 'skipped', 'failed', 'source_deleted')),
  error             TEXT,
  "updatedAt"       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS "StorageMigrationItem_job_asset_uidx"
  ON "StorageMigrationItem"("jobId", "mediaAssetId");
CREATE INDEX IF NOT EXISTS "StorageMigrationItem_job_status_idx"
  ON "StorageMigrationItem"("jobId", status, id);
```

### 3.4 Integrasi Tabel OCR

- `OcrFingerprint` (Neon): tambah kolom nullable `mediaAssetId TEXT` dan `storageId TEXT`.
- `OcrRetryJob` (D1): tambah kolom nullable `mediaAssetId TEXT` dan `storageId TEXT`.
- Resolusi binary OCR (`GET /api/ocr/records/[id]/media` dan `retryRunner.ts`):
  1. Jika `mediaAssetId` ada → lookup `MediaAsset` by `id` → baca via `StorageRouter.getObjectByStorage(asset.storageId, asset.objectKey)`.
  2. Else jika `storageId` + `r2Key` ada → baca via `StorageRouter.getObjectByStorage(storageId, r2Key)`.
  3. Else fallback lookup `MediaAsset` by `r2Key` / `legacyKey`, terakhir `SYSTEM_R2_STORAGE_ID`.

---

## 4. Struktur Folder Multi-Tenant Kanonis

Semua penulisan baru melalui `src/lib/storage/paths.ts`:

```text
tenants/<tenantId>/ocr/<YYYY-MM>/<sha12>-<recordId>.<ext>
tenants/<tenantId>/inbox/<channel>/<contact>/<YYYY-MM>/<assetId>-<nama>.<ext>
tenants/<tenantId>/attachments/<YYYY-MM>/<assetId>-<nama>.<ext>
tenants/<tenantId>/send/<YYYY-MM>/<assetId>-<nama>.<ext>
tenants/<tenantId>/campaign/<YYYY-MM>/<assetId>-<nama>.<ext>
```

Aturan sanitasi:
- `channel`: `whatsapp` | `livechat` | `inbox`.
- `contact`: NFKD normalize, hapus aksen/karakter kontrol/separator path, hanya `[a-zA-Z0-9_-]`, maks 40 karakter, fallback `"kontak"`.
- `nama`: strip UUID prefix lama, hapus separator path & ekstensi ganda, maks 48 karakter, fallback sesuai tipe media (`gambar`/`video`/`audio`/`dokumen`).
- `ext`: lowercase `[a-z0-9]{1,6}` dari MIME / nama file / fallback tipe media.
- `objectKey` tidak boleh mengandung `..`, leading `/`, atau backslash `\`.
- `keyPrefix` milik provider (opsional, mis. `pintasend-prod`) **tidak** disimpan di `MediaAsset.objectKey`; prefix hanya disisipkan/dikupas pada layer `s3Client.ts` via helper `applyKeyPrefix(prefix, objectKey)`.

---

## 5. Arsitektur Layer Storage (`src/lib/storage/`)

### 5.1 `src/lib/storage/crypto.ts`
Wrapper tipis yang memanggil `encryptSecret` / `decryptSecret` (AES-256-GCM Web Crypto) dengan dukungan kunci:
- Prioritas `process.env.STORAGE_ENCRYPTION_KEY`.
- Fallback `process.env.CONNECTOR_ENCRYPTION_KEY` (dengan catatan di dokumen deploy agar `STORAGE_ENCRYPTION_KEY` diset terpisah bila suatu saat rotasi kunci konektor diperlukan).
- Untuk fallback: sementara fungsi helper di `src/lib/integrations/commerce/crypto.ts` tidak perlu diduplikasi — cukup tambahkan parameter opsional atau helper internal yang memakai format `v1:<iv_b64>:<ct_b64>` identik.

### 5.2 `src/lib/storage/s3Client.ts` (Zero-Dependency Web Crypto SigV4)
- Input config: `{ endpoint, region, bucket, keyPrefix, forcePathStyle, accessKeyId, secretAccessKey }`.
- **Validasi SSRF:** Re-use `isSafeWebhookUrl` dari `src/lib/ssrf.ts` + wajib protokol `https:`. Tolak URL mengandung username/password, loopback, private RFC1918, dan link-local metadata (`169.254.169.254`).
- **URL builder:**
  - `forcePathStyle = true` (default): `https://<endpoint-host>/<bucket>/<encoded-key>`
  - `forcePathStyle = false`: `https://<bucket>.<endpoint-host>/<encoded-key>`
  - Encoding RFC 3986 yang benar untuk setiap segmen path (membiarkan `/` antar segmen).
- **AWS Signature Version 4 (`AWS4-HMAC-SHA256`):**
  - Header `host`, `x-amz-date`, `x-amz-content-sha256` (hash SHA-256 payload hex), plus `content-type` bila `PUT`.
  - Canonical request + string to sign + derived signing key (`HMAC(HMAC(HMAC(HMAC("AWS4"+secret, date), region), "s3"), "aws4_request")`).
  - Helper `sha256Hex(bytes)` memakai `crypto.subtle.digest("SHA-256", ...)` (juga diekspor untuk verifikasi migrasi & `MediaAsset.sha256`).
- **Operasi:**
  - `s3PutObject(cfg, key, bytes, contentType)` → `{ etag, sha256 }`
  - `s3GetObject(cfg, key)` → `{ data: Uint8Array, contentType, contentLength, etag } | null` (`404` → `null`)
  - `s3HeadObject(cfg, key)` → `{ contentLength, contentType, etag } | null` (`404` → `null`)
  - `s3DeleteObject(cfg, key)` → `void` (idempoten untuk `204`/`404`)
  - `s3ListOne(cfg, prefix?)` → cek konektivitas ringan.
- Timeout per request menggunakan `AbortSignal.timeout(15_000)` (read/head/delete) dan `AbortSignal.timeout(30_000)` (put).
- Pesan error di-sanitize agar **tidak pernah** menyertakan `secretAccessKey` atau header `Authorization`.

### 5.3 `src/lib/storage/providers.ts` & `src/lib/storage/router.ts`
- **`providers.ts`:** CRUD Neon untuk `StorageProvider`, mask kredensial saat serialisasi ke API (`hasSecret: boolean`, `accessKeyIdMasked`), cache KV singkat (`platform:storage:providers:v1`, TTL 60 detik) + invalidasi otomatis pada setiap write (`create`, `update`, `setDefault`, `delete`).
- **In-isolate cache:** Map singkat TTL 30 detik di memori Worker untuk menghindari query berulang di satu isolate, di-clear saat mutasi.
- **`router.ts`:**
  - `getDefaultProvider()` → ambil provider `isDefault = true AND isActive = true`; bila belum ada / DB gagal sementara, fallback aman ke `SYSTEM_R2_STORAGE_ID` (`r2_binding`).
  - `getProviderById(storageId)` → ambil provider (boleh `isActive = false` untuk **read** agar data lama tetap bisa diakses bahkan jika provider sudah dinonaktifkan dari upload baru!).
  - `putObjectToDefault({ objectKey, data, contentType })` → tulis ke default provider, return `{ storageId, objectKey, sizeBytes, sha256 }`.
  - `getObjectByStorage(storageId, objectKey)` → dispatch ke `r2.ts` (`r2_binding`) atau `s3Client.ts` (`s3_compatible`).
  - `headObjectByStorage(storageId, objectKey)` → untuk verifikasi migrasi.
  - `deleteObjectByStorage(storageId, objectKey)` → hapus dari provider asal.
  - `testProviderConnection(provider)` → uji siklus penuh pada key sementara `_pintasend_healthcheck/<uuidv7>.txt`: `PUT` → `HEAD` → `GET` (cocokkan byte) → `DELETE`. Update kolom `lastTestStatus`, `lastTestAt`, `lastTestError`.

### 5.4 Upgrade `src/lib/storage.ts`, `src/lib/ocr/storage.ts`, & Jalur Upload Lainnya
- `src/lib/storage.ts`:
  - `recordMediaAsset` menerima opsional `id` (UUIDv7 dari pemanggil agar sama dengan segmen filename), `storageId`, `objectKey`, `legacyKey`, `sha256`, `sourceMessageId`.
  - `deleteMediaAsset` & `cleanupOldMedia` memanggil `deleteObjectByStorage(row.storageId, row.objectKey)`.
  - `getMediaAssetById(assetId)` & `resolveMediaAssetByKey(key)` (mencari `objectKey = $1 OR r2Key = $1 OR legacyKey = $1` dengan prioritas `objectKey` → `r2Key` → `legacyKey`).
  - `buildMediaProxyUrl(assetId)` → `/api/media/a/${assetId}`.
- `src/lib/ocr/storage.ts`:
  - `buildOcrStorageKey(...)` menggunakan `buildCanonicalObjectKey({ module: "ocr", ... })` → `tenants/<tenantId>/ocr/<YYYY-MM>/<sha12>-<recordId>.<ext>`.
  - `putOcrBinary(...)` menggunakan `putObjectToDefault`, menyimpan `MediaAsset` lengkap (`storageId`, `objectKey`, `sha256`, `source: "ocr"`), dan mengembalikan `{ mediaAssetId, storageId, r2Key: objectKey, skippedReason }`. Soft-skip tetap dipertahankan saat kuota penuh atau storage error.
  - `getOcrBinary({ mediaAssetId, storageId, r2Key })` membaca melalui `StorageRouter`.
- `src/lib/sendMessage.ts`:
  - Menggunakan `buildCanonicalObjectKey({ module: "send", assetId, ... })`, `putObjectToDefault`, `recordMediaAsset`, dan mengembalikan URL proxy opaque `/api/media/a/<assetId>`.
- `src/app/api/inbox/attachments/route.ts`:
  - Menggunakan `buildCanonicalObjectKey({ module: "attachments", assetId, ... })`, `putObjectToDefault`, `recordMediaAsset`, dan mengembalikan URL `${origin}/api/media/a/<assetId>`.
- `src/app/api/inbox/conversations/[id]/messages/[messageId]/media/route.ts`:
  - `GET`: bila `msg.mediaUrl` ada, redirect `302` ke URL tersebut (dengan teruskan `?download=1&filename=...` bila path dimulai `/api/media/`). Bila tidak ada, proxy dari Gateway Baileys seperti sebelumnya.
  - `POST`: mendukung mode manual (default) dan **mode auto-save (`{ auto: true }`)**. Lihat detail §6.2.
- `src/components/dashboard/StoragePanel.tsx`:
  - URL preview & download memakai `/api/media/a/${asset.id}` (tidak pernah memaparkan provider/bucket/endpoint/raw `objectKey` di URL gambar).

---

## 6. URL Opaque & Auto-Save Preview Lightbox

### 6.1 Proxy Routes
1. **`GET /api/media/a/[assetId]`** (`src/app/api/media/a/[assetId]/route.ts`)
   - Validasi format UUID `assetId` (tolak `404` bila invalid).
   - Lookup `MediaAsset` di Neon berdasarkan `id`.
   - Ambil binary lewat `getObjectByStorage(asset.storageId, asset.objectKey)`.
   - Header response:
     - `Content-Type: asset.mimeType || media.contentType || "application/octet-stream"`
     - `Cache-Control: public, max-age=31536000, immutable` (aman karena `assetId` UUIDv7 immutable dan konten di dalamnya tidak pernah ditimpa)
     - `X-Content-Type-Options: nosniff`
     - `Content-Disposition: attachment; filename="..."` bila `?download=1` (sanitasi header-injection).
   - **Tidak pernah** mengembalikan header/body yang menyebut nama provider, endpoint, bucket, atau key mentah.
2. **`GET /api/media/[...key]`** (`src/app/api/media/[...key]/route.ts`)
   - Tetap aktif sebagai fallback kompatibilitas untuk pesan lama.
   - Langkah 1: cari di `MediaAsset` via `resolveMediaAssetByKey(objectKey)` (cek `objectKey`, `r2Key`, `legacyKey`). Jika ketemu, stream dari `getObjectByStorage(asset.storageId, asset.objectKey)`.
   - Langkah 2: jika tidak ada row di `MediaAsset` (file sangat lama sebelum tabel ada), fallback baca dari `SYSTEM_R2_STORAGE_ID` (`PINTSEND_MEDIA`).

### 6.2 Auto-Save Gambar Saat Operator Membuka Lightbox
1. **Frontend (`src/components/inbox/MediaLightbox.tsx` & `src/components/inbox/ChatThread.tsx`):**
   - `LightboxImageItem` ditambah field opsional `mediaUrl?: string | null` dan `onMediaArchived?: (id: string, mediaUrl: string) => void`.
   - Saat `MediaLightboxSession` mount (gambar dibuka di Lightbox):
     - Cek kondisi: `activeItem.saveToStorageUrl` ada, MIME/tipe adalah `image/*` (atau `mediaType === "image"` / `"sticker"`), dan URL belum mengarah ke `/api/media/`.
     - Cek `attemptedAutoSaveRef` (di-pass dari `MediaLightbox` parent atau `Set` per instance) agar tidak memicu request berulang saat geser *prev/next*.
     - Panggil `POST activeItem.saveToStorageUrl` dengan body `{ auto: true }` di latar belakang (non-blocking, tidak menunda render gambar dari Gateway).
     - Jika sukses dan `!skipped`, panggil `onMediaArchived?.(activeItem.id, res.mediaUrl)` agar thread chat langsung memperbarui state pesan ke `/api/media/a/<assetId>` dan tampilkan indikator status ringan ("Tersimpan otomatis di Storage").
     - Jika `skipped: true`, tidak menampilkan error mencolok; cukup status halus saat hover/tombol simpan manual tetap tersedia.
2. **Backend (`POST /api/inbox/conversations/[id]/messages/[messageId]/media`):**
   - Parse body JSON opsional `{ auto?: boolean }`.
   - Cek **dedup idempoten**: cari `MediaAsset` dengan `tenantId = conv.tenantId AND sourceMessageId = msg.id` terlebih dahulu (atau jika `msg.mediaUrl` sudah diawali `/api/media/`). Jika ada, return `200 { ok: true, alreadySaved: true, data: { assetId, mediaUrl: "/api/media/a/<id>", ... } }`.
   - Jika `auto === true`:
     - Pastikan tipe media/MIME adalah gambar (`image/*`, `msg.type === "image" || "sticker"`). Jika bukan, return `200 { ok: true, skipped: true, reason: "not_image" }`.
     - Ambil bytes dari Gateway/URL → cek `checkStorageQuota`. Jika penuh, return `200 { ok: true, skipped: true, reason: "quota_exceeded" }`.
     - Jika error upload ke S3, log error dan return `200 { ok: true, skipped: true, reason: "storage_error" }`.
   - Jika sukses:
     - Simpan dengan `buildCanonicalObjectKey({ module: "inbox", channel, contact, assetId, ... })` ke default provider lewat `putObjectToDefault`.
     - Catat `MediaAsset` (`source: auto ? "inbox_preview" : "inbox_download"`, `sourceMessageId: msg.id`, `storageId`, `objectKey`, `sha256`).
     - Update `MessageLog.mediaUrl = "/api/media/a/<assetId>"` hanya bila `mediaUrl IS NULL` (di D1/Neon).
     - Catatan: jika `POST` manual (`auto === false`) dan kuota penuh, tetap kembalikan HTTP `413` dengan pesan jelas seperti perilaku sebelumnya.

---

## 7. Migrasi Batch Antar Provider (`copy → verify → flip → explicit cleanup`)

### 7.1 Prinsip Keamanan Data
1. **Copy-first, never delete during copy:** File di provider sumber tetap utuh sampai seluruh job selesai dan superadmin menekan tombol eksplisit *Bersihkan File Sumber*.
2. **Verifikasi integritas sebelum flip:** Setelah `PUT` ke target berhasil, sistem memverifikasi `HEAD` (`contentLength === bytes.byteLength`) atau mencocokkan `sha256` sebelum mengubah pointer `MediaAsset`.
3. **Flip atomik per aset:** Update `MediaAsset` (`storageId = targetStorageId`, `objectKey = targetKey`, `legacyKey = COALESCE(legacyKey, r2Key)`, `r2Key = targetKey`, `sha256 = COALESCE(sha256, computedSha256)`). Link `/api/media/a/<assetId>` tidak pernah berubah, dan link lama `/api/media/<legacyKey>` tetap resolve lewat index `legacyKey`!
4. **Concurrency-safe batching:** Setiap panggilan `step` mengklaim job secara atomik dengan `UPDATE "StorageMigrationJob" SET "lockedUntil" = NOW() + INTERVAL '2 minutes', status = 'running' WHERE id = $1 AND status IN ('pending', 'running') AND ("lockedUntil" IS NULL OR "lockedUntil" < NOW())`.
5. **Bounded chunk per eksekusi:** Maksimal **10 objek atau 20 MB** per panggilan `step` agar selalu aman di bawah batas CPU/wall-time Cloudflare Worker.

### 7.2 Lifecycle Job Migrasi
1. `POST /api/platform/storage/migrations`:
   - Validasi `sourceStorageId !== targetStorageId`, keduanya ada di `StorageProvider`, dan target `isActive = true`.
   - Snapshot daftar `MediaAsset` yang cocok (`storageId = sourceStorageId` dan opsional `tenantId = filterTenantId`) ke `StorageMigrationItem` (`status = 'pending'`).
   - Untuk `normalizeKeys = true`, hitung `targetKey` kanonis berdasarkan `source` & `createdAt` aset (`tenants/<tenantId>/<module>/<YYYY-MM>/<assetId>-<safeName>.<ext>`). Jika `normalizeKeys = false`, gunakan `sourceKey` apa adanya.
   - Set `totalCount` pada job.
2. `POST /api/platform/storage/migrations/[id]/step`:
   - Klaim lease job. Ambil maks 10 item `status = 'pending'` secara berurutan (hentikan loop lebih awal bila akumulasi byte melebihi 20 MB setelah minimal 1 item).
   - Untuk setiap item:
     - Cek `MediaAsset` masih ada dan masih berada di `sourceStorageId`; bila sudah terhapus atau sudah pindah ke `targetStorageId`, tandai item `skipped`.
     - Baca binary dari `sourceStorageId` (`getObjectByStorage`). Bila `404`, tandai `failed` (`source_not_found`).
     - Hitung `sha256`. Tulis ke `targetStorageId` (`putObjectByStorage`).
     - Verifikasi `headObjectByStorage` (`contentLength === bytes.byteLength`).
     - Update `MediaAsset` pointer + `sha256` + `legacyKey`. Update `StorageMigrationItem` → `copied`.
   - Jika tidak ada item `pending` tersisa:
     - Set status `completed` (jika `failedCount === 0`) atau `completed_with_errors` (jika `failedCount > 0`), isi `finishedAt`.
   - Lepas lease (`lockedUntil = NULL`) dan kembalikan ringkasan progres terbaru.
3. `POST /api/platform/storage/migrations/[id]/action`:
   - `pause`: ubah `running`/`pending` → `paused`.
   - `resume`: ubah `paused` → `pending` (siap di-step lagi).
   - `cancel`: ubah ke `cancelled` (item yang sudah `copied` tetap valid di target).
   - `retry_failed`: reset item `failed` → `pending`, ubah job `completed_with_errors` → `pending`.
   - `cleanup_source`: **hanya diizinkan** saat `status = 'completed'`, `failedCount === 0`, dan `sourceCleanedAt IS NULL`. Memproses batch item `status = 'copied'` (maks 25 objek per panggilan, memverifikasi `HEAD` di target ada sebelum memanggil `deleteObjectByStorage(item.sourceStorageId, item.sourceKey)` dan menandai `source_deleted`). Mengembalikan `{ deletedCount, remainingToClean, sourceCleanedAt }` agar UI dapat melanjutkan loop sampai `remainingToClean === 0` lalu mengisi `sourceCleanedAt = NOW()`.
4. `POST /api/internal/storage/migrate`:
   - Dilindungi header `x-cron-secret` (pola identik dengan `src/app/api/internal/storage/cleanup/route.ts`).
   - Memilih 1 job `status IN ('pending', 'running')` tertua yang tidak sedang ter-lock lalu memanggil fungsi `runStorageMigrationStep(job.id)` yang sama. Dapat dijadwalkan manual atau dari `workers/maintenance`.

---

## 8. API Platform & UI Superadmin (`/platform/storage`)

Semua route `/api/platform/storage/**` wajib lolos `requirePlatformAdmin` (role `platform_admin`) dan mencatat mutasi melalui `src/lib/audit.ts`.

### 8.1 Endpoint API Platform
- `GET /api/platform/storage/providers` — daftar provider + statistik agregat (`assetCount`, `totalBytes` dari `MediaAsset`), **tanpa** field `secretAccessKeyEnc`.
- `POST /api/platform/storage/providers` — tambah provider `s3_compatible` (validasi Zod + SSRF + enkripsi secret).
- `PATCH /api/platform/storage/providers/[id]` — edit provider (secret hanya di-overwrite jika dikirim tidak kosong).
- `DELETE /api/platform/storage/providers/[id]` — tolak `409` bila `isSystem`, `isDefault`, atau `assetCount > 0`.
- `POST /api/platform/storage/providers/[id]/test` — jalankan healthcheck `PUT → HEAD → GET → DELETE`.
- `POST /api/platform/storage/providers/[id]/set-default` — transaksi DB switch default (hanya jika `isActive = true`) + invalidate cache + audit log.
- `GET /api/platform/storage/migrations` — daftar job migrasi + ringkasan status.
- `POST /api/platform/storage/migrations` — buat job migrasi baru.
- `GET /api/platform/storage/migrations/[id]` — detail progres + sample item gagal.
- `POST /api/platform/storage/migrations/[id]/step` — jalankan 1 chunk batch.
- `POST /api/platform/storage/migrations/[id]/action` — `pause | resume | cancel | retry_failed | cleanup_source`.

### 8.2 Halaman `/platform/storage` & Sidebar
- Tambah item **`Storage`** (icon `HardDrives` dari `@phosphor-icons/react`) pada grup `sistem` di `src/components/platform/PlatformSidebar.tsx`.
- Komponen modular di `src/components/platform/storage/`:
  - `StorageProvidersTab.tsx`: kartu ringkasan default aktif, tabel provider (badge *Default*, *System*, *Aktif*, jumlah aset, total MB/GB, status tes terakhir), modal tambah/edit S3 (mendukung preset cepat: AWS S3, Cloudflare R2 S3 API, MinIO, Wasabi, Backblaze B2, DigitalOcean Spaces, Custom), tombol *Test*, *Jadikan Default*, *Aktif/Nonaktif*, *Hapus*.
  - `StorageMigrationsTab.tsx`: form buat job migrasi (Source → Target, filter tenant opsional, checkbox *Rapikan struktur folder kanonis*), daftar job dengan progress bar, auto-polling `step` saat user menekan *Jalankan* (dengan tombol *Jeda* real-time), panel detail item gagal + *Retry Gagal*, dan tombol *Bersihkan File Sumber* dengan `ConfirmDialog`.
- Gunakan token tema terang yang aktif (`bg-surface`, `bg-surface-2`, `border-line`, `text-fg`, `text-fg-muted`, `bg-emerald-50`/`text-emerald-800`, `bg-amber-50`/`text-amber-800`, `bg-rose-50`/`text-rose-800`).

---

## 9. Strategi Pengujian

1. **Unit test `src/lib/storage/s3Client.test.ts`:**
   - Test vector resmi AWS Signature V4 (`GET` & `PUT`).
   - Encoding key dengan spasi, karakter Unicode, dan `keyPrefix`.
   - SSRF guard (tolak `http://`, `127.0.0.1`, `169.254.169.254`, `10.0.0.1`, kredensial dalam URL).
   - Path-style vs virtual-host style URL builder.
   - Sanitasi error agar secret tidak bocor.
2. **Unit test `src/lib/storage/paths.test.ts`:**
   - Semua modul (`ocr`, `inbox`, `attachments`, `send`, `campaign`).
   - Path traversal (`../`, `\`), Unicode, panjang maksimum segmen.
3. **Unit test `src/lib/storage/router.test.ts`:**
   - Write ke default provider, read dari provider non-default yang bahkan `isActive = false`.
   - Cache invalidation saat default berubah.
   - Fallback aman ke `SYSTEM_R2_STORAGE_ID`.
   - Siklus `testProviderConnection` (`PUT → HEAD → GET → DELETE`).
4. **Unit test `src/lib/storage/migration.test.ts`:**
   - Copy → verify size → flip pointer + preserve `legacyKey`.
   - Skip saat aset sudah di target atau terhapus di tengah jalan.
   - Handle `404` sumber sebagai `failed` tanpa menghentikan batch lain.
   - Guard `cleanup_source` (ditolak jika masih ada item `failed` atau belum `completed`).
   - Verifikasi lease lock atomik.
5. **Route & Integrasi Tests:**
   - `src/app/api/media/a/[assetId]/route.test.ts`: serve dari non-default S3, `404` UUID invalid, header download & nosniff, tidak membocorkan info provider.
   - `src/app/api/media/[...key]/route.test.ts`: resolve `legacyKey`, `objectKey`, fallback `PINTSEND_MEDIA`.
   - `src/app/api/inbox/conversations/[id]/messages/[messageId]/media/route.test.ts`: mode `auto: true` (`image/*` tersimpan, non-image skipped, quota exceeded `200 skipped`, idempoten by `sourceMessageId`), mode manual (`413` bila kuota penuh).
   - `src/app/api/platform/storage/**`: RBAC `platform_admin`, mask secret, `409` delete provider aktif/berisi aset, switch default atomik.
   - Update test eksisting `src/lib/ocr/storage.test.ts`, `src/lib/storage.test.ts`, `src/lib/sendMessage.test.ts` agar sesuai kontrak `StorageRouter` + URL opaque.

---

## 10. Catatan Deployment & Operasional

1. Jalankan migrasi Neon SQL (`prisma/migrations/2026-12-29-storage-management.sql`) dan D1 (`prisma/migrations/d1-2026-12-29-storage-management.sql`) **sebelum** deploy Worker baru agar seluruh kolom & seed `StorageProvider` tersedia.
2. Pastikan secret `STORAGE_ENCRYPTION_KEY` (32-byte hex atau base64) dikonfigurasi di Cloudflare Worker secrets (atau pastikan `CONNECTOR_ENCRYPTION_KEY` sudah aktif sebagai fallback).
3. Verifikasi `npm test`, `npm run lint`, dan `Remove-Item -Recurse -Force ".open-next"; npm run build; npx opennextjs-cloudflare deploy`.
4. Smoke test produksi:
   - `/platform/storage` menampilkan `Cloudflare R2 (PINTSEND_MEDIA)` sebagai default aktif dengan jumlah aset existing.
   - Tambah provider S3 kedua → *Test Koneksi* OK → upload file baru / preview gambar chat → verifikasi link `/api/media/a/<uuidv7>` tampil normal.
   - Ganti default sementara → gambar lama di R2 tetap terbuka mulus via `/api/media/a/<id>` dan `/api/media/<legacyKey>`.
   - Jalankan migrasi batch uji coba (mis. 1 tenant) → verifikasi `copied` + *Cleanup Sumber* opsional.
