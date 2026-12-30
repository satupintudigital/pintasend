// Helper outreach no-response gate untuk worker standalone (JS murni, tanpa deps).
// Sibling dari src/lib/outreachGate.ts — nama tabel, kolom, dan KV key HARUS identik.

export const DEFAULT_OUTREACH_SETTINGS = {
  enabled: true,
  maxNoResponse: 2,
  cooldownDays: 30,
  minGapHours: 24,
};

const OUTREACH_CFG_TTL_S = 86_400;
const D1_UPSERT_CHUNK_SIZE = 20;

function clampInt(raw, min, max, fallback) {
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
}

export function clampSettings(input) {
  return {
    enabled: typeof input?.enabled === "boolean" ? input.enabled : DEFAULT_OUTREACH_SETTINGS.enabled,
    maxNoResponse: clampInt(input?.maxNoResponse, 1, 10, DEFAULT_OUTREACH_SETTINGS.maxNoResponse),
    cooldownDays: clampInt(input?.cooldownDays, 1, 365, DEFAULT_OUTREACH_SETTINGS.cooldownDays),
    minGapHours: clampInt(input?.minGapHours, 0, 168, DEFAULT_OUTREACH_SETTINGS.minGapHours),
  };
}

export function formatOutreachSkipReason(count, pausedUntil) {
  const label = `${Math.max(1, Math.trunc(Number(count) || 1))}x tanpa respons`;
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

export async function readOutreachSettings(kv, client, tenantId) {
  const key = `outreach:cfg:${tenantId}`;
  if (kv) {
    try {
      const raw = await kv.get(key);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed?.v && typeof parsed.ts === "number" && Date.now() - parsed.ts < OUTREACH_CFG_TTL_S * 1000) {
          return clampSettings(parsed.v);
        }
      }
    } catch { /* fallback ke Neon */ }
  }

  let resolved = { ...DEFAULT_OUTREACH_SETTINGS };
  let loadedFromNeon = false;
  try {
    const res = await client.query(
      `SELECT enabled, "maxNoResponse", "cooldownDays", "minGapHours" FROM "TenantOutreachSettings" WHERE "tenantId" = $1 LIMIT 1`,
      [tenantId],
    );
    loadedFromNeon = true;
    if (res.rows[0]) resolved = clampSettings(res.rows[0]);
  } catch { /* fail-open default */ }

  if (kv && loadedFromNeon) {
    try {
      await kv.put(key, JSON.stringify({ v: resolved, ts: Date.now() }), { expirationTtl: OUTREACH_CFG_TTL_S });
    } catch { /* ignore cache write errors */ }
  }
  return resolved;
}

export async function loadPausedContactMap(client, tenantId, contactIds, now = new Date()) {
  const unique = Array.from(new Set((contactIds ?? []).filter(Boolean)));
  const map = new Map();
  if (unique.length === 0) return map;
  const res = await client.query(
    `SELECT "contactId", "noResponseCount", "outreachPausedUntil"
       FROM "ContactOutreachState"
      WHERE "tenantId" = $1 AND "contactId" = ANY($2::text[]) AND "outreachPausedUntil" > $3`,
    [tenantId, unique, now.toISOString()],
  );
  for (const r of res.rows) {
    const iso = r.outreachPausedUntil instanceof Date ? r.outreachPausedUntil.toISOString() : String(r.outreachPausedUntil);
    map.set(r.contactId, { noResponseCount: Number(r.noResponseCount ?? 0) || 0, outreachPausedUntil: iso });
  }
  return map;
}

export async function recordOutreachSentBatch(client, db, tenantId, contactIds, settings, uuidv7Fn, now = new Date()) {
  const safeSettings = clampSettings(settings);
  if (!safeSettings.enabled) return 0;
  const unique = Array.from(new Set((contactIds ?? []).filter(Boolean)));
  if (unique.length === 0) return 0;

  const nowIso = now.toISOString();
  const values = [
    tenantId,
    nowIso,
    safeSettings.minGapHours,
    safeSettings.maxNoResponse,
    safeSettings.cooldownDays,
  ];
  const tuples = [];
  for (const cid of unique) {
    const base = values.length;
    values.push(await uuidv7Fn(), cid);
    tuples.push(`($${base + 1}::text, $${base + 2}::text)`);
  }

  const res = await client.query(
    `WITH incoming(id, "contactId") AS (VALUES ${tuples.join(", ")}),
       calc AS (
         SELECT $1::text AS "tenantId", i.id, i."contactId", $2::timestamptz AS now_ts,
                $3::int AS min_gap_h, $4::int AS max_no_resp, $5::int AS cooldown_d
         FROM incoming i
       )
     INSERT INTO "ContactOutreachState" (
       id, "tenantId", "contactId", "noResponseCount", "lastOutreachSentAt", "outreachPausedUntil", "lastFlagReason", "updatedAt"
     )
     SELECT c.id, c."tenantId", c."contactId", 1, c.now_ts,
       CASE WHEN 1 >= c.max_no_resp THEN c.now_ts + make_interval(days => c.cooldown_d) ELSE NULL END,
       CASE WHEN 1 >= c.max_no_resp THEN '1x tanpa respons' ELSE NULL END, c.now_ts
     FROM calc c
     ON CONFLICT ("tenantId", "contactId") DO UPDATE SET
       "noResponseCount" = CASE
         WHEN "ContactOutreachState"."outreachPausedUntil" IS NOT NULL AND "ContactOutreachState"."outreachPausedUntil" <= $2::timestamptz THEN 1
         WHEN "ContactOutreachState"."lastOutreachSentAt" IS NOT NULL AND $3::int > 0 AND ($2::timestamptz - "ContactOutreachState"."lastOutreachSentAt") < make_interval(hours => $3::int) THEN "ContactOutreachState"."noResponseCount"
         ELSE "ContactOutreachState"."noResponseCount" + 1 END,
       "lastOutreachSentAt" = CASE
         WHEN "ContactOutreachState"."outreachPausedUntil" IS NOT NULL AND "ContactOutreachState"."outreachPausedUntil" <= $2::timestamptz THEN $2::timestamptz
         WHEN "ContactOutreachState"."lastOutreachSentAt" IS NOT NULL AND $3::int > 0 AND ($2::timestamptz - "ContactOutreachState"."lastOutreachSentAt") < make_interval(hours => $3::int) THEN "ContactOutreachState"."lastOutreachSentAt"
         ELSE $2::timestamptz END,
       "outreachPausedUntil" = CASE
         WHEN "ContactOutreachState"."outreachPausedUntil" IS NOT NULL AND "ContactOutreachState"."outreachPausedUntil" <= $2::timestamptz THEN
           CASE WHEN 1 >= $4::int THEN $2::timestamptz + make_interval(days => $5::int) ELSE NULL END
         WHEN "ContactOutreachState"."lastOutreachSentAt" IS NOT NULL AND $3::int > 0 AND ($2::timestamptz - "ContactOutreachState"."lastOutreachSentAt") < make_interval(hours => $3::int) THEN "ContactOutreachState"."outreachPausedUntil"
         WHEN ("ContactOutreachState"."noResponseCount" + 1) >= $4::int THEN $2::timestamptz + make_interval(days => $5::int)
         ELSE NULL END,
       "lastFlagReason" = CASE
         WHEN "ContactOutreachState"."outreachPausedUntil" IS NOT NULL AND "ContactOutreachState"."outreachPausedUntil" <= $2::timestamptz THEN
           CASE WHEN 1 >= $4::int THEN '1x tanpa respons' ELSE NULL END
         WHEN "ContactOutreachState"."lastOutreachSentAt" IS NOT NULL AND $3::int > 0 AND ($2::timestamptz - "ContactOutreachState"."lastOutreachSentAt") < make_interval(hours => $3::int) THEN "ContactOutreachState"."lastFlagReason"
         WHEN ("ContactOutreachState"."noResponseCount" + 1) >= $4::int THEN ("ContactOutreachState"."noResponseCount" + 1)::text || 'x tanpa respons'
         ELSE NULL END,
       "updatedAt" = $2::timestamptz
     RETURNING "contactId", "noResponseCount", "lastOutreachSentAt", "outreachPausedUntil"`,
    values,
  );

  if (db && res.rows.length > 0) {
    for (let i = 0; i < res.rows.length; i += D1_UPSERT_CHUNK_SIZE) {
      const chunk = res.rows.slice(i, i + D1_UPSERT_CHUNK_SIZE);
      const d1Params = [tenantId, nowIso];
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
        await db
          .prepare(
            `INSERT INTO "OutreachActiveGate" ("tenantId", "contactId", "noResponseCount", "lastOutreachSentAt", "outreachPausedUntil", "updatedAt") ` +
              `VALUES ${d1Tuples.join(", ")} ` +
              `ON CONFLICT ("tenantId", "contactId") DO UPDATE SET ` +
              `"noResponseCount" = excluded."noResponseCount", ` +
              `"lastOutreachSentAt" = excluded."lastOutreachSentAt", ` +
              `"outreachPausedUntil" = excluded."outreachPausedUntil", ` +
              `"updatedAt" = excluded."updatedAt"`,
          )
          .bind(...d1Params)
          .run();
      } catch (err) {
        console.warn("outreachGate: D1 mirror upsert failed", err);
      }
    }
  }
  return res.rows.length;
}
