-- P1.4: Album multi-media untuk Campaign (2–10 item image/video).
ALTER TABLE "Campaign" ADD COLUMN IF NOT EXISTS "mediaItemsJson" JSONB;
