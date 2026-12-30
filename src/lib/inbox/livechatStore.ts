import { queryD1, queryD1One } from "@/lib/d1";
import { queryOne } from "@/lib/db";
import { kvGetRaw, kvPutRaw } from "@/lib/cache/kv";

const WIDGET_KV_TTL_S = 300;

function widgetCacheKey(widgetKey: string): string {
  return `tenant:cfg:widget:${widgetKey}`;
}

function widgetByChannelKey(channelAccountId: string): string {
  return `tenant:cfg:widget:ca:${channelAccountId}`;
}

export interface LivechatWidgetConfig {
  tenantId: string;
  channelAccountId: string;
  widgetKey: string;
  allowedDomains: string[];
  theme: Record<string, unknown>;
  preChatForm: Record<string, unknown>;
  offlineMessage: string;
  isActive: boolean;
  aiPersonaId?: string | null;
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
  aiPersonaId: string | null;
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
    aiPersonaId: row.aiPersonaId ?? null,
  };
}

/**
 * Mengambil konfigurasi widget livechat berdasarkan `widgetKey`.
 * Membaca KV (`tenant:cfg:widget:*`) lebih dulu, lalu replika D1
 * (`LivechatWidgetCache`), lalu fallback ke Neon (`LivechatWidget`) jika belum terisi.
 */
export async function getLivechatWidgetByKey(widgetKey: string): Promise<LivechatWidgetConfig | null> {
  if (!widgetKey) return null;

  const raw = await kvGetRaw(widgetCacheKey(widgetKey));
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as { v?: LivechatWidgetConfig; ts?: number };
      if (parsed?.v && typeof parsed.ts === "number" && Date.now() - parsed.ts < WIDGET_KV_TTL_S * 1000) {
        return parsed.v;
      }
    } catch {
      // Cache korup — lanjut ke D1/Neon.
    }
  }

  try {
    const d1Row = await queryD1One<RawWidgetRow>(
      'SELECT "widgetKey", "tenantId", "channelAccountId", "allowedDomainsJson", "themeJson", "preChatFormJson", "offlineMessage", "isActive", "aiPersonaId" ' +
        'FROM "LivechatWidgetCache" WHERE "widgetKey" = ? LIMIT 1',
      [widgetKey],
    );
    if (d1Row) {
      const config = mapWidgetRow(d1Row);
      await kvPutRaw(widgetCacheKey(widgetKey), JSON.stringify({ v: config, ts: Date.now() }), WIDGET_KV_TTL_S);
      return config;
    }
  } catch {
    // Fallback ke Neon bila binding D1 belum siap (mis. environment test/dev).
  }

  const neonRow = await queryOne<RawWidgetRow>(
    'SELECT "widgetKey", "tenantId", "channelAccountId", "allowedDomainsJson", "themeJson", "preChatFormJson", "offlineMessage", "isActive", "aiPersonaId" ' +
      'FROM "LivechatWidget" WHERE "widgetKey" = $1 LIMIT 1',
    [widgetKey],
  );
  if (!neonRow) return null;
  const config = mapWidgetRow(neonRow);
  await kvPutRaw(widgetCacheKey(widgetKey), JSON.stringify({ v: config, ts: Date.now() }), WIDGET_KV_TTL_S);
  await syncLivechatWidgetToD1(config);
  return config;
}

export async function getLivechatWidgetByChannelAccountId(
  channelAccountId: string,
): Promise<LivechatWidgetConfig | null> {
  if (!channelAccountId) return null;
  const raw = await kvGetRaw(widgetByChannelKey(channelAccountId));
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as { v?: LivechatWidgetConfig; ts?: number };
      if (parsed?.v && typeof parsed.ts === "number" && Date.now() - parsed.ts < WIDGET_KV_TTL_S * 1000) {
        return parsed.v;
      }
    } catch {}
  }
  try {
    const d1Row = await queryD1One<RawWidgetRow>(
      'SELECT "widgetKey", "tenantId", "channelAccountId", "allowedDomainsJson", "themeJson", "preChatFormJson", "offlineMessage", "isActive", "aiPersonaId" ' +
        'FROM "LivechatWidgetCache" WHERE "channelAccountId" = ? LIMIT 1',
      [channelAccountId],
    );
    if (d1Row) {
      const config = mapWidgetRow(d1Row);
      await kvPutRaw(widgetByChannelKey(channelAccountId), JSON.stringify({ v: config, ts: Date.now() }), WIDGET_KV_TTL_S);
      return config;
    }
  } catch {}
  const neonRow = await queryOne<RawWidgetRow>(
    'SELECT "widgetKey", "tenantId", "channelAccountId", "allowedDomainsJson", "themeJson", "preChatFormJson", "offlineMessage", "isActive", "aiPersonaId" ' +
      'FROM "LivechatWidget" WHERE "channelAccountId" = $1 LIMIT 1',
    [channelAccountId],
  );
  if (!neonRow) return null;
  const config = mapWidgetRow(neonRow);
  await kvPutRaw(widgetByChannelKey(channelAccountId), JSON.stringify({ v: config, ts: Date.now() }), WIDGET_KV_TTL_S);
  return config;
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
    await kvPutRaw(
      widgetCacheKey(config.widgetKey),
      JSON.stringify({ v: config, ts: Date.now() }),
      WIDGET_KV_TTL_S,
    ).catch(() => {});
    await kvPutRaw(
      widgetByChannelKey(config.channelAccountId),
      JSON.stringify({ v: config, ts: Date.now() }),
      WIDGET_KV_TTL_S,
    ).catch(() => {});
  } catch {
    // Best-effort — jangan gagalkan penyimpanan D1/Neon.
  }
  try {
    await queryD1(
      'INSERT INTO "LivechatWidgetCache" ("widgetKey", "tenantId", "channelAccountId", "allowedDomainsJson", "themeJson", "preChatFormJson", "offlineMessage", "isActive", "aiPersonaId", "updatedAt") ' +
        "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) " +
        'ON CONFLICT ("widgetKey") DO UPDATE SET ' +
        '"tenantId" = excluded."tenantId", ' +
        '"channelAccountId" = excluded."channelAccountId", ' +
        '"allowedDomainsJson" = excluded."allowedDomainsJson", ' +
        '"themeJson" = excluded."themeJson", ' +
        '"preChatFormJson" = excluded."preChatFormJson", ' +
        '"offlineMessage" = excluded."offlineMessage", ' +
        '"isActive" = excluded."isActive", ' +
        '"aiPersonaId" = excluded."aiPersonaId", ' +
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
        config.aiPersonaId ?? null,
        new Date().toISOString(),
      ],
    );
  } catch (err) {
    // Jangan gagalkan simpan Neon bila binding D1 belum siap (mis. environment test/dev).
    console.warn("syncLivechatWidgetToD1 skipped:", err instanceof Error ? err.message : err);
  }
}
