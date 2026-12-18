// Bulk Inbox Actions (P0.4): resolve / assign / tambah label untuk banyak
// percakapan sekaligus. Semua ID diverifikasi visibility-nya via ABAC inbox scope.

import { canViewConversation, forbidden, hasPermission } from "@/lib/abac";
import { getChatD1, queryChatD1, queryChatD1One } from "@/lib/d1Chat";
import { query, queryOne } from "@/lib/db";
import { publishRealtimeEvent } from "@/lib/realtime/publisher";
import { uuidv7 } from "@/lib/uuidv7";
import { loadMemberInboxAccess, requireInboxPrincipal } from "../../_access";

const MAX_BULK = 100;

interface ConvBulkRow {
  id: string;
  tenantId: string;
  assignedAgentId: string | null;
  teamId: string | null;
  status: string;
  externalThreadId: string;
}

export async function POST(req: Request) {
  const authResult = await requireInboxPrincipal();
  if (!authResult.ok) return authResult.response;
  const { principal } = authResult;

  const body = (await req.json().catch(() => null)) as {
    conversationIds?: unknown;
    action?: unknown;
    assignedAgentId?: unknown;
    labelId?: unknown;
  } | null;
  if (!body) return Response.json({ error: "Body harus berupa JSON" }, { status: 400 });

  const rawIds = Array.isArray(body.conversationIds)
    ? body.conversationIds.filter((v): v is string => typeof v === "string" && v.trim().length > 0)
    : [];
  const ids = Array.from(new Set(rawIds.map((v) => v.trim())));
  if (ids.length === 0) {
    return Response.json({ error: "conversationIds wajib diisi" }, { status: 400 });
  }
  if (ids.length > MAX_BULK) {
    return Response.json({ error: `Maksimal ${MAX_BULK} percakapan per aksi bulk` }, { status: 400 });
  }

  const action = body.action;
  if (action !== "resolve" && action !== "assign" && action !== "label") {
    return Response.json({ error: "action harus resolve, assign, atau label" }, { status: 400 });
  }

  if (action === "resolve" && !hasPermission(principal, "inbox:reply")) {
    return forbidden("Tidak punya izin menyelesaikan percakapan");
  }
  if (action === "assign" && !hasPermission(principal, "inbox:assign")) {
    return forbidden("Tidak punya izin menugaskan percakapan");
  }
  if (action === "label" && !hasPermission(principal, "labels:manage")) {
    return forbidden("Hanya Supervisor ke atas yang dapat menambah label");
  }

  let assignedAgentId: string | null = null;
  if (action === "assign") {
    assignedAgentId =
      typeof body.assignedAgentId === "string" && body.assignedAgentId.trim()
        ? body.assignedAgentId.trim()
        : null;
    if (!assignedAgentId) {
      return Response.json({ error: "assignedAgentId wajib diisi" }, { status: 400 });
    }
    if (assignedAgentId !== principal.id && !hasPermission(principal, "inbox:manage")) {
      return forbidden("Operator hanya dapat menugaskan percakapan ke dirinya sendiri");
    }
  }

  let labelId: string | null = null;
  if (action === "label") {
    labelId = typeof body.labelId === "string" && body.labelId.trim() ? body.labelId.trim() : null;
    if (!labelId) return Response.json({ error: "labelId wajib diisi" }, { status: 400 });
  }

  try {
    // Validasi agen / label milik tenant.
    if (action === "assign" && assignedAgentId) {
      const agent = await queryOne<{ id: string }>(
        'SELECT id FROM "User" WHERE id = $1 AND "tenantId" = $2 LIMIT 1',
        [assignedAgentId, principal.tenantId],
      );
      if (!agent) {
        return Response.json({ error: "Agen tidak ditemukan pada tenant ini" }, { status: 400 });
      }
    }
    if (action === "label" && labelId) {
      const label = await queryOne<{ id: string }>(
        'SELECT id FROM "Label" WHERE id = $1 AND "tenantId" = $2 AND "isActive" = true LIMIT 1',
        [labelId, principal.tenantId],
      );
      if (!label) return Response.json({ error: "Label tidak ditemukan" }, { status: 404 });
    }

    const d1 = await getChatD1();
    const convs: ConvBulkRow[] = [];
    for (const id of ids) {
      const row = d1
        ? await queryChatD1One<ConvBulkRow>(
            'SELECT id, "tenantId", "assignedAgentId", "teamId", status, "externalThreadId" FROM "Conversation" WHERE id = ?1 AND "tenantId" = ?2 LIMIT 1',
            [id, principal.tenantId],
            d1,
          )
        : await queryOne<ConvBulkRow>(
            'SELECT id, "tenantId", "assignedAgentId", "teamId", status, "externalThreadId" FROM "Conversation" WHERE id = $1 AND "tenantId" = $2 LIMIT 1',
            [id, principal.tenantId],
          );
      if (row) convs.push(row);
    }

    const { scope, memberTeamIds } = await loadMemberInboxAccess(principal);
    const allowed = convs.filter((c) =>
      canViewConversation(
        principal,
        scope,
        { tenantId: c.tenantId, assignedAgentId: c.assignedAgentId, teamId: c.teamId },
        memberTeamIds,
      ),
    );
    if (allowed.length === 0) {
      return Response.json({ error: "Percakapan tidak ditemukan atau tidak dapat diakses" }, { status: 404 });
    }

    const nowIso = new Date().toISOString();
    const affectedIds: string[] = [];

    if (action === "label" && labelId) {
      for (const c of allowed) {
        if (!c.externalThreadId) continue;
        const id = `lc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
        await query(
          'INSERT INTO "LabelContact" (id, "tenantId", "labelId", "chatId", "createdAt") VALUES ($1, $2, $3, $4, now()) ON CONFLICT ("labelId", "chatId") DO NOTHING',
          [id, principal.tenantId, labelId, c.externalThreadId],
        );
        await query(
          'INSERT INTO "ConversationEvent" (id, "tenantId", "conversationId", "actorUserId", "eventType", "metaJson") VALUES ($1, $2, $3, $4, $5, $6)',
          [
            uuidv7(),
            principal.tenantId,
            c.id,
            principal.id,
            "conversation.labeled",
            JSON.stringify({ labelId }),
          ],
        ).catch(() => {});
        await publishRealtimeEvent({
          tenantId: c.tenantId,
          type: "conversation.updated",
          payload: { conversationId: c.id, labelId },
        }).catch(() => {});
        affectedIds.push(c.id);
      }
      return Response.json({
        ok: true,
        data: { action, updated: affectedIds.length, ids: affectedIds },
      });
    }

    if (action === "resolve") {
      for (const c of allowed) {
        if (d1) {
          await queryChatD1(
            'UPDATE "Conversation" SET status = \'resolved\', "resolvedAt" = ?3, "botPaused" = 0, "updatedAt" = ?3 WHERE id = ?1 AND "tenantId" = ?2',
            [c.id, c.tenantId, nowIso],
            d1,
          );
          await queryChatD1(
            'UPDATE "AgentWaitingQueue" ' +
              "SET status = 'resolved', " +
              '"resolvedAt" = ?3, ' +
              '"handleDurationSec" = CASE WHEN "claimedAt" IS NOT NULL THEN MAX(0, CAST((julianday(?3) - julianday("claimedAt")) * 86400 AS INTEGER)) ELSE NULL END, ' +
              '"updatedAt" = ?3 ' +
              'WHERE "conversationId" = ?1 AND "tenantId" = ?2 AND status IN (\'waiting\', \'claimed\')',
            [c.id, c.tenantId, nowIso],
            d1,
          ).catch(() => {});
        } else {
          await query(
            'UPDATE "Conversation" SET status = \'resolved\', "resolvedAt" = NOW(), "botPaused" = false, "updatedAt" = NOW() WHERE id = $1 AND "tenantId" = $2',
            [c.id, c.tenantId],
          );
          await query(
            'UPDATE "AgentWaitingQueue" ' +
              "SET status = 'resolved', " +
              '"resolvedAt" = NOW(), ' +
              '"handleDurationSec" = CASE WHEN "claimedAt" IS NOT NULL THEN GREATEST(0, EXTRACT(EPOCH FROM (NOW() - "claimedAt"))::int) ELSE NULL END, ' +
              '"updatedAt" = NOW() ' +
              'WHERE "conversationId" = $1 AND "tenantId" = $2 AND status IN (\'waiting\', \'claimed\')',
            [c.id, c.tenantId],
          ).catch(() => {});
        }
        const { sendWhatsappCsatPrompt } = await import("@/lib/inbox/csat");
        await sendWhatsappCsatPrompt(c.tenantId, c.id).catch(() => {});
        const { enqueueAutoResolvePolls } = await import("@/lib/polls");
        await enqueueAutoResolvePolls({
          tenantId: c.tenantId,
          conversationId: c.id,
          chatId: c.externalThreadId,
        }).catch(() => 0);
        await publishRealtimeEvent({
          tenantId: c.tenantId,
          type: "conversation.updated",
          payload: {
            conversationId: c.id,
            status: "resolved",
            assignedAgentId: c.assignedAgentId,
            teamId: c.teamId,
            botPaused: false,
          },
        }).catch(() => {});
        affectedIds.push(c.id);
      }
      const { processDuePollDispatches } = await import("@/lib/polls");
      await processDuePollDispatches(5).catch(() => {});
    } else if (action === "assign" && assignedAgentId) {
      for (const c of allowed) {
        const nextStatus = c.status === "pending" ? "open" : c.status;
        if (d1) {
          await queryChatD1(
            'UPDATE "Conversation" SET "assignedAgentId" = ?3, status = ?4, "botPaused" = 1, "updatedAt" = ?5 WHERE id = ?1 AND "tenantId" = ?2',
            [c.id, c.tenantId, assignedAgentId, nextStatus, nowIso],
            d1,
          );
          await queryChatD1(
            'UPDATE "AgentWaitingQueue" ' +
              "SET status = 'claimed', " +
              '"claimedAt" = COALESCE("claimedAt", ?3), ' +
              '"claimedByUserId" = COALESCE("claimedByUserId", ?4), ' +
              '"waitDurationSec" = COALESCE("waitDurationSec", MAX(0, CAST((julianday(?3) - julianday("requestedAt")) * 86400 AS INTEGER))), ' +
              '"updatedAt" = ?3 ' +
              'WHERE "conversationId" = ?1 AND "tenantId" = ?2 AND status = \'waiting\'',
            [c.id, c.tenantId, nowIso, assignedAgentId],
            d1,
          ).catch(() => {});
        } else {
          await query(
            'UPDATE "Conversation" SET "assignedAgentId" = $3, status = $4, "botPaused" = true, "updatedAt" = NOW() WHERE id = $1 AND "tenantId" = $2',
            [c.id, c.tenantId, assignedAgentId, nextStatus],
          );
          await query(
            'UPDATE "AgentWaitingQueue" ' +
              "SET status = 'claimed', " +
              '"claimedAt" = COALESCE("claimedAt", NOW()), ' +
              '"claimedByUserId" = COALESCE("claimedByUserId", $3), ' +
              '"waitDurationSec" = COALESCE("waitDurationSec", GREATEST(0, EXTRACT(EPOCH FROM (NOW() - "requestedAt"))::int)), ' +
              '"updatedAt" = NOW() ' +
              'WHERE "conversationId" = $1 AND "tenantId" = $2 AND status = \'waiting\'',
            [c.id, c.tenantId, assignedAgentId],
          ).catch(() => {});
        }
        await publishRealtimeEvent({
          tenantId: c.tenantId,
          type: "conversation.updated",
          payload: {
            conversationId: c.id,
            assignedAgentId,
            teamId: c.teamId,
            status: nextStatus,
            botPaused: true,
          },
        }).catch(() => {});
        affectedIds.push(c.id);
      }
    }

    if (affectedIds.length > 0) {
      // Catat event audit di Neon (best-effort; hot-path tetap D1).
      for (const id of affectedIds) {
        await query(
          'INSERT INTO "ConversationEvent" (id, "tenantId", "conversationId", "actorUserId", "eventType", "metaJson") VALUES ($1, $2, $3, $4, $5, $6)',
          [
            uuidv7(),
            principal.tenantId,
            id,
            principal.id,
            action === "resolve" ? "conversation.status_changed" : "conversation.assigned",
            JSON.stringify({ bulk: true, action, assignedAgentId }),
          ],
        ).catch(() => {});
      }
    }

    return Response.json({
      ok: true,
      data: { action, updated: affectedIds.length, ids: affectedIds },
    });
  } catch (err) {
    console.error("api/inbox/conversations/bulk POST:", err);
    return Response.json({ error: "Gagal menjalankan aksi bulk" }, { status: 500 });
  }
}
