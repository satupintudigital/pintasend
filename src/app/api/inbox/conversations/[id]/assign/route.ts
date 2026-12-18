import { canViewConversation, forbidden, hasPermission } from "@/lib/abac";
import { queryD1One } from "@/lib/d1";
import { getChatD1, queryChatD1, queryChatD1One } from "@/lib/d1Chat";
import { query, queryOne } from "@/lib/db";
import { publishRealtimeEvent } from "@/lib/realtime/publisher";
import { uuidv7 } from "@/lib/uuidv7";
import { loadMemberInboxAccess, requireInboxPrincipal } from "../../../_access";
import { getRoutingConfigCached } from "@/lib/inbox/routing";

const ALLOWED_STATUSES = new Set(["open", "pending", "resolved", "snoozed"]);
const ALLOWED_PRIORITIES = new Set(["low", "normal", "high", "urgent"]);

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const authResult = await requireInboxPrincipal();
  if (!authResult.ok) return authResult.response;
  const { principal } = authResult;
  const { id } = await context.params;

  const body = (await req.json().catch(() => null)) as {
    assignedAgentId?: string | null;
    teamId?: string | null;
    status?: string;
    priority?: string;
    botPaused?: boolean;
  } | null;

  if (!body) {
    return Response.json({ error: "Body harus berupa JSON" }, { status: 400 });
  }

  if (body.status !== undefined && !ALLOWED_STATUSES.has(body.status)) {
    return Response.json({ error: "Status percakapan tidak valid" }, { status: 400 });
  }
  if (body.priority !== undefined && !ALLOWED_PRIORITIES.has(body.priority)) {
    return Response.json({ error: "Prioritas percakapan tidak valid" }, { status: 400 });
  }

  try {
    const d1 = await getChatD1();
    const conv = d1
      ? await queryChatD1One<{
          id: string;
          tenantId: string;
          assignedAgentId: string | null;
          teamId: string | null;
          status: string;
        }>(
          'SELECT id, "tenantId", "assignedAgentId", "teamId", status FROM "Conversation" WHERE id = ?1 AND "tenantId" = ?2 LIMIT 1',
          [id, principal.tenantId],
          d1,
        )
      : await queryOne<{
          id: string;
          tenantId: string;
          assignedAgentId: string | null;
          teamId: string | null;
          status: string;
        }>(
          'SELECT id, "tenantId", "assignedAgentId", "teamId", status FROM "Conversation" WHERE id = $1 AND "tenantId" = $2 LIMIT 1',
          [id, principal.tenantId],
        );
    if (!conv) {
      return Response.json({ error: "Percakapan tidak ditemukan" }, { status: 404 });
    }

    const { scope, memberTeamIds } = await loadMemberInboxAccess(principal);
    if (
      !canViewConversation(
        principal,
        scope,
        { tenantId: conv.tenantId, assignedAgentId: conv.assignedAgentId, teamId: conv.teamId },
        memberTeamIds,
      )
    ) {
      return forbidden();
    }

    // Least privilege: operator (member) hanya boleh claim percakapan yang
    // belum dipegang agen lain, melepas miliknya sendiri, dan tidak boleh
    // memindahkan percakapan ke agen/tim lain.
    if (!hasPermission(principal, "inbox:manage")) {
      if (body.teamId !== undefined) {
        return forbidden("Hanya supervisor atau admin yang dapat mengatur tim percakapan");
      }
      if (typeof body.assignedAgentId === "string" && body.assignedAgentId) {
        if (body.assignedAgentId !== principal.id) {
          return forbidden("Operator hanya dapat meng-claim percakapan untuk dirinya sendiri");
        }
        if (conv.assignedAgentId && conv.assignedAgentId !== principal.id) {
          return forbidden("Percakapan sedang ditangani agen lain");
        }
      }
      if (
        body.assignedAgentId === null &&
        conv.assignedAgentId &&
        conv.assignedAgentId !== principal.id
      ) {
        return forbidden("Operator tidak dapat melepas percakapan milik agen lain");
      }
    }

    if (typeof body.assignedAgentId === "string" && body.assignedAgentId) {
      const agent = d1
        ? await queryD1One<{ id: string }>(
            'SELECT id FROM "User" WHERE id = ? AND "tenantId" = ? LIMIT 1',
            [body.assignedAgentId, principal.tenantId],
          )
        : await queryOne<{ id: string }>(
            'SELECT id FROM "User" WHERE id = $1 AND "tenantId" = $2 LIMIT 1',
            [body.assignedAgentId, principal.tenantId],
          );
      if (!agent) {
        return Response.json({ error: "Agen tidak ditemukan pada tenant ini" }, { status: 400 });
      }
    }

    if (typeof body.teamId === "string" && body.teamId) {
      const cfg = await getRoutingConfigCached(principal.tenantId);
      const inCache = cfg.teams.some((t) => t.id === body.teamId);
      if (!inCache) {
        const team = await queryOne<{ id: string }>(
          'SELECT id FROM "Team" WHERE id = $1 AND "tenantId" = $2 LIMIT 1',
          [body.teamId, principal.tenantId],
        );
        if (!team) {
          return Response.json({ error: "Tim tidak ditemukan pada tenant ini" }, { status: 400 });
        }
      }
    }

    if (d1) {
      const nowIso = new Date().toISOString();
      const d1Sets: string[] = [];
      const d1Params: unknown[] = [conv.id, conv.tenantId];
      const pushSet = (col: string, val: unknown) => {
        d1Params.push(val);
        d1Sets.push(`${col} = ?${d1Params.length}`);
      };

      if ("assignedAgentId" in body) pushSet('"assignedAgentId"', body.assignedAgentId ?? null);
      if ("teamId" in body) pushSet('"teamId"', body.teamId ?? null);
      if (body.priority !== undefined) pushSet("priority", body.priority);
      if (body.status !== undefined) {
        pushSet("status", body.status);
        if (body.status === "resolved") pushSet('"resolvedAt"', nowIso);
        else if (body.status === "open") pushSet('"resolvedAt"', null);
      } else if (typeof body.assignedAgentId === "string" && body.assignedAgentId && conv.status === "pending") {
        pushSet("status", "open");
      }

      if (typeof body.botPaused === "boolean") {
        pushSet('"botPaused"', body.botPaused ? 1 : 0);
      } else if (
        ("assignedAgentId" in body && body.assignedAgentId === null) ||
        body.status === "resolved"
      ) {
        pushSet('"botPaused"', 0);
      } else if (typeof body.assignedAgentId === "string" && body.assignedAgentId) {
        pushSet('"botPaused"', 1);
      }

      if (d1Sets.length === 0) {
        return Response.json({ error: "Tidak ada perubahan yang diberikan" }, { status: 400 });
      }
      pushSet('"updatedAt"', nowIso);

      await queryChatD1(
        `UPDATE "Conversation" SET ${d1Sets.join(", ")} WHERE id = ?1 AND "tenantId" = ?2`,
        d1Params,
        d1,
      );
      const updatedRaw = await queryChatD1One<{
        id: string;
        tenantId: string;
        assignedAgentId: string | null;
        teamId: string | null;
        status: string;
        priority: string;
        botPaused: number | boolean;
      }>(
        'SELECT id, "tenantId", "assignedAgentId", "teamId", status, priority, "botPaused" FROM "Conversation" WHERE id = ?1 AND "tenantId" = ?2 LIMIT 1',
        [conv.id, conv.tenantId],
        d1,
      );
      const updated = updatedRaw ? { ...updatedRaw, botPaused: Boolean(updatedRaw.botPaused) } : null;

      if (typeof body.assignedAgentId === "string" && body.assignedAgentId) {
        await queryChatD1(
          'UPDATE "AgentWaitingQueue" ' +
            "SET status = 'claimed', " +
            '"claimedAt" = COALESCE("claimedAt", ?3), ' +
            '"claimedByUserId" = COALESCE("claimedByUserId", ?4), ' +
            '"waitDurationSec" = COALESCE("waitDurationSec", MAX(0, CAST((julianday(?3) - julianday("requestedAt")) * 86400 AS INTEGER))), ' +
            '"updatedAt" = ?3 ' +
            'WHERE "conversationId" = ?1 AND "tenantId" = ?2 AND status = \'waiting\'',
          [conv.id, conv.tenantId, nowIso, body.assignedAgentId],
          d1,
        ).catch(() => {});
      }

      if (body.status === "resolved") {
        await queryChatD1(
          'UPDATE "AgentWaitingQueue" ' +
            "SET status = 'resolved', " +
            '"resolvedAt" = ?3, ' +
            '"handleDurationSec" = CASE WHEN "claimedAt" IS NOT NULL THEN MAX(0, CAST((julianday(?3) - julianday("claimedAt")) * 86400 AS INTEGER)) ELSE NULL END, ' +
            '"updatedAt" = ?3 ' +
            'WHERE "conversationId" = ?1 AND "tenantId" = ?2 AND status IN (\'waiting\', \'claimed\')',
          [conv.id, conv.tenantId, nowIso],
          d1,
        ).catch(() => {});
      }

      if (body.status === "resolved") {
        const { sendWhatsappCsatPrompt } = await import("@/lib/inbox/csat");
        await sendWhatsappCsatPrompt(principal.tenantId, conv.id).catch(() => {});
        const { enqueueAutoResolvePolls, processDuePollDispatches } = await import("@/lib/polls");
        const queuedPolls = await enqueueAutoResolvePolls({
          tenantId: principal.tenantId,
          conversationId: conv.id,
        }).catch(() => 0);
        if (queuedPolls > 0) {
          await processDuePollDispatches(5).catch(() => {});
        }
      }

      await publishRealtimeEvent({
        tenantId: conv.tenantId,
        type: "conversation.updated",
        payload: {
          conversationId: conv.id,
          assignedAgentId: updated?.assignedAgentId ?? null,
          teamId: updated?.teamId ?? null,
          status: updated?.status ?? conv.status,
          priority: updated?.priority,
          botPaused: updated?.botPaused ?? false,
        },
      }).catch((e) => console.error("publishRealtimeEvent error:", e));

      return Response.json({ ok: true, data: updated });
    }

    const sets: string[] = [];
    const params: unknown[] = [conv.id, conv.tenantId];

    if ("assignedAgentId" in body) {
      params.push(body.assignedAgentId ?? null);
      sets.push(`"assignedAgentId" = $${params.length}`);
    }
    if ("teamId" in body) {
      params.push(body.teamId ?? null);
      sets.push(`"teamId" = $${params.length}`);
    }
    if (body.priority !== undefined) {
      params.push(body.priority);
      sets.push(`priority = $${params.length}`);
    }
    if (body.status !== undefined) {
      params.push(body.status);
      sets.push(`status = $${params.length}`);
      if (body.status === "resolved") {
        sets.push('"resolvedAt" = NOW()');
      } else if (body.status === "open") {
        sets.push('"resolvedAt" = NULL');
      }
    } else if (typeof body.assignedAgentId === "string" && body.assignedAgentId && conv.status === "pending") {
      params.push("open");
      sets.push(`status = $${params.length}`);
    }

    // Jika operator melepas chat (assignedAgentId=null) atau menandai resolved,
    // aktifkan kembali AI auto-reply (botPaused=false) kecuali diatur manual.
    // Jika operator meng-claim/assign chat, jeda AI (botPaused=true) kecuali diatur manual.
    if (typeof body.botPaused === "boolean") {
      params.push(body.botPaused);
      sets.push(`"botPaused" = $${params.length}`);
    } else if (
      ("assignedAgentId" in body && body.assignedAgentId === null) ||
      body.status === "resolved"
    ) {
      params.push(false);
      sets.push(`"botPaused" = $${params.length}`);
    } else if (typeof body.assignedAgentId === "string" && body.assignedAgentId) {
      params.push(true);
      sets.push(`"botPaused" = $${params.length}`);
    }

    if (sets.length === 0) {
      return Response.json({ error: "Tidak ada perubahan yang diberikan" }, { status: 400 });
    }
    sets.push('"updatedAt" = NOW()');

    const updated = await queryOne<{
      id: string;
      tenantId: string;
      assignedAgentId: string | null;
      teamId: string | null;
      status: string;
      priority: string;
      botPaused: boolean;
    }>(
      `UPDATE "Conversation" SET ${sets.join(", ")} WHERE id = $1 AND "tenantId" = $2 ` +
        'RETURNING id, "tenantId", "assignedAgentId", "teamId", status, priority, "botPaused"',
      params,
    );

    if (typeof body.assignedAgentId === "string" && body.assignedAgentId) {
      await Promise.resolve(
        query(
          'UPDATE "AgentWaitingQueue" ' +
            "SET status = 'claimed', " +
            '"claimedAt" = COALESCE("claimedAt", NOW()), ' +
            '"claimedByUserId" = COALESCE("claimedByUserId", $3), ' +
            '"waitDurationSec" = COALESCE("waitDurationSec", GREATEST(0, EXTRACT(EPOCH FROM (NOW() - "requestedAt"))::int)), ' +
            '"updatedAt" = NOW() ' +
            'WHERE "conversationId" = $1 AND "tenantId" = $2 AND status = \'waiting\'',
          [conv.id, conv.tenantId, body.assignedAgentId],
        ),
      ).catch(() => {});
    }

    if (body.status === "resolved") {
      await Promise.resolve(
        query(
          'UPDATE "AgentWaitingQueue" ' +
            "SET status = 'resolved', " +
            '"resolvedAt" = NOW(), ' +
            '"handleDurationSec" = CASE WHEN "claimedAt" IS NOT NULL THEN GREATEST(0, EXTRACT(EPOCH FROM (NOW() - "claimedAt"))::int) ELSE NULL END, ' +
            '"updatedAt" = NOW() ' +
            'WHERE "conversationId" = $1 AND "tenantId" = $2 AND status IN (\'waiting\', \'claimed\')',
          [conv.id, conv.tenantId],
        ),
      ).catch(() => {});
    }

    const eventType = body.status !== undefined ? "conversation.status_changed" : "conversation.assigned";
    await query(
      'INSERT INTO "ConversationEvent" (id, "tenantId", "conversationId", "actorUserId", "eventType", "metaJson") ' +
        "VALUES ($1, $2, $3, $4, $5, $6)",
      [
        uuidv7(),
        conv.tenantId,
        conv.id,
        principal.id,
        eventType,
        JSON.stringify({
          assignedAgentId: body.assignedAgentId,
          teamId: body.teamId,
                  status: body.status,
        priority: body.priority,
      }),
      ],
    );

    if (body.status === "resolved") {
      const { sendWhatsappCsatPrompt } = await import("@/lib/inbox/csat");
      await sendWhatsappCsatPrompt(principal.tenantId, conv.id).catch(() => {});
      const { enqueueAutoResolvePolls, processDuePollDispatches } = await import("@/lib/polls");
      const queuedPolls = await enqueueAutoResolvePolls({
        tenantId: principal.tenantId,
        conversationId: conv.id,
      }).catch(() => 0);
      if (queuedPolls > 0) {
        await processDuePollDispatches(5).catch(() => {});
      }
    }

    await publishRealtimeEvent({
      tenantId: conv.tenantId,
      type: "conversation.updated",
      payload: {
        conversationId: conv.id,
        assignedAgentId: updated?.assignedAgentId ?? null,
        teamId: updated?.teamId ?? null,
        status: updated?.status ?? conv.status,
        priority: updated?.priority,
        botPaused: updated?.botPaused ?? false,
      },
    }).catch((e) => console.error("publishRealtimeEvent error:", e));

    return Response.json({ ok: true, data: updated });
  } catch (err) {
    console.error("api/inbox/conversations/[id]/assign PATCH:", err);
    return Response.json({ error: "Gagal memperbarui percakapan" }, { status: 500 });
  }
}
