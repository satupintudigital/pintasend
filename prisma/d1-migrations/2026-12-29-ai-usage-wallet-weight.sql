-- Mirror AiUsageLog weight & walletChargedIdr columns on D1 (pintasend-chat)
ALTER TABLE "AiUsageLog" ADD COLUMN "weight" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "AiUsageLog" ADD COLUMN "walletChargedIdr" INTEGER NOT NULL DEFAULT 0;
