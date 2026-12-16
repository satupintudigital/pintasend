import { canViewConversation } from "@/lib/abac";
import { queryD1 } from "@/lib/d1";
import { getChatD1, queryChatD1 } from "@/lib/d1Chat";
import { query } from "@/lib/db";
import { loadMemberInboxAccess, requireInboxPrincipal } from "../_access";

interface ConversationListRow {
  id: string;
  tenantId?: string;
  channelAccountId: string;
  contactId: string;
  externalThreadId: string;
  status: string;
  priority: string;
  assignedAgentId: string | null;
  teamId: string | null;
  unreadCount: number;
  botPaused: boolean;
  lastMessageAt: string;
  lastMessagePreview: string;
  lastDirection: string;
  channelType?: string;
  channelName?: string;
  contactName?: string | null;
  contactChatId?: string | null;
  contactTrustLevel?: number;
  contactAiLockedUntil?: string | null;
  contactViolationCount?: number;
  assignedAgentName?: string | null;
  waitingStatus?: string | null;
  waitingSince?: string | null;
}

const VALID_STATUSES = new Set(["open", "pending", "resolved", "snoozed"]);

export async function GET(req: Request) {
  const authResult = await requireInboxPrincipal();
  if (!authResult.ok) return authResult.response;
  const { principal } = authResult;

  const url = new URL(req.url);
  const status = url.searchParams.get("status") ?? "";
  const filter = url.searchParams.get("filter") ?? "all";
  const channelType = url.searchParams.get("channelType") ?? "";
  const q = (url.searchParams.get("q") ?? "").trim();

  if (q.length > 100) {
    return Response.json({ error: "q maksimal 100 karakter" }, { status: 400 });
  }

  const conditions: string[] = ['c."tenantId" = $1'];
  const params: unknown[] = [principal.tenantId];

  if (status && status !== "all") {
    if (!VALID_STATUSES.has(status)) {
      return Response.json({ error: "Status percakapan tidak valid" }, { status: 400 });
    }
    params.push(status);
    conditions.push(`c.status = $${params.length}`);
  }

  if (filter === "mine") {
    params.push(principal.id);
    conditions.push(`c."assignedAgentId" = $${params.length}`);
  } else if (filter === "unassigned") {
    conditions.push('c."assignedAgentId" IS NULL');
  } else if (filter === "waiting") {
    conditions.push(
      '(c.status = \'pending\' OR EXISTS (SELECT 1 FROM "AgentWaitingQueue" wqf WHERE wqf."conversationId" = c.id AND wqf."tenantId" = c."tenantId" AND wqf.status = \'waiting\'))',
    );
  }

  if (channelType) {
    params.push(channelType);
    conditions.push(`ca.type = $${params.length}`);
  }

  if (q) {
    params.push(`%${q}%`);
    const idx = params.length;
    conditions.push(
      `(ct.name ILIKE $${idx} OR c."externalThreadId" ILIKE $${idx} OR c."lastMessagePreview" ILIKE $${idx})`,
    );
  }

  const sql =
    'SELECT c.id, c."tenantId", c."channelAccountId", c."contactId", c."externalThreadId", ' +
    'c.status, c.priority, c."assignedAgentId", c."teamId", c."unreadCount", c."botPaused", ' +
    'c."lastMessageAt", c."lastMessagePreview", c."lastDirection", ' +
    'ca.type AS "channelType", ca.name AS "channelName", ' +
    'ct.name AS "contactName", ct."chatId" AS "contactChatId", ' +
    'ct."trustLevel" AS "contactTrustLevel", ct."aiLockedUntil" AS "contactAiLockedUntil", ct."violationCount" AS "contactViolationCount", ' +
    'ag.name AS "assignedAgentName", ' +
    'wq."waitingStatus", wq."waitingSince" ' +
    'FROM "Conversation" c ' +
    'JOIN "ChannelAccount" ca ON ca.id = c."channelAccountId" ' +
    'JOIN "Contact" ct ON ct.id = c."contactId" ' +
    'LEFT JOIN "User" ag ON ag.id = c."assignedAgentId" ' +
    'LEFT JOIN LATERAL (SELECT status AS "waitingStatus", "requestedAt" AS "waitingSince" FROM "AgentWaitingQueue" WHERE "conversationId" = c.id AND "tenantId" = c."tenantId" AND status = \'waiting\' ORDER BY "requestedAt" DESC LIMIT 1) wq ON true ' +
    `WHERE ${conditions.join(" AND ")} ` +
    'ORDER BY c."lastMessageAt" DESC LIMIT 100';

  try {
    const { scope, memberTeamIds } = await loadMemberInboxAccess(principal);
    const d1 = await getChatD1();

    let rows: ConversationListRow[];
    if (d1) {
      const d1Conds: string[] = ['c."tenantId" = ?1'];
      const d1Params: unknown[] = [principal.tenantId];

      if (status && status !== "all") {
        d1Params.push(status);
        d1Conds.push(`c.status = ?${d1Params.length}`);
      }
      if (filter === "mine") {
        d1Params.push(principal.id);
        d1Conds.push(`c."assignedAgentId" = ?${d1Params.length}`);
      } else if (filter === "unassigned") {
        d1Conds.push('c."assignedAgentId" IS NULL');
      } else if (filter === "waiting") {
        d1Conds.push(
          '(c.status = \'pending\' OR EXISTS (SELECT 1 FROM "AgentWaitingQueue" wqf WHERE wqf."conversationId" = c.id AND wqf."tenantId" = c."tenantId" AND wqf.status = \'waiting\'))',
        );
      }
      if (channelType) {
        d1Params.push(channelType);
        d1Conds.push(`ca.type = ?${d1Params.length}`);
      }
      if (q) {
        d1Params.push(`%${q.toLowerCase()}%`);
        const idx = d1Params.length;
        d1Conds.push(
          `(LOWER(COALESCE(ct.name, '')) LIKE ?${idx} OR LOWER(c."externalThreadId") LIKE ?${idx} OR LOWER(c."lastMessagePreview") LIKE ?${idx})`,
        );
      }

      const d1Sql =
        'SELECT c.id, c."tenantId", c."channelAccountId", c."contactId", c."externalThreadId", ' +
        'c.status, c.priority, c."assignedAgentId", c."teamId", c."unreadCount", c."botPaused", ' +
        'c."lastMessageAt", c."lastMessagePreview", c."lastDirection", ' +
        'ca.type AS "channelType", ca.name AS "channelName", ' +
        'ct.name AS "contactName", ct."chatId" AS "contactChatId", ' +
        'ct."trustLevel" AS "contactTrustLevel", ct."aiLockedUntil" AS "contactAiLockedUntil", ct."violationCount" AS "contactViolationCount", ' +
        '(SELECT wq.status FROM "AgentWaitingQueue" wq WHERE wq."conversationId" = c.id AND wq."tenantId" = c."tenantId" AND wq.status = \'waiting\' ORDER BY wq."requestedAt" DESC LIMIT 1) AS "waitingStatus", ' +
        '(SELECT wq."requestedAt" FROM "AgentWaitingQueue" wq WHERE wq."conversationId" = c.id AND wq."tenantId" = c."tenantId" AND wq.status = \'waiting\' ORDER BY wq."requestedAt" DESC LIMIT 1) AS "waitingSince" ' +
        'FROM "Conversation" c ' +
        'JOIN "ChannelAccount" ca ON ca.id = c."channelAccountId" ' +
        'JOIN "Contact" ct ON ct.id = c."contactId" ' +
        `WHERE ${d1Conds.join(" AND ")} ` +
        'ORDER BY c."lastMessageAt" DESC LIMIT 100';

      const [d1Rows, users] = await Promise.all([
        queryChatD1<Omit<ConversationListRow, "botPaused"> & { botPaused: number | boolean }>(d1Sql, d1Params, d1),
        queryD1<{ id: string; name: string | null }>(
          'SELECT id, name FROM "User" WHERE "tenantId" = ?',
          [principal.tenantId],
        ).catch(() => []),
      ]);
      const userMap = new Map(users.map((u) => [u.id, u.name]));
      rows = d1Rows.map((r) => ({
        ...r,
        botPaused: Boolean(r.botPaused),
        assignedAgentName: r.assignedAgentId ? (userMap.get(r.assignedAgentId) ?? null) : null,
      }));
    } else {
      rows = await query<ConversationListRow>(sql, params);
    }

    const visible = rows.filter((row) =>
      canViewConversation(
        principal,
        scope,
        {
          tenantId: row.tenantId ?? principal.tenantId,
          assignedAgentId: row.assignedAgentId ?? null,
          teamId: row.teamId ?? null,
        },
        memberTeamIds,
      ),
    );
    return Response.json({ ok: true, data: visible });
  } catch (err) {
    console.error("api/inbox/conversations GET:", err);
    return Response.json({ error: "Gagal memuat daftar percakapan" }, { status: 500 });
  }
}
