-- Izin granular 12 fitur AI (sesuai AI_FEATURES) per LlmModelMapping
-- Idempotent migration for Neon PostgreSQL.

ALTER TABLE "LlmModelMapping"
  ADD COLUMN IF NOT EXISTS "allowedFeaturesJson" TEXT NOT NULL
  DEFAULT '["auto_reply","auto_reply_planner","playground","faq_instant","system_prompt_generate","campaign_generate","template_generate","ai_insights","chat_summary","chat_audit"]';

-- Backfill Basic LLM (gemini-3.1-flash-lite) & Medium LLM (gemini-3.5-flash-lite): 11 fitur non-embedding
UPDATE "LlmModelMapping"
SET "allowedFeaturesJson" = '["auto_reply","auto_reply_planner","playground","faq_instant","system_prompt_generate","campaign_generate","template_generate","ai_insights","chat_summary","chat_audit","ocr_vision"]',
    "updatedAt" = NOW()
WHERE "realModel" IN ('gemini-3.1-flash-lite', 'gemini-3.5-flash-lite');

-- Backfill Insight Pro (gemini-4-helium): khusus ai_insights & ocr_vision, dan aktifkan (aman tidak bocor ke /bot!)
UPDATE "LlmModelMapping"
SET "allowedFeaturesJson" = '["ai_insights","ocr_vision"]',
    "isActive" = true,
    "updatedAt" = NOW()
WHERE "realModel" = 'gemini-4-helium';
