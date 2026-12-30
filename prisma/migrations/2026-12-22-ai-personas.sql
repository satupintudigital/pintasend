-- Persona AI: beberapa persona per tenant dengan prompt dan KB berbeda.
CREATE TABLE IF NOT EXISTS "AiPersona" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "systemPrompt" TEXT NOT NULL,
  "escalationMessage" TEXT NOT NULL DEFAULT 'Mohon tunggu sebentar, saya hubungkan percakapan ini ke tim kami agar dapat dibantu lebih lanjut.',
  "escalationKeywordsJson" TEXT NOT NULL DEFAULT '["cs","admin","operator","manusia","komplain"]',
  "triggerKeywordsJson" TEXT NOT NULL DEFAULT '[]',
  "kbCategoriesJson" TEXT NOT NULL DEFAULT '[]',
  "kbEntryIdsJson" TEXT NOT NULL DEFAULT '[]',
  "fallbackMenuEnabled" BOOLEAN NOT NULL DEFAULT false,
  "fallbackMenuGreeting" TEXT NOT NULL DEFAULT '',
  "fallbackMenuMediaUrl" TEXT,
  "fallbackMenuMediaType" TEXT,
  "fallbackButtonsJson" TEXT NOT NULL DEFAULT '[]',
  "fallbackWhatsappMode" TEXT NOT NULL DEFAULT 'text_menu',
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AiPersona_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "AiPersona_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "AiPersona_tenantId_isActive_idx" ON "AiPersona"("tenantId", "isActive");
CREATE INDEX IF NOT EXISTS "AiPersona_tenantId_createdAt_idx" ON "AiPersona"("tenantId", "createdAt");

ALTER TABLE "Conversation" ADD COLUMN IF NOT EXISTS "aiPersonaId" TEXT;
ALTER TABLE "Conversation" DROP CONSTRAINT IF EXISTS "Conversation_aiPersonaId_fkey";
ALTER TABLE "Conversation" ADD CONSTRAINT "Conversation_aiPersonaId_fkey"
  FOREIGN KEY ("aiPersonaId") REFERENCES "AiPersona"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX IF NOT EXISTS "Conversation_aiPersonaId_idx" ON "Conversation"("aiPersonaId");

ALTER TABLE "LivechatWidget" ADD COLUMN IF NOT EXISTS "aiPersonaId" TEXT;
ALTER TABLE "LivechatWidget" DROP CONSTRAINT IF EXISTS "LivechatWidget_aiPersonaId_fkey";
ALTER TABLE "LivechatWidget" ADD CONSTRAINT "LivechatWidget_aiPersonaId_fkey"
  FOREIGN KEY ("aiPersonaId") REFERENCES "AiPersona"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX IF NOT EXISTS "LivechatWidget_aiPersonaId_idx" ON "LivechatWidget"("aiPersonaId");
