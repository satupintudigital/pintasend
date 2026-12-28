-- Pipeline OCR 3-Tahap: konfigurasi per tenant & fingerprint audit 90 hari.
-- Idempoten: aman dijalankan ulang.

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
