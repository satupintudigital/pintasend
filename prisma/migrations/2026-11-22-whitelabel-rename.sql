-- Whitelabel rename — fase EXPAND (aman, tanpa downtime).
-- Kolom lama tetap ada dan disinkronkan trigger agar versi kode lama & baru
-- bisa hidup berdampingan. Fase CONTRACT (drop kolom/trigger lama) dijalankan
-- terpisah setelah semua Worker terverifikasi memakai nama baru.

-- ── Device ────────────────────────────────────────────────────────────────
ALTER TABLE "Device" ADD COLUMN IF NOT EXISTS "sessionId" TEXT;
ALTER TABLE "Device" ADD COLUMN IF NOT EXISTS "webhookId" TEXT;

UPDATE "Device"
SET "sessionId" = "openwaSessionId"
WHERE "sessionId" IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS "Device_sessionId_key" ON "Device"("sessionId");

CREATE OR REPLACE FUNCTION device_alias_sync() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW."sessionId" := COALESCE(NEW."sessionId", NEW."openwaSessionId");
    NEW."openwaSessionId" := COALESCE(NEW."openwaSessionId", NEW."sessionId");
    NEW."webhookId" := COALESCE(NEW."webhookId", NEW."openwaWebhookId");
    NEW."openwaWebhookId" := COALESCE(NEW."openwaWebhookId", NEW."webhookId");
  ELSE
    IF NEW."sessionId" IS DISTINCT FROM OLD."sessionId" THEN
      NEW."openwaSessionId" := NEW."sessionId";
    ELSIF NEW."openwaSessionId" IS DISTINCT FROM OLD."openwaSessionId" THEN
      NEW."sessionId" := NEW."openwaSessionId";
    END IF;
    IF NEW."webhookId" IS DISTINCT FROM OLD."webhookId" THEN
      NEW."openwaWebhookId" := NEW."webhookId";
    ELSIF NEW."openwaWebhookId" IS DISTINCT FROM OLD."openwaWebhookId" THEN
      NEW."webhookId" := NEW."openwaWebhookId";
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS device_alias_sync ON "Device";
CREATE TRIGGER device_alias_sync
BEFORE INSERT OR UPDATE ON "Device"
FOR EACH ROW EXECUTE FUNCTION device_alias_sync();

-- ── Label ─────────────────────────────────────────────────────────────────
ALTER TABLE "Label" ADD COLUMN IF NOT EXISTS "gatewayLabelId" TEXT;

UPDATE "Label"
SET "gatewayLabelId" = "openwaLabelId"
WHERE "gatewayLabelId" IS NULL;

ALTER TABLE "Label" RENAME COLUMN "openwaSyncedAt" TO "syncedAt";

-- ── Fase CONTRACT ─────────────────────────────────────────────────────────
-- Dijalankan setelah app + seluruh Worker terverifikasi memakai nama baru.
DROP TRIGGER IF EXISTS device_alias_sync ON "Device";
DROP FUNCTION IF EXISTS device_alias_sync();
ALTER TABLE "Device" DROP COLUMN IF EXISTS "openwaSessionId";
ALTER TABLE "Device" DROP COLUMN IF EXISTS "openwaWebhookId";
ALTER TABLE "Label" DROP COLUMN IF EXISTS "openwaLabelId";
