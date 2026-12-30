CREATE TABLE IF NOT EXISTS "TenantOutreachSettings" (
  "tenantId"      TEXT PRIMARY KEY REFERENCES "Tenant"(id) ON DELETE CASCADE,
  "enabled"       BOOLEAN NOT NULL DEFAULT true,
  "maxNoResponse" INTEGER NOT NULL DEFAULT 2,
  "cooldownDays"  INTEGER NOT NULL DEFAULT 30,
  "minGapHours"   INTEGER NOT NULL DEFAULT 24,
  "updatedAt"     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "ContactOutreachState" (
  "id"                    TEXT PRIMARY KEY,
  "tenantId"              TEXT NOT NULL REFERENCES "Tenant"(id) ON DELETE CASCADE,
  "contactId"             TEXT NOT NULL REFERENCES "Contact"(id) ON DELETE CASCADE,
  "noResponseCount"       INTEGER NOT NULL DEFAULT 0,
  "lastOutreachSentAt"    TIMESTAMPTZ,
  "outreachPausedUntil"   TIMESTAMPTZ,
  "lastFlagReason"        TEXT,
  "lastContactResponseAt" TIMESTAMPTZ,
  "updatedAt"             TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT "ContactOutreachState_contactId_key" UNIQUE ("contactId"),
  CONSTRAINT "ContactOutreachState_tenantId_contactId_key" UNIQUE ("tenantId", "contactId")
);

CREATE INDEX IF NOT EXISTS "idx_cos_paused"
  ON "ContactOutreachState" ("tenantId", "outreachPausedUntil")
  WHERE "outreachPausedUntil" IS NOT NULL;

ALTER TABLE "PollDispatch"
  ADD COLUMN IF NOT EXISTS "contactId" TEXT;
