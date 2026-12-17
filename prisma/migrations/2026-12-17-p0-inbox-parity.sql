CREATE TABLE IF NOT EXISTS "TenantBusinessHours" (
  "tenantId" TEXT NOT NULL PRIMARY KEY REFERENCES "Tenant"("id") ON DELETE CASCADE,
  "timezone" TEXT NOT NULL DEFAULT 'Asia/Jakarta',
  "scheduleJson" TEXT NOT NULL DEFAULT '{}',
  "greetingMessage" TEXT NOT NULL DEFAULT '',
  "offHoursMessage" TEXT NOT NULL DEFAULT '',
  "isEnabled" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "SlaPolicy" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "tenantId" TEXT NOT NULL UNIQUE REFERENCES "Tenant"("id") ON DELETE CASCADE,
  "name" TEXT NOT NULL DEFAULT 'Default SLA',
  "firstResponseTargetMin" INTEGER NOT NULL DEFAULT 5,
  "resolutionTargetMin" INTEGER NOT NULL DEFAULT 60,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "TeamChannelMapping" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "tenantId" TEXT NOT NULL REFERENCES "Tenant"("id") ON DELETE CASCADE,
  "teamId" TEXT NOT NULL REFERENCES "Team"("id") ON DELETE CASCADE,
  "channelAccountId" TEXT NOT NULL,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE ("tenantId", "channelAccountId")
);

CREATE INDEX IF NOT EXISTS "TeamChannelMapping_tenant_team_idx"
  ON "TeamChannelMapping"("tenantId", "teamId");

CREATE TABLE IF NOT EXISTS "CsatResponse" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "tenantId" TEXT NOT NULL REFERENCES "Tenant"("id") ON DELETE CASCADE,
  "conversationId" TEXT NOT NULL UNIQUE,
  "agentId" TEXT,
  "rating" INTEGER NOT NULL,
  "comment" TEXT,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS "CsatResponse_tenant_created_idx"
  ON "CsatResponse"("tenantId", "createdAt" DESC);
