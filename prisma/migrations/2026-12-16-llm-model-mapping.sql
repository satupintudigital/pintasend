CREATE TABLE IF NOT EXISTS "LlmModelMapping" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "provider" TEXT NOT NULL DEFAULT 'google',
  "realModel" TEXT NOT NULL UNIQUE,
  "displayName" TEXT NOT NULL,
  "inputCostPer1MUsd" DOUBLE PRECISION NOT NULL DEFAULT 0.075,
  "outputCostPer1MUsd" DOUBLE PRECISION NOT NULL DEFAULT 0.30,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO "LlmModelMapping"
  ("id", "provider", "realModel", "displayName", "inputCostPer1MUsd", "outputCostPer1MUsd", "isActive", "createdAt", "updatedAt")
VALUES
  ('00000000-0000-7000-8000-000000000901', 'google', 'gemini-3.5-flash-lite', 'Basic LLM', 0.075, 0.30, true, NOW(), NOW())
ON CONFLICT ("realModel") DO NOTHING;
