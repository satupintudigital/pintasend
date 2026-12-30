-- Fase 1: RAG D1 + KV (Int8) & FAQ Instan 0 Kredit (PINTSEND_CHAT_DB)
-- Mirror juga ke prisma/d1-chat-schema.sql.

CREATE TABLE IF NOT EXISTS "KnowledgeVector" (
  "entryId"            TEXT PRIMARY KEY,
  "tenantId"           TEXT NOT NULL,
  "title"              TEXT NOT NULL,
  "category"           TEXT NOT NULL DEFAULT 'Umum',
  "content"            TEXT NOT NULL,
  "keywords"           TEXT NOT NULL DEFAULT '',
  "sampleQuestions"    TEXT NOT NULL DEFAULT '',
  "directReplyEnabled" INTEGER NOT NULL DEFAULT 0,
  "isActive"           INTEGER NOT NULL DEFAULT 1,
  "embeddingModel"     TEXT NOT NULL,
  "dims"               INTEGER NOT NULL DEFAULT 768,
  "embeddingI8"        BLOB NOT NULL,
  "scaleF32"           REAL NOT NULL,
  "contentHash"        TEXT NOT NULL,
  "updatedAt"          TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS "idx_kbvec_tenant_active"
  ON "KnowledgeVector" ("tenantId", "isActive");

CREATE TABLE IF NOT EXISTS "RagIndexJob" (
  "id"          TEXT PRIMARY KEY,
  "tenantId"    TEXT NOT NULL,
  "sourceType"  TEXT NOT NULL,
  "sourceId"    TEXT NOT NULL,
  "status"      TEXT NOT NULL DEFAULT 'pending',
  "attempts"    INTEGER NOT NULL DEFAULT 0,
  "maxAttempts" INTEGER NOT NULL DEFAULT 5,
  "nextRunAt"   TEXT NOT NULL,
  "lastError"   TEXT,
  "createdAt"   TEXT NOT NULL,
  "updatedAt"   TEXT NOT NULL,
  UNIQUE("tenantId", "sourceType", "sourceId")
);

CREATE INDEX IF NOT EXISTS "idx_ragjob_due"
  ON "RagIndexJob" ("status", "nextRunAt");
