import {
  canViewConversation,
  INBOX_SCOPES,
  normalizeRole,
  type InboxScope,
  type Principal,
} from "@/lib/abac";
import { changesChatD1, getChatD1, queryChatD1, queryChatD1One } from "@/lib/d1Chat";
import { query } from "@/lib/db";
import {
  readVapidConfig,
  sendWebPushNotification,
  type WebPushPayload,
} from "@/lib/notifications/webPush";

const VALID_SCOPES = new Set<InboxScope>(INBOX_SCOPES);

interface PushSubscriptionRow {
  id: string;
  userId: string;
  endpoint: string;
  p256dh: string;
  auth: string;
}

interface ConversationTargetRow {
  id: string;
  tenantId: string;
  assignedAgentId: string | null;
  teamId: string | null;
}

interface TenantUserRow {
  id: string;
  email: string | null;
  name: string | null;
  role: string | null;
  tenantId: string;
  inboxScope: string | null;
}

interface TeamMemberRow {
  userId: string;
  teamId: string;
}

export interface NotifyWaitingQueueInput {
  tenantId: string;
  conversationId: string;
  contactName?: string | null;
  preview?: string | null;
  intent?: string | null;
  reason?: string;
}

export async function notifyWaitingQueueOperators(
  input: NotifyWaitingQueueInput,
): Promise<{ sent: number; pruned: number; skipped: boolean }> {
  const vapidConfig = await readVapidConfig();
  if (!vapidConfig) {
    return { sent: 0, pruned: 0, skipped: true };
  }

  const d1 = await getChatD1();
  if (!d1) {
    return { sent: 0, pruned: 0, skipped: true };
  }

  const [subs, conv] = await Promise.all([
    queryChatD1<PushSubscriptionRow>(
      'SELECT id, "userId", endpoint, p256dh, auth FROM "PushSubscription" WHERE "tenantId" = ?1',
      [input.tenantId],
      d1,
    ),
    queryChatD1One<ConversationTargetRow>(
      'SELECT id, "tenantId", "assignedAgentId", "teamId" FROM "Conversation" WHERE id = ?1 AND "tenantId" = ?2 LIMIT 1',
      [input.conversationId, input.tenantId],
      d1,
    ),
  ]);

  if (subs.length === 0 || !conv) {
    return { sent: 0, pruned: 0, skipped: false };
  }

  const userIds = Array.from(new Set(subs.map((s) => s.userId)));
  const users = await query<TenantUserRow>(
    'SELECT id, email, name, role, "tenantId", "inboxScope" FROM "User" WHERE "tenantId" = $1 AND id = ANY($2::text[])',
    [input.tenantId, userIds],
  );

  if (users.length === 0) {
    return { sent: 0, pruned: 0, skipped: false };
  }

  const teamScopedMemberIds = users
    .filter((u) => normalizeRole(u.role) === "member" && u.inboxScope === "team")
    .map((u) => u.id);

  const teamMap = new Map<string, string[]>();
  if (teamScopedMemberIds.length > 0) {
    const teamRows = await query<TeamMemberRow>(
      'SELECT "userId", "teamId" FROM "TeamMember" WHERE "userId" = ANY($1::text[])',
      [teamScopedMemberIds],
    );
    for (const row of teamRows) {
      const list = teamMap.get(row.userId) ?? [];
      list.push(row.teamId);
      teamMap.set(row.userId, list);
    }
  }

  const allowedUserIds = new Set<string>();
  for (const user of users) {
    const principal: Principal = {
      id: user.id,
      email: user.email,
      name: user.name,
      role: normalizeRole(user.role),
      tenantId: user.tenantId,
    };
    const rawScope = user.inboxScope ?? "assigned_only";
    const scope: InboxScope =
      principal.role !== "member"
        ? "all"
        : VALID_SCOPES.has(rawScope as InboxScope)
          ? (rawScope as InboxScope)
          : "assigned_only";
    const memberTeamIds = teamMap.get(user.id) ?? [];
    if (canViewConversation(principal, scope, conv, memberTeamIds)) {
      allowedUserIds.add(user.id);
    }
  }

  const targets = subs.filter((s) => allowedUserIds.has(s.userId));
  if (targets.length === 0) {
    return { sent: 0, pruned: 0, skipped: false };
  }

  const label = input.contactName?.trim() || "Pelanggan";
  const detail = (
    input.intent?.trim() ||
    input.preview?.trim() ||
    "Meminta bantuan operator"
  ).slice(0, 140);

  const payload: WebPushPayload = {
    title: "User menunggu balasan operator",
    body: `${label}: ${detail}`,
    tag: `waiting-${input.conversationId}`,
    url: `/inbox?conv=${input.conversationId}`,
  };

  const results = await Promise.allSettled(
    targets.map((sub) =>
      sendWebPushNotification(
        { endpoint: sub.endpoint, p256dh: sub.p256dh, auth: sub.auth },
        payload,
        vapidConfig,
      ),
    ),
  );

  let sent = 0;
  const goneEndpoints: string[] = [];
  for (let i = 0; i < results.length; i++) {
    const outcome = results[i];
    if (outcome.status === "fulfilled") {
      if (outcome.value.ok) {
        sent += 1;
      } else if (outcome.value.gone) {
        goneEndpoints.push(targets[i].endpoint);
      }
    }
  }

  let pruned = 0;
  if (goneEndpoints.length > 0) {
    const pruneResults = await Promise.allSettled(
      goneEndpoints.map((endpoint) =>
        changesChatD1(
          'DELETE FROM "PushSubscription" WHERE "tenantId" = ?1 AND endpoint = ?2',
          [input.tenantId, endpoint],
          d1,
        ),
      ),
    );
    for (const r of pruneResults) {
      if (r.status === "fulfilled") pruned += r.value;
    }
  }

  return { sent, pruned, skipped: false };
}
