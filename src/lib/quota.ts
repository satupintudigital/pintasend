import { kvDelete, kvGetRaw, kvPutRaw } from "@/lib/cache/kv";
import { query, queryOne } from "@/lib/db";
import { getChatD1, queryChatD1One } from "@/lib/d1Chat";
import { monthStartWib, dayStartWib, currentDateKeyWib } from "./quotaCounter";
import {
  ADDON_AI_REPLIES,
  ADDON_FAQ_ENTRIES,
  DEMO_OCR_DAILY_QUOTA,
  DEMO_OCR_OVERFLOW_AI_WEIGHT,
  EXTRA_AI_500_ADDON_KEY,
  EXTRA_FAQ_50_ADDON_KEY,
  demoOcrPeriodKey,
} from "./addonKeys";

// Sumber tunggal definisi awal bulan WIB — dipakai counter KV & query Neon.
export { monthStartWib, dayStartWib };

export interface QuotaInfo {
  maxDevices: number;
  maxUsers: number;
  maxMessagesPerMonth: number | null;
}

interface QuotaRow {
  maxDevices: number | null;
  maxUsers: number | null;
  maxMessagesPerMonth: number | null;
}

function toQuota(row: QuotaRow): QuotaInfo {
  return {
    maxDevices: row.maxDevices ?? 0,
    maxUsers: row.maxUsers ?? 0,
    maxMessagesPerMonth: row.maxMessagesPerMonth ?? null,
  };
}

// Quota tenant = join Tenant → Plan. Tanpa plan → null (tidak dikuota —
// aman saat migrasi, tenant lama tidak terpotong).
export async function getTenantQuota(tenantId: string): Promise<QuotaInfo | null> {
  const row = await queryOne<QuotaRow>(
    'SELECT p."maxDevices", p."maxUsers", p."maxMessagesPerMonth" FROM "Tenant" t ' +
      'LEFT JOIN "Plan" p ON p.id = t."planId" WHERE t.id = $1',
    [tenantId],
  );
  return row ? toQuota(row) : null;
}

export async function countDevices(tenantId: string): Promise<number> {
  const rows = await query<{ count: number }>(
    'SELECT COUNT(*)::int AS count FROM "Device" WHERE "tenantId" = $1',
    [tenantId],
  );
  return rows[0]?.count ?? 0;
}

export async function countUsers(tenantId: string): Promise<number> {
  const rows = await query<{ count: number }>(
    'SELECT COUNT(*)::int AS count FROM "User" WHERE "tenantId" = $1',
    [tenantId],
  );
  return rows[0]?.count ?? 0;
}

export async function countMessagesThisMonth(tenantId: string): Promise<number> {
  const rows = await query<{ count: number }>(
    'SELECT COUNT(*)::int AS count FROM "MessageLog" ' +
      'WHERE "tenantId" = $1 AND direction = \'outgoing\' ' +
      "AND COALESCE(status, '') <> 'failed' AND \"createdAt\" >= $2",
    [tenantId, monthStartWib()],
  );
  return rows[0]?.count ?? 0;
}

export type QuotaCheck = { ok: boolean; used: number; max: number | null };

export async function checkDeviceQuota(tenantId: string): Promise<QuotaCheck> {
  const quota = await getTenantQuota(tenantId);
  if (!quota) return { ok: true, used: 0, max: null };
  const used = await countDevices(tenantId);
  return { ok: used < quota.maxDevices, used, max: quota.maxDevices };
}

export async function checkUserQuota(tenantId: string): Promise<QuotaCheck> {
  const quota = await getTenantQuota(tenantId);
  if (!quota) return { ok: true, used: 0, max: null };
  const used = await countUsers(tenantId);
  return { ok: used < quota.maxUsers, used, max: quota.maxUsers };
}

export async function countFaqEntries(tenantId: string): Promise<number> {
  const rows = await query<{ count: number }>(
    'SELECT COUNT(*)::int AS count FROM "KnowledgeEntry" WHERE "tenantId" = $1',
    [tenantId],
  );
  return rows[0]?.count ?? 0;
}

async function countActiveAddon(tenantId: string, key: string): Promise<number> {
  const rows = await query<{ count: number }>(
    'SELECT COALESCE(SUM(COALESCE(quantity, 1)), 0)::int AS count FROM "TenantAddon" ' +
      'WHERE "tenantId" = $1 AND key = $2 AND active = true ' +
      'AND ("activeUntil" IS NULL OR "activeUntil" > NOW())',
    [tenantId, key],
  );
  return Number(rows[0]?.count ?? 0);
}

// Kuota FAQ/Knowledge Base = Plan.maxFaq + bonus add-on Extra FAQ.
// null / tanpa plan = unlimited.
export async function checkFaqQuota(tenantId: string): Promise<QuotaCheck> {
  const row = await queryOne<{ maxFaq: number | null }>(
    'SELECT p."maxFaq" FROM "Tenant" t LEFT JOIN "Plan" p ON p.id = t."planId" WHERE t.id = $1',
    [tenantId],
  );
  if (!row || row.maxFaq === null) return { ok: true, used: 0, max: null };
  const used = await countFaqEntries(tenantId);
  const bonus = (await countActiveAddon(tenantId, EXTRA_FAQ_50_ADDON_KEY)) * ADDON_FAQ_ENTRIES;
  const max = row.maxFaq + bonus;
  return { ok: used < max, used, max };
}

export async function countAiRepliesThisMonth(tenantId: string): Promise<number> {
  const startWib = monthStartWib();
  try {
    const d1 = await getChatD1();
    if (d1) {
      const startUtcIso = new Date(startWib).toISOString();
      const row = await queryChatD1One<{ count: number }>(
        'SELECT COALESCE(SUM(COALESCE(weight, 1)), 0) AS count FROM "AiUsageLog" ' +
          "WHERE \"tenantId\" = ?1 AND feature IN ('auto_reply', 'chat_summary', 'ai_insights') AND status = 'success' " +
          'AND COALESCE("walletChargedIdr", 0) = 0 AND "createdAt" >= ?2',
        [tenantId, startUtcIso],
        d1,
      );
      return Math.round(Number(row?.count ?? 0) * 100) / 100;
    }
  } catch {
    // Fallback ke Neon bila D1 sedang tidak tersedia.
  }
  const rows = await query<{ count: number }>(
    'SELECT COALESCE(SUM(COALESCE(weight, 1)), 0)::double precision AS count FROM "AiUsageLog" ' +
      "WHERE \"tenantId\" = $1 AND feature IN ('auto_reply', 'chat_summary', 'ai_insights') AND status = 'success' " +
      'AND COALESCE("walletChargedIdr", 0) = 0 AND "createdAt" >= $2',
    [tenantId, startWib],
  );
  return Math.round(Number(rows[0]?.count ?? 0) * 100) / 100;
}

export async function countRawAiRepliesToday(
  tenantId: string,
  now = new Date(),
): Promise<number> {
  const startWib = dayStartWib(now);
  try {
    const d1 = await getChatD1();
    if (d1) {
      const startUtcIso = new Date(startWib).toISOString();
      const row = await queryChatD1One<{ count: number }>(
        'SELECT COALESCE(SUM(COALESCE(weight, 1)), 0) AS count FROM "AiUsageLog" ' +
          "WHERE \"tenantId\" = ?1 AND feature IN ('auto_reply', 'chat_summary', 'ai_insights') AND status = 'success' " +
          'AND "createdAt" >= ?2',
        [tenantId, startUtcIso],
        d1,
      );
      return Math.round(Number(row?.count ?? 0) * 100) / 100;
    }
  } catch {
    // Fallback ke Neon bila D1 sedang tidak tersedia.
  }
  const rows = await query<{ count: number }>(
    'SELECT COALESCE(SUM(COALESCE(weight, 1)), 0)::double precision AS count FROM "AiUsageLog" ' +
      "WHERE \"tenantId\" = $1 AND feature IN ('auto_reply', 'chat_summary', 'ai_insights') AND status = 'success' " +
      'AND "createdAt" >= $2',
    [tenantId, startWib],
  );
  return Math.round(Number(rows[0]?.count ?? 0) * 100) / 100;
}

export async function countDemoOcrOverflowAiUnitsToday(
  tenantId: string,
  now = new Date(),
): Promise<number> {
  const periodKey = demoOcrPeriodKey(currentDateKeyWib(now));
  try {
    const row = await queryOne<{ used: number }>(
      'SELECT "used" FROM "OcrQuotaCounter" WHERE "tenantId" = $1 AND "periodKey" = $2',
      [tenantId, periodKey],
    );
    const used = Number(row?.used ?? 0);
    if (!Number.isFinite(used) || used <= DEMO_OCR_DAILY_QUOTA) return 0;
    return (used - DEMO_OCR_DAILY_QUOTA) * DEMO_OCR_OVERFLOW_AI_WEIGHT;
  } catch {
    // Jangan lumpuhkan auto-reply teks bila counter OCR sedang bermasalah;
    // gate OCR sendiri tetap fail-closed.
    return 0;
  }
}

export async function countAiRepliesToday(
  tenantId: string,
  now = new Date(),
): Promise<number> {
  const raw = await countRawAiRepliesToday(tenantId, now);
  const overflow = await countDemoOcrOverflowAiUnitsToday(tenantId, now);
  return raw + overflow;
}

const AI_QUOTA_CONFIG_TTL_S = 3600;
const aiQuotaCacheKey = (tenantId: string) => `tenant:quota:ai:${tenantId}`;

interface CachedAiQuotaConfig {
  maxAiRepliesPerMonth: number | null;
  maxAiRepliesPerDay: number | null;
  addonCount: number;
  hasPlan: boolean;
}

export async function invalidateAiQuotaCache(tenantId: string): Promise<void> {
  await kvDelete(aiQuotaCacheKey(tenantId)).catch(() => {});
}

// Kuota balasan AI otomatis = Plan.maxAiRepliesPerMonth + bonus add-on Extra AI.
// Bila Plan.maxAiRepliesPerDay terisi (paket Demo), batas dihitung per hari WIB.
// Plan/addon di-cache di KV (1 jam) & counter dibaca dari D1 → 0 Neon di hot path.
export async function checkAiReplyQuota(tenantId: string): Promise<QuotaCheck> {
  const key = aiQuotaCacheKey(tenantId);
  const raw = await kvGetRaw(key).catch(() => null);
  if (raw) {
    try {
      const cfg = JSON.parse(raw) as CachedAiQuotaConfig;
      if (cfg && typeof cfg.hasPlan === "boolean") {
        if (!cfg.hasPlan) return { ok: true, used: 0, max: null };
        if (cfg.maxAiRepliesPerDay != null) {
          const used = await countAiRepliesToday(tenantId);
          return { ok: used < cfg.maxAiRepliesPerDay, used, max: cfg.maxAiRepliesPerDay };
        }
        if (cfg.maxAiRepliesPerMonth === null) return { ok: true, used: 0, max: null };
        const used = await countAiRepliesThisMonth(tenantId);
        const max = cfg.maxAiRepliesPerMonth + cfg.addonCount * ADDON_AI_REPLIES;
        return { ok: used < max, used, max };
      }
    } catch {
      // Refresh on malformed cache payload
    }
  }

  const row = await queryOne<{
    maxAiRepliesPerMonth: number | null;
    maxAiRepliesPerDay?: number | null;
  }>(
    'SELECT p."maxAiRepliesPerMonth", p."maxAiRepliesPerDay" FROM "Tenant" t LEFT JOIN "Plan" p ON p.id = t."planId" WHERE t.id = $1',
    [tenantId],
  );
  if (!row) {
    const empty: CachedAiQuotaConfig = {
      hasPlan: false,
      maxAiRepliesPerMonth: null,
      maxAiRepliesPerDay: null,
      addonCount: 0,
    };
    await kvPutRaw(key, JSON.stringify(empty), AI_QUOTA_CONFIG_TTL_S).catch(() => {});
    return { ok: true, used: 0, max: null };
  }
  if (row.maxAiRepliesPerDay != null) {
    const cfg: CachedAiQuotaConfig = {
      hasPlan: true,
      maxAiRepliesPerMonth: row.maxAiRepliesPerMonth ?? null,
      maxAiRepliesPerDay: row.maxAiRepliesPerDay,
      addonCount: 0,
    };
    await kvPutRaw(key, JSON.stringify(cfg), AI_QUOTA_CONFIG_TTL_S).catch(() => {});
    const used = await countAiRepliesToday(tenantId);
    return { ok: used < row.maxAiRepliesPerDay, used, max: row.maxAiRepliesPerDay };
  }
  if (row.maxAiRepliesPerMonth === null) {
    const cfg: CachedAiQuotaConfig = {
      hasPlan: true,
      maxAiRepliesPerMonth: null,
      maxAiRepliesPerDay: null,
      addonCount: 0,
    };
    await kvPutRaw(key, JSON.stringify(cfg), AI_QUOTA_CONFIG_TTL_S).catch(() => {});
    return { ok: true, used: 0, max: null };
  }
  const used = await countAiRepliesThisMonth(tenantId);
  const addonCount = await countActiveAddon(tenantId, EXTRA_AI_500_ADDON_KEY);
  const cfg: CachedAiQuotaConfig = {
    hasPlan: true,
    maxAiRepliesPerMonth: row.maxAiRepliesPerMonth,
    maxAiRepliesPerDay: null,
    addonCount,
  };
  await kvPutRaw(key, JSON.stringify(cfg), AI_QUOTA_CONFIG_TTL_S).catch(() => {});
  const max = row.maxAiRepliesPerMonth + addonCount * ADDON_AI_REPLIES;
  return { ok: used < max, used, max };
}

export async function checkAiCreditBalance(
  tenantId: string,
  requiredCredit: number,
): Promise<{ ok: boolean; used: number; max: number | null; requiredCredit: number }> {
  const normalized =
    Number.isFinite(requiredCredit) && requiredCredit > 0
      ? Math.round(requiredCredit * 100) / 100
      : 0;
  const quota = await checkAiReplyQuota(tenantId);
  if (normalized === 0 || quota.max === null) {
    return { ok: true, used: quota.used, max: quota.max, requiredCredit: normalized };
  }
  return {
    ok: Math.round((quota.used + normalized) * 100) / 100 <= quota.max,
    used: quota.used,
    max: quota.max,
    requiredCredit: normalized,
  };
}

export async function checkMessageQuota(tenantId: string): Promise<QuotaCheck> {
  const quota = await getTenantQuota(tenantId);
  if (!quota) return { ok: true, used: 0, max: null };
  // null = unlimited (Espresso per-pesan, Mocha) — tidak pernah diblokir.
  if (quota.maxMessagesPerMonth === null) return { ok: true, used: 0, max: null };
  const used = await countMessagesThisMonth(tenantId);
  return { ok: used < quota.maxMessagesPerMonth, used, max: quota.maxMessagesPerMonth };
}
