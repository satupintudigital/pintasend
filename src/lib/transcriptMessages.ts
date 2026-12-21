// Loader pesan untuk transkrip percakapan — D1-first, fallback Neon.
import { queryD1 } from "@/lib/d1";
import { getChatD1, queryChatD1 } from "@/lib/d1Chat";
import { query } from "@/lib/db";
import type { TranscriptMessageRow } from "./whatsappTranscript";

export async function loadConversationTranscriptMessages(
  tenantId: string,
  conversationId: string,
  limit = 200,
): Promise<TranscriptMessageRow[]> {
  const d1 = await getChatD1();
  if (d1) {
    const [rawMsgs, users] = await Promise.all([
      queryChatD1<TranscriptMessageRow & { senderUserId?: string | null }>(
        'SELECT m.direction, m.body, m.type, m."senderType", m."senderUserId", m."createdAt" ' +
          'FROM "MessageLog" m ' +
          'WHERE m."conversationId" = ?1 AND m."tenantId" = ?2 AND m."isInternalNote" = 0 ' +
          'ORDER BY m."createdAt" ASC LIMIT ?3',
        [conversationId, tenantId, limit],
        d1,
      ),
      queryD1<{ id: string; name: string | null; email: string }>(
        'SELECT id, name, email FROM "User" WHERE "tenantId" = ?',
        [tenantId],
      ).catch(() => []),
    ]);
    const userMap = new Map(users.map((u) => [u.id, (u.name?.trim() || u.email) ?? null]));
    return rawMsgs.map((m) => ({
      direction: m.direction,
      body: m.body,
      type: m.type ?? null,
      senderType: m.senderType,
      senderName: m.senderUserId ? (userMap.get(m.senderUserId) ?? null) : null,
      createdAt: m.createdAt,
    }));
  }

  return query<TranscriptMessageRow>(
    'SELECT m.direction, m.body, m.type, m."senderType", ' +
      'COALESCE(NULLIF(TRIM(u.name), \'\'), u.email) AS "senderName", m."createdAt" ' +
      'FROM "MessageLog" m ' +
      'LEFT JOIN "User" u ON u.id = m."senderUserId" ' +
      'WHERE m."conversationId" = $1 AND m."tenantId" = $2 AND m."isInternalNote" = false ' +
      'ORDER BY m."createdAt" ASC LIMIT $3',
    [conversationId, tenantId, limit],
  );
}
