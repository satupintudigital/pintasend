-- Cache konfigurasi widget livechat (D1 edge read-through untuk endpoint publik widget).
CREATE TABLE IF NOT EXISTS "LivechatWidgetCache" (
  "widgetKey" TEXT PRIMARY KEY,
  "tenantId" TEXT NOT NULL,
  "channelAccountId" TEXT NOT NULL,
  "allowedDomainsJson" TEXT NOT NULL DEFAULT '[]',
  "themeJson" TEXT NOT NULL DEFAULT '{}',
  "preChatFormJson" TEXT NOT NULL DEFAULT '{}',
  "offlineMessage" TEXT NOT NULL DEFAULT '',
  "isActive" INTEGER NOT NULL DEFAULT 1,
  "updatedAt" TEXT NOT NULL
);
