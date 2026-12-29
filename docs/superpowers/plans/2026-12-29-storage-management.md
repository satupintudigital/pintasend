# Multi-Provider Storage Management Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a holistic multi-provider S3 storage management system for PintaSend with zero-dependency Web Crypto SigV4, canonical multi-tenant folders, opaque `/api/media/a/<assetId>` proxy URLs, auto-save on chat image Lightbox preview, full OCR integration, superadmin `/platform/storage` UI, and chunked copy-verify-flip batch migration.

**Architecture:** All binary object operations route through `StorageRouter` (`src/lib/storage/router.ts`), backed by the Neon `StorageProvider` registry (default seeded with Cloudflare R2 binding `PINTSEND_MEDIA` under deterministic UUIDv7 `01900000-0000-7000-8000-000000000001`). External S3-compatible providers use a lightweight Web Crypto SigV4 client (`src/lib/storage/s3Client.ts`) with AES-256-GCM encrypted secrets. Every uploaded/saved file receives a `MediaAsset` UUIDv7 record linking `(storageId, objectKey)` and is served strictly via PintaSend's proxy (`/api/media/a/<assetId>` with legacy fallback `/api/media/<...key>`). Batch migrations run bounded chunks (max 10 objects / 20 MB) with atomic DB leases, verify-before-flip pointer updates, preserved `legacyKey`, and an explicit `cleanup_source` step.

**Tech Stack:** Next.js 16 (App Router), TypeScript, Cloudflare Workers (OpenNext), Neon PostgreSQL, Cloudflare D1 (`pintasend-chat`), Cloudflare KV, Cloudflare R2 (`PINTSEND_MEDIA`), Web Crypto API (AES-256-GCM & SigV4 HMAC-SHA256), Zod v4, Vitest v4, Tailwind CSS v4.

## Global Constraints

- Spec source: `docs/superpowers/specs/2026-12-29-storage-management-design.md` (commit `28d04ad`).
- Proxy-only serving: users must NEVER see S3 endpoints, bucket names, provider names, or `tenantId` in public media URLs.
- Default seeded system provider: `SYSTEM_R2_STORAGE_ID = "01900000-0000-7000-8000-000000000001"`, `SYSTEM_R2_SLUG = "cloudflare-r2-default"`, `kind = "r2_binding"`, `isSystem = true`.
- Canonical object keys (no `keyPrefix` stored in DB):
  - `tenants/<tenantId>/ocr/<YYYY-MM>/<sha12>-<recordId>.<ext>`
  - `tenants/<tenantId>/inbox/<channel>/<contact>/<YYYY-MM>/<assetId>-<nama>.<ext>`
  - `tenants/<tenantId>/attachments/<YYYY-MM>/<assetId>-<nama>.<ext>`
  - `tenants/<tenantId>/send/<YYYY-MM>/<assetId>-<nama>.<ext>`
  - `tenants/<tenantId>/campaign/<YYYY-MM>/<assetId>-<nama>.<ext>`
- Zero new npm dependencies for S3 (no `@aws-sdk/client-s3`, no `aws4fetch`).
- Auto-save chat preview triggers ONLY on opening `MediaLightbox` for `image/*` (`image` / `sticker`), soft-skipping on quota exceeded or storage error (`200 { ok: true, skipped: true, reason }`). Manual `POST` still returns HTTP `413` on quota exceeded.
- Secrets encrypted with AES-256-GCM (`v1:<iv_b64>:<ct_b64>`), prioritizing `STORAGE_ENCRYPTION_KEY` and falling back to `CONNECTOR_ENCRYPTION_KEY`. Never return decrypted secrets or `secretAccessKeyEnc` in API responses.
- SSRF guard on S3 endpoints: reuse `isSafeWebhookUrl` from `src/lib/ssrf.ts`, require `https:`, reject `0.0.0.0/8` literal IPs and credentials in URL.
- All `/api/platform/storage/**` routes require `platform_admin` (`parsePrincipal` + `isPlatformAdmin` from `@/lib/abac`) and record audit events via `recordAuditFromSession` (`@/lib/audit`).
- Light-mode dashboard tokens (`bg-surface`, `bg-surface-2`, `border-line`, `text-fg`, `text-fg-muted`, `bg-emerald-50`/`text-emerald-800`, `bg-amber-50`/`text-amber-800`, `bg-rose-50`/`text-rose-800`).
- Keep `src/lib/storage.ts` intact (do NOT replace with `src/lib/storage/index.ts`).
- Windows PowerShell 5.1 shell (`;`, never `&&`/`||`). Never `git add .`; stage only task files. Never print `.env` secrets.

---

### Task 1: Database Migrations & Prisma Schema

**Files:**
- Create: `prisma/migrations/2026-12-29-storage-management.sql`
- Create: `prisma/migrations/d1-2026-12-29-storage-management.sql`
- Modify: `prisma/schema.prisma`
- Modify: `prisma/d1-chat-schema.sql`

**Interfaces:**
- Produces:
  - Neon tables: `"StorageProvider"`, `"StorageMigrationJob"`, `"StorageMigrationItem"`
  - Neon columns on `"MediaAsset"`: `"storageId"`, `"objectKey"`, `"legacyKey"`, `"sha256"`, `"sourceMessageId"`
  - Neon columns on `"OcrFingerprint"`: `"mediaAssetId"`, `"storageId"`
  - D1 columns on `"MediaAsset"`: `"storageId"`, `"objectKey"`, `"legacyKey"`, `"sha256"`, `"sourceMessageId"`
  - D1 columns on `"OcrRetryJob"`: `"mediaAssetId"`, `"storageId"`
  - Seeded row `StorageProvider.id = '01900000-0000-7000-8000-000000000001'`

- [ ] **Step 1: Write Neon migration SQL**

Create `prisma/migrations/2026-12-29-storage-management.sql` (idempotent, safe to re-run):
```sql
-- Multi-Provider Storage Management (Neon PostgreSQL)
-- Idempotent migration: aman dijalankan ulang.

CREATE TABLE IF NOT EXISTS "StorageProvider" (
  id                   TEXT PRIMARY KEY,
  slug                 TEXT NOT NULL UNIQUE,
  name                 TEXT NOT NULL,
  kind                 TEXT NOT NULL CHECK (kind IN ('r2_binding', 's3_compatible')),
  "isSystem"           BOOLEAN NOT NULL DEFAULT false,
  "isDefault"          BOOLEAN NOT NULL DEFAULT false,
  "isActive"           BOOLEAN NOT NULL DEFAULT true,
  endpoint             TEXT,
  region               TEXT NOT NULL DEFAULT 'auto',
  bucket               TEXT,
  "keyPrefix"          TEXT,
  "forcePathStyle"     BOOLEAN NOT NULL DEFAULT true,
  "accessKeyId"        TEXT,
  "secretAccessKeyEnc" TEXT,
  "lastTestStatus"     TEXT CHECK ("lastTestStatus" IN ('ok', 'error') OR "lastTestStatus" IS NULL),
  "lastTestAt"         TIMESTAMPTZ,
  "lastTestError"      TEXT,
  "createdAt"          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt"          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS "StorageProvider_single_default_idx"
  ON "StorageProvider"("isDefault") WHERE "isDefault" = true;

INSERT INTO "StorageProvider" (id, slug, name, kind, "isSystem", "isDefault", "isActive")
VALUES (
  '01900000-0000-7000-8000-000000000001',
  'cloudflare-r2-default',
  'Cloudflare R2 (PINTSEND_MEDIA)',
  'r2_binding',
  true,
  true,
  true
)
ON CONFLICT (slug) DO NOTHING;

ALTER TABLE "MediaAsset" ADD COLUMN IF NOT EXISTS "storageId" TEXT;
ALTER TABLE "MediaAsset" ADD COLUMN IF NOT EXISTS "objectKey" TEXT;
ALTER TABLE "MediaAsset" ADD COLUMN IF NOT EXISTS "legacyKey" TEXT;
ALTER TABLE "MediaAsset" ADD COLUMN IF NOT EXISTS "sha256" TEXT;
ALTER TABLE "MediaAsset" ADD COLUMN IF NOT EXISTS "sourceMessageId" TEXT;

UPDATE "MediaAsset"
SET "storageId" = '01900000-0000-7000-8000-000000000001'
WHERE "storageId" IS NULL;

UPDATE "MediaAsset"
SET "objectKey" = "r2Key"
WHERE "objectKey" IS NULL;

ALTER TABLE "MediaAsset" ALTER COLUMN "storageId" SET NOT NULL;
ALTER TABLE "MediaAsset" ALTER COLUMN "objectKey" SET NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'MediaAsset_storageId_fkey'
  ) THEN
    ALTER TABLE "MediaAsset"
      ADD CONSTRAINT "MediaAsset_storageId_fkey"
      FOREIGN KEY ("storageId") REFERENCES "StorageProvider"(id) ON DELETE RESTRICT;
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS "MediaAsset_storage_object_uidx"
  ON "MediaAsset"("storageId", "objectKey");
CREATE INDEX IF NOT EXISTS "MediaAsset_storage_created_idx"
  ON "MediaAsset"("storageId", "createdAt" DESC);
CREATE INDEX IF NOT EXISTS "MediaAsset_legacy_key_idx"
  ON "MediaAsset"("legacyKey") WHERE "legacyKey" IS NOT NULL;
CREATE INDEX IF NOT EXISTS "MediaAsset_tenant_source_msg_idx"
  ON "MediaAsset"("tenantId", "sourceMessageId") WHERE "sourceMessageId" IS NOT NULL;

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

ALTER TABLE "OcrFingerprint" ADD COLUMN IF NOT EXISTS "mediaAssetId" TEXT;
ALTER TABLE "OcrFingerprint" ADD COLUMN IF NOT EXISTS "storageId" TEXT;
```

- [ ] **Step 2: Write D1 migration SQL**

Create `prisma/migrations/d1-2026-12-29-storage-management.sql`:
```sql
-- Multi-Provider Storage Management (D1 pintasend-chat mirror)
-- Jalankan sekali via: wrangler d1 execute pintasend-chat --remote --file ...

ALTER TABLE "MediaAsset" ADD COLUMN "storageId" TEXT;
ALTER TABLE "MediaAsset" ADD COLUMN "objectKey" TEXT;
ALTER TABLE "MediaAsset" ADD COLUMN "legacyKey" TEXT;
ALTER TABLE "MediaAsset" ADD COLUMN "sha256" TEXT;
ALTER TABLE "MediaAsset" ADD COLUMN "sourceMessageId" TEXT;

ALTER TABLE "OcrRetryJob" ADD COLUMN "mediaAssetId" TEXT;
ALTER TABLE "OcrRetryJob" ADD COLUMN "storageId" TEXT;
```

- [ ] **Step 3: Update `prisma/schema.prisma` and `prisma/d1-chat-schema.sql`**

Add `StorageProvider`, `StorageMigrationJob`, `StorageMigrationItem` models to `prisma/schema.prisma`, add new columns/relations/indexes to `MediaAsset`, `OcrFingerprint`, and relation fields on `Tenant` (`storageMigrationJobs StorageMigrationJob[]`). Mirror the new nullable columns in `prisma/d1-chat-schema.sql` for `MediaAsset` and `OcrRetryJob`.

- [ ] **Step 4: Validate Prisma schema & SQL guard tests**

Run: `npx prisma validate; npx vitest run workers/sql-schema.test.ts`
Expected: `The schema at prisma/schema.prisma is valid` and SQL schema guard passes.

- [ ] **Step 5: Commit**

```bash
git add prisma/migrations/2026-12-29-storage-management.sql prisma/migrations/d1-2026-12-29-storage-management.sql prisma/schema.prisma prisma/d1-chat-schema.sql
git commit -m "feat(storage): add StorageProvider, migration jobs, and MediaAsset provider columns"
```

---

### Task 2: Canonical Multi-Tenant Paths & Storage Secret Crypto

**Files:**
- Create: `src/lib/storage/paths.ts`
- Create: `src/lib/storage/paths.test.ts`
- Create: `src/lib/storage/crypto.ts`
- Create: `src/lib/storage/crypto.test.ts`

**Interfaces:**
- Produces:
  - `src/lib/storage/paths.ts`:
    - `export type StorageModule = "ocr" | "inbox" | "attachments" | "send" | "campaign";`
    - `export interface CanonicalKeyInput { module: StorageModule; tenantId: string; now?: Date; mimeType?: string | null; originalName?: string | null; mediaType?: string | null; assetId?: string | null; recordId?: string | null; sha256?: string | null; channelType?: string | null; contactName?: string | null; contactIdentifier?: string | null; }`
    - `export function buildCanonicalObjectKey(input: CanonicalKeyInput): string`
    - `export function isValidObjectKey(key: string): boolean`
    - `export function applyKeyPrefix(prefix: string | null | undefined, objectKey: string): string`
    - `export function stripKeyPrefix(prefix: string | null | undefined, fullKey: string): string`
    - `export function buildMediaProxyUrl(assetId: string): string` (returns `/api/media/a/${assetId}`)
    - `export function resolveModuleFromSource(source: string): StorageModule`
  - `src/lib/storage/crypto.ts`:
    - `export async function encryptStorageSecret(plaintext: string): Promise<string>`
    - `export async function decryptStorageSecret(ciphertext: string): Promise<string>`
    - `export function maskAccessKeyId(accessKeyId: string | null | undefined): string | null`

- [ ] **Step 1: Write failing tests `src/lib/storage/paths.test.ts` and `src/lib/storage/crypto.test.ts`**

Test every module format (`ocr`, `inbox` for whatsapp/livechat/fallback, `attachments`, `send`, `campaign`), path traversal rejection (`../`, `\`, leading `/`), Unicode contact sanitization, length capping, `applyKeyPrefix`/`stripKeyPrefix`, `buildMediaProxyUrl`, `resolveModuleFromSource`, and round-trip `encryptStorageSecret`/`decryptStorageSecret` with `STORAGE_ENCRYPTION_KEY` priority + `CONNECTOR_ENCRYPTION_KEY` fallback + `maskAccessKeyId`.

- [ ] **Step 2: Run tests to verify failure**

Run: `npx vitest run src/lib/storage/paths.test.ts src/lib/storage/crypto.test.ts`
Expected: FAIL (modules not found).

- [ ] **Step 3: Implement `src/lib/storage/paths.ts` and `src/lib/storage/crypto.ts`**

Use `inferMediaExtension` from `@/lib/inbox/mediaDownload` and `currentMonthKey` from `@/lib/quotaCounter` in `paths.ts`. Use Web Crypto AES-256-GCM with format `v1:<iv_b64>:<ct_b64>` (matching `src/lib/integrations/commerce/crypto.ts`) in `crypto.ts` with `STORAGE_ENCRYPTION_KEY || CONNECTOR_ENCRYPTION_KEY` (and test fallback key only when `NODE_ENV === "test"`).

- [ ] **Step 4: Run tests to verify pass**

Run: `npx vitest run src/lib/storage/paths.test.ts src/lib/storage/crypto.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/storage/paths.ts src/lib/storage/paths.test.ts src/lib/storage/crypto.ts src/lib/storage/crypto.test.ts
git commit -m "feat(storage): add canonical multi-tenant object paths and secret crypto wrapper"
```

---

### Task 3: Zero-Dependency Web Crypto AWS SigV4 S3 Client

**Files:**
- Create: `src/lib/storage/s3Client.ts`
- Create: `src/lib/storage/s3Client.test.ts`

**Interfaces:**
- Consumes: `isSafeWebhookUrl` from `@/lib/ssrf`, `applyKeyPrefix`, `isValidObjectKey` from `./paths`
- Produces:
  - `export interface S3ClientConfig { endpoint: string; region: string; bucket: string; keyPrefix?: string | null; forcePathStyle: boolean; accessKeyId: string; secretAccessKey: string; }`
  - `export class S3ClientError extends Error { status: number; code?: string }`
  - `export function validateS3Endpoint(endpoint: string): { ok: true; origin: string; url: URL } | { ok: false; error: string }`
  - `export async function sha256Hex(data: Uint8Array | string): Promise<string>`
  - `export function buildS3RequestUrl(cfg: S3ClientConfig, objectKey: string, queryParams?: Record<string, string>): URL`
  - `export async function signS3Request(params: { method: string; url: URL; region: string; accessKeyId: string; secretAccessKey: string; payloadHash: string; amzDate: string; headers?: Record<string, string> }): Promise<{ headers: Record<string, string>; authorization: string; canonicalRequest: string; stringToSign: string }>`
  - `export async function s3PutObject(cfg: S3ClientConfig, objectKey: string, data: Uint8Array, contentType: string): Promise<{ etag: string | null; sha256: string }>`
  - `export async function s3GetObject(cfg: S3ClientConfig, objectKey: string): Promise<{ data: Uint8Array; contentType: string; contentLength: number; etag: string | null } | null>`
  - `export async function s3HeadObject(cfg: S3ClientConfig, objectKey: string): Promise<{ contentLength: number; contentType: string; etag: string | null } | null>`
  - `export async function s3DeleteObject(cfg: S3ClientConfig, objectKey: string): Promise<void>`
  - `export async function s3ListOne(cfg: S3ClientConfig, prefix?: string): Promise<{ ok: true; status: number }>`

- [ ] **Step 1: Write failing tests `src/lib/storage/s3Client.test.ts`**

Include:
1. Official AWS SigV4 GetObject signature vector check (deterministic `amzDate`, known `accessKeyId`/`secretAccessKey`, exact expected `authorization` hex signature).
2. `validateS3Endpoint` rejects `http://`, `user:pass@`, `localhost`, `127.0.0.1`, `0.0.0.0`, `10.0.0.1`, `169.254.169.254`, `192.168.1.1`; accepts `https://abc.r2.cloudflarestorage.com`, `https://s3.ap-southeast-1.amazonaws.com`.
3. `buildS3RequestUrl` for `forcePathStyle = true` vs `false`, `keyPrefix`, spaces/Unicode RFC 3986 encoding, and sorted query params.
4. Mocked `fetch` tests for `s3PutObject`, `s3GetObject` (`200` & `404 → null`), `s3HeadObject` (`200` & `404 → null`), `s3DeleteObject` (`204` & `404` ok), `s3ListOne`, and error sanitization (secret NEVER appears in thrown `S3ClientError.message`).

- [ ] **Step 2: Run tests to verify failure**

Run: `npx vitest run src/lib/storage/s3Client.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `src/lib/storage/s3Client.ts`**

Use `crypto.subtle` for SHA-256 and HMAC-SHA256, `AbortSignal.timeout(15_000)` (`30_000` for `PUT`), strict RFC 3986 URI encoding (`encodeRfc3986`), canonical headers sorted lowercase, and zero-leak error messages (strip credentials/auth header, cap XML snippet to 240 chars).

- [ ] **Step 4: Run tests to verify pass**

Run: `npx vitest run src/lib/storage/s3Client.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/storage/s3Client.ts src/lib/storage/s3Client.test.ts
git commit -m "feat(storage): add zero-dependency Web Crypto AWS SigV4 S3 client"
```

---

### Task 4: StorageProvider Registry & `StorageRouter`

**Files:**
- Create: `src/lib/storage/providers.ts`
- Create: `src/lib/storage/router.ts`
- Create: `src/lib/storage/router.test.ts`

**Interfaces:**
- Consumes: `@/lib/db`, `@/lib/cache/kv`, `@/lib/r2`, `@/lib/uuidv7`, `./crypto`, `./s3Client`, `./paths`
- Produces:
  - `src/lib/storage/providers.ts`:
    - `export const SYSTEM_R2_STORAGE_ID = "01900000-0000-7000-8000-000000000001";`
    - `export const SYSTEM_R2_SLUG = "cloudflare-r2-default";`
    - `export type StorageProviderKind = "r2_binding" | "s3_compatible";`
    - `export interface StorageProviderRecord { id: string; slug: string; name: string; kind: StorageProviderKind; isSystem: boolean; isDefault: boolean; isActive: boolean; endpoint: string | null; region: string; bucket: string | null; keyPrefix: string | null; forcePathStyle: boolean; accessKeyId: string | null; secretAccessKeyEnc: string | null; lastTestStatus: "ok" | "error" | null; lastTestAt: string | null; lastTestError: string | null; createdAt: string; updatedAt: string; }`
    - `export interface StorageProviderPublic extends Omit<StorageProviderRecord, "accessKeyId" | "secretAccessKeyEnc"> { accessKeyIdMasked: string | null; hasSecret: boolean; assetCount?: number; totalBytes?: number; }`
    - `export function toPublicStorageProvider(row: StorageProviderRecord, stats?: { assetCount: number; totalBytes: number }): StorageProviderPublic`
    - `export async function invalidateStorageProviderCache(): Promise<void>`
    - `export async function listStorageProviders(opts?: { includeStats?: boolean }): Promise<StorageProviderPublic[]>`
    - `export async function listStorageProviderRecords(): Promise<StorageProviderRecord[]>`
    - `export async function getStorageProviderRecordById(id: string): Promise<StorageProviderRecord | null>`
    - `export async function getDefaultStorageProviderRecord(): Promise<StorageProviderRecord>`
    - `export async function createStorageProvider(input: { slug: string; name: string; endpoint: string; region?: string; bucket: string; keyPrefix?: string | null; forcePathStyle?: boolean; accessKeyId: string; secretAccessKey: string; isActive?: boolean }): Promise<StorageProviderPublic>`
    - `export async function updateStorageProvider(id: string, input: { name?: string; endpoint?: string; region?: string; bucket?: string; keyPrefix?: string | null; forcePathStyle?: boolean; accessKeyId?: string; secretAccessKey?: string; isActive?: boolean }): Promise<StorageProviderPublic>`
    - `export async function setDefaultStorageProvider(id: string): Promise<StorageProviderPublic>`
    - `export async function deleteStorageProvider(id: string): Promise<{ ok: true } | { ok: false; status: 404 | 409; error: string }>`
    - `export async function recordProviderTestResult(id: string, status: "ok" | "error", error: string | null): Promise<void>`
  - `src/lib/storage/router.ts`:
    - `export async function putObjectToStorage(storageId: string, objectKey: string, data: Uint8Array, contentType: string): Promise<{ storageId: string; objectKey: string; sizeBytes: number; sha256: string }>`
    - `export async function putObjectToDefault(input: { objectKey: string; data: Uint8Array; contentType: string }): Promise<{ storageId: string; objectKey: string; sizeBytes: number; sha256: string }>`
    - `export async function getObjectByStorage(storageId: string, objectKey: string): Promise<{ data: Uint8Array; contentType: string; contentLength: number } | null>`
    - `export async function headObjectByStorage(storageId: string, objectKey: string): Promise<{ contentLength: number; contentType: string } | null>`
    - `export async function deleteObjectByStorage(storageId: string, objectKey: string): Promise<void>`
    - `export async function testProviderConnection(provider: StorageProviderRecord): Promise<{ ok: true; latencyMs: number } | { ok: false; error: string; latencyMs: number }>`

- [ ] **Step 1: Write failing tests `src/lib/storage/router.test.ts`**

Test:
- `putObjectToDefault` writes to `s3_compatible` default provider and returns `{ storageId, objectKey, sizeBytes, sha256 }`.
- `putObjectToDefault` falls back to `SYSTEM_R2_STORAGE_ID` when DB returns no default.
- `getObjectByStorage` reads from non-default `isActive: false` provider seamlessly.
- `headObjectByStorage` & `deleteObjectByStorage` dispatch properly to both `r2_binding` and `s3_compatible`.
- `testProviderConnection` performs full `PUT → HEAD → GET (byte verify) → DELETE` cycle on `_pintasend_healthcheck/<uuid>.txt` and records test status.
- `toPublicStorageProvider` never exposes `secretAccessKeyEnc` or full `accessKeyId`.
- `setDefaultStorageProvider` clears old default, sets new default, and invalidates cache.
- `deleteStorageProvider` returns `409` for `isSystem`, `isDefault`, or `assetCount > 0`.

- [ ] **Step 2: Run tests to verify failure**

Run: `npx vitest run src/lib/storage/router.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `src/lib/storage/providers.ts` and `src/lib/storage/router.ts`**

Include both in-isolate TTL cache (30s) and KV cache (`platform:storage:providers:v1`, 60s), cleared immediately on `invalidateStorageProviderCache()`. In `providers.ts`, use `isSystem` / `isDefault` / `assetCount` guards and validate `endpoint` via `validateS3Endpoint`. For `setDefaultStorageProvider`, use sequential transaction via Neon client or `BEGIN ... COMMIT` — wait: check `src/lib/db.ts` helper; if `query` uses serverless HTTP pool, use a single atomic CTE SQL statement (`WITH cleared AS (UPDATE "StorageProvider" SET "isDefault" = false, "updatedAt" = NOW() WHERE "isDefault" = true AND id <> $1) UPDATE "StorageProvider" SET "isDefault" = true, "updatedAt" = NOW() WHERE id = $1 AND "isActive" = true RETURNING ...`) so the partial unique index `"StorageProvider_single_default_idx"` is never violated across statements! (Verify Postgres deferred behavior — actually in PostgreSQL `UPDATE ... WHERE` in one CTE still checks unique index at statement end, OR clear first then set second safely inside `try/catch` / Neon transaction via `pool.connect()` if available). Even cleaner: check `src/lib/db.ts` exports before coding.

- [ ] **Step 4: Run tests to verify pass**

Run: `npx vitest run src/lib/storage/router.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/storage/providers.ts src/lib/storage/router.ts src/lib/storage/router.test.ts
git commit -m "feat(storage): add StorageProvider registry and multi-provider StorageRouter"
```

---

### Task 5: Upgrade `src/lib/storage.ts`, OCR Storage, Fingerprint, Pipeline & Retry Runner

**Files:**
- Modify: `src/lib/storage.ts`
- Modify: `src/lib/storage.test.ts`
- Modify: `src/lib/ocr/storage.ts`
- Modify: `src/lib/ocr/storage.test.ts`
- Modify: `src/lib/ocr/fingerprint.ts`
- Modify: `src/lib/ocr/pipeline.ts`
- Modify: `src/lib/ocr/retryQueue.ts`
- Modify: `src/lib/ocr/retryRunner.ts`
- Modify: `src/app/api/ocr/records/[id]/media/route.ts`

**Interfaces:**
- Consumes: `StorageRouter` (`@/lib/storage/router`), `SYSTEM_R2_STORAGE_ID` (`@/lib/storage/providers`), `buildCanonicalObjectKey`, `buildMediaProxyUrl` (`@/lib/storage/paths`)
- Produces:
  - `src/lib/storage.ts`:
    - `MediaAssetRow` adds: `storageId: string`, `objectKey: string`, `legacyKey: string | null`, `sha256: string | null`, `sourceMessageId: string | null`, `mediaUrl: string`
    - `recordMediaAsset` accepts optional `id`, `storageId`, `objectKey`, `legacyKey`, `sha256`, `sourceMessageId` and returns `Promise<{ id: string; storageId: string; objectKey: string; mediaUrl: string }>`
    - `getMediaAssetById(assetId: string): Promise<MediaAssetRow | null>`
    - `findMediaAssetBySourceMessage(tenantId: string, sourceMessageId: string): Promise<MediaAssetRow | null>`
    - `resolveMediaAssetByKey(key: string): Promise<MediaAssetRow | null>` (checks `objectKey` → `r2Key` → `legacyKey`)
    - `deleteMediaAsset` & `cleanupOldMedia` call `deleteObjectByStorage(row.storageId ?? SYSTEM_R2_STORAGE_ID, row.objectKey ?? row.r2Key)`
  - `src/lib/ocr/storage.ts`:
    - `putOcrBinary` returns `{ mediaAssetId: string | null; storageId: string | null; r2Key: string | null; skippedReason: OcrStorageSkipReason | null }` using `buildCanonicalObjectKey({ module: "ocr", ... })` and `putObjectToDefault`
    - `getOcrBinary(ref: string | { mediaAssetId?: string | null; storageId?: string | null; r2Key?: string | null })` resolves via `MediaAsset` → `StorageRouter.getObjectByStorage`
    - `deleteOcrBinary(ref: string | { storageId?: string | null; r2Key?: string | null })`

- [ ] **Step 1: Update unit tests (`src/lib/storage.test.ts` and `src/lib/ocr/storage.test.ts`)**

Add tests for `getMediaAssetById`, `resolveMediaAssetByKey` (priority `objectKey` → `r2Key` → `legacyKey`), `findMediaAssetBySourceMessage`, `deleteMediaAsset` routing through `deleteObjectByStorage`, and `putOcrBinary`/`getOcrBinary` routing through `StorageRouter` with canonical `tenants/<tenantId>/ocr/<YYYY-MM>/<sha12>-<recordId>.<ext>` key and returning `{ mediaAssetId, storageId, r2Key }`.

- [ ] **Step 2: Run tests to verify failure**

Run: `npx vitest run src/lib/storage.test.ts src/lib/ocr/storage.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement upgrades across `storage.ts`, `ocr/storage.ts`, `ocr/fingerprint.ts`, `ocr/pipeline.ts`, `ocr/retryQueue.ts`, `ocr/retryRunner.ts`, and `api/ocr/records/[id]/media/route.ts`**

Keep `ocr/storage.ts` backward-compatible when callers pass a string `r2Key` while passing `{ mediaAssetId, storageId, r2Key }` wherever available (`pipeline.ts`, `retryRunner.ts`, `records/[id]/media/route.ts`). Persist `mediaAssetId` & `storageId` into `OcrFingerprint` and `OcrRetryJob`.

- [ ] **Step 4: Run tests to verify pass**

Run: `npx vitest run src/lib/storage.test.ts src/lib/ocr/`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/storage.ts src/lib/storage.test.ts src/lib/ocr/storage.ts src/lib/ocr/storage.test.ts src/lib/ocr/fingerprint.ts src/lib/ocr/pipeline.ts src/lib/ocr/retryQueue.ts src/lib/ocr/retryRunner.ts "src/app/api/ocr/records/[id]/media/route.ts"
git commit -m "feat(storage): route MediaAsset and OCR media through StorageRouter"
```

---

### Task 6: Opaque Media Proxy Routes (`/api/media/a/[assetId]` & Legacy Fallback)

**Files:**
- Create: `src/app/api/media/a/[assetId]/route.ts`
- Create: `src/app/api/media/a/[assetId]/route.test.ts`
- Modify: `src/app/api/media/[...key]/route.ts`
- Create: `src/app/api/media/[...key]/route.test.ts`

**Interfaces:**
- Consumes: `getMediaAssetById`, `resolveMediaAssetByKey` (`@/lib/storage`), `getObjectByStorage` (`@/lib/storage/router`), `getMediaObject` (`@/lib/r2`)
- Produces:
  - `GET /api/media/a/[assetId]` (supports `?download=1&filename=...`, returns `404` on invalid UUID or missing asset/object, NEVER leaks provider/bucket/endpoint/tenantId)
  - `GET /api/media/[...key]` (checks `resolveMediaAssetByKey` → `getObjectByStorage`, falls back to `getMediaObject` only if no DB row exists)

- [ ] **Step 1: Write failing tests for both media proxy routes**

Cover: valid UUID serving from non-default S3 provider, `?download=1&filename=...` header injection sanitization, invalid UUID `404`, missing asset `404`, zero provider leakage in headers, legacy key resolution via `legacyKey`, and final R2 fallback for pre-table objects.

- [ ] **Step 2: Run tests to verify failure**

Run: `npx vitest run "src/app/api/media/a/[assetId]/route.test.ts" "src/app/api/media/[...key]/route.test.ts"`
Expected: FAIL.

- [ ] **Step 3: Implement both routes**

Validate UUID format `/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i` in `/api/media/a/[assetId]/route.ts`. Keep headers: `content-type`, `cache-control: public, max-age=31536000, immutable`, `x-content-type-options: nosniff`, and optional `content-disposition`.

- [ ] **Step 4: Run tests to verify pass**

Run: `npx vitest run "src/app/api/media/a/[assetId]/route.test.ts" "src/app/api/media/[...key]/route.test.ts"`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add "src/app/api/media/a/[assetId]/route.ts" "src/app/api/media/a/[assetId]/route.test.ts" "src/app/api/media/[...key]/route.ts" "src/app/api/media/[...key]/route.test.ts"
git commit -m "feat(storage): add opaque /api/media/a/[assetId] proxy and legacy key fallback"
```

---

### Task 7: Upload Paths, Auto-Save Lightbox Preview (`image/*`), and Tenant `StoragePanel`

**Files:**
- Modify: `src/lib/sendMessage.ts`
- Modify: `src/lib/sendMessage.test.ts`
- Modify: `src/app/api/inbox/attachments/route.ts`
- Modify: `src/app/api/inbox/conversations/[id]/messages/[messageId]/media/route.ts`
- Modify: `src/app/api/inbox/conversations/[id]/messages/[messageId]/media/route.test.ts`
- Modify: `src/components/inbox/MediaLightbox.tsx`
- Modify: `src/components/inbox/ChatThread.tsx`
- Modify: `src/lib/inbox/mediaDownload.ts`
- Modify: `src/components/dashboard/StoragePanel.tsx`

**Interfaces:**
- Consumes: `buildCanonicalObjectKey`, `buildMediaProxyUrl` (`@/lib/storage/paths`), `putObjectToDefault`, `getObjectByStorage` (`@/lib/storage/router`), `findMediaAssetBySourceMessage`, `resolveMediaAssetByKey`, `recordMediaAsset` (`@/lib/storage`)
- Produces:
  - `POST /api/inbox/conversations/[id]/messages/[messageId]/media` accepts optional JSON body `{ auto?: boolean }`:
    - Idempotent dedup via `findMediaAssetBySourceMessage(conv.tenantId, msg.id)` and `msg.mediaUrl?.startsWith("/api/media/")`.
    - When `auto: true`: checks image MIME/`type` (`image/*`, `image`, `sticker`), soft-skips non-image (`200 { ok: true, skipped: true, reason: "not_image" }`), quota exceeded (`200 { ok: true, skipped: true, reason: "quota_exceeded" }`), and storage errors (`200 { ok: true, skipped: true, reason: "storage_error" }`). Saves with `source: "inbox_preview"`.
    - When `auto: false` (manual): preserves HTTP `413` on quota exceeded and saves with `source: "inbox_download"`.
    - Updates `MessageLog.mediaUrl = "/api/media/a/<assetId>"` where `mediaUrl IS NULL`.
  - `MediaLightbox` auto-triggers `saveMediaToAccountStorage(activeItem.saveToStorageUrl, { auto: true })` once per item ID when opened on an unarchived `image/*` item, invoking `onMediaArchived?.(id, mediaUrl)`.
  - `StoragePanel.tsx` uses `/api/media/a/${asset.id}` for preview & download URLs (never exposing raw provider/bucket info).

- [ ] **Step 1: Update route & sendMessage tests**

Add tests for:
- `sendMessage.ts` storing outbound media under `tenants/<tenantId>/send/<YYYY-MM>/<assetId>-<filename>` via `putObjectToDefault` and serving opaque URL.
- `POST /api/inbox/conversations/[id]/messages/[messageId]/media` with `{ auto: true }`:
  - image saved → `201` with `mediaUrl: "/api/media/a/<assetId>"`, `source: "inbox_preview"`.
  - non-image (`video/mp4`) → `200 { ok: true, skipped: true, reason: "not_image" }`.
  - quota exceeded → `200 { ok: true, skipped: true, reason: "quota_exceeded" }`.
  - second call (already archived by `sourceMessageId`) → `200 { ok: true, alreadySaved: true }`.
  - manual (`auto: false`) quota exceeded → `413`.

- [ ] **Step 2: Run tests to verify failure**

Run: `npx vitest run src/lib/sendMessage.test.ts "src/app/api/inbox/conversations/[id]/messages/[messageId]/media/route.test.ts"`
Expected: FAIL.

- [ ] **Step 3: Implement backend & frontend updates**

1. Update `src/lib/sendMessage.ts` and `src/app/api/inbox/attachments/route.ts` to generate `assetId = uuidv7()`, build canonical key (`send` / `attachments`), call `putObjectToDefault`, call `recordMediaAsset` with `{ id: assetId, storageId, objectKey, sha256 }`, and emit `/api/media/a/${assetId}`.
2. Update `src/app/api/inbox/conversations/[id]/messages/[messageId]/media/route.ts` (`POST` supports `{ auto?: boolean }`, dedup by `sourceMessageId`, canonical `inbox` key, `putObjectToDefault`, opaque URL).
3. Update `src/lib/inbox/mediaDownload.ts`: extend `saveMediaToAccountStorage(url, opts?: { auto?: boolean })` to send JSON `{ auto }` and return `{ ok, skipped?, reason?, alreadySaved?, assetId?, mediaUrl?, displayPath?, error? }`.
4. Update `src/components/inbox/MediaLightbox.tsx` and `src/components/inbox/ChatThread.tsx`: trigger auto-save on opening unarchived `image/*` items (guarded by a `Set<string>` ref), update local message state via `onMediaArchived`.
5. Update `src/components/dashboard/StoragePanel.tsx`: switch preview/download URLs to `/api/media/a/${asset.id}` (keep folder badge human-readable, strip tenantId prefix cleanly).

- [ ] **Step 4: Run tests to verify pass**

Run: `npx vitest run src/lib/sendMessage.test.ts "src/app/api/inbox/conversations/[id]/messages/[messageId]/media/route.test.ts" src/lib/inbox/mediaDownload.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/sendMessage.ts src/lib/sendMessage.test.ts src/app/api/inbox/attachments/route.ts "src/app/api/inbox/conversations/[id]/messages/[messageId]/media/route.ts" "src/app/api/inbox/conversations/[id]/messages/[messageId]/media/route.test.ts" src/components/inbox/MediaLightbox.tsx src/components/inbox/ChatThread.tsx src/lib/inbox/mediaDownload.ts src/components/dashboard/StoragePanel.tsx
git commit -m "feat(storage): canonical uploads, Lightbox image auto-save, and opaque StoragePanel URLs"
```

---

### Task 8: Chunked Batch Migration Engine (`copy → verify → flip → cleanup_source`)

**Files:**
- Create: `src/lib/storage/migration.ts`
- Create: `src/lib/storage/migration.test.ts`

**Interfaces:**
- Consumes: `@/lib/db`, `@/lib/uuidv7`, `./providers`, `./router`, `./paths`
- Produces:
  - `export const MIGRATION_BATCH_MAX_ITEMS = 10;`
  - `export const MIGRATION_BATCH_MAX_BYTES = 20 * 1024 * 1024;`
  - `export const CLEANUP_BATCH_MAX_ITEMS = 25;`
  - `export async function listStorageMigrationJobs(limit?: number): Promise<StorageMigrationJobRow[]>`
  - `export async function getStorageMigrationJobDetail(jobId: string): Promise<{ job: StorageMigrationJobRow; failedItems: StorageMigrationItemRow[]; copiedPendingCleanupCount: number } | null>`
  - `export async function createStorageMigrationJob(input: { sourceStorageId: string; targetStorageId: string; filterTenantId?: string | null; normalizeKeys?: boolean; createdByUserId?: string | null }): Promise<StorageMigrationJobRow>`
  - `export async function runStorageMigrationStep(jobId: string): Promise<{ job: StorageMigrationJobRow; processed: number; copied: number; skipped: number; failed: number; done: boolean }>`
  - `export async function runNextPendingStorageMigrationStep(): Promise<{ ran: boolean; jobId?: string; result?: Awaited<ReturnType<typeof runStorageMigrationStep>> }>`
  - `export async function performStorageMigrationAction(jobId: string, action: "pause" | "resume" | "cancel" | "retry_failed" | "cleanup_source"): Promise<...>`

- [ ] **Step 1: Write failing tests `src/lib/storage/migration.test.ts`**

Test:
- Job creation validates `source !== target`, target active, snapshots matching `MediaAsset` rows into `StorageMigrationItem`.
- `runStorageMigrationStep` claims atomic lease (`lockedUntil`), copies binary, verifies `headObjectByStorage` `contentLength === data.byteLength`, updates `MediaAsset` pointer (`storageId`, `objectKey`, `legacyKey`, `r2Key`, `sha256`), marks item `copied`, releases lease, finishes job as `completed` or `completed_with_errors`.
- Skips asset deleted mid-migration or already on `targetStorageId`.
- Handles `404` on source as item `failed` (`source_not_found`) without aborting other items.
- Respects `MIGRATION_BATCH_MAX_BYTES` early stop after processing at least 1 item.
- `cleanup_source` rejects with `409` if status !== `completed` or `failedCount > 0` or already cleaned; otherwise verifies target `HEAD` exists, deletes source objects in chunks of 25, returns `{ deletedCount, remainingToClean, sourceCleanedAt }`, and sets `sourceCleanedAt` once `remainingToClean === 0`.

- [ ] **Step 2: Run tests to verify failure**

Run: `npx vitest run src/lib/storage/migration.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `src/lib/storage/migration.ts`**

Use `resolveModuleFromSource` + `buildCanonicalObjectKey` when `normalizeKeys = true`, preserving `legacyKey = COALESCE("legacyKey", "r2Key")` during the flip update. Guarantee lease release in `finally`.

- [ ] **Step 4: Run tests to verify pass**

Run: `npx vitest run src/lib/storage/migration.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/storage/migration.ts src/lib/storage/migration.test.ts
git commit -m "feat(storage): add chunked copy-verify-flip batch migration engine"
```

---

### Task 9: Platform Storage APIs & Internal Migrate Endpoint

**Files:**
- Create: `src/app/api/platform/storage/_auth.ts`
- Create: `src/app/api/platform/storage/providers/route.ts`
- Create: `src/app/api/platform/storage/providers/[id]/route.ts`
- Create: `src/app/api/platform/storage/providers/[id]/test/route.ts`
- Create: `src/app/api/platform/storage/providers/[id]/set-default/route.ts`
- Create: `src/app/api/platform/storage/migrations/route.ts`
- Create: `src/app/api/platform/storage/migrations/[id]/route.ts`
- Create: `src/app/api/platform/storage/migrations/[id]/step/route.ts`
- Create: `src/app/api/platform/storage/migrations/[id]/action/route.ts`
- Create: `src/app/api/internal/storage/migrate/route.ts`
- Create: `src/app/api/platform/storage/storage.routes.test.ts`

**Interfaces:**
- Consumes: `@/lib/auth`, `@/lib/abac`, `@/lib/audit`, `@/lib/storage/providers`, `@/lib/storage/router`, `@/lib/storage/migration`
- Produces: all platform REST APIs documented in Spec §8.1 + `POST /api/internal/storage/migrate` (`x-cron-secret`).

- [ ] **Step 1: Write failing tests `src/app/api/platform/storage/storage.routes.test.ts`**

Test: `401` unauthenticated, `403` non-platform_admin, Zod validation (`400`), SSRF endpoint rejection (`400`), secret masking on `GET`, `409` deleting system/default/non-empty provider, `set-default` success + audit call, migration creation + step + action guard, and `x-cron-secret` guard on `/api/internal/storage/migrate`.

- [ ] **Step 2: Run tests to verify failure**

Run: `npx vitest run src/app/api/platform/storage/storage.routes.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement all API route handlers**

Reuse `parsePrincipal`, `isPlatformAdmin`, `unauthorized`, `forbidden` in `_auth.ts`. Use `zod` for payload validation. Audit every mutation (`storage_provider.create`, `storage_provider.update`, `storage_provider.delete`, `storage_provider.set_default`, `storage_provider.test`, `storage_migration.create`, `storage_migration.action`).

- [ ] **Step 4: Run tests to verify pass**

Run: `npx vitest run src/app/api/platform/storage/storage.routes.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/app/api/platform/storage/ src/app/api/internal/storage/migrate/route.ts
git commit -m "feat(storage): add platform storage provider, migration, and internal cron APIs"
```

---

### Task 10: Superadmin Storage Dashboard UI (`/platform/storage`)

**Files:**
- Create: `src/components/platform/storage/StorageProvidersTab.tsx`
- Create: `src/components/platform/storage/StorageMigrationsTab.tsx`
- Create: `src/components/platform/storage/StorageManagementClient.tsx`
- Create: `src/app/platform/storage/page.tsx`
- Modify: `src/components/platform/PlatformSidebar.tsx`

**Interfaces:**
- Consumes: `/api/platform/storage/providers/**`, `/api/platform/storage/migrations/**`, UI primitives (`@/components/ui/Button`, `Badge`, `ConfirmDialog`), `formatBytes` / `formatDateTime` (`@/lib/format`), `notify` (`@/lib/notify`)
- Produces: `/platform/storage` page linked under `Sistem` group in `PlatformSidebar`.

- [ ] **Step 1: Add `Storage` item to `src/components/platform/PlatformSidebar.tsx`**

Import `HardDrives` from `@phosphor-icons/react` and add `{ href: "/platform/storage", label: "Storage", icon: HardDrives, group: "sistem" }` before `Pengaturan`.

- [ ] **Step 2: Create `StorageProvidersTab.tsx`**

Features:
- Summary cards: Default aktif, total provider aktif, total aset tersimpan, total pemakaian.
- Table of providers showing badge (`Default`, `System R2`, `Aktif`/`Nonaktif`), `assetCount`, `formatBytes(totalBytes)`, `lastTestStatus` + `lastTestAt`, actions (`Test`, `Jadikan Default`, `Edit`, `Aktif/Nonaktif`, `Hapus`).
- Modal form add/edit S3 with quick presets (AWS S3, Cloudflare R2 S3 API, MinIO, Wasabi, Backblaze B2, DigitalOcean Spaces, Custom), endpoint, region, bucket, keyPrefix, forcePathStyle toggle, accessKeyId, secretAccessKey (masked, optional on edit).
- Clean light-mode styling (`bg-surface`, `bg-surface-2`, `border-line`, `text-fg`, `text-fg-muted`, `-50`/`-800` status pills).

- [ ] **Step 3: Create `StorageMigrationsTab.tsx`**

Features:
- Form to create migration job: Source provider select, Target provider select (defaults to active default), optional Tenant ID filter input, checkbox `Rapikan struktur folder kanonis`.
- Job list with status badge, progress bar (`copied + skipped + failed` / `totalCount`), `formatBytes(copiedBytes)`.
- Active loop runner: pressing `Jalankan` / `Lanjutkan` loops `POST /api/platform/storage/migrations/[id]/step` until `done` or paused (stop ref for instant pause).
- Actions: `Jeda`, `Batalkan`, `Retry Gagal` (when `failedCount > 0`), expandable failed items error list, and explicit `Bersihkan File Sumber` button (enabled ONLY when `status === "completed" && failedCount === 0 && !sourceCleanedAt`, behind `ConfirmDialog`, looping `cleanup_source` until `remainingToClean === 0`).

- [ ] **Step 4: Create `StorageManagementClient.tsx` and `src/app/platform/storage/page.tsx`**

Two clean tabs (`Provider S3` | `Migrasi Batch`) sharing refresh coordination.

- [ ] **Step 5: Run targeted lint + full storage test suite**

Run: `npx eslint src/components/platform/storage/ src/components/platform/PlatformSidebar.tsx src/app/platform/storage/page.tsx; npx vitest run src/lib/storage/ src/lib/storage.test.ts src/lib/ocr/storage.test.ts src/app/api/platform/storage/ src/app/api/media/`
Expected: 0 lint errors and all tests PASS.

- [ ] **Step 6: Commit**

```bash
git add src/components/platform/storage/ src/components/platform/PlatformSidebar.tsx src/app/platform/storage/page.tsx
git commit -m "feat(storage): add /platform/storage superadmin UI for S3 providers and batch migration"
```

---

## Plan Self-Review

1. **Spec coverage:**
   - Schema (`StorageProvider`, `MediaAsset` cols, `StorageMigrationJob`, `StorageMigrationItem`, `OcrFingerprint`, `OcrRetryJob`, seed `SYSTEM_R2_STORAGE_ID`) → Task 1.
   - Canonical multi-tenant paths + `keyPrefix` + `buildMediaProxyUrl` + crypto → Task 2.
   - Zero-dep Web Crypto SigV4 S3 client + SSRF guard → Task 3.
   - Provider registry + `StorageRouter` + cache invalidation + `testProviderConnection` → Task 4.
   - `storage.ts` + OCR storage/fingerprint/pipeline/retryRunner → Task 5.
   - Opaque `/api/media/a/[assetId]` + legacy `/api/media/[...key]` fallback → Task 6.
   - `sendMessage`, `attachments`, `POST .../media` (`auto: true` soft-skip + idempotent), `MediaLightbox` + `ChatThread` auto-save, `StoragePanel` opaque URLs → Task 7.
   - Batch migration engine (`copy → verify → flip → explicit cleanup_source`, atomic lease) → Task 8.
   - Platform REST APIs + RBAC + audit + `/api/internal/storage/migrate` → Task 9.
   - `/platform/storage` UI + `PlatformSidebar` link → Task 10.
2. **Placeholders:** None — every task includes exact file paths, concrete interfaces, explicit verification commands, and commit messages.
3. **Type consistency:** `SYSTEM_R2_STORAGE_ID`, `StorageModule`, `S3ClientConfig`, `StorageProviderRecord`, `StorageProviderPublic`, `putObjectToDefault`, `getObjectByStorage`, `headObjectByStorage`, `deleteObjectByStorage`, `buildCanonicalObjectKey`, `buildMediaProxyUrl`, `recordMediaAsset`, `resolveMediaAssetByKey`, `findMediaAssetBySourceMessage`, and `runStorageMigrationStep` match consistently across all 10 tasks.
