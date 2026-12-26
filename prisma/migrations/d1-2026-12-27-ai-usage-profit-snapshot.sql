-- D1 pintasend-chat: add real cost, profit & FX snapshot columns to AiUsageLog
ALTER TABLE "AiUsageLog" ADD COLUMN "provider" TEXT;
ALTER TABLE "AiUsageLog" ADD COLUMN "realCostUsd" REAL;
ALTER TABLE "AiUsageLog" ADD COLUMN "realCostIdr" INTEGER;
ALTER TABLE "AiUsageLog" ADD COLUMN "profitIdr" INTEGER;
ALTER TABLE "AiUsageLog" ADD COLUMN "fxBaseRate" INTEGER;
ALTER TABLE "AiUsageLog" ADD COLUMN "fxSellRate" INTEGER;
