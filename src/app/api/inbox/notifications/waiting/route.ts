import { canViewConversation } from "@/lib/abac";
import { getChatD1, queryChatD1 } from "@/lib/d1Chat";
import { loadMemberInboxAccess, requireInboxPrincipal } from "../../_access";

interface WaitingQueueRow {
  conversationId: string;
  tenantId: string;
  assignedAgentId: string | null;
  teamId: string | null;
  contactName: string | null;
  channelType: string;
  waitingSince: string | null;
  lastMessagePreview: string | null;
  intent: string | null;
}

export interface WaitingQueueItem {
  conversationId: string;
  contactName: string | null;
  channelType: string;
  waitingSince: string | null;
  lastMessagePreview: string | null;
  intent: string | null;
}

export async function GET(): Promise<Response> {
  const authResult = await requireInboxPrincipal();
  if (!authResult.ok) return authResult.response;
  const { principal } = authResult;

  const d1 = await getChatD1();
  if (!d1) {
    return Response.json({ ok: true, data: { count: 0, items: [] } });
  }

  const [{ scope, memberTeamIds }, rows] = await Promise.all([
    loadMemberInboxAccess(principal),
    queryChatD1<WaitingQueueRow>(
      'SELECT c.id AS "conversationId", c."tenantId", c."assignedAgentId", c."teamId", ' +
        'ct.name AS "contactName", ca.type AS "channelType", ' +
        'COALESCE(' +
        '(SELECT wq."requestedAt" FROM "AgentWaitingQueue" wq ' +
        'WHERE wq."conversationId" = c.id AND wq."tenantId" = c."tenantId" AND wq.status = \'waiting\' ' +
        'ORDER BY wq."requestedAt" DESC LIMIT 1), ' +
        'c."lastMessageAt"' +
        ') AS "waitingSince", ' +
        'c."lastMessagePreview", ' +
        'cs.intent ' +
        'FROM "Conversation" c ' +
        'JOIN "ChannelAccount" ca ON ca.id = c."channelAccountId" ' +
        'JOIN "Contact" ct ON ct.id = c."contactId" ' +
        'LEFT JOIN "ConversationSummary" cs ON cs."conversationId" = c.id ' +
        'WHERE c."tenantId" = ?1 AND (' +
        'c.status = \'pending\' OR EXISTS (' +
        'SELECT 1 FROM "AgentWaitingQueue" wqf ' +
        'WHERE wqf."conversationId" = c.id AND wqf."tenantId" = c."tenantId" AND wqf.status = \'waiting\'' +
        ')' +
        ') ' +
        'ORDER BY "waitingSince" DESC, c.id DESC',
      [principal.tenantId],
      d1,
    ),
  ]);

  const visible: WaitingQueueItem[] = rows
    .filter((row) =>
      canViewConversation(
        principal,
        scope,
        {
          tenantId: row.tenantId,
          assignedAgentId: row.assignedAgentId,
          teamId: row.teamId,
        },
        memberTeamIds,
      ),
    )
    .map((row) => ({
      conversationId: row.conversationId,
      contactName: row.contactName ?? null,
      channelType: row.channelType,
      waitingSince: row.waitingSince ?? null,
      lastMessagePreview: row.lastMessagePreview ?? null,
      intent: row.intent ?? null,
    }));

  return Response.json({
    ok: true,
    data: {
      count: visible.length,
      items: visible.slice(0, 15),
    },
  });
}
