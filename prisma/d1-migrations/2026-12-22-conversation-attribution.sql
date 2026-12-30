-- CTWA / UTM attribution pada Conversation (D1 pintasend-chat).
ALTER TABLE "Conversation"
  ADD COLUMN "attributionJson" TEXT NOT NULL DEFAULT '{}';
