-- Tambah kolom aiSpendCapIdr pada Tenant agar tenant dapat mengatur batas Spend Cap AI sendiri
ALTER TABLE "Tenant"
  ADD COLUMN IF NOT EXISTS "aiSpendCapIdr" INTEGER;
