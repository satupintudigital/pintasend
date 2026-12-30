CREATE TABLE IF NOT EXISTS "OutreachActiveGate" (
  "tenantId"            TEXT NOT NULL,
  "contactId"           TEXT NOT NULL,
  "noResponseCount"     INTEGER NOT NULL DEFAULT 0,
  "lastOutreachSentAt"  TEXT,
  "outreachPausedUntil" TEXT,
  "updatedAt"           TEXT NOT NULL,
  PRIMARY KEY ("tenantId", "contactId")
);

CREATE INDEX IF NOT EXISTS "idx_oag_paused"
  ON "OutreachActiveGate" ("tenantId", "outreachPausedUntil")
  WHERE "outreachPausedUntil" IS NOT NULL;
