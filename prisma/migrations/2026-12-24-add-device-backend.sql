-- Add backend discriminator to Device for multi-backend support (idempotent)
ALTER TABLE "Device" ADD COLUMN IF NOT EXISTS "backend" TEXT NOT NULL DEFAULT 'openwa';
