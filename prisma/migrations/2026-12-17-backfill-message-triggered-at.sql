-- Backfill triggeredAt untuk baris MessageLog dari jalur inbox/omnichannel yang
-- sebelumnya tersimpan NULL, agar dashboard menghitung aktivitas lama dengan benar.
UPDATE "MessageLog"
SET "triggeredAt" = "createdAt"
WHERE "triggeredAt" IS NULL;
