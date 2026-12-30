import { auth } from "@/lib/auth";
import { forbidden, hasPermission, parsePrincipal, unauthorized } from "@/lib/abac";
import { BOT_RULE_ACTIONS, listBotRules, createBotRule, type BotRuleAction } from "@/lib/botRules";
import { query, queryOne } from "@/lib/db";

export async function GET() {
  const session = await auth();
  const principal = parsePrincipal(session);
  if (!principal) return unauthorized();
  if (!hasPermission(principal, "bot:manage")) {
    return forbidden("Hanya Supervisor, Admin Tenant, atau Owner yang dapat melihat bot rules.");
  }

  try {
    const [rules, teams] = await Promise.all([
      listBotRules(principal.tenantId),
      query<{ id: string; name: string }>(
        'SELECT id, name FROM "Team" WHERE "tenantId" = $1 ORDER BY name ASC',
        [principal.tenantId],
      ).catch(() => []),
    ]);
    return Response.json({ rules, teams });
  } catch (e) {
    console.error("GET /api/bot/rules error:", e);
    return Response.json({ error: "Gagal memuat bot rules" }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const session = await auth();
  const principal = parsePrincipal(session);
  if (!principal) return unauthorized();
  if (!hasPermission(principal, "bot:manage")) {
    return forbidden("Hanya Supervisor, Admin Tenant, atau Owner yang dapat membuat bot rules.");
  }

  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) {
    return Response.json({ error: "Body tidak valid" }, { status: 400 });
  }

  const name = typeof body.name === "string" ? body.name.trim() : "";
  const keyword = typeof body.keyword === "string" ? body.keyword.trim() : "";
  const response = typeof body.response === "string" ? body.response : "";
  const matchType = typeof body.matchType === "string" ? body.matchType : "exact";
  const isActive = typeof body.isActive === "boolean" ? body.isActive : true;
  const actionRaw = typeof body.action === "string" ? body.action : "reply";

  if (!BOT_RULE_ACTIONS.includes(actionRaw as BotRuleAction)) {
    return Response.json({ error: "action tidak valid" }, { status: 400 });
  }
  const action = actionRaw as BotRuleAction;

  if (!name || !keyword) {
    return Response.json({ error: "name dan keyword wajib diisi" }, { status: 400 });
  }
  if (action === "reply" && !response.trim()) {
    return Response.json({ error: "response wajib diisi untuk aksi balas pesan" }, { status: 400 });
  }

  if (matchType !== "exact" && matchType !== "contains" && matchType !== "starts_with") {
    return Response.json({ error: "matchType tidak valid" }, { status: 400 });
  }

  let teamId: string | null = null;
  if (action === "assign_team") {
    teamId = typeof body.teamId === "string" ? body.teamId.trim() : "";
    if (!teamId) {
      return Response.json({ error: "teamId wajib diisi untuk aksi alihkan ke tim" }, { status: 400 });
    }
    const team = await queryOne<{ id: string }>(
      'SELECT id FROM "Team" WHERE id = $1 AND "tenantId" = $2 LIMIT 1',
      [teamId, principal.tenantId],
    ).catch(() => null);
    if (!team) {
      return Response.json({ error: "Tim tujuan tidak ditemukan" }, { status: 400 });
    }
  }

  try {
    const rule = await createBotRule(principal.tenantId, {
      name,
      keyword,
      matchType,
      response,
      action,
      teamId,
      isActive,
    });
    return Response.json({ rule }, { status: 201 });
  } catch (e) {
    console.error("POST /api/bot/rules error:", e);
    return Response.json({ error: "Gagal membuat bot rule" }, { status: 500 });
  }
}
