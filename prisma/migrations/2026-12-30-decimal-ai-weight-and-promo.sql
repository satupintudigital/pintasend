-- Decimal AI credit weight (supports values like 0.5, 1, 1.5, 2.5, etc.)
-- and firstPaidAt tracking on Tenant (locked once on first paid subscription order
-- for 30-day Medium 1x promo; never resets on renewal).

ALTER TABLE "LlmModelMapping"
  ALTER COLUMN "aiWeight" TYPE DOUBLE PRECISION USING "aiWeight"::double precision;

ALTER TABLE "AiUsageLog"
  ALTER COLUMN "weight" TYPE DOUBLE PRECISION USING "weight"::double precision;

ALTER TABLE "Tenant"
  ADD COLUMN IF NOT EXISTS "firstPaidAt" TIMESTAMPTZ;

-- Backfill firstPaidAt for existing tenants that already have a paid subscription order
UPDATE "Tenant" t
SET "firstPaidAt" = sub."firstPaid"
FROM (
  SELECT "tenantId", MIN("paidAt") AS "firstPaid"
  FROM "Order"
  WHERE status = 'paid'
    AND kind IN ('first_subscription', 'renewal_subscription')
    AND "paidAt" IS NOT NULL
  GROUP BY "tenantId"
) sub
WHERE t.id = sub."tenantId"
  AND t."firstPaidAt" IS NULL;
