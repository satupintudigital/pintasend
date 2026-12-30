-- Replika Tenant (Neon source of truth → D1) — hanya utk gate suspend
-- (login & verifyApiKey). Plan/quota TIDAK direplikasi (ADR-9).
CREATE TABLE IF NOT EXISTS Tenant (
  id            TEXT PRIMARY KEY,
  name          TEXT NOT NULL,
  suspendedAt   TEXT,
  activatedAt   TEXT,
  trialEndsAt   TEXT,
  planId        TEXT,
  aiSpendCapIdr INTEGER
);

CREATE TABLE IF NOT EXISTS User (
  id           TEXT PRIMARY KEY,
  tenantId     TEXT NOT NULL,
  email        TEXT NOT NULL UNIQUE,
  name         TEXT NOT NULL,
  passwordHash TEXT NOT NULL,
  role         TEXT NOT NULL DEFAULT 'owner',
  createdAt    TEXT NOT NULL,
  updatedAt    TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_user_email ON User(email);

CREATE TABLE IF NOT EXISTS ApiKey (
  id         TEXT PRIMARY KEY,
  tenantId   TEXT NOT NULL,
  label      TEXT NOT NULL,
  keyHash    TEXT NOT NULL,
  prefix     TEXT NOT NULL,
  createdAt  TEXT NOT NULL,
  lastUsedAt TEXT,
  revokedAt  TEXT
);
CREATE INDEX IF NOT EXISTS idx_apikey_tenant ON ApiKey(tenantId);
CREATE INDEX IF NOT EXISTS idx_apikey_hash ON ApiKey(keyHash);

-- Counter kuota pesan per tenant per bulan (WIB) — pengganti kunci KV
-- `quota:msgcount:*`. Ditambah secara atomik oleh app & worker campaign
-- (`used = used + ?`), jadi tidak ada read-modify-write yang kehilangan
-- hitungan. Tanpa TTL: satu baris per tenant per bulan.
CREATE TABLE IF NOT EXISTS MessageQuota (
  tenantId  TEXT NOT NULL,
  month     TEXT NOT NULL,           -- YYYY-MM (Asia/Jakarta)
  used      INTEGER NOT NULL DEFAULT 0,
  updatedAt TEXT NOT NULL,
  PRIMARY KEY (tenantId, month)
);

-- Replika Device (Neon source of truth → D1 via write-through + d1-resync).
-- Dipakai jalur baca cepat: ingest webhook (sessionId → device) & dashboard.
CREATE TABLE IF NOT EXISTS Device (
  id                TEXT PRIMARY KEY,
  tenantId          TEXT NOT NULL,
  label             TEXT NOT NULL,
  sessionId   TEXT NOT NULL,
  webhookId   TEXT,
  phone             TEXT,
  restriction       TEXT,
  status            TEXT NOT NULL DEFAULT 'created',
  backend           TEXT NOT NULL DEFAULT 'openwa',
  createdAt         TEXT NOT NULL,
  updatedAt         TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_device_tenant ON Device(tenantId);
CREATE UNIQUE INDEX IF NOT EXISTS idx_device_session_v2 ON Device(sessionId);

-- Konfigurasi webhook per tenant (satu baris per tenant).
CREATE TABLE IF NOT EXISTS Webhook (
  id         TEXT PRIMARY KEY,
  tenantId   TEXT NOT NULL UNIQUE,
  url        TEXT NOT NULL,
  secret     TEXT NOT NULL,
  events     TEXT NOT NULL DEFAULT '["message.received","session.status"]',
  filters    TEXT NOT NULL DEFAULT '{"conditions":[]}',
  active     INTEGER NOT NULL DEFAULT 1,
  createdAt  TEXT NOT NULL,
  updatedAt  TEXT NOT NULL
);

-- Cache konfigurasi widget livechat (D1 edge read-through untuk endpoint publik widget).
CREATE TABLE IF NOT EXISTS "LivechatWidgetCache" (
  "widgetKey" TEXT PRIMARY KEY,
  "tenantId" TEXT NOT NULL,
  "channelAccountId" TEXT NOT NULL,
  "allowedDomainsJson" TEXT NOT NULL DEFAULT '[]',
  "themeJson" TEXT NOT NULL DEFAULT '{}',
  "preChatFormJson" TEXT NOT NULL DEFAULT '{}',
  "offlineMessage" TEXT NOT NULL DEFAULT '',
  "aiPersonaId" TEXT,
  "isActive" INTEGER NOT NULL DEFAULT 1,
  "updatedAt" TEXT NOT NULL
);

-- Outbox delivery webhook (D1-first; fallback Neon bila binding tidak ada).
CREATE TABLE IF NOT EXISTS "WebhookDelivery" (
  id              TEXT PRIMARY KEY,
  "tenantId"      TEXT NOT NULL,
  "webhookId"     TEXT NOT NULL,
  event           TEXT NOT NULL,
  url             TEXT NOT NULL,
  payload         TEXT NOT NULL,
  signature       TEXT NOT NULL,
  status          TEXT NOT NULL DEFAULT 'pending',
  attempts        INTEGER NOT NULL DEFAULT 0,
  "nextAttemptAt" TEXT,
  "lastError"     TEXT,
  "lastAttemptAt" TEXT,
  "createdAt"     TEXT NOT NULL,
  "updatedAt"     TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_webhook_delivery_tenant ON "WebhookDelivery" ("tenantId");
CREATE INDEX IF NOT EXISTS idx_webhook_delivery_due ON "WebhookDelivery" (status, "nextAttemptAt");

-- Saldo prepaid & ledger kredit (D1 = jalur panas; Neon disinkronkan via cron).
CREATE TABLE IF NOT EXISTS "TenantBalance" (
  tenantId  TEXT PRIMARY KEY,
  balance   INTEGER NOT NULL DEFAULT 0,
  updatedAt TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS "CreditLedger" (
  id          TEXT PRIMARY KEY,
  tenantId    TEXT NOT NULL,
  orderId     TEXT,
  delta       INTEGER NOT NULL,
  reason      TEXT NOT NULL,
  refId       TEXT UNIQUE,
  createdAt   TEXT NOT NULL,
  neonSynced  INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS "CreditLedger_tenantId_createdAt_idx" ON "CreditLedger" (tenantId, createdAt);
CREATE INDEX IF NOT EXISTS "CreditLedger_neonSynced_pending_idx" ON "CreditLedger" (neonSynced) WHERE neonSynced = 0;

-- Replika NotificationTemplate (Neon source of truth → D1 via write-through + d1-resync).
-- Jalur panas webhook /v1/hooks/[token], send-template fallback, dan dashboard
-- membaca dari D1 (0 Neon); lastTriggeredAt & triggerCount di-update D1 saja.
CREATE TABLE IF NOT EXISTS NotificationTemplate (
  id                 TEXT PRIMARY KEY,
  tenantId           TEXT NOT NULL,
  slug               TEXT NOT NULL,
  name               TEXT NOT NULL,
  presetKey          TEXT NOT NULL DEFAULT 'custom',
  category           TEXT NOT NULL DEFAULT 'alert',
  bodyTemplate       TEXT NOT NULL,
  variablesJson      TEXT NOT NULL DEFAULT '[]',
  targetMode         TEXT NOT NULL DEFAULT 'number',
  defaultTarget      TEXT,
  defaultDeviceId    TEXT,
  mentionsJson       TEXT NOT NULL DEFAULT '[]',
  isSensitive        INTEGER NOT NULL DEFAULT 0,
  aiFollowUpEnabled  INTEGER NOT NULL DEFAULT 0,
  aiPersonaId        TEXT,
  aiContextTemplate  TEXT,
  webhookTokenHash   TEXT NOT NULL,
  webhookTokenPrefix TEXT NOT NULL,
  isActive           INTEGER NOT NULL DEFAULT 1,
  lastTriggeredAt    TEXT,
  triggerCount       INTEGER NOT NULL DEFAULT 0,
  createdAt          TEXT NOT NULL,
  updatedAt          TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_notif_tpl_tenant_slug ON NotificationTemplate(tenantId, slug);
CREATE UNIQUE INDEX IF NOT EXISTS idx_notif_tpl_token_hash ON NotificationTemplate(webhookTokenHash);
CREATE INDEX IF NOT EXISTS idx_notif_tpl_tenant_active ON NotificationTemplate(tenantId, isActive);

CREATE TABLE IF NOT EXISTS "OutreachActiveGate" (
  "tenantId"            TEXT NOT NULL,
  "contactId"           TEXT NOT NULL,
  "noResponseCount"     INTEGER NOT NULL DEFAULT 0,
  "lastOutreachSentAt"  TEXT,
  "outreachPausedUntil" TEXT,
  "updatedAt"           TEXT NOT NULL,
  PRIMARY KEY ("tenantId", "contactId")
);

CREATE INDEX IF NOT EXISTS "idx_oag_paused"
  ON "OutreachActiveGate" ("tenantId", "outreachPausedUntil")
  WHERE "outreachPausedUntil" IS NOT NULL;
