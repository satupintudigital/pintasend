-- SLA terpisah: firstResponseAt = respons pertama AI/bot, operatorHandledAt = awal penanganan operator.
ALTER TABLE "Conversation" ADD COLUMN IF NOT EXISTS "operatorHandledAt" TIMESTAMP(3);
