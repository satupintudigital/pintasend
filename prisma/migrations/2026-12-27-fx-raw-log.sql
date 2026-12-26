-- Store raw daily FX responses from api.co.id in Neon Postgres (max 1x/WIB day per bank)
CREATE TABLE IF NOT EXISTS "AiFxRateRawLog" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "wibDate" TEXT NOT NULL,
  "bankCode" TEXT NOT NULL,
  "rateType" TEXT,
  "usdSellRate" INTEGER,
  "httpStatus" INTEGER NOT NULL DEFAULT 200,
  "rawResponseJson" TEXT NOT NULL,
  "fetchedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE ("wibDate", "bankCode")
);
