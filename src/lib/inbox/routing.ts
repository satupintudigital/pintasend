// Tim & auto-routing percakapan (round_robin / least_busy).
// Konfigurasi tim + mapping channel dibaca lewat KV cache; perubahan via API
// meng-invalidate cache. Auto-routing dipanggil saat percakapan baru dibuat.

import { query, queryOne } from "@/lib/db";
import { getChatD1, queryChatD1, queryChatD1One } from "@/lib/d1Chat";
import { kvDelete, kvGetRaw, kvPutRaw } from "@/lib/cache/kv";
import { uuidv7 } from "@/lib/uuidv7";
import { getBusinessHoursCached, isWithinBusinessHours } from "./businessHours";
import { invalidateMemberInboxAccess } from "./memberAccess";

export type RoutingStrategy = "manual" | "round_robin" | "least_busy";
export const ROUTING_STRATEGIES: RoutingStrategy[] = ["manual", "round_robin", "least_busy"];

export interface RoutingMember {
  userId: string;
  name: string | null;
  email: string;
  role: string;
  availability: string;
  maxConcurrentChats: number;
}

export interface TeamRecord {
  id: string;
  tenantId: string;
  name: string;
  routingStrategy: RoutingStrategy;
  lastAssignedUserId: string | null;
  members: RoutingMember[];
}

export interface RoutingConfig {
  teams: TeamRecord[];
  mappings: Record<string, string>; // channelAccountId -> teamId
}

const CACHE_TTL_S = 300;

export function cacheKeyTeams(tenantId: string): string {
  return `tenant:cfg:${tenantId}:teams_routing`;
}

function normalizeStrategy(raw: string | null | undefined): RoutingStrategy {
  return raw === "round_robin" || raw === "least_busy" ? raw : "manual";
}

/** Pilih agen dari pool member sesuai strategi. Pure — mudah diuji. */
export function pickAgentForRouting(input: {
  strategy: RoutingStrategy;
  members: Array<{ userId: string; availability?: string | null }>;
  lastAssignedUserId?: string | null;
  openCounts?: Record<string, number>;
  excludeOffline?: boolean;
}): string | null {
  if (input.strategy === "manual") return null;
  const all = input.members;
  if (all.length === 0) return null;
  const online = all.filter((m) => (m.availability ?? "offline") !== "offline");
  const pool = input.excludeOffline !== false && online.length > 0 ? online : all;
  if (pool.length === 0) return null;

  if (input.strategy === "round_robin") {
    const idx = input.lastAssignedUserId
      ? pool.findIndex((m) => m.userId === input.lastAssignedUserId)
      : -1;
    return pool[(idx + 1) % pool.length]?.userId ?? null;
  }

  // least_busy: jumlah percakapan open/pending paling sedikit; seri → urutan pool.
  const counts = input.openCounts ?? {};
  let best = pool[0];
  let bestCount = counts[best.userId] ?? 0;
  for (const m of pool.slice(1)) {
    const c = counts[m.userId] ?? 0;
    if (c < bestCount) {
      best = m;
      bestCount = c;
    }
  }
  return best.userId;
}

export async function getRoutingConfigRaw(tenantId: string): Promise<RoutingConfig> {
  const teamRows = await query<{
    id: string;
    tenantId: string;
    name: string;
    routingStrategy: string;
    lastAssignedUserId: string | null;
  }>(
    'SELECT id, "tenantId", name, "routingStrategy", "lastAssignedUserId" FROM "Team" WHERE "tenantId" = $1 ORDER BY "createdAt" ASC',
    [tenantId],
  ).catch(() => []);

  const memberRows = await query<{
    teamId: string;
    userId: string;
    name: string | null;
    email: string;
    role: string;
    availability: string;
    maxConcurrentChats: number;
  }>(
    'SELECT tm."teamId", u.id AS "userId", u.name, u.email, u.role, u.availability, u."maxConcurrentChats" ' +
      'FROM "TeamMember" tm JOIN "User" u ON u.id = tm."userId" ' +
      'WHERE u."tenantId" = $1 ORDER BY tm."createdAt" ASC',
    [tenantId],
  ).catch(() => []);

  const mappingRows = await query<{ channelAccountId: string; teamId: string }>(
    'SELECT "channelAccountId", "teamId" FROM "TeamChannelMapping" WHERE "tenantId" = $1',
    [tenantId],
  ).catch(() => []);

  const membersByTeam = new Map<string, RoutingMember[]>();
  for (const m of memberRows) {
    const list = membersByTeam.get(m.teamId) ?? [];
    list.push({
      userId: m.userId,
      name: m.name,
      email: m.email,
      role: m.role,
      availability: m.availability ?? "offline",
      maxConcurrentChats: Number(m.maxConcurrentChats) || 10,
    });
    membersByTeam.set(m.teamId, list);
  }

  const teams: TeamRecord[] = teamRows.map((t) => ({
    id: t.id,
    tenantId: t.tenantId,
    name: t.name,
    routingStrategy: normalizeStrategy(t.routingStrategy),
    lastAssignedUserId: t.lastAssignedUserId ?? null,
    members: membersByTeam.get(t.id) ?? [],
  }));

  const mappings: Record<string, string> = {};
  for (const r of mappingRows) mappings[r.channelAccountId] = r.teamId;

  return { teams, mappings };
}

export async function getRoutingConfigCached(tenantId: string): Promise<RoutingConfig> {
  const key = cacheKeyTeams(tenantId);
  const raw = await kvGetRaw(key);
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as { v?: RoutingConfig; ts?: number };
      if (parsed && parsed.v && typeof parsed.ts === "number" && Date.now() - parsed.ts <= CACHE_TTL_S * 1000) {
        return parsed.v;
      }
    } catch {
      /* miss */
    }
  }
  const cfg = await getRoutingConfigRaw(tenantId);
  await kvPutRaw(key, JSON.stringify({ v: cfg, ts: Date.now() }), CACHE_TTL_S);
  return cfg;
}

export async function invalidateRoutingCache(tenantId: string): Promise<void> {
  await kvDelete(cacheKeyTeams(tenantId));
}

export async function createTeam(
  tenantId: string,
  input: { name: string; routingStrategy?: RoutingStrategy; memberIds?: string[]; channelAccountIds?: string[] },
): Promise<TeamRecord> {
  const id = uuidv7();
  const strategy = normalizeStrategy(input.routingStrategy);
  await query(
    'INSERT INTO "Team" (id, "tenantId", name, "routingStrategy", "createdAt") VALUES ($1, $2, $3, $4, NOW())',
    [id, tenantId, input.name.trim(), strategy],
  );
  if (input.memberIds) await setTeamMembers(tenantId, id, input.memberIds);
  if (input.channelAccountIds) await setTeamChannels(tenantId, id, input.channelAccountIds);
  await invalidateRoutingCache(tenantId);
  await invalidateMemberInboxAccess(tenantId);
  const cfg = await getRoutingConfigRaw(tenantId);
  const team = cfg.teams.find((t) => t.id === id);
  if (!team) throw new Error("Gagal membuat tim");
  return team;
}

export async function updateTeam(
  tenantId: string,
  teamId: string,
  patch: {
    name?: string;
    routingStrategy?: RoutingStrategy;
    memberIds?: string[];
    channelAccountIds?: string[];
  },
): Promise<TeamRecord | null> {
  const existing = await queryOne<{ id: string }>(
    'SELECT id FROM "Team" WHERE id = $1 AND "tenantId" = $2 LIMIT 1',
    [teamId, tenantId],
  );
  if (!existing) return null;
  const sets: string[] = [];
  const args: unknown[] = [];
  if (typeof patch.name === "string" && patch.name.trim()) {
    args.push(patch.name.trim());
    sets.push(`name = $${args.length}`);
  }
  if (patch.routingStrategy) {
    args.push(normalizeStrategy(patch.routingStrategy));
    sets.push(`"routingStrategy" = $${args.length}`);
  }
  if (sets.length > 0) {
    args.push(teamId, tenantId);
    await query(
      `UPDATE "Team" SET ${sets.join(", ")} WHERE id = $${args.length - 1} AND "tenantId" = $${args.length}`,
      args,
    );
  }
  if (patch.memberIds) await setTeamMembers(tenantId, teamId, patch.memberIds);
  if (patch.channelAccountIds) await setTeamChannels(tenantId, teamId, patch.channelAccountIds);
  await invalidateRoutingCache(tenantId);
  await invalidateMemberInboxAccess(tenantId);
  const cfg = await getRoutingConfigRaw(tenantId);
  return cfg.teams.find((t) => t.id === teamId) ?? null;
}

export async function deleteTeam(tenantId: string, teamId: string): Promise<boolean> {
  const existing = await queryOne<{ id: string }>(
    'SELECT id FROM "Team" WHERE id = $1 AND "tenantId" = $2 LIMIT 1',
    [teamId, tenantId],
  );
  if (!existing) return false;
  await query('DELETE FROM "Team" WHERE id = $1 AND "tenantId" = $2', [teamId, tenantId]);
  await query('UPDATE "Conversation" SET "teamId" = NULL WHERE "teamId" = $1 AND "tenantId" = $2', [teamId, tenantId]).catch(() => {});
  await invalidateRoutingCache(tenantId);
  await invalidateMemberInboxAccess(tenantId);
  return true;
}

export async function setTeamMembers(tenantId: string, teamId: string, userIds: string[]): Promise<void> {
  const unique = Array.from(new Set(userIds.filter((u) => typeof u === "string" && u)));
  await query('DELETE FROM "TeamMember" WHERE "teamId" = $1', [teamId]);
  for (const userId of unique) {
    await query(
      'INSERT INTO "TeamMember" (id, "teamId", "userId", "createdAt") ' +
        'SELECT $1, $2, $3, NOW() WHERE EXISTS (SELECT 1 FROM "User" WHERE id = $3 AND "tenantId" = $4) ' +
        'ON CONFLICT ("teamId", "userId") DO NOTHING',
      [uuidv7(), teamId, userId, tenantId],
    );
  }
  await invalidateMemberInboxAccess(tenantId);
}

export async function setTeamChannels(tenantId: string, teamId: string, channelAccountIds: string[]): Promise<void> {
  const unique = Array.from(new Set(channelAccountIds.filter((c) => typeof c === "string" && c)));
  // Satu channel hanya boleh dipetakan ke satu tim default.
  await query('DELETE FROM "TeamChannelMapping" WHERE "tenantId" = $1 AND "teamId" = $2', [tenantId, teamId]);
  for (const channelAccountId of unique) {
    await query('DELETE FROM "TeamChannelMapping" WHERE "tenantId" = $1 AND "channelAccountId" = $2', [
      tenantId,
      channelAccountId,
    ]);
    await query(
      'INSERT INTO "TeamChannelMapping" (id, "tenantId", "teamId", "channelAccountId", "createdAt") VALUES ($1, $2, $3, $4, NOW())',
      [uuidv7(), tenantId, teamId, channelAccountId],
    );
  }
}

/**
 * Auto-assign percakapan baru sesuai strategi tim (round_robin / least_busy).
 * Menghormati jam kerja tenant (bila fitur aktif) & status online member.
 */
export async function autoRouteNewConversation(input: {
  tenantId: string;
  conversationId: string;
  channelAccountId: string;
  teamId?: string | null;
}): Promise<{ teamId: string; assignedAgentId: string } | null> {
  try {
    const bh = await getBusinessHoursCached(input.tenantId);
    if (bh.isEnabled && !isWithinBusinessHours(bh)) return null;

    const cfg = await getRoutingConfigCached(input.tenantId);
    const teamId = input.teamId || cfg.mappings[input.channelAccountId] || null;
    if (!teamId) return null;
    const team = cfg.teams.find((t) => t.id === teamId);
    if (!team || team.routingStrategy === "manual" || team.members.length === 0) return null;

    let openCounts: Record<string, number> | undefined;
    if (team.routingStrategy === "least_busy") {
      const ids = team.members.map((m) => m.userId);
      const d1 = await getChatD1();
      if (d1) {
        const placeholders = ids.map((_, i) => `?${i + 2}`).join(", ");
        const rows = await queryChatD1<{ assignedAgentId: string; count: number }>(
          'SELECT "assignedAgentId", COUNT(*) AS count FROM "Conversation" ' +
            `WHERE "tenantId" = ?1 AND status IN ('open','pending') AND "assignedAgentId" IN (${placeholders}) ` +
            'GROUP BY "assignedAgentId"',
          [input.tenantId, ...ids],
          d1,
        );
        openCounts = {};
        for (const r of rows) openCounts[r.assignedAgentId] = Number(r.count) || 0;
      } else {
        const rows = await query<{ assignedAgentId: string; count: number }>(
          'SELECT "assignedAgentId", COUNT(*)::int AS count FROM "Conversation" ' +
            'WHERE "tenantId" = $1 AND status IN (\'open\',\'pending\') AND "assignedAgentId" = ANY($2) ' +
            'GROUP BY "assignedAgentId"',
          [input.tenantId, ids],
        );
        openCounts = {};
        for (const r of rows) openCounts[r.assignedAgentId] = Number(r.count) || 0;
      }
    }

    const assignedAgentId = pickAgentForRouting({
      strategy: team.routingStrategy,
      members: team.members,
      lastAssignedUserId: team.lastAssignedUserId,
      openCounts,
    });
    if (!assignedAgentId) return null;

    const nowIso = new Date().toISOString();
    const d1 = await getChatD1();
    if (d1) {
      await queryChatD1(
        'UPDATE "Conversation" SET "assignedAgentId" = ?1, "teamId" = ?2, "botPaused" = 1, ' +
          "status = CASE WHEN status = 'pending' THEN 'open' ELSE status END, \"updatedAt\" = ?3 " +
          'WHERE id = ?4 AND "tenantId" = ?5',
        [assignedAgentId, team.id, nowIso, input.conversationId, input.tenantId],
        d1,
      );
    } else {
      await query(
        'UPDATE "Conversation" SET "assignedAgentId" = $1, "teamId" = $2, "botPaused" = true, ' +
          "status = CASE WHEN status = 'pending' THEN 'open' ELSE status END, \"updatedAt\" = NOW() " +
          'WHERE id = $3 AND "tenantId" = $4',
        [assignedAgentId, team.id, input.conversationId, input.tenantId],
      );
    }
    await queryOne(
      'UPDATE "Team" SET "lastAssignedUserId" = $1 WHERE id = $2 AND "tenantId" = $3 RETURNING id',
      [assignedAgentId, team.id, input.tenantId],
    ).catch(() => undefined);
    // Patch cache in place agar rotasi round-robin berikutnya akurat tanpa
    // memaksa 3 query Neon ulang pada percakapan baru berikutnya.
    const rawCfg = await kvGetRaw(cacheKeyTeams(input.tenantId));
    if (rawCfg) {
      try {
        const parsed = JSON.parse(rawCfg) as { v?: RoutingConfig; ts?: number };
        if (parsed?.v && Array.isArray(parsed.v.teams)) {
          const cachedTeam = parsed.v.teams.find((t) => t.id === team.id);
          if (cachedTeam) {
            cachedTeam.lastAssignedUserId = assignedAgentId;
            await kvPutRaw(
              cacheKeyTeams(input.tenantId),
              JSON.stringify({ v: parsed.v, ts: parsed.ts ?? Date.now() }),
              CACHE_TTL_S,
            );
          }
        }
      } catch {
        /* ignore — cache tetap seperti semula */
      }
    }
    return { teamId: team.id, assignedAgentId };
  } catch (err) {
    console.error("autoRouteNewConversation:", err);
    return null;
  }
}
