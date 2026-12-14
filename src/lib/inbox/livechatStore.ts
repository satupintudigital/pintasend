import { queryD1, queryD1One } from "@/lib/d1";
import { queryOne } from "@/lib/db";

export interface LivechatWidgetConfig {
  tenantId: string;
  channelAccountId: string;
  widgetKey: string;
  allowedDomains: string[];
  theme: Record<string, unknown>;
  preChatForm: Record<string, unknown>;
  offlineMessage: string;
  isActive: boolean;
}

interface RawWidgetRow {
  widgetKey: string;
  tenantId: string;
  channelAccountId: string;
  allowedDomainsJson: string;
  themeJson: string;
  preChatFormJson: string;
  offlineMessage: string;
  isActive: boolean | number;
}

function parseJsonArray(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

function parseJsonObject(raw: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

function mapWidgetRow(row: RawWidgetRow): LivechatWidgetConfig {
  return {
    tenantId: row.tenantId,
    channelAccountId: row.channelAccountId,
    widgetKey: row.widgetKey,
    allowedDomains: parseJsonArray(row.allowedDomainsJson),
    theme: parseJsonObject(row.themeJson),
    preChatForm: parseJsonObject(row.preChatFormJson),
    offlineMessage: row.offlineMessage ?? "",
    isActive: Boolean(row.isActive),
  };
}

/**
 * Mengambil konfigurasi widget livechat berdasarkan `widgetKey`.
 * Membaca replika D1 (`LivechatWidgetCache`) lebih dulu untuk latensi rendah,
 * lalu fallback ke Neon (`LivechatWidget`) jika D1 belum terisi atau tidak tersedia.
 */
export async function getLivechatWidgetByKey(widgetKey: string): Promise<LivechatWidgetConfig | null> {
  if (!widgetKey) return null;

  try {
    const d1Row = await queryD1One<RawWidgetRow>(
      'SELECT "widgetKey", "tenantId", "channelAccountId", "allowedDomainsJson", "themeJson", "preChatFormJson", "offlineMessage", "isActive" ' +
        'FROM "LivechatWidgetCache" WHERE "widgetKey" = ? LIMIT 1',
      [widgetKey],
    );
    if (d1Row) return mapWidgetRow(d1Row);
  } catch {
    // Fallback ke Neon bila binding D1 belum siap (mis. environment test/dev).
  }

  const neonRow = await queryOne<RawWidgetRow>(
    'SELECT "widgetKey", "tenantId", "channelAccountId", "allowedDomainsJson", "themeJson", "preChatFormJson", "offlineMessage", "isActive" ' +
      'FROM "LivechatWidget" WHERE "widgetKey" = $1 LIMIT 1',
    [widgetKey],
  );
  return neonRow ? mapWidgetRow(neonRow) : null;
}

/** Memvalidasi apakah `origin` diizinkan oleh daftar `allowedDomains`. */
export function isOriginAllowed(origin: string, allowedDomains: string[]): boolean {
  if (allowedDomains.length === 0) return true;
  if (!origin) return false;
  if (allowedDomains.includes("*")) return true;
  if (allowedDomains.includes(origin)) return true;

  try {
    const originHost = new URL(origin).host.toLowerCase();
    return allowedDomains.some((entry) => {
      const trimmed = entry.trim().toLowerCase();
      if (trimmed === originHost) return true;
      try {
        return new URL(trimmed).host.toLowerCase() === originHost;
      } catch {
        return false;
      }
    });
  } catch {
    return false;
  }
}

/** Membuat header CORS standar untuk endpoint publik livechat. */
export function buildLivechatCorsHeaders(origin: string | null): Record<string, string> {
  return {
    "Access-Control-Allow-Origin": origin || "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Visitor-Token",
    ...(origin ? { Vary: "Origin" } : {}),
  };
}

/**
 * Menyinkronkan konfigurasi widget livechat ke replika D1 (`LivechatWidgetCache`)
 * agar endpoint publik widget membaca data terbaru tanpa menunggu resync.
 */
export async function syncLivechatWidgetToD1(config: LivechatWidgetConfig): Promise<void> {
  try {
    await queryD1(
      'INSERT INTO "LivechatWidgetCache" ("widgetKey", "tenantId", "channelAccountId", "allowedDomainsJson", "themeJson", "preChatFormJson", "offlineMessage", "isActive", "updatedAt") ' +
        "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) " +
        'ON CONFLICT ("widgetKey") DO UPDATE SET ' +
        '"tenantId" = excluded."tenantId", ' +
        '"channelAccountId" = excluded."channelAccountId", ' +
        '"allowedDomainsJson" = excluded."allowedDomainsJson", ' +
        '"themeJson" = excluded."themeJson", ' +
        '"preChatFormJson" = excluded."preChatFormJson", ' +
        '"offlineMessage" = excluded."offlineMessage", ' +
        '"isActive" = excluded."isActive", ' +
        '"updatedAt" = excluded."updatedAt"',
      [
        config.widgetKey,
        config.tenantId,
        config.channelAccountId,
        JSON.stringify(config.allowedDomains),
        JSON.stringify(config.theme),
        JSON.stringify(config.preChatForm),
        config.offlineMessage,
        config.isActive ? 1 : 0,
        new Date().toISOString(),
      ],
    );
  } catch (err) {
    // Jangan gagalkan simpan Neon bila binding D1 belum siap (mis. environment test/dev).
    console.warn("syncLivechatWidgetToD1 skipped:", err instanceof Error ? err.message : err);
  }
}
