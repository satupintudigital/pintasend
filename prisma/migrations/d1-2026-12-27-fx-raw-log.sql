-- Store raw daily FX responses from api.co.id in D1 pintasend-chat (max 1x/WIB day per bank)
CREATE TABLE IF NOT EXISTS "AiFxRateRawLog" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "wibDate" TEXT NOT NULL,
  "bankCode" TEXT NOT NULL,
  "rateType" TEXT,
  "usdSellRate" INTEGER,
  "httpStatus" INTEGER NOT NULL DEFAULT 200,
  "rawResponseJson" TEXT NOT NULL,
  "fetchedAt" TEXT NOT NULL,
  UNIQUE ("wibDate", "bankCode")
);
