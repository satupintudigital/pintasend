// Jam kerja tenant + auto-greeting / off-hours auto-reply.
// Konfigurasi dibaca lewat KV (PINTSEND_CACHE) dengan write-through invalidation.

import { query, queryOne } from "@/lib/db";
import { kvDelete, kvGetRaw, kvPutRaw } from "@/lib/cache/kv";

export type Weekday = "1" | "2" | "3" | "4" | "5" | "6" | "7";

export interface DaySchedule {
  enabled: boolean;
  open: string; // "HH:MM"
  close: string; // "HH:MM"
}

export type WeeklySchedule = Record<Weekday, DaySchedule>;

export interface BusinessHoursConfig {
  tenantId: string;
  timezone: string;
  schedule: WeeklySchedule;
  greetingMessage: string;
  offHoursMessage: string;
  isEnabled: boolean;
}

const CACHE_TTL_S = 300;
const COOLDOWN_TTL_S = 6 * 3600;
const DAY_KEYS: Weekday[] = ["1", "2", "3", "4", "5", "6", "7"];

export function cacheKeyBusinessHours(tenantId: string): string {
  return `tenant:cfg:${tenantId}:business_hours`;
}

export function defaultSchedule(): WeeklySchedule {
  const out = {} as WeeklySchedule;
  for (const d of DAY_KEYS) {
    out[d] = {
      enabled: d !== "7",
      open: "09:00",
      close: "17:00",
    };
  }
  return out;
}

function isValidTime(v: unknown): v is string {
  return typeof v === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
}

export function normalizeSchedule(raw: unknown): WeeklySchedule {
  const base = defaultSchedule();
  if (!raw || typeof raw !== "object") return base;
  const obj = raw as Record<string, unknown>;
  for (const d of DAY_KEYS) {
    const day = obj[d];
    if (!day || typeof day !== "object") continue;
    const row = day as Record<string, unknown>;
    base[d] = {
      enabled: typeof row.enabled === "boolean" ? row.enabled : base[d].enabled,
      open: isValidTime(row.open) ? row.open : base[d].open,
      close: isValidTime(row.close) ? row.close : base[d].close,
    };
  }
  return base;
}

export function parseScheduleJson(raw: string | null | undefined): WeeklySchedule {
  if (!raw) return defaultSchedule();
  try {
    return normalizeSchedule(JSON.parse(raw));
  } catch {
    return defaultSchedule();
  }
}

export function getZonedParts(date: Date, timeZone: string): { day: Weekday; minutes: number } {
  let fmt: Intl.DateTimeFormat;
  try {
    fmt = new Intl.DateTimeFormat("en-US", {
      timeZone,
      weekday: "short",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });
  } catch {
    fmt = new Intl.DateTimeFormat("en-US", {
      timeZone: "Asia/Jakarta",
      weekday: "short",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });
  }
  const parts = fmt.formatToParts(date);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  const weekdayMap: Record<string, Weekday> = {
    Mon: "1",
    Tue: "2",
    Wed: "3",
    Thu: "4",
    Fri: "5",
    Sat: "6",
    Sun: "7",
  };
  const day = weekdayMap[get("weekday")] ?? "1";
  const hour = Number(get("hour")) % 24;
  const minute = Number(get("minute"));
  return { day, minutes: (Number.isFinite(hour) ? hour : 0) * 60 + (Number.isFinite(minute) ? minute : 0) };
}

function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
}

export function isWithinBusinessHours(config: BusinessHoursConfig, now: Date = new Date()): boolean {
  if (!config.isEnabled) return true;
  const { day, minutes } = getZonedParts(now, config.timezone);
  const sched = config.schedule[day];
  if (!sched || !sched.enabled) return false;
  const open = toMinutes(sched.open);
  const close = toMinutes(sched.close);
  if (close <= open) return minutes >= open; // jam lintas tengah malam
  return minutes >= open && minutes < close;
}

export async function getBusinessHoursRaw(tenantId: string): Promise<BusinessHoursConfig> {
  const row = await queryOne<{
    tenantId: string;
    timezone: string;
    scheduleJson: string;
    greetingMessage: string;
    offHoursMessage: string;
    isEnabled: boolean;
  }>(
    'SELECT "tenantId", timezone, "scheduleJson", "greetingMessage", "offHoursMessage", "isEnabled" FROM "TenantBusinessHours" WHERE "tenantId" = $1 LIMIT 1',
    [tenantId],
  ).catch(() => undefined);
  if (!row) {
    return {
      tenantId,
      timezone: "Asia/Jakarta",
      schedule: defaultSchedule(),
      greetingMessage: "",
      offHoursMessage: "",
      isEnabled: false,
    };
  }
  return {
    tenantId: row.tenantId,
    timezone: row.timezone || "Asia/Jakarta",
    schedule: parseScheduleJson(row.scheduleJson),
    greetingMessage: row.greetingMessage ?? "",
    offHoursMessage: row.offHoursMessage ?? "",
    isEnabled: Boolean(row.isEnabled),
  };
}

export async function getBusinessHoursCached(tenantId: string): Promise<BusinessHoursConfig> {
  const key = cacheKeyBusinessHours(tenantId);
  const raw = await kvGetRaw(key);
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as { v?: BusinessHoursConfig; ts?: number };
      if (parsed && parsed.v && typeof parsed.ts === "number" && Date.now() - parsed.ts <= CACHE_TTL_S * 1000) {
        return parsed.v;
      }
    } catch {
      /* miss */
    }
  }
  const cfg = await getBusinessHoursRaw(tenantId);
  await kvPutRaw(key, JSON.stringify({ v: cfg, ts: Date.now() }), CACHE_TTL_S);
  return cfg;
}

export async function invalidateBusinessHoursCache(tenantId: string): Promise<void> {
  await kvDelete(cacheKeyBusinessHours(tenantId));
}

export async function saveBusinessHours(
  tenantId: string,
  input: {
    timezone?: string;
    schedule?: unknown;
    greetingMessage?: string;
    offHoursMessage?: string;
    isEnabled?: boolean;
  },
): Promise<BusinessHoursConfig> {
  const current = await getBusinessHoursRaw(tenantId);
  const next: BusinessHoursConfig = {
    tenantId,
    timezone: typeof input.timezone === "string" && input.timezone.trim() ? input.timezone.trim() : current.timezone,
    schedule: input.schedule !== undefined ? normalizeSchedule(input.schedule) : current.schedule,
    greetingMessage:
      typeof input.greetingMessage === "string" ? input.greetingMessage.slice(0, 2000) : current.greetingMessage,
    offHoursMessage:
      typeof input.offHoursMessage === "string" ? input.offHoursMessage.slice(0, 2000) : current.offHoursMessage,
    isEnabled: typeof input.isEnabled === "boolean" ? input.isEnabled : current.isEnabled,
  };
  await query(
    'INSERT INTO "TenantBusinessHours" ("tenantId", timezone, "scheduleJson", "greetingMessage", "offHoursMessage", "isEnabled", "createdAt", "updatedAt") ' +
      "VALUES ($1, $2, $3, $4, $5, $6, NOW(), NOW()) " +
      'ON CONFLICT ("tenantId") DO UPDATE SET timezone = EXCLUDED.timezone, "scheduleJson" = EXCLUDED."scheduleJson", ' +
      '"greetingMessage" = EXCLUDED."greetingMessage", "offHoursMessage" = EXCLUDED."offHoursMessage", ' +
      '"isEnabled" = EXCLUDED."isEnabled", "updatedAt" = NOW()',
    [
      tenantId,
      next.timezone,
      JSON.stringify(next.schedule),
      next.greetingMessage,
      next.offHoursMessage,
      next.isEnabled,
    ],
  );
  await invalidateBusinessHoursCache(tenantId);
  return next;
}

/**
 * Kirim greeting (jam kerja) atau off-hours message sekali per sesi (cooldown 6 jam).
 * Mengembalikan teks yang dikirim, atau null bila tidak ada yang dikirim.
 */
export async function maybeSendAutoGreeting(input: {
  tenantId: string;
  conversationId: string;
  botPaused?: boolean;
  now?: Date;
  send: (text: string) => Promise<void>;
}): Promise<{ sent: "greeting" | "off_hours"; text: string } | null> {
  if (input.botPaused) return null;
  const cfg = await getBusinessHoursCached(input.tenantId);
  if (!cfg.isEnabled) return null;
  const inHours = isWithinBusinessHours(cfg, input.now ?? new Date());
  const kind = inHours ? "greeting" : "off_hours";
  const text = (inHours ? cfg.greetingMessage : cfg.offHoursMessage).trim();
  if (!text) return null;

  const cooldownKey = `bh:cooldown:${input.tenantId}:${input.conversationId}:${kind}`;
  const existing = await kvGetRaw(cooldownKey);
  if (existing) return null;

  await input.send(text);
  // Tandai SETELAH kirim sukses agar kegagalan kirim bisa dicoba lagi.
  await kvPutRaw(cooldownKey, String(Date.now()), COOLDOWN_TTL_S);
  return { sent: kind, text };
}
