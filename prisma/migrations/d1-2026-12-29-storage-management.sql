-- Multi-Provider Storage Management (D1 pintasend-chat mirror)
-- Jalankan sekali via: wrangler d1 execute pintasend-chat --remote --file ...

ALTER TABLE "MediaAsset" ADD COLUMN "storageId" TEXT;
ALTER TABLE "MediaAsset" ADD COLUMN "objectKey" TEXT;
ALTER TABLE "MediaAsset" ADD COLUMN "legacyKey" TEXT;
ALTER TABLE "MediaAsset" ADD COLUMN "sha256" TEXT;
ALTER TABLE "MediaAsset" ADD COLUMN "sourceMessageId" TEXT;

ALTER TABLE "OcrRetryJob" ADD COLUMN "mediaAssetId" TEXT;
ALTER TABLE "OcrRetryJob" ADD COLUMN "storageId" TEXT;
