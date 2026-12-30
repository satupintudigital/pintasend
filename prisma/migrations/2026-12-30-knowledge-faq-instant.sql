-- Fase 1: FAQ Instan 0 Kredit metadata on KnowledgeEntry (Neon PostgreSQL)
-- Idempotent migration; hot path reads vectors from Cloudflare D1/KV (0 CU Neon).

ALTER TABLE "KnowledgeEntry"
  ADD COLUMN IF NOT EXISTS "directReplyEnabled" BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS "sampleQuestions" TEXT NOT NULL DEFAULT '';
