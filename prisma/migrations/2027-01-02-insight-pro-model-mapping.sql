-- Mapping harga Insight Pro (gemini-4-helium minimal, Kandidat G: $25/$60 per 1M)
-- + routing default fitur ai_insights ke Medium LLM (gemini-3.5-flash-lite) dengan fallback Basic LLM.
-- Catatan: isActive=false pada gemini-4-helium agar belum muncul di dropdown chat bot tenant
-- sampai selector 2-mode AI Insight (Standar / Mendalam) diaktifkan.

INSERT INTO "LlmModelMapping" (
  id, provider, "realModel", "displayName",
  "inputCostPer1MUsd", "outputCostPer1MUsd",
  "realInputCostPer1MUsd", "realOutputCostPer1MUsd",
  "isDefault", "aiWeight", "isActive",
  "createdAt", "updatedAt"
) VALUES (
  '00000000-0000-7000-8000-000000000903',
  'google',
  'gemini-4-helium',
  'Insight Pro',
  25.0,
  60.0,
  1.5,
  7.5,
  false,
  28,
  false,
  NOW(),
  NOW()
)
ON CONFLICT ("realModel") DO UPDATE SET
  "displayName" = EXCLUDED."displayName",
  "inputCostPer1MUsd" = EXCLUDED."inputCostPer1MUsd",
  "outputCostPer1MUsd" = EXCLUDED."outputCostPer1MUsd",
  "realInputCostPer1MUsd" = EXCLUDED."realInputCostPer1MUsd",
  "realOutputCostPer1MUsd" = EXCLUDED."realOutputCostPer1MUsd",
  "aiWeight" = EXCLUDED."aiWeight",
  "updatedAt" = NOW();

-- Arahkan fitur ai_insights ke Medium LLM (gemini-3.5-flash-lite) + fallback Basic LLM (gemini-3.1-flash-lite)
INSERT INTO "AiFeatureModelRoute" (
  feature, "modelId", "fallbackModelId", "updatedAt"
) VALUES (
  'ai_insights',
  '01a2b33f-ecfd-7d3f-bca6-81ef34eb36a2',
  '00000000-0000-7000-8000-000000000901',
  NOW()
)
ON CONFLICT (feature) DO UPDATE SET
  "modelId" = EXCLUDED."modelId",
  "fallbackModelId" = EXCLUDED."fallbackModelId",
  "updatedAt" = NOW();
