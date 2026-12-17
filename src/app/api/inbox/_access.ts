import { auth } from "@/lib/auth";
import { parsePrincipal, unauthorized, type InboxScope, type Principal } from "@/lib/abac";
import { query, queryOne } from "@/lib/db";

const VALID_SCOPES = new Set<InboxScope>(["all", "team", "assigned_only"]);

export async function requireInboxPrincipal(): Promise<
  { ok: true; principal: Principal } | { ok: false; response: Response }
> {
  const principal = parsePrincipal(await auth());
  if (!principal || !principal.tenantId) {
    return { ok: false, response: unauthorized() };
  }
  return { ok: true, principal };
}

export async function loadMemberInboxAccess(principal: Principal): Promise<{
  scope: InboxScope;
  memberTeamIds: string[];
}> {
  if (principal.role !== "member") {
    return { scope: "all", memberTeamIds: [] };
  }
  const userRow = await queryOne<{ inboxScope: string | null }>(
    'SELECT "inboxScope" FROM "User" WHERE id = $1 AND "tenantId" = $2 LIMIT 1',
    [principal.id, principal.tenantId],
  );
  // Least privilege: member tanpa pengaturan eksplisit hanya melihat
  // percakapan unassigned dan miliknya sendiri.
  const rawScope = userRow?.inboxScope ?? "assigned_only";
  const scope: InboxScope = VALID_SCOPES.has(rawScope as InboxScope)
    ? (rawScope as InboxScope)
    : "assigned_only";

  if (scope !== "team") {
    return { scope, memberTeamIds: [] };
  }

  const teamRows = await query<{ teamId: string }>(
    'SELECT "teamId" FROM "TeamMember" WHERE "userId" = $1',
    [principal.id],
  );
  return { scope, memberTeamIds: teamRows.map((r) => r.teamId) };
}
