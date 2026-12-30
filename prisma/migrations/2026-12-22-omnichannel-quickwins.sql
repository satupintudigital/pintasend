-- Omnichannel quick wins:
-- 1) CTWA / UTM attribution pada Conversation (Neon).
-- 2) Keyword routing: BotRule dapat mengalihkan percakapan ke tim.

ALTER TABLE "Conversation"
  ADD COLUMN IF NOT EXISTS "attributionJson" TEXT NOT NULL DEFAULT '{}';

ALTER TABLE "BotRule"
  ADD COLUMN IF NOT EXISTS "action" TEXT NOT NULL DEFAULT 'reply';

ALTER TABLE "BotRule"
  ADD COLUMN IF NOT EXISTS "teamId" TEXT;
