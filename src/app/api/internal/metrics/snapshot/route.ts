import { kvGetRaw, kvPutRaw } from "@/lib/cache/kv";
import { queryD1 } from "@/lib/d1";
import { getChatD1, queryChatD1 } from "@/lib/d1Chat";
import { getPlatformMetrics, listTenants, parsePlatformMetricRange } from "@/lib/platform";
import { query } from "@/lib/db";

const SNAPSHOT_CACHE_TTL_S = 120;

function safeEqual(a: string, b: string): boolean {
  const maxLen = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;
  for (let i = 0; i < maxLen; i += 1) {
    diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  }
  return diff === 0;
}

function authorize(req: Request): Response | null {
  const expected = process.env.PINTASEND_INTERNAL_SECRET || process.env.PORTAL_SERVICE_SECRET;
  if (!expected) return Response.json({ error: "Not found" }, { status: 404 });
  const presented = req.headers.get("X-Portal-Service-Secret") || "";
  if (!presented || !safeEqual(presented, expected)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  return null;
}

export async function GET(req: Request) {
  const denied = authorize(req);
  if (denied) return denied;

  const days = parsePlatformMetricRange(new URL(req.url).searchParams.get("days") ?? "7");
  const cacheKey = `internal:metrics:snapshot:days:${days}`;
  const cached = await kvGetRaw(cacheKey).catch(() => null);
  if (cached) {
    try {
      return Response.json(JSON.parse(cached));
    } catch {
      // Rebuild on malformed cache payload
    }
  }

  const [metrics, tenantList] = await Promise.all([
    getPlatformMetrics({ days }),
    listTenants({ limit: 100 }),
  ]);

  const mAny = metrics as unknown as Record<string, any>;
  const dailyRows: any[] = Array.isArray(mAny.dailyBreakdown)
    ? mAny.dailyBreakdown
    : Array.isArray(mAny.daily)
      ? mAny.daily
      : [];
  const daily_deltas: Array<{ date: string; key: string; op: "set"; value: number }> = [];
  for (const row of dailyRows) {
    if (!row?.day) continue;
    daily_deltas.push(
      { date: row.day, key: "messages_incoming", op: "set", value: Number(row.incoming ?? 0) },
      { date: row.day, key: "messages_outgoing", op: "set", value: Number(row.outgoing ?? 0) },
      { date: row.day, key: "messages_failed", op: "set", value: Number(row.failed ?? 0) },
    );
  }

  const devicesAttention = Array.isArray(mAny.devicesAttention) ? mAny.devicesAttention.length : 0;

  // Multi-backend (OpenWA vs GOWA) device breakdown — safe fallback if column not yet migrated.
  const backendStats = {
    openwa: { total: 0, online: 0, attention: 0 },
    gowa: { total: 0, online: 0, attention: 0 },
  };
  const tenantBackends = new Map<string, { openwa: number; gowa: number }>();
  const tenantLastUsage = new Map<string, string>();
  const tenantLastActive = new Map<string, string>();
  const bumpLatest = (map: Map<string, string>, id: string, iso: string | null | undefined) => {
    if (!id || !iso) return;
    const ms = Date.parse(iso);
    if (!Number.isFinite(ms)) return;
    const prev = map.get(id);
    if (!prev || ms > Date.parse(prev)) map.set(id, new Date(ms).toISOString());
  };

  try {
    const chatD1 = await getChatD1().catch(() => null);
    const [backendRows, perTenantRows, msgLastRows, devLastRows, auditLastRows] = await Promise.all([
      queryD1<{ backend: string; status: string; count: number }>(
        `SELECT COALESCE(backend, 'openwa') AS backend,
                COALESCE(status, 'unknown') AS status,
                COUNT(*) AS count
         FROM Device
         GROUP BY 1, 2`,
      ).catch(() =>
        query<{ backend: string; status: string; count: number }>(
          `SELECT COALESCE(backend, 'openwa') AS backend,
                  COALESCE(status, 'unknown') AS status,
                  COUNT(*)::int AS count
           FROM "Device"
           GROUP BY 1, 2`,
        ),
      ),
      queryD1<{ tenantId: string; backend: string; count: number }>(
        `SELECT tenantId, COALESCE(backend, 'openwa') AS backend, COUNT(*) AS count
         FROM Device
         WHERE tenantId IS NOT NULL
         GROUP BY 1, 2`,
      ).catch(() =>
        query<{ tenantId: string; backend: string; count: number }>(
          `SELECT "tenantId", COALESCE(backend, 'openwa') AS backend, COUNT(*)::int AS count
           FROM "Device"
           WHERE "tenantId" IS NOT NULL
           GROUP BY 1, 2`,
        ),
      ),
      chatD1
        ? queryChatD1<{ tenantId: string; lastAt: string | null }>(
            `SELECT "tenantId", MAX(COALESCE("triggeredAt", "createdAt")) AS "lastAt"
             FROM "MessageLog"
             WHERE "tenantId" IS NOT NULL
             GROUP BY "tenantId"`,
            [],
            chatD1,
          ).catch(() => [])
        : query<{ tenantId: string; lastAt: string | null }>(
            `SELECT "tenantId", MAX(COALESCE("triggeredAt", "createdAt"))::text AS "lastAt"
             FROM "MessageLog"
             WHERE "tenantId" IS NOT NULL
             GROUP BY "tenantId"`,
          ).catch(() => []),
      queryD1<{ tenantId: string; lastAt: string | null }>(
        `SELECT tenantId, MAX(updatedAt) AS lastAt
         FROM Device
         WHERE tenantId IS NOT NULL
         GROUP BY tenantId`,
      ).catch(() =>
        query<{ tenantId: string; lastAt: string | null }>(
          `SELECT "tenantId", MAX("updatedAt")::text AS "lastAt"
           FROM "Device"
           WHERE "tenantId" IS NOT NULL
           GROUP BY "tenantId"`,
        ).catch(() => []),
      ),
      query<{ tenantId: string; lastAt: string | null }>(
        `SELECT "tenantId", MAX("createdAt")::text AS "lastAt"
         FROM "AuditLog"
         WHERE "tenantId" IS NOT NULL
         GROUP BY "tenantId"`,
      ).catch(() => []),
    ]);
    for (const r of backendRows) {
      const key = r.backend === "gowa" ? "gowa" : "openwa";
      const cnt = Number(r.count ?? 0);
      backendStats[key].total += cnt;
      if (r.status === "ready" || r.status === "connected") {
        backendStats[key].online += cnt;
      } else {
        backendStats[key].attention += cnt;
      }
    }
    for (const r of perTenantRows) {
      const entry = tenantBackends.get(r.tenantId) ?? { openwa: 0, gowa: 0 };
      if (r.backend === "gowa") entry.gowa += Number(r.count ?? 0);
      else entry.openwa += Number(r.count ?? 0);
      tenantBackends.set(r.tenantId, entry);
    }
    for (const r of msgLastRows) {
      bumpLatest(tenantLastUsage, r.tenantId, r.lastAt);
      bumpLatest(tenantLastActive, r.tenantId, r.lastAt);
    }
    for (const r of devLastRows) bumpLatest(tenantLastActive, r.tenantId, r.lastAt);
    for (const r of auditLastRows) bumpLatest(tenantLastActive, r.tenantId, r.lastAt);
  } catch {
    // Non-fatal: keep zeroed backend breakdown if Device.backend isn't migrated yet.
  }

  const totalDevices = backendStats.openwa.total + backendStats.gowa.total;
  const onlineDevices = backendStats.openwa.online + backendStats.gowa.online;

  const tenants = tenantList.tenants.map((t) => ({
    tenant_id: t.id,
    tenant_code: t.id,
    name: t.name,
    plan_name: t.planName ?? null,
    status: t.suspendedAt ? "suspended" : "active",
    health_flag: t.suspendedAt ? "warning" : "ok",
    primary_usage_label: "pesan",
    primary_usage_value: Number(t.messages ?? 0),
    secondary_usage_value: Number(t.devices ?? 0),
    mrr_amount: 0,
    meta: {
      users: t.users,
      devices: t.devices,
      delay_enabled: t.delayEnabled,
      backends: tenantBackends.get(t.id) ?? { openwa: 0, gowa: 0 },
      last_login_at: null,
      last_usage_at: tenantLastUsage.get(t.id) ?? null,
      last_active_at: tenantLastActive.get(t.id) ?? null,
    },
  }));

  const payload = {
    app: "pintasend",
    health_status: devicesAttention > 0 ? "degraded" : "healthy",
    kpi: {
      active_tenants: tenants.filter((t) => t.status === "active").length,
      total_tenants: tenantList.total,
      devices_total: totalDevices,
      devices_online: onlineDevices,
      devices_attention: devicesAttention,
      devices_openwa_total: backendStats.openwa.total,
      devices_openwa_online: backendStats.openwa.online,
      devices_openwa_attention: backendStats.openwa.attention,
      devices_gowa_total: backendStats.gowa.total,
      devices_gowa_online: backendStats.gowa.online,
      devices_gowa_attention: backendStats.gowa.attention,
      mrr: Number(mAny.financial?.mrr ?? 0),
      revenue_mtd: Number(mAny.financial?.totalRevenueMtd ?? 0),
      orders_paid: Number(mAny.financial?.totalOrdersPaid ?? 0),
      prepaid_volume: Number(mAny.financial?.prepaidVolume ?? 0),
    },
    daily_deltas: daily_deltas.slice(0, 100),
    tenants: tenants.slice(0, 200),
    events: [],
  };
  await kvPutRaw(cacheKey, JSON.stringify(payload), SNAPSHOT_CACHE_TTL_S).catch(() => {});
  return Response.json(payload);
}
