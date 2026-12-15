-- LLM Auto-Reply, Knowledge Base & AI Usage Tracking

CREATE TABLE IF NOT EXISTS "AiBotConfig" (
  "id" TEXT PRIMARY KEY,
  "tenantId" TEXT NOT NULL UNIQUE REFERENCES "Tenant"("id") ON DELETE CASCADE,
  "isActive" BOOLEAN NOT NULL DEFAULT false,
  "personaName" TEXT NOT NULL DEFAULT 'Asisten AI',
  "systemPrompt" TEXT NOT NULL DEFAULT 'Anda adalah asisten layanan pelanggan yang ramah, akurat, dan menjawab hanya berdasarkan Knowledge Base yang diberikan.',
  "escalationMessage" TEXT NOT NULL DEFAULT 'Mohon tunggu sebentar, saya hubungkan percakapan ini ke tim kami agar dapat dibantu lebih lanjut.',
  "escalationKeywordsJson" TEXT NOT NULL DEFAULT '["cs","admin","operator","manusia","komplain"]',
  "channelsJson" TEXT NOT NULL DEFAULT '["whatsapp_baileys","livechat"]',
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "KnowledgeEntry" (
  "id" TEXT PRIMARY KEY,
  "tenantId" TEXT NOT NULL REFERENCES "Tenant"("id") ON DELETE CASCADE,
  "title" TEXT NOT NULL,
  "category" TEXT NOT NULL DEFAULT 'Umum',
  "content" TEXT NOT NULL,
  "keywords" TEXT NOT NULL DEFAULT '',
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdBy" TEXT,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS "KnowledgeEntry_tenant_active_idx"
  ON "KnowledgeEntry"("tenantId", "isActive", "updatedAt" DESC);

CREATE TABLE IF NOT EXISTS "AiUsageLog" (
  "id" TEXT PRIMARY KEY,
  "tenantId" TEXT NOT NULL REFERENCES "Tenant"("id") ON DELETE CASCADE,
  "userId" TEXT,
  "conversationId" TEXT,
  "feature" TEXT NOT NULL,
  "model" TEXT NOT NULL,
  "promptTokens" INTEGER NOT NULL DEFAULT 0,
  "candidatesTokens" INTEGER NOT NULL DEFAULT 0,
  "totalTokens" INTEGER NOT NULL DEFAULT 0,
  "latencyMs" INTEGER NOT NULL DEFAULT 0,
  "status" TEXT NOT NULL DEFAULT 'success',
  "errorMessage" TEXT,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS "AiUsageLog_tenant_created_idx"
  ON "AiUsageLog"("tenantId", "createdAt" DESC);
CREATE INDEX IF NOT EXISTS "AiUsageLog_tenant_feature_idx"
  ON "AiUsageLog"("tenantId", "feature", "createdAt" DESC);
