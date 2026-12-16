import { Client } from "@neondatabase/serverless";
import { execSync } from "node:child_process";
import { unlinkSync, writeFileSync } from "node:fs";
import "dotenv/config";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL tidak diset");

function sqlLiteral(v) {
  if (v === null || v === undefined) return "NULL";
  if (typeof v === "boolean") return v ? "1" : "0";
  if (typeof v === "number") return Number.isFinite(v) ? String(v) : "NULL";
  if (v instanceof Date) return `'${v.toISOString().replace(/'/g, "''")}'`;
  return `'${String(v).replace(/'/g, "''")}'`;
}

function buildInsert(table, columns, rows) {
  if (rows.length === 0) return [];
  const colList = columns.map((c) => `"${c}"`).join(", ");
  const stmts = [];
  for (let i = 0; i < rows.length; i += 50) {
    const chunk = rows.slice(i, i + 50);
    const values = chunk
      .map((r) => `(${columns.map((c) => sqlLiteral(r[c])).join(", ")})`)
      .join(",\n");
    stmts.push(`INSERT OR REPLACE INTO "${table}" (${colList}) VALUES\n${values};`);
  }
  return stmts;
}

const client = new Client({ connectionString: url });
await client.connect();

try {
  const [ca, contacts, ci, convs, awq, msgs, aiLogs] = await Promise.all([
    client.query('SELECT id, "tenantId", type, name, "externalId", "deviceId", "credentialsEnc", "configJson", status, "createdAt", "updatedAt" FROM "ChannelAccount"'),
    client.query('SELECT id, "tenantId", "chatId", name, tags, "optedOut", notes, "createdAt", "updatedAt" FROM "Contact"'),
    client.query('SELECT id, "tenantId", "contactId", "channelType", "externalUserId", "displayName", "avatarUrl", "metadataJson", "createdAt", "createdAt" AS "updatedAt" FROM "ContactIdentity"'),
    client.query('SELECT id, "tenantId", "channelAccountId", "contactId", "externalThreadId", status, priority, "assignedAgentId", "teamId", "unreadCount", "botPaused", "lastMessageAt", "lastMessagePreview", "lastDirection", "firstResponseAt", "resolvedAt", "snoozedUntil", "createdAt", "updatedAt" FROM "Conversation"'),
    client.query('SELECT id, "tenantId", "conversationId", "channelType", reason, status, "requestedAt", "claimedAt", "claimedByUserId", "resolvedAt", "waitDurationSec", "handleDurationSec", "createdAt", "updatedAt" FROM "AgentWaitingQueue"'),
    client.query('SELECT id, "tenantId", "deviceId", "deviceLabel", direction, "chatId", body, type, status, "messageId", "mediaUrl", mimetype, "mediaKey", "triggeredAt", "sentAt", reaction, watermark, "conversationId", "channelAccountId", "senderType", "senderUserId", "isInternalNote", "externalMessageId", "createdAt", "createdAt" AS "updatedAt" FROM "MessageLog" WHERE "createdAt" >= NOW() - INTERVAL \'30 days\''),
    client.query('SELECT id, "tenantId", "userId", "conversationId", feature, model, "promptTokens", "candidatesTokens", "totalTokens", "latencyMs", status, "errorMessage", "inputPreview", "outputPreview", "createdAt" FROM "AiUsageLog" WHERE "createdAt" >= NOW() - INTERVAL \'30 days\''),
  ]);

  const nowIso = new Date().toISOString();
  const statements = [
    ...buildInsert("ChannelAccount", ["id", "tenantId", "type", "name", "externalId", "deviceId", "credentialsEnc", "configJson", "status", "createdAt", "updatedAt"], ca.rows),
    ...buildInsert("Contact", ["id", "tenantId", "chatId", "name", "tags", "optedOut", "notes", "createdAt", "updatedAt"], contacts.rows),
    ...buildInsert("ContactIdentity", ["id", "tenantId", "contactId", "channelType", "externalUserId", "displayName", "avatarUrl", "metadataJson", "createdAt", "updatedAt"], ci.rows),
    ...buildInsert("Conversation", ["id", "tenantId", "channelAccountId", "contactId", "externalThreadId", "status", "priority", "assignedAgentId", "teamId", "unreadCount", "botPaused", "lastMessageAt", "lastMessagePreview", "lastDirection", "firstResponseAt", "resolvedAt", "snoozedUntil", "createdAt", "updatedAt"], convs.rows),
    ...buildInsert("AgentWaitingQueue", ["id", "tenantId", "conversationId", "channelType", "reason", "status", "requestedAt", "claimedAt", "claimedByUserId", "resolvedAt", "waitDurationSec", "handleDurationSec", "createdAt", "updatedAt"], awq.rows),
    ...buildInsert("MessageLog", ["id", "tenantId", "deviceId", "deviceLabel", "direction", "chatId", "body", "type", "status", "messageId", "mediaUrl", "mimetype", "mediaKey", "triggeredAt", "sentAt", "reaction", "watermark", "conversationId", "channelAccountId", "senderType", "senderUserId", "isInternalNote", "externalMessageId", "createdAt", "updatedAt"], msgs.rows),
    ...buildInsert("AiUsageLog", ["id", "tenantId", "userId", "conversationId", "feature", "model", "promptTokens", "candidatesTokens", "totalTokens", "latencyMs", "status", "errorMessage", "inputPreview", "outputPreview", "createdAt"], aiLogs.rows),
    `INSERT OR REPLACE INTO "ChatSyncMeta" ("key", "value", "updatedAt") VALUES ('lastSyncedAt', '${nowIso}', '${nowIso}');`,
  ];

  const tmpPath = "prisma/.tmp-d1-chat-seed.sql";
  writeFileSync(tmpPath, statements.join("\n"), "utf8");
  try {
    console.log(
      `Seeding pintasend-chat: CA=${ca.rows.length}, Contact=${contacts.rows.length}, CI=${ci.rows.length}, Conv=${convs.rows.length}, AWQ=${awq.rows.length}, Msg=${msgs.rows.length}, AI=${aiLogs.rows.length}`,
    );
    execSync(`npx wrangler d1 execute pintasend-chat --remote --file=${tmpPath}`, { stdio: "inherit" });
  } finally {
    unlinkSync(tmpPath);
  }
} finally {
  await client.end();
}
