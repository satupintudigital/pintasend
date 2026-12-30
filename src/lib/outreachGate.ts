import { kvDelete, kvGetRaw, kvPutRaw } from "@/lib/cache/kv";
import { queryD1, queryD1One } from "@/lib/d1";
import { query, queryOne } from "@/lib/db";
import { uuidv7 } from "./uuidv7";

export interface TenantOutreachSettings {
  enabled: boolean;
  maxNoResponse: number;
  cooldownDays: number;
  minGapHours: number;
}

export interface OutreachStateRow {
  noResponseCount: number;
  lastOutreachSentAt: string | null;
  outreachPausedUntil: string | null;
  lastFlagReason: string | null;
}

export type OutreachStatus = "active" | "warning" | "paused";

export const DEFAULT_OUTREACH_SETTINGS: TenantOutreachSettings = {
  enabled: true,
  maxNoResponse: 2,
  cooldownDays: 30,
  minGapHours: 24,
};

const OUTREACH_CFG_TTL_S = 86_400;
const D1_UPSERT_CHUNK_SIZE = 20;
const D1_DELETE_CHUNK_SIZE = 50;

export function outreachConfigCacheKey(tenantId: string): string {
  return `outreach:cfg:${tenantId}`;
}

export function clampOutreachSettings(
  input: Partial<TenantOutreachSettings> | null | undefined,
  base: TenantOutreachSettings = DEFAULT_OUTREACH_SETTINGS,
): TenantOutreachSettings {
  const clampInt = (raw: unknown, min: number, max: number, fallback: number): number => {
    if (
      raw === null ||
      raw === undefined ||
      typeof raw === "boolean" ||
      (typeof raw === "string" && raw.trim() === "")
    ) {
      return fallback;
    }
    const n = Number(raw);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, Math.trunc(n)));
  };
  return {
    enabled: typeof input?.enabled === "boolean" ? input.enabled : base.enabled,
    maxNoResponse: clampInt(input?.maxNoResponse, 1, 10, base.maxNoResponse),
    cooldownDays: clampInt(input?.cooldownDays, 1, 365, base.cooldownDays),
    minGapHours: clampInt(input?.minGapHours, 0, 168, base.minGapHours),
  };
}

export interface EvaluatedOutreachOutcome extends OutreachStateRow {
  changed: boolean;
}

export function evaluateOutreachSendOutcome(
  current: OutreachStateRow | null | undefined,
  settings: TenantOutreachSettings,
  now: Date = new Date(),
): EvaluatedOutreachOutcome {
  if (!settings.enabled) {
    return {
      changed: false,
      noResponseCount: current?.noResponseCount ?? 0,
      lastOutreachSentAt: current?.lastOutreachSentAt ?? null,
      outreachPausedUntil: current?.outreachPausedUntil ?? null,
      lastFlagReason: current?.lastFlagReason ?? null,
    };
  }

  const nowMs = now.getTime();
  const pausedMs = current?.outreachPausedUntil ? new Date(current.outreachPausedUntil).getTime() : NaN;
  const recovered = Number.isFinite(pausedMs) && pausedMs <= nowMs;

  const baseCount = recovered ? 0 : Math.max(0, Number(current?.noResponseCount ?? 0) || 0);
  const baseLastSent = recovered ? null : (current?.lastOutreachSentAt ?? null);
  const lastSentMs = baseLastSent ? new Date(baseLastSent).getTime() : NaN;

  const minGapMs = Math.max(0, settings.minGapHours) * 3_600_000;
  if (Number.isFinite(lastSentMs) && minGapMs > 0 && nowMs - lastSentMs < minGapMs) {
    return {
      changed: false,
      noResponseCount: baseCount,
      lastOutreachSentAt: baseLastSent,
      outreachPausedUntil: recovered ? null : (current?.outreachPausedUntil ?? null),
      lastFlagReason: recovered ? null : (current?.lastFlagReason ?? null),
    };
  }

  const nextCount = baseCount + 1;
  const shouldPause = nextCount >= settings.maxNoResponse;
  const pausedUntilIso = shouldPause
    ? new Date(nowMs + Math.max(1, settings.cooldownDays) * 86_400_000).toISOString()
    : null;

  return {
    changed: true,
    noResponseCount: nextCount,
    lastOutreachSentAt: now.toISOString(),
    outreachPausedUntil: pausedUntilIso,
    lastFlagReason: shouldPause ? `${nextCount}x tanpa respons` : null,
  };
}

export function isContactOutreachPaused(
  state: Pick<OutreachStateRow, "outreachPausedUntil"> | null | undefined,
  settings: Pick<TenantOutreachSettings, "enabled">,
  now: Date = new Date(),
): boolean {
  if (!settings.enabled || !state?.outreachPausedUntil) return false;
  const ms = new Date(state.outreachPausedUntil).getTime();
  return Number.isFinite(ms) && ms > now.getTime();
}

export function deriveOutreachStatus(
  state: { noResponseCount?: number | null; outreachPausedUntil?: string | Date | null } | null | undefined,
  now: Date = new Date(),
): OutreachStatus {
  const pausedRaw = state?.outreachPausedUntil;
  if (pausedRaw) {
    const ms = pausedRaw instanceof Date ? pausedRaw.getTime() : new Date(pausedRaw).getTime();
    if (Number.isFinite(ms) && ms > now.getTime()) return "paused";
    return "active";
  }
  return (Number(state?.noResponseCount ?? 0) || 0) > 0 ? "warning" : "active";
}

export function formatOutreachSkipReason(count: number, pausedUntil: string | Date | null): string {
  const label = `${Math.max(1, Math.trunc(count || 1))}x tanpa respons`;
  if (!pausedUntil) return `Dilewati: ${label}`;
  const d = pausedUntil instanceof Date ? pausedUntil : new Date(pausedUntil);
  if (Number.isNaN(d.getTime())) return `Dilewati: ${label}`;
  const formatted = new Intl.DateTimeFormat("id-ID", {
    timeZone: "Asia/Jakarta",
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(d);
  return `Dilewati: ${label} hingga ${formatted}`;
}

export async function getTenantOutreachSettings(tenantId: string): Promise<TenantOutreachSettings> {
  const cacheKey = outreachConfigCacheKey(tenantId);
  const raw = await kvGetRaw(cacheKey);
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as { v?: Partial<TenantOutreachSettings>; ts?: number };
      if (parsed?.v && typeof parsed.ts === "number" && Date.now() - parsed.ts < OUTREACH_CFG_TTL_S * 1000) {
        return clampOutreachSettings(parsed.v);
      }
    } catch {
      // Cache korup — lanjut fallback Neon.
    }
  }

  let resolved = DEFAULT_OUTREACH_SETTINGS;
  let loadedFromNeon = false;
  try {
    const row = await queryOne<Partial<TenantOutreachSettings>>(
      'SELECT enabled, "maxNoResponse", "cooldownDays", "minGapHours" FROM "TenantOutreachSettings" WHERE "tenantId" = $1 LIMIT 1',
      [tenantId],
    );
    loadedFromNeon = true;
    if (row) resolved = clampOutreachSettings(row);
  } catch {
    // Fail-open ke default bila Neon belum termigrasi / timeout sesaat.
  }

  if (loadedFromNeon) {
    try {
      await kvPutRaw(cacheKey, JSON.stringify({ v: resolved, ts: Date.now() }), OUTREACH_CFG_TTL_S);
    } catch {
      // Ignore cache write errors.
    }
  }
  return resolved;
}

export async function updateTenantOutreachSettings(
  tenantId: string,
  patch: Partial<TenantOutreachSettings>,
): Promise<TenantOutreachSettings> {
  const current = await getTenantOutreachSettings(tenantId);
  const next = clampOutreachSettings(patch, current);
  const row = await queryOne<Partial<TenantOutreachSettings>>(
    'INSERT INTO "TenantOutreachSettings" ("tenantId", enabled, "maxNoResponse", "cooldownDays", "minGapHours", "updatedAt") ' +
      "VALUES ($1, $2, $3, $4, $5, NOW()) " +
      'ON CONFLICT ("tenantId") DO UPDATE SET ' +
      'enabled = EXCLUDED.enabled, "maxNoResponse" = EXCLUDED."maxNoResponse", ' +
      '"cooldownDays" = EXCLUDED."cooldownDays", "minGapHours" = EXCLUDED."minGapHours", "updatedAt" = NOW() ' +
      'RETURNING enabled, "maxNoResponse", "cooldownDays", "minGapHours"',
    [tenantId, next.enabled, next.maxNoResponse, next.cooldownDays, next.minGapHours],
  );
  try {
    await kvDelete(outreachConfigCacheKey(tenantId));
  } catch {
    // Ignore cache invalidation errors.
  }
  return clampOutreachSettings(row ?? next);
}

export async function loadPausedContactMap(
  tenantId: string,
  contactIds: string[],
  now: Date = new Date(),
): Promise<Map<string, { noResponseCount: number; outreachPausedUntil: string }>> {
  const unique = Array.from(new Set(contactIds.filter(Boolean)));
  const result = new Map<string, { noResponseCount: number; outreachPausedUntil: string }>();
  if (unique.length === 0) return result;
  const rows = await query<{ contactId: string; noResponseCount: number; outreachPausedUntil: Date | string }>(
    'SELECT "contactId", "noResponseCount", "outreachPausedUntil" FROM "ContactOutreachState" ' +
      'WHERE "tenantId" = $1 AND "contactId" = ANY($2::text[]) AND "outreachPausedUntil" > $3',
    [tenantId, unique, now.toISOString()],
  );
  for (const r of rows) {
    const iso =
      r.outreachPausedUntil instanceof Date ? r.outreachPausedUntil.toISOString() : String(r.outreachPausedUntil);
    result.set(r.contactId, { noResponseCount: Number(r.noResponseCount ?? 0) || 0, outreachPausedUntil: iso });
  }
  return result;
}

export async function recordOutreachSentBatch(
  tenantId: string,
  contactIds: string[],
  settings: TenantOutreachSettings,
  now: Date = new Date(),
): Promise<number> {
  const safeSettings = clampOutreachSettings(settings);
  if (!safeSettings.enabled) return 0;
  const unique = Array.from(new Set(contactIds.filter(Boolean)));
  if (unique.length === 0) return 0;

  const nowIso = now.toISOString();
  const values: unknown[] = [
    tenantId,
    nowIso,
    safeSettings.minGapHours,
    safeSettings.maxNoResponse,
    safeSettings.cooldownDays,
  ];
  const tuples = unique.map((cid) => {
    const base = values.length;
    values.push(uuidv7(), cid);
    return `($${base + 1}::text, $${base + 2}::text)`;
  });

  const updated = await query<{
    contactId: string;
    noResponseCount: number;
    lastOutreachSentAt: Date | string | null;
    outreachPausedUntil: Date | string | null;
  }>(
    `WITH incoming(id, "contactId") AS (VALUES ${tuples.join(", ")}), ` +
      `calc AS (SELECT $1::text AS "tenantId", i.id, i."contactId", $2::timestamptz AS now_ts, ` +
      `  $3::int AS min_gap_h, $4::int AS max_no_resp, $5::int AS cooldown_d FROM incoming i) ` +
      `INSERT INTO "ContactOutreachState" (` +
      `  id, "tenantId", "contactId", "noResponseCount", "lastOutreachSentAt", "outreachPausedUntil", "lastFlagReason", "updatedAt"` +
      `) SELECT ` +
      `  c.id, c."tenantId", c."contactId", 1, c.now_ts, ` +
      `  CASE WHEN 1 >= c.max_no_resp THEN c.now_ts + make_interval(days => c.cooldown_d) ELSE NULL END, ` +
      `  CASE WHEN 1 >= c.max_no_resp THEN '1x tanpa respons' ELSE NULL END, c.now_ts ` +
      `FROM calc c ` +
      `ON CONFLICT ("tenantId", "contactId") DO UPDATE SET ` +
      `  "noResponseCount" = CASE ` +
      `    WHEN "ContactOutreachState"."outreachPausedUntil" IS NOT NULL AND "ContactOutreachState"."outreachPausedUntil" <= $2::timestamptz THEN 1 ` +
      `    WHEN "ContactOutreachState"."lastOutreachSentAt" IS NOT NULL AND $3::int > 0 AND ($2::timestamptz - "ContactOutreachState"."lastOutreachSentAt") < make_interval(hours => $3::int) THEN "ContactOutreachState"."noResponseCount" ` +
      `    ELSE "ContactOutreachState"."noResponseCount" + 1 END, ` +
      `  "lastOutreachSentAt" = CASE ` +
      `    WHEN "ContactOutreachState"."outreachPausedUntil" IS NOT NULL AND "ContactOutreachState"."outreachPausedUntil" <= $2::timestamptz THEN $2::timestamptz ` +
      `    WHEN "ContactOutreachState"."lastOutreachSentAt" IS NOT NULL AND $3::int > 0 AND ($2::timestamptz - "ContactOutreachState"."lastOutreachSentAt") < make_interval(hours => $3::int) THEN "ContactOutreachState"."lastOutreachSentAt" ` +
      `    ELSE $2::timestamptz END, ` +
      `  "outreachPausedUntil" = CASE ` +
      `    WHEN "ContactOutreachState"."outreachPausedUntil" IS NOT NULL AND "ContactOutreachState"."outreachPausedUntil" <= $2::timestamptz THEN ` +
      `      CASE WHEN 1 >= $4::int THEN $2::timestamptz + make_interval(days => $5::int) ELSE NULL END ` +
      `    WHEN "ContactOutreachState"."lastOutreachSentAt" IS NOT NULL AND $3::int > 0 AND ($2::timestamptz - "ContactOutreachState"."lastOutreachSentAt") < make_interval(hours => $3::int) THEN "ContactOutreachState"."outreachPausedUntil" ` +
      `    WHEN ("ContactOutreachState"."noResponseCount" + 1) >= $4::int THEN $2::timestamptz + make_interval(days => $5::int) ` +
      `    ELSE NULL END, ` +
      `  "lastFlagReason" = CASE ` +
      `    WHEN "ContactOutreachState"."outreachPausedUntil" IS NOT NULL AND "ContactOutreachState"."outreachPausedUntil" <= $2::timestamptz THEN ` +
      `      CASE WHEN 1 >= $4::int THEN '1x tanpa respons' ELSE NULL END ` +
      `    WHEN "ContactOutreachState"."lastOutreachSentAt" IS NOT NULL AND $3::int > 0 AND ($2::timestamptz - "ContactOutreachState"."lastOutreachSentAt") < make_interval(hours => $3::int) THEN "ContactOutreachState"."lastFlagReason" ` +
      `    WHEN ("ContactOutreachState"."noResponseCount" + 1) >= $4::int THEN ("ContactOutreachState"."noResponseCount" + 1)::text || 'x tanpa respons' ` +
      `    ELSE NULL END, ` +
      `  "updatedAt" = $2::timestamptz ` +
      `RETURNING "contactId", "noResponseCount", "lastOutreachSentAt", "outreachPausedUntil"`,
    values,
  );

  for (let i = 0; i < updated.length; i += D1_UPSERT_CHUNK_SIZE) {
    const chunk = updated.slice(i, i + D1_UPSERT_CHUNK_SIZE);
    const d1Params: unknown[] = [tenantId, nowIso];
    const d1Tuples = chunk.map((r) => {
      const base = d1Params.length;
      const lastIso =
        r.lastOutreachSentAt instanceof Date ? r.lastOutreachSentAt.toISOString() : (r.lastOutreachSentAt ?? null);
      const pausedIso =
        r.outreachPausedUntil instanceof Date ? r.outreachPausedUntil.toISOString() : (r.outreachPausedUntil ?? null);
      d1Params.push(r.contactId, Number(r.noResponseCount ?? 0) || 0, lastIso, pausedIso);
      return `(?1, ?${base + 1}, ?${base + 2}, ?${base + 3}, ?${base + 4}, ?2)`;
    });
    try {
      await queryD1(
        'INSERT INTO "OutreachActiveGate" ("tenantId", "contactId", "noResponseCount", "lastOutreachSentAt", "outreachPausedUntil", "updatedAt") ' +
          `VALUES ${d1Tuples.join(", ")} ` +
          'ON CONFLICT ("tenantId", "contactId") DO UPDATE SET ' +
          '"noResponseCount" = excluded."noResponseCount", "lastOutreachSentAt" = excluded."lastOutreachSentAt", ' +
          '"outreachPausedUntil" = excluded."outreachPausedUntil", "updatedAt" = excluded."updatedAt"',
        d1Params,
      );
    } catch (err) {
      console.warn("outreachGate: D1 mirror upsert failed", err);
    }
  }
  return updated.length;
}

export async function recordContactResponseIfActive(
  tenantId: string,
  contactId: string,
  now: Date = new Date(),
): Promise<boolean> {
  if (!tenantId || !contactId) return false;
  let active: { hit?: number } | undefined;
  try {
    active = await queryD1One<{ hit?: number }>(
      'SELECT 1 AS hit FROM "OutreachActiveGate" WHERE "tenantId" = ?1 AND "contactId" = ?2 LIMIT 1',
      [tenantId, contactId],
    );
  } catch {
    // Fail-open agar pesan masuk / Inbox tidak pernah terganggu oleh D1 sesaat.
    return false;
  }
  if (!active) return false;

  const nowIso = now.toISOString();
  try {
    await query(
      'UPDATE "ContactOutreachState" SET "noResponseCount" = 0, "outreachPausedUntil" = NULL, ' +
        '"lastFlagReason" = NULL, "lastContactResponseAt" = $3, "updatedAt" = $3 ' +
        'WHERE "tenantId" = $1 AND "contactId" = $2 AND ("noResponseCount" > 0 OR "outreachPausedUntil" IS NOT NULL)',
      [tenantId, contactId, nowIso],
    );
  } catch (err) {
    console.warn("outreachGate: Neon reset failed on contact response", err);
    return false;
  }

  try {
    await queryD1('DELETE FROM "OutreachActiveGate" WHERE "tenantId" = ?1 AND "contactId" = ?2', [
      tenantId,
      contactId,
    ]);
  } catch (err) {
    console.warn("outreachGate: D1 mirror delete failed after Neon reset", err);
  }
  return true;
}

export async function resetContactOutreach(tenantId: string, contactIds: string[]): Promise<number> {
  const unique = Array.from(new Set(contactIds.filter(Boolean)));
  if (unique.length === 0) return 0;
  const rows = await query<{ contactId: string }>(
    'UPDATE "ContactOutreachState" SET "noResponseCount" = 0, "outreachPausedUntil" = NULL, ' +
      '"lastFlagReason" = NULL, "updatedAt" = NOW() ' +
      'WHERE "tenantId" = $1 AND "contactId" = ANY($2::text[]) RETURNING "contactId"',
    [tenantId, unique],
  );
  for (let i = 0; i < unique.length; i += D1_DELETE_CHUNK_SIZE) {
    const chunk = unique.slice(i, i + D1_DELETE_CHUNK_SIZE);
    const placeholders = chunk.map((_, idx) => `?${idx + 2}`).join(", ");
    try {
      await queryD1(
        `DELETE FROM "OutreachActiveGate" WHERE "tenantId" = ?1 AND "contactId" IN (${placeholders})`,
        [tenantId, ...chunk],
      );
    } catch {
      // Ignore D1 mirror delete errors.
    }
  }
  return rows.length;
}
