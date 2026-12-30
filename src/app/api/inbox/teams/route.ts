import { forbidden, hasPermission } from "@/lib/abac";
import { getChatD1, queryChatD1 } from "@/lib/d1Chat";
import { query } from "@/lib/db";
import {
  ROUTING_STRATEGIES,
  createTeam,
  getRoutingConfigRaw,
  type RoutingStrategy,
} from "@/lib/inbox/routing";
import { listTenantMembers } from "@/lib/tenantMembers";
import { requireInboxPrincipal } from "../_access";

async function listChannels(tenantId: string): Promise<Array<{ id: string; type: string; name: string }>> {
  try {
    const d1 = await getChatD1();
    if (d1) {
      return queryChatD1<{ id: string; type: string; name: string }>(
        'SELECT id, type, name FROM "ChannelAccount" WHERE "tenantId" = ?1 ORDER BY name ASC',
        [tenantId],
        d1,
      );
    }
    return await query<{ id: string; type: string; name: string }>(
      'SELECT id, type, name FROM "ChannelAccount" WHERE "tenantId" = $1 ORDER BY name ASC',
      [tenantId],
    );
  } catch {
    return [];
  }
}

export async function GET() {
  const authResult = await requireInboxPrincipal();
  if (!authResult.ok) return authResult.response;
  const { principal } = authResult;
  if (!hasPermission(principal, "inbox:manage")) return forbidden();

  try {
    const [cfg, channels, membersRes, scopeRows] = await Promise.all([
      getRoutingConfigRaw(principal.tenantId),
      listChannels(principal.tenantId),
      listTenantMembers(principal.tenantId, { page: 1, limit: 100 }).catch(() => null),
      query<{ id: string; inboxScope: string | null }>(
        'SELECT id, "inboxScope" FROM "User" WHERE "tenantId" = $1',
        [principal.tenantId],
      ).catch(() => []),
    ]);
    const scopeMap = new Map(scopeRows.map((r) => [r.id, r.inboxScope]));
    const agents = (membersRes?.users ?? []).map((u) => ({
      id: u.id,
      name: u.name,
      email: u.email,
      role: u.role,
      inboxScope: scopeMap.get(u.id) ?? null,
    }));
    return Response.json({
      ok: true,
      data: { teams: cfg.teams, mappings: cfg.mappings, channels, agents },
    });
  } catch (err) {
    console.error("api/inbox/teams GET:", err);
    return Response.json({ error: "Gagal memuat tim" }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const authResult = await requireInboxPrincipal();
  if (!authResult.ok) return authResult.response;
  const { principal } = authResult;
  if (!hasPermission(principal, "inbox:manage")) return forbidden();

  const body = (await req.json().catch(() => null)) as {
    name?: unknown;
    routingStrategy?: unknown;
    memberIds?: unknown;
    channelAccountIds?: unknown;
  } | null;
  if (!body) return Response.json({ error: "Body harus berupa JSON" }, { status: 400 });

  const name = typeof body.name === "string" ? body.name.trim() : "";
  if (!name) return Response.json({ error: "Nama tim wajib diisi" }, { status: 400 });
  const strategy = typeof body.routingStrategy === "string" ? body.routingStrategy : "manual";
  if (!ROUTING_STRATEGIES.includes(strategy as RoutingStrategy)) {
    return Response.json({ error: "Strategi routing tidak valid" }, { status: 400 });
  }
  const memberIds = Array.isArray(body.memberIds)
    ? body.memberIds.filter((v): v is string => typeof v === "string")
    : undefined;
  const channelAccountIds = Array.isArray(body.channelAccountIds)
    ? body.channelAccountIds.filter((v): v is string => typeof v === "string")
    : undefined;

  try {
    const team = await createTeam(principal.tenantId, {
      name,
      routingStrategy: strategy as RoutingStrategy,
      memberIds,
      channelAccountIds,
    });
    return Response.json({ ok: true, data: team }, { status: 201 });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "";
    if (/unique|duplicate/i.test(msg)) {
      return Response.json({ error: "Nama tim sudah dipakai" }, { status: 409 });
    }
    console.error("api/inbox/teams POST:", err);
    return Response.json({ error: "Gagal membuat tim" }, { status: 500 });
  }
}
