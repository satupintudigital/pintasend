import { query, queryOne } from "@/lib/db";
import { monthStartWib, dayStartWib } from "./quotaCounter";
import {
  ADDON_AI_REPLIES,
  ADDON_FAQ_ENTRIES,
  EXTRA_AI_500_ADDON_KEY,
  EXTRA_FAQ_50_ADDON_KEY,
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
    'SELECT COUNT(*)::int AS count FROM "TenantAddon" ' +
      'WHERE "tenantId" = $1 AND key = $2 AND active = true ' +
      'AND ("activeUntil" IS NULL OR "activeUntil" > NOW())',
    [tenantId, key],
  );
  return rows[0]?.count ?? 0;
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
  const rows = await query<{ count: number }>(
    'SELECT COUNT(*)::int AS count FROM "AiUsageLog" ' +
      "WHERE \"tenantId\" = $1 AND feature = 'auto_reply' AND status = 'success' " +
      'AND "createdAt" >= $2',
    [tenantId, monthStartWib()],
  );
  return rows[0]?.count ?? 0;
}

export async function countAiRepliesToday(tenantId: string): Promise<number> {
  const rows = await query<{ count: number }>(
    'SELECT COUNT(*)::int AS count FROM "AiUsageLog" ' +
      "WHERE \"tenantId\" = $1 AND feature = 'auto_reply' AND status = 'success' " +
      'AND "createdAt" >= $2',
    [tenantId, dayStartWib()],
  );
  return rows[0]?.count ?? 0;
}

// Kuota balasan AI otomatis = Plan.maxAiRepliesPerMonth + bonus add-on Extra AI.
// Bila Plan.maxAiRepliesPerDay terisi (paket Demo), batas dihitung per hari WIB.
// null / tanpa plan = unlimited.
export async function checkAiReplyQuota(tenantId: string): Promise<QuotaCheck> {
  const row = await queryOne<{
    maxAiRepliesPerMonth: number | null;
    maxAiRepliesPerDay?: number | null;
  }>(
    'SELECT p."maxAiRepliesPerMonth", p."maxAiRepliesPerDay" FROM "Tenant" t LEFT JOIN "Plan" p ON p.id = t."planId" WHERE t.id = $1',
    [tenantId],
  );
  if (!row) return { ok: true, used: 0, max: null };
  if (row.maxAiRepliesPerDay != null) {
    const used = await countAiRepliesToday(tenantId);
    return { ok: used < row.maxAiRepliesPerDay, used, max: row.maxAiRepliesPerDay };
  }
  if (row.maxAiRepliesPerMonth === null) return { ok: true, used: 0, max: null };
  const used = await countAiRepliesThisMonth(tenantId);
  const bonus = (await countActiveAddon(tenantId, EXTRA_AI_500_ADDON_KEY)) * ADDON_AI_REPLIES;
  const max = row.maxAiRepliesPerMonth + bonus;
  return { ok: used < max, used, max };
}

export async function checkMessageQuota(tenantId: string): Promise<QuotaCheck> {
  const quota = await getTenantQuota(tenantId);
  if (!quota) return { ok: true, used: 0, max: null };
  // null = unlimited (Espresso per-pesan, Mocha) — tidak pernah diblokir.
  if (quota.maxMessagesPerMonth === null) return { ok: true, used: 0, max: null };
  const used = await countMessagesThisMonth(tenantId);
  return { ok: used < quota.maxMessagesPerMonth, used, max: quota.maxMessagesPerMonth };
}
