import { kvGetRaw, kvPutRaw } from "@/lib/cache/kv";
import { queryD1One } from "@/lib/d1";
import { getChatD1, queryChatD1 } from "@/lib/d1Chat";
import { query, queryOne } from "@/lib/db";
import { DEMO_UNLIMITED_PLAN_ID } from "@/lib/demoTrial";
import { isPlatformDemoTenant } from "./demoPersonaAccess";
import { estimateAiTokenCost, resolveAiUsageDateRange } from "./knowledgeStore";
import {
  listLlmModelMappings,
  resolveEffectiveAiPricing,
  resolveMaskedModel,
} from "./modelAliases";

// Snapshot KV bertahan 32 hari; diperbarui oleh cron maintenance & bump optimistik.
const SPEND_SNAPSHOT_TTL_S = 32 * 24 * 3600;

function currentWibMonth(): string {
  return new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 7);
}

function spendSnapshotKey(tenantId: string, month: string): string {
  return `ai:spend_snapshot:${tenantId}:${month}`;
}

export interface MonthlySpendSnapshot {
  spentIdr: number;
  updatedAt: string | null;
}

export interface SpendCapStatus {
  allowed: boolean;
  exceeded: boolean;
  capIdr: number | null;
  platformCapIdr: number | null;
  tenantCapIdr: number | null;
  spentIdr: number;
  remainingIdr: number | null;
  percentUsed: number;
  month: string;
  updatedAt: string | null;
}

/**
 * Membaca snapshot pemakaian bulanan dari KV tanpa query database,
 * sehingga UI dan pengecekan spend cap tidak pernah memblokir load platform.
 */
export async function getMonthlyAiSpendSnapshot(tenantId: string): Promise<MonthlySpendSnapshot> {
  const month = currentWibMonth();
  const raw = await kvGetRaw(spendSnapshotKey(tenantId, month)).catch(() => null);
  if (!raw) {
    return { spentIdr: 0, updatedAt: null };
  }
  try {
    const parsed = JSON.parse(raw) as { spentIdr?: unknown; updatedAt?: unknown };
    const spentIdr = Number(parsed?.spentIdr);
    const updatedAt = typeof parsed?.updatedAt === "string" ? parsed.updatedAt : null;
    if (Number.isFinite(spentIdr) && spentIdr >= 0) {
      return { spentIdr: Math.round(spentIdr), updatedAt };
    }
  } catch {
    const numeric = Number(raw);
    if (Number.isFinite(numeric) && numeric >= 0) {
      return { spentIdr: Math.round(numeric), updatedAt: null };
    }
  }
  return { spentIdr: 0, updatedAt: null };
}

export async function getMonthlyAiSpendIdr(tenantId: string): Promise<number> {
  const snap = await getMonthlyAiSpendSnapshot(tenantId);
  return snap.spentIdr;
}

export async function bumpMonthlyAiSpendCache(tenantId: string, deltaIdr: number): Promise<void> {
  if (!Number.isFinite(deltaIdr) || deltaIdr <= 0) return;
  const month = currentWibMonth();
  const key = spendSnapshotKey(tenantId, month);
  const current = await getMonthlyAiSpendSnapshot(tenantId);
  await kvPutRaw(
    key,
    JSON.stringify({
      spentIdr: Math.round(current.spentIdr + deltaIdr),
      updatedAt: new Date().toISOString(),
    }),
    SPEND_SNAPSHOT_TTL_S,
  ).catch(() => {});
}

export async function syncAllMonthlyAiSpendSnapshots(): Promise<{
  month: string;
  syncedTenants: number;
  updatedAt: string;
}> {
  const month = currentWibMonth();
  const range = resolveAiUsageDateRange({ period: "monthly", month });
  const updatedAt = new Date().toISOString();
  if (!range) {
    return { month, syncedTenants: 0, updatedAt };
  }

  const [d1, mappings] = await Promise.all([getChatD1(), listLlmModelMappings()]);

  type GroupedRow = {
    tenantId: string;
    model: string;
    snapshottedCostIdr: number | string;
    legacyPromptTokens: number | string;
    legacyCandidatesTokens: number | string;
  };

  const rows: GroupedRow[] = d1
    ? await queryChatD1<GroupedRow>(
        'SELECT "tenantId", model, ' +
          'COALESCE(SUM(CASE WHEN "costIdr" IS NOT NULL THEN "costIdr" ELSE 0 END), 0) AS "snapshottedCostIdr", ' +
          'COALESCE(SUM(CASE WHEN "costIdr" IS NULL THEN "promptTokens" ELSE 0 END), 0) AS "legacyPromptTokens", ' +
          'COALESCE(SUM(CASE WHEN "costIdr" IS NULL THEN "candidatesTokens" ELSE 0 END), 0) AS "legacyCandidatesTokens" ' +
          'FROM "AiUsageLog" WHERE "createdAt" >= ?1 AND "createdAt" < ?2 ' +
          'GROUP BY "tenantId", model',
        [range.startIso, range.endIso],
        d1,
      )
    : await query<GroupedRow>(
        'SELECT "tenantId", model, ' +
          'COALESCE(SUM(CASE WHEN "costIdr" IS NOT NULL THEN "costIdr" ELSE 0 END), 0)::text AS "snapshottedCostIdr", ' +
          'COALESCE(SUM(CASE WHEN "costIdr" IS NULL THEN "promptTokens" ELSE 0 END), 0)::text AS "legacyPromptTokens", ' +
          'COALESCE(SUM(CASE WHEN "costIdr" IS NULL THEN "candidatesTokens" ELSE 0 END), 0)::text AS "legacyCandidatesTokens" ' +
          'FROM "AiUsageLog" WHERE "createdAt" >= $1 AND "createdAt" < $2 ' +
          'GROUP BY "tenantId", model',
        [range.startIso, range.endIso],
      );

  const byTenant = new Map<string, GroupedRow[]>();
  for (const r of rows) {
    const list = byTenant.get(r.tenantId) ?? [];
    list.push(r);
    byTenant.set(r.tenantId, list);
  }

  let syncedTenants = 0;
  for (const [tenantId, tenantRows] of byTenant.entries()) {
    const pricing = await resolveEffectiveAiPricing(tenantId);
    let spent = 0;
    for (const r of tenantRows) {
      const masked = resolveMaskedModel(r.model, mappings);
      const legacy = estimateAiTokenCost(
        r.model,
        Number(r.legacyPromptTokens ?? 0),
        Number(r.legacyCandidatesTokens ?? 0),
        { ...masked, ...pricing },
      );
      spent += Number(r.snapshottedCostIdr ?? 0) + legacy.estimatedCostIdr;
    }
    const spentIdr = Math.max(0, Math.round(spent));
    await kvPutRaw(
      spendSnapshotKey(tenantId, month),
      JSON.stringify({ spentIdr, updatedAt }),
      SPEND_SNAPSHOT_TTL_S,
    );
    syncedTenants += 1;
  }

  return { month, syncedTenants, updatedAt };
}

async function getTenantSelfSpendCapIdr(tenantId: string): Promise<number | null> {
  try {
    const d1Row = await queryD1One<{ aiSpendCapIdr?: number | null }>(
      "SELECT aiSpendCapIdr FROM Tenant WHERE id = ?",
      [tenantId],
    );
    if (d1Row && d1Row.aiSpendCapIdr !== undefined) {
      const val = d1Row.aiSpendCapIdr;
      return typeof val === "number" && Number.isFinite(val) && val > 0 ? Math.round(val) : null;
    }
  } catch {
    // Fallback to Neon if D1 binding/column is unavailable
  }
  try {
    const row = await queryOne<{ aiSpendCapIdr: number | null }>(
      'SELECT "aiSpendCapIdr" FROM "Tenant" WHERE id = $1 LIMIT 1',
      [tenantId],
    );
    const val = row?.aiSpendCapIdr;
    return typeof val === "number" && Number.isFinite(val) && val > 0 ? Math.round(val) : null;
  } catch {
    return null;
  }
}

export async function checkTenantSpendCap(tenantId: string): Promise<SpendCapStatus> {
  const month = currentWibMonth();

  // Tenant demo platform atau paket internal Demo Unlimited bebas dari spend cap AI.
  if (isPlatformDemoTenant(tenantId)) {
    const snap = await getMonthlyAiSpendSnapshot(tenantId).catch(() => ({
      spentIdr: 0,
      updatedAt: null,
    }));
    return {
      allowed: true,
      exceeded: false,
      capIdr: null,
      platformCapIdr: null,
      tenantCapIdr: null,
      spentIdr: snap.spentIdr,
      remainingIdr: null,
      percentUsed: 0,
      month,
      updatedAt: snap.updatedAt,
    };
  }

  const [pricing, tenantCapIdr, snap, planRow] = await Promise.all([
    resolveEffectiveAiPricing(tenantId),
    getTenantSelfSpendCapIdr(tenantId),
    getMonthlyAiSpendSnapshot(tenantId),
    queryOne<{ planId: string | null }>(
      'SELECT "planId" FROM "Tenant" WHERE id = $1',
      [tenantId],
    ).catch(() => null),
  ]);

  if (planRow?.planId === DEMO_UNLIMITED_PLAN_ID) {
    return {
      allowed: true,
      exceeded: false,
      capIdr: null,
      platformCapIdr: null,
      tenantCapIdr: null,
      spentIdr: snap.spentIdr,
      remainingIdr: null,
      percentUsed: 0,
      month,
      updatedAt: snap.updatedAt,
    };
  }

  const spentIdr = snap.spentIdr;
  const platformCapIdr = pricing.monthlySpendCapIdr ?? null;
  const capIdr =
    platformCapIdr !== null && platformCapIdr > 0 && tenantCapIdr !== null && tenantCapIdr > 0
      ? Math.min(platformCapIdr, tenantCapIdr)
      : (tenantCapIdr ?? platformCapIdr);

  if (capIdr === null || capIdr <= 0) {
    return {
      allowed: true,
      exceeded: false,
      capIdr: null,
      platformCapIdr,
      tenantCapIdr,
      spentIdr,
      remainingIdr: null,
      percentUsed: 0,
      month,
      updatedAt: snap.updatedAt,
    };
  }

  const exceeded = spentIdr >= capIdr;
  const remainingIdr = Math.max(0, capIdr - spentIdr);
  const percentUsed = Math.min(100, Math.round((spentIdr / capIdr) * 100));

  return {
    allowed: !exceeded,
    exceeded,
    capIdr,
    platformCapIdr,
    tenantCapIdr,
    spentIdr,
    remainingIdr,
    percentUsed,
    month,
    updatedAt: snap.updatedAt,
  };
}
