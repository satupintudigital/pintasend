-- Atomic per-conversation turn lock for WhatsApp AI message coalescing/debouncing
CREATE TABLE IF NOT EXISTS "AiTurnLock" (
  "conversationId" TEXT PRIMARY KEY,
  "lockedUntil" TEXT NOT NULL,
  "lastProcessedMessageId" TEXT,
  "updatedAt" TEXT NOT NULL
);
