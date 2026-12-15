import { query, queryOne } from "@/lib/db";
import { uuidv7 } from "@/lib/uuidv7";

export interface ConversationRow {
  id: string;
  tenantId: string;
  channelAccountId: string;
  contactId: string;
  externalThreadId: string;
  status: string;
  assignedAgentId: string | null;
  botPaused: boolean;
}

export async function ensureDeviceChannelAccount(input: {
  tenantId: string;
  deviceId: string;
  sessionId: string;
  label: string;
}): Promise<{ id: string; tenantId: string; type: string; externalId: string; configJson: string }> {
  const existing = await queryOne<{
    id: string;
    tenantId: string;
    type: string;
    externalId: string;
    configJson: string;
  }>(
    'SELECT id, "tenantId", type, "externalId", "configJson" FROM "ChannelAccount" WHERE "tenantId" = $1 AND type = $2 AND "externalId" = $3 LIMIT 1',
    [input.tenantId, "whatsapp_baileys", input.sessionId],
  );
  if (existing) return existing;

  const id = uuidv7();
  await query(
    'INSERT INTO "ChannelAccount" (id, "tenantId", type, name, "externalId", "deviceId", status) VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT ("tenantId", type, "externalId") DO NOTHING',
    [id, input.tenantId, "whatsapp_baileys", input.label, input.sessionId, input.deviceId, "active"],
  );
  const created = await queryOne<{
    id: string;
    tenantId: string;
    type: string;
    externalId: string;
    configJson: string;
  }>(
    'SELECT id, "tenantId", type, "externalId", "configJson" FROM "ChannelAccount" WHERE "tenantId" = $1 AND type = $2 AND "externalId" = $3 LIMIT 1',
    [input.tenantId, "whatsapp_baileys", input.sessionId],
  );
  if (!created) throw new Error("Failed to resolve ChannelAccount");
  return created;
}

export async function resolveOrCreateContact(input: {
  tenantId: string;
  channelType: string;
  externalUserId: string;
  name?: string | null;
  chatId?: string | null;
}): Promise<{ id: string; name: string | null }> {
  const viaIdentity = await queryOne<{ contactId: string; name: string | null }>(
    'SELECT ci."contactId", c.name FROM "ContactIdentity" ci JOIN "Contact" c ON c.id = ci."contactId" WHERE ci."tenantId" = $1 AND ci."channelType" = $2 AND ci."externalUserId" = $3 LIMIT 1',
    [input.tenantId, input.channelType, input.externalUserId],
  );
  if (viaIdentity) {
    if (!viaIdentity.name && input.name) {
      await query(
        'UPDATE "Contact" SET name = $1, "updatedAt" = NOW() WHERE id = $2 AND "tenantId" = $3 AND (name IS NULL OR name = \'\')',
        [input.name, viaIdentity.contactId, input.tenantId],
      );
      return { id: viaIdentity.contactId, name: input.name };
    }
    return { id: viaIdentity.contactId, name: viaIdentity.name };
  }

  let contactId: string | null = null;
  let existingName: string | null = null;
  if (input.chatId) {
    const byChat = await queryOne<{ id: string; name: string | null }>(
      'SELECT id, name FROM "Contact" WHERE "tenantId" = $1 AND "chatId" = $2 LIMIT 1',
      [input.tenantId, input.chatId],
    );
    contactId = byChat?.id ?? null;
    existingName = byChat?.name ?? null;
  }

  if (!contactId) {
    contactId = uuidv7();
    await query(
      'INSERT INTO "Contact" (id, "tenantId", "chatId", name) VALUES ($1, $2, $3, $4)',
      [contactId, input.tenantId, input.chatId ?? null, input.name ?? null],
    );
    existingName = input.name ?? null;
  } else if (!existingName && input.name) {
    await query(
      'UPDATE "Contact" SET name = $1, "updatedAt" = NOW() WHERE id = $2 AND "tenantId" = $3',
      [input.name, contactId, input.tenantId],
    );
    existingName = input.name;
  }

  await query(
    'INSERT INTO "ContactIdentity" (id, "tenantId", "contactId", "channelType", "externalUserId", "displayName") VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT ("tenantId", "channelType", "externalUserId") DO NOTHING',
    [uuidv7(), input.tenantId, contactId, input.channelType, input.externalUserId, input.name ?? null],
  );
  return { id: contactId, name: existingName };
}

export async function resolveOrCreateConversation(input: {
  tenantId: string;
  channelAccountId: string;
  contactId: string;
  externalThreadId: string;
}): Promise<ConversationRow> {
  const existing = await queryOne<ConversationRow>(
    'SELECT id, "tenantId", "channelAccountId", "contactId", "externalThreadId", status, "assignedAgentId", "botPaused" ' +
      'FROM "Conversation" WHERE "tenantId" = $1 AND "channelAccountId" = $2 AND "externalThreadId" = $3 AND status IN (\'open\', \'pending\', \'snoozed\') LIMIT 1',
    [input.tenantId, input.channelAccountId, input.externalThreadId],
  );
  if (existing) return existing;

  const id = uuidv7();
  const created = await queryOne<ConversationRow>(
    'INSERT INTO "Conversation" (id, "tenantId", "channelAccountId", "contactId", "externalThreadId", status) ' +
      'VALUES ($1, $2, $3, $4, $5, \'open\') ' +
      'ON CONFLICT ("tenantId", "channelAccountId", "externalThreadId") WHERE status IN (\'open\', \'pending\', \'snoozed\') ' +
      'DO UPDATE SET "updatedAt" = NOW() ' +
      'RETURNING id, "tenantId", "channelAccountId", "contactId", "externalThreadId", status, "assignedAgentId", "botPaused"',
    [id, input.tenantId, input.channelAccountId, input.contactId, input.externalThreadId],
  );
  if (!created) throw new Error("Failed to create Conversation");
  return created;
}

export async function recordConversationMessage(input: {
  tenantId: string;
  conversationId: string;
  direction: "incoming" | "outgoing";
  preview: string;
}): Promise<void> {
  const unreadDelta = input.direction === "incoming" ? 1 : 0;
  await query(
    'UPDATE "Conversation" SET "lastMessageAt" = NOW(), "lastMessagePreview" = $2, "lastDirection" = $3, "unreadCount" = "unreadCount" + $4, "updatedAt" = NOW() WHERE id = $1 AND "tenantId" = $5',
    [input.conversationId, input.preview.slice(0, 200), input.direction, unreadDelta, input.tenantId],
  );
}
