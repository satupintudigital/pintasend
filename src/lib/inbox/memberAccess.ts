import { kvDelete, kvGetRaw, kvPutRaw } from "@/lib/cache/kv";
import { query } from "@/lib/db";

export type MemberInboxScope = "all" | "team" | "assigned_only" | "mine_only";
const MEMBER_INBOX_SCOPES = new Set<MemberInboxScope>(["all", "team", "assigned_only", "mine_only"]);

export interface MemberInboxAccess {
  scope: MemberInboxScope;
  memberTeamIds: string[];
}

const MEMBER_ACCESS_TTL_MS = 120_000;
const MEMBER_ACCESS_KV_TTL_S = 300;

export function memberAccessKey(tenantId: string, userId: string): string {
  return `inbox:access:v1:${tenantId}:${userId}`;
}

export async function readMemberAccessCache(
  tenantId: string,
  userId: string,
): Promise<MemberInboxAccess | null> {
  const raw = await kvGetRaw(memberAccessKey(tenantId, userId));
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as { v?: MemberInboxAccess; ts?: number };
    if (!parsed || typeof parsed.ts !== "number" || Date.now() - parsed.ts > MEMBER_ACCESS_TTL_MS) {
      return null;
    }
    const v = parsed.v;
    if (
      !v ||
      !MEMBER_INBOX_SCOPES.has(v.scope) ||
      !Array.isArray(v.memberTeamIds)
    ) {
      return null;
    }
    return { scope: v.scope, memberTeamIds: v.memberTeamIds };
  } catch {
    return null;
  }
}

export async function writeMemberAccessCache(
  tenantId: string,
  userId: string,
  value: MemberInboxAccess,
): Promise<void> {
  await kvPutRaw(
    memberAccessKey(tenantId, userId),
    JSON.stringify({ v: value, ts: Date.now() }),
    MEMBER_ACCESS_KV_TTL_S,
  );
}

export async function invalidateMemberInboxAccess(
  tenantId: string,
  userIds?: string[],
): Promise<void> {
  try {
    let ids = userIds;
    if (!ids) {
      const rows = await query<{ id: string }>(
        'SELECT id FROM "User" WHERE "tenantId" = $1',
        [tenantId],
      );
      ids = rows.map((r) => r.id);
    }
    await Promise.all(ids.map((userId) => kvDelete(memberAccessKey(tenantId, userId))));
  } catch {
    /* ignore — degrade ke miss */
  }
}
