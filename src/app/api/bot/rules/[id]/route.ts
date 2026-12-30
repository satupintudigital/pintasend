import { auth } from "@/lib/auth";
import { forbidden, hasPermission, parsePrincipal, unauthorized } from "@/lib/abac";
import {
  BOT_RULE_ACTIONS,
  updateBotRule,
  deleteBotRule,
  type BotRuleAction,
} from "@/lib/botRules";
import { queryOne } from "@/lib/db";

export async function PUT(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const session = await auth();
  const principal = parsePrincipal(session);
  if (!principal) return unauthorized();
  if (!hasPermission(principal, "bot:manage")) {
    return forbidden("Hanya Supervisor, Admin Tenant, atau Owner yang dapat mengubah bot rules.");
  }

  const { id } = await context.params;
  if (!id) {
    return Response.json({ error: "ID tidak valid" }, { status: 400 });
  }

  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) {
    return Response.json({ error: "Body tidak valid" }, { status: 400 });
  }

  const patch: {
    name?: string;
    keyword?: string;
    matchType?: "exact" | "contains" | "starts_with";
    response?: string;
    action?: BotRuleAction;
    teamId?: string | null;
    isActive?: boolean;
  } = {};

  if (typeof body.name === "string") patch.name = body.name.trim();
  if (typeof body.keyword === "string") patch.keyword = body.keyword.trim();
  if (
    body.matchType === "exact" ||
    body.matchType === "contains" ||
    body.matchType === "starts_with"
  ) {
    patch.matchType = body.matchType;
  }
  if (typeof body.response === "string") patch.response = body.response;
  if (typeof body.isActive === "boolean") patch.isActive = body.isActive;

  if (body.action !== undefined) {
    if (
      typeof body.action !== "string" ||
      !BOT_RULE_ACTIONS.includes(body.action as BotRuleAction)
    ) {
      return Response.json({ error: "action tidak valid" }, { status: 400 });
    }
    patch.action = body.action as BotRuleAction;
  }

  try {
    let effectiveAction: string = patch.action ?? "reply";
    let currentTeamId: string | null = null;
    if (patch.action === undefined || body.teamId !== undefined) {
      const existing = await queryOne<{ action: string | null; teamId: string | null }>(
        'SELECT action, "teamId" FROM "BotRule" WHERE id = $1 AND "tenantId" = $2 LIMIT 1',
        [id, principal.tenantId],
      );
      if (!existing) {
        return Response.json({ error: "Bot rule tidak ditemukan" }, { status: 404 });
      }
      effectiveAction = patch.action ?? existing.action ?? "reply";
      currentTeamId = existing.teamId ?? null;
    }

    if (body.teamId !== undefined) {
      patch.teamId = typeof body.teamId === "string" && body.teamId.trim() ? body.teamId.trim() : null;
    }

    if (effectiveAction === "assign_team") {
      const teamId = patch.teamId !== undefined ? patch.teamId : currentTeamId;
      if (!teamId) {
        return Response.json({ error: "teamId wajib diisi untuk aksi alihkan ke tim" }, { status: 400 });
      }
      const team = await queryOne<{ id: string }>(
        'SELECT id FROM "Team" WHERE id = $1 AND "tenantId" = $2 LIMIT 1',
        [teamId, principal.tenantId],
      );
      if (!team) {
        return Response.json({ error: "Tim tujuan tidak ditemukan" }, { status: 400 });
      }
    } else if (patch.action === "reply") {
      patch.teamId = null;
    }

    const updated = await updateBotRule(principal.tenantId, id, patch);
    if (!updated) {
      return Response.json({ error: "Bot rule tidak ditemukan" }, { status: 404 });
    }
    return Response.json({ rule: updated });
  } catch (e) {
    console.error("PUT /api/bot/rules/[id] error:", e);
    return Response.json({ error: "Gagal memperbarui bot rule" }, { status: 500 });
  }
}

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const session = await auth();
  const principal = parsePrincipal(session);
  if (!principal) return unauthorized();
  if (!hasPermission(principal, "bot:manage")) {
    return forbidden("Hanya Supervisor, Admin Tenant, atau Owner yang dapat menghapus bot rules.");
  }

  const { id } = await context.params;
  if (!id) {
    return Response.json({ error: "ID tidak valid" }, { status: 400 });
  }

  try {
    const deleted = await deleteBotRule(principal.tenantId, id);
    if (!deleted) {
      return Response.json({ error: "Bot rule tidak ditemukan" }, { status: 404 });
    }
    return Response.json({ ok: true });
  } catch (e) {
    console.error("DELETE /api/bot/rules/[id] error:", e);
    return Response.json({ error: "Gagal menghapus bot rule" }, { status: 500 });
  }
}
