-- Add backend discriminator to Device replica in D1 for multi-backend support
ALTER TABLE Device ADD COLUMN backend TEXT NOT NULL DEFAULT 'openwa';
