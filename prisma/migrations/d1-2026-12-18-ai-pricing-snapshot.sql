-- D1 pintasend-chat: tambah kolom snapshot harga pada AiUsageLog
ALTER TABLE "AiUsageLog" ADD COLUMN "costUsd" REAL;
ALTER TABLE "AiUsageLog" ADD COLUMN "costIdr" INTEGER;
ALTER TABLE "AiUsageLog" ADD COLUMN "pricingSnapshotJson" TEXT;
