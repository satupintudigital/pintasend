CREATE TABLE IF NOT EXISTS "NotificationTemplate" (
  "id" TEXT PRIMARY KEY,
  "tenantId" TEXT NOT NULL REFERENCES "Tenant"("id") ON DELETE CASCADE,
  "slug" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "presetKey" TEXT NOT NULL DEFAULT 'custom',
  "category" TEXT NOT NULL DEFAULT 'alert',
  "bodyTemplate" TEXT NOT NULL,
  "variablesJson" TEXT NOT NULL DEFAULT '[]',
  "targetMode" TEXT NOT NULL DEFAULT 'number',
  "defaultTarget" TEXT,
  "defaultDeviceId" TEXT REFERENCES "Device"("id") ON DELETE SET NULL,
  "mentionsJson" TEXT NOT NULL DEFAULT '[]',
  "isSensitive" BOOLEAN NOT NULL DEFAULT FALSE,
  "aiFollowUpEnabled" BOOLEAN NOT NULL DEFAULT FALSE,
  "aiPersonaId" TEXT,
  "aiContextTemplate" TEXT,
  "webhookTokenHash" TEXT NOT NULL,
  "webhookTokenPrefix" TEXT NOT NULL,
  "isActive" BOOLEAN NOT NULL DEFAULT TRUE,
  "lastTriggeredAt" TIMESTAMPTZ,
  "triggerCount" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS "NotificationTemplate_tenantId_slug_key"
  ON "NotificationTemplate"("tenantId", "slug");
CREATE UNIQUE INDEX IF NOT EXISTS "NotificationTemplate_webhookTokenHash_key"
  ON "NotificationTemplate"("webhookTokenHash");
CREATE INDEX IF NOT EXISTS "NotificationTemplate_tenantId_isActive_idx"
  ON "NotificationTemplate"("tenantId", "isActive");
