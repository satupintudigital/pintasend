ALTER TABLE "Contact" ALTER COLUMN "chatId" DROP NOT NULL;

ALTER TABLE "User"
  ADD COLUMN IF NOT EXISTS "inboxScope" TEXT NOT NULL DEFAULT 'all',
  ADD COLUMN IF NOT EXISTS "maxConcurrentChats" INTEGER NOT NULL DEFAULT 10,
  ADD COLUMN IF NOT EXISTS "availability" TEXT NOT NULL DEFAULT 'offline';

ALTER TABLE "MessageLog"
  ADD COLUMN IF NOT EXISTS "conversationId" TEXT,
  ADD COLUMN IF NOT EXISTS "channelAccountId" TEXT,
  ADD COLUMN IF NOT EXISTS "senderType" TEXT,
  ADD COLUMN IF NOT EXISTS "senderUserId" TEXT,
  ADD COLUMN IF NOT EXISTS "isInternalNote" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "externalMessageId" TEXT;

CREATE TABLE IF NOT EXISTS "ChannelAccount" (
  "id" TEXT PRIMARY KEY,
  "tenantId" TEXT NOT NULL REFERENCES "Tenant"("id") ON DELETE CASCADE,
  "type" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "externalId" TEXT NOT NULL,
  "deviceId" TEXT,
  "credentialsEnc" TEXT,
  "configJson" TEXT NOT NULL DEFAULT '{}',
  "status" TEXT NOT NULL DEFAULT 'active',
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE ("tenantId", "type", "externalId")
);
CREATE INDEX IF NOT EXISTS "ChannelAccount_tenantId_status_idx" ON "ChannelAccount"("tenantId", "status");

CREATE TABLE IF NOT EXISTS "ContactIdentity" (
  "id" TEXT PRIMARY KEY,
  "tenantId" TEXT NOT NULL,
  "contactId" TEXT NOT NULL REFERENCES "Contact"("id") ON DELETE CASCADE,
  "channelType" TEXT NOT NULL,
  "externalUserId" TEXT NOT NULL,
  "displayName" TEXT,
  "avatarUrl" TEXT,
  "metadataJson" TEXT NOT NULL DEFAULT '{}',
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE ("tenantId", "channelType", "externalUserId")
);
CREATE INDEX IF NOT EXISTS "ContactIdentity_contactId_idx" ON "ContactIdentity"("contactId");

CREATE TABLE IF NOT EXISTS "Team" (
  "id" TEXT PRIMARY KEY,
  "tenantId" TEXT NOT NULL REFERENCES "Tenant"("id") ON DELETE CASCADE,
  "name" TEXT NOT NULL,
  "routingStrategy" TEXT NOT NULL DEFAULT 'manual',
  "lastAssignedUserId" TEXT,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE ("tenantId", "name")
);

CREATE TABLE IF NOT EXISTS "TeamMember" (
  "id" TEXT PRIMARY KEY,
  "teamId" TEXT NOT NULL REFERENCES "Team"("id") ON DELETE CASCADE,
  "userId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE ("teamId", "userId")
);

CREATE TABLE IF NOT EXISTS "Conversation" (
  "id" TEXT PRIMARY KEY,
  "tenantId" TEXT NOT NULL REFERENCES "Tenant"("id") ON DELETE CASCADE,
  "channelAccountId" TEXT NOT NULL REFERENCES "ChannelAccount"("id") ON DELETE CASCADE,
  "contactId" TEXT NOT NULL REFERENCES "Contact"("id") ON DELETE CASCADE,
  "externalThreadId" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'open',
  "priority" TEXT NOT NULL DEFAULT 'normal',
  "assignedAgentId" TEXT,
  "teamId" TEXT REFERENCES "Team"("id") ON DELETE SET NULL,
  "unreadCount" INTEGER NOT NULL DEFAULT 0,
  "botPaused" BOOLEAN NOT NULL DEFAULT false,
  "lastMessageAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "lastMessagePreview" TEXT NOT NULL DEFAULT '',
  "lastDirection" TEXT NOT NULL DEFAULT 'incoming',
  "firstResponseAt" TIMESTAMPTZ,
  "resolvedAt" TIMESTAMPTZ,
  "snoozedUntil" TIMESTAMPTZ,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS "Conversation_tenant_status_lastMsg_idx" ON "Conversation"("tenantId", "status", "lastMessageAt" DESC);
CREATE INDEX IF NOT EXISTS "Conversation_tenant_agent_status_idx" ON "Conversation"("tenantId", "assignedAgentId", "status");
CREATE UNIQUE INDEX IF NOT EXISTS "Conversation_active_thread_uidx"
  ON "Conversation"("tenantId", "channelAccountId", "externalThreadId")
  WHERE "status" IN ('open', 'pending', 'snoozed');

CREATE TABLE IF NOT EXISTS "ConversationEvent" (
  "id" TEXT PRIMARY KEY,
  "tenantId" TEXT NOT NULL,
  "conversationId" TEXT NOT NULL REFERENCES "Conversation"("id") ON DELETE CASCADE,
  "actorUserId" TEXT,
  "eventType" TEXT NOT NULL,
  "metaJson" TEXT NOT NULL DEFAULT '{}',
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS "ConversationEvent_conv_created_idx" ON "ConversationEvent"("conversationId", "createdAt");

CREATE TABLE IF NOT EXISTS "CannedResponse" (
  "id" TEXT PRIMARY KEY,
  "tenantId" TEXT NOT NULL REFERENCES "Tenant"("id") ON DELETE CASCADE,
  "shortcut" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "body" TEXT NOT NULL,
  "channelTypesJson" TEXT NOT NULL DEFAULT '[]',
  "createdBy" TEXT,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE ("tenantId", "shortcut")
);

CREATE TABLE IF NOT EXISTS "LivechatWidget" (
  "id" TEXT PRIMARY KEY,
  "tenantId" TEXT NOT NULL,
  "channelAccountId" TEXT NOT NULL UNIQUE REFERENCES "ChannelAccount"("id") ON DELETE CASCADE,
  "widgetKey" TEXT NOT NULL UNIQUE,
  "allowedDomainsJson" TEXT NOT NULL DEFAULT '[]',
  "themeJson" TEXT NOT NULL DEFAULT '{}',
  "preChatFormJson" TEXT NOT NULL DEFAULT '{"enabled":true,"fields":["name","phone"]}',
  "businessHoursJson" TEXT NOT NULL DEFAULT '{}',
  "offlineMessage" TEXT NOT NULL DEFAULT 'Tim kami sedang offline. Tinggalkan pesan Anda.',
  "identitySecret" TEXT,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS "LivechatWidget_tenantId_idx" ON "LivechatWidget"("tenantId");

CREATE INDEX IF NOT EXISTS "MessageLog_conversationId_createdAt_idx" ON "MessageLog"("conversationId", "createdAt");
CREATE UNIQUE INDEX IF NOT EXISTS "MessageLog_channel_extMsg_uidx"
  ON "MessageLog"("channelAccountId", "externalMessageId")
  WHERE "externalMessageId" IS NOT NULL;
