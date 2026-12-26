-- Daily driver sync: tambah planId & aiSpendCapIdr ke replika Tenant + buat
-- tabel replika NotificationTemplate di D1 (pintasend-auth).
ALTER TABLE Tenant ADD COLUMN planId TEXT;
ALTER TABLE Tenant ADD COLUMN aiSpendCapIdr INTEGER;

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
