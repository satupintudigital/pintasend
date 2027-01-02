import { canViewConversation, forbidden, shouldPreserveInboxUnread } from "@/lib/abac";
import { getChatD1, queryChatD1, queryChatD1One } from "@/lib/d1Chat";
import { query, queryOne } from "@/lib/db";
import { loadMemberInboxAccess, requireInboxPrincipal } from "../../../_access";

interface ConversationRow {
  id: string;
  tenantId: string;
  assignedAgentId: string | null;
  teamId: string | null;
  unreadCount: number | null;
}

// Tandai percakapan sudah dibaca (unreadCount = 0) tanpa memuat ulang pesan.
export async function POST(
  _req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const authResult = await requireInboxPrincipal();
  if (!authResult.ok) return authResult.response;
  const { principal } = authResult;
  const { id } = await context.params;

  try {
    const d1 = await getChatD1();
    const conv = d1
      ? await queryChatD1One<ConversationRow>(
          'SELECT id, "tenantId", "assignedAgentId", "teamId", "unreadCount" FROM "Conversation" WHERE id = ?1 AND "tenantId" = ?2 LIMIT 1',
          [id, principal.tenantId],
          d1,
        )
      : await queryOne<ConversationRow>(
          'SELECT id, "tenantId", "assignedAgentId", "teamId", "unreadCount" FROM "Conversation" WHERE id = $1 AND "tenantId" = $2 LIMIT 1',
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

    if (shouldPreserveInboxUnread(principal)) {
      return Response.json({
        ok: true,
        data: { id: conv.id, unreadCount: conv.unreadCount ?? 0, skipped: true },
      });
    }

    if ((conv.unreadCount ?? 1) > 0) {
      if (d1) {
        await queryChatD1(
          'UPDATE "Conversation" SET "unreadCount" = 0, "updatedAt" = ?1 WHERE id = ?2 AND "tenantId" = ?3',
          [new Date().toISOString(), conv.id, conv.tenantId],
          d1,
        );
      } else {
        await query(
          'UPDATE "Conversation" SET "unreadCount" = 0, "updatedAt" = NOW() WHERE id = $1 AND "tenantId" = $2',
          [conv.id, conv.tenantId],
        );
      }
    }

    return Response.json({ ok: true, data: { id: conv.id, unreadCount: 0 } });
  } catch (err) {
    console.error("api/inbox/conversations/[id]/read POST:", err);
    return Response.json({ error: "Gagal menandai percakapan dibaca" }, { status: 500 });
  }
}
