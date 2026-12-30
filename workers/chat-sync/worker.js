// 2-hour batch sync worker: Cloudflare D1 (pintasend-chat) -> Neon PostgreSQL (main DB).
//
// Tujuan: menjaga hot-path chat (incoming/outgoing/inbox/AI) 100% di D1 agar Neon
// bisa sleep/scale-to-zero, lalu menyalin perubahan ke Neon setiap 2 jam sekali.
// Jika tidak ada baris baru/berubah di D1 sejak sinkronisasi terakhir, worker ini
// langsung selesai TANPA membuka koneksi ke Neon.

import { Client } from "@neondatabase/serverless";

const toBool = (v) => Boolean(v && Number(v) !== 0);

async function batchUpsert(client, table, cols, conflictCols, updateCols, rows, mapRow) {
  if (rows.length === 0) return 0;
  const colList = cols.map((c) => `"${c}"`).join(", ");
  const updateSet = updateCols.map((c) => `"${c}" = EXCLUDED."${c}"`).join(", ");
  const conflictTarget = conflictCols.map((c) => `"${c}"`).join(", ");

  for (let i = 0; i < rows.length; i += 40) {
    const chunk = rows.slice(i, i + 40);
    const params = [];
    const valuesSql = chunk
      .map((row) => {
        const vals = mapRow(row);
        const placeholders = vals.map((val) => {
          params.push(val ?? null);
          return `$${params.length}`;
        });
        return `(${placeholders.join(", ")})`;
      })
      .join(", ");

    const sql =
      `INSERT INTO "${table}" (${colList}) VALUES ${valuesSql} ` +
      `ON CONFLICT (${conflictTarget}) DO UPDATE SET ${updateSet}`;
    await client.query(sql, params);
  }
  return rows.length;
}

export async function runChatSync(env) {
  const db = env.PINTSEND_CHAT_DB;
  if (!db) {
    return { ok: false, error: "PINTSEND_CHAT_DB binding tidak tersedia" };
  }

  const syncStartedAt = new Date().toISOString();
  const metaRes = await db
    .prepare('SELECT value FROM "ChatSyncMeta" WHERE key = \'lastSyncedAt\' LIMIT 1')
    .all();
  const lastSyncedAt = String(metaRes.results?.[0]?.value ?? "1970-01-01T00:00:00.000Z");

  const [caRes, contactRes, ciRes, convRes, awqRes, msgRes, aiRes, csatRes, leadRes, voteRes] = await Promise.all([
    db.prepare('SELECT * FROM "ChannelAccount" WHERE "updatedAt" > ?1 ORDER BY "updatedAt" ASC LIMIT 500').bind(lastSyncedAt).all(),
    db.prepare('SELECT * FROM "Contact" WHERE "updatedAt" > ?1 ORDER BY "updatedAt" ASC LIMIT 1000').bind(lastSyncedAt).all(),
    db.prepare('SELECT * FROM "ContactIdentity" WHERE "updatedAt" > ?1 ORDER BY "updatedAt" ASC LIMIT 1000').bind(lastSyncedAt).all(),
    db.prepare('SELECT * FROM "Conversation" WHERE "updatedAt" > ?1 ORDER BY "updatedAt" ASC LIMIT 1000').bind(lastSyncedAt).all(),
    db.prepare('SELECT * FROM "AgentWaitingQueue" WHERE "updatedAt" > ?1 ORDER BY "updatedAt" ASC LIMIT 1000').bind(lastSyncedAt).all(),
    db.prepare('SELECT * FROM "MessageLog" WHERE "updatedAt" > ?1 OR "createdAt" > ?1 ORDER BY "createdAt" ASC LIMIT 2000').bind(lastSyncedAt).all(),
    db.prepare('SELECT * FROM "AiUsageLog" WHERE "createdAt" > ?1 ORDER BY "createdAt" ASC LIMIT 2000').bind(lastSyncedAt).all(),
    db.prepare('SELECT * FROM "CsatResponse" WHERE "createdAt" > ?1 ORDER BY "createdAt" ASC LIMIT 1000').bind(lastSyncedAt).all(),
    db.prepare('SELECT * FROM "MarketingLead" WHERE "updatedAt" > ?1 ORDER BY "updatedAt" ASC LIMIT 1000').bind(lastSyncedAt).all(),
    db.prepare('SELECT * FROM "PollVote" WHERE "updatedAt" > ?1 ORDER BY "updatedAt" ASC LIMIT 1000').bind(lastSyncedAt).all(),
  ]);
  const caRows = caRes.results ?? [];
  const contactRows = contactRes.results ?? [];
  const ciRows = ciRes.results ?? [];
  const convRows = convRes.results ?? [];
  const awqRows = awqRes.results ?? [];
  const msgRows = msgRes.results ?? [];
  const aiRows = aiRes.results ?? [];
  const csatRows = csatRes.results ?? [];
  const leadRows = leadRes.results ?? [];
  const voteRows = voteRes.results ?? [];

  const totalChanged =
    caRows.length +
    contactRows.length +
    ciRows.length +
    convRows.length +
    awqRows.length +
    msgRows.length +
    aiRows.length +
    csatRows.length +
    leadRows.length +
    voteRows.length;

  if (totalChanged === 0) {
    return { ok: true, skipped: "no_changes", lastSyncedAt, totalChanged: 0 };
  }

  const connectionString = String(env.DATABASE_URL ?? "").trim();
  if (!connectionString) {
    return { ok: false, error: "DATABASE_URL secret tidak tersedia", totalChanged };
  }

  const client = new Client({ connectionString });
  await client.connect();
  try {
    const synced = {};
    synced.channelAccount = await batchUpsert(
      client,
      "ChannelAccount",
      ["id", "tenantId", "type", "name", "externalId", "deviceId", "credentialsEnc", "configJson", "status", "createdAt", "updatedAt"],
      ["id"],
      ["name", "deviceId", "credentialsEnc", "configJson", "status", "updatedAt"],
      caRows,
      (r) => [r.id, r.tenantId, r.type, r.name, r.externalId, r.deviceId, r.credentialsEnc, r.configJson, r.status, r.createdAt, r.updatedAt],
    );
    synced.contact = await batchUpsert(
      client,
      "Contact",
      ["id", "tenantId", "chatId", "name", "tags", "optedOut", "notes", "trustLevel", "aiLockedUntil", "violationCount", "createdAt", "updatedAt"],
      ["id"],
      ["chatId", "name", "tags", "optedOut", "notes", "trustLevel", "aiLockedUntil", "violationCount", "updatedAt"],
      contactRows,
      (r) => [
        r.id, r.tenantId, r.chatId, r.name, r.tags ?? "[]", toBool(r.optedOut), r.notes,
        Number(r.trustLevel ?? 5), r.aiLockedUntil ?? null, Number(r.violationCount ?? 0),
        r.createdAt, r.updatedAt,
      ],
    );
    synced.contactIdentity = await batchUpsert(
      client,
      "ContactIdentity",
      ["id", "tenantId", "contactId", "channelType", "externalUserId", "displayName", "avatarUrl", "metadataJson", "createdAt"],
      ["id"],
      ["displayName", "avatarUrl", "metadataJson"],
      ciRows,
      (r) => [r.id, r.tenantId, r.contactId, r.channelType, r.externalUserId, r.displayName, r.avatarUrl, r.metadataJson ?? "{}", r.createdAt],
    );
    synced.conversation = await batchUpsert(
      client,
      "Conversation",
      ["id", "tenantId", "channelAccountId", "contactId", "externalThreadId", "status", "priority", "assignedAgentId", "teamId", "unreadCount", "botPaused", "lastMessageAt", "lastMessagePreview", "lastDirection", "attributionJson", "aiPersonaId", "firstResponseAt", "operatorHandledAt", "resolvedAt", "snoozedUntil", "createdAt", "updatedAt"],
      ["id"],
      ["status", "priority", "assignedAgentId", "teamId", "unreadCount", "botPaused", "lastMessageAt", "lastMessagePreview", "lastDirection", "attributionJson", "aiPersonaId", "firstResponseAt", "operatorHandledAt", "resolvedAt", "snoozedUntil", "updatedAt"],
      convRows,
      (r) => [
        r.id, r.tenantId, r.channelAccountId, r.contactId, r.externalThreadId, r.status, r.priority ?? "normal",
        r.assignedAgentId, r.teamId, Number(r.unreadCount ?? 0), toBool(r.botPaused), r.lastMessageAt, r.lastMessagePreview ?? "",
        r.lastDirection ?? "incoming", r.attributionJson ?? "{}", r.aiPersonaId ?? null, r.firstResponseAt, r.operatorHandledAt ?? null, r.resolvedAt, r.snoozedUntil, r.createdAt, r.updatedAt,
      ],
    );
    synced.agentWaitingQueue = await batchUpsert(
      client,
      "AgentWaitingQueue",
      ["id", "tenantId", "conversationId", "channelType", "reason", "status", "requestedAt", "claimedAt", "claimedByUserId", "resolvedAt", "waitDurationSec", "handleDurationSec", "createdAt", "updatedAt"],
      ["id"],
      ["status", "claimedAt", "claimedByUserId", "resolvedAt", "waitDurationSec", "handleDurationSec", "updatedAt"],
      awqRows,
      (r) => [
        r.id, r.tenantId, r.conversationId, r.channelType, r.reason, r.status, r.requestedAt,
        r.claimedAt, r.claimedByUserId, r.resolvedAt, r.waitDurationSec, r.handleDurationSec, r.createdAt, r.updatedAt,
      ],
    );
    synced.messageLog = await batchUpsert(
      client,
      "MessageLog",
      ["id", "tenantId", "deviceId", "deviceLabel", "direction", "chatId", "body", "type", "status", "messageId", "mediaUrl", "mimetype", "mediaKey", "triggeredAt", "sentAt", "reaction", "watermark", "conversationId", "channelAccountId", "senderType", "senderUserId", "isInternalNote", "externalMessageId", "createdAt"],
      ["id"],
      ["status", "reaction"],
      msgRows,
      (r) => [
        r.id, r.tenantId, r.deviceId, r.deviceLabel, r.direction, r.chatId, r.body ?? "", r.type, r.status,
        r.messageId, r.mediaUrl, r.mimetype, r.mediaKey, r.triggeredAt, r.sentAt, r.reaction, toBool(r.watermark),
        r.conversationId, r.channelAccountId, r.senderType, r.senderUserId, toBool(r.isInternalNote), r.externalMessageId, r.createdAt,
      ],
    );
    synced.aiUsageLog = await batchUpsert(
      client,
      "AiUsageLog",
      ["id", "tenantId", "userId", "conversationId", "feature", "model", "promptTokens", "candidatesTokens", "totalTokens", "latencyMs", "status", "errorMessage", "inputPreview", "outputPreview", "costUsd", "costIdr", "pricingSnapshotJson", "createdAt"],
      ["id"],
      ["status", "errorMessage", "outputPreview", "costUsd", "costIdr", "pricingSnapshotJson"],
      aiRows,
      (r) => [
        r.id, r.tenantId, r.userId, r.conversationId, r.feature, r.model, Number(r.promptTokens ?? 0),
        Number(r.candidatesTokens ?? 0), Number(r.totalTokens ?? 0), Number(r.latencyMs ?? 0), r.status,
        r.errorMessage, r.inputPreview, r.outputPreview,
        r.costUsd != null ? Number(r.costUsd) : null,
        r.costIdr != null ? Math.round(Number(r.costIdr)) : null,
        r.pricingSnapshotJson ?? null,
        r.createdAt,
      ],
    );
    synced.csatResponse = await batchUpsert(
      client,
      "CsatResponse",
      ["id", "tenantId", "conversationId", "agentId", "rating", "comment", "createdAt"],
      ["conversationId"],
      ["rating", "comment", "agentId"],
      csatRows,
      (r) => [r.id, r.tenantId, r.conversationId, r.agentId ?? null, Number(r.rating ?? 0), r.comment ?? null, r.createdAt],
    );
    synced.marketingLead = await batchUpsert(
      client,
      "MarketingLead",
      ["id", "tenantId", "conversationId", "contactId", "channelType", "externalThreadId", "name", "phone", "email", "company", "need", "rawReply", "status", "createdAt", "updatedAt"],
      ["id"],
      ["conversationId", "contactId", "channelType", "externalThreadId", "name", "phone", "email", "company", "need", "rawReply", "status", "updatedAt"],
      leadRows,
      (r) => [
        r.id, r.tenantId, r.conversationId ?? null, r.contactId ?? null,
        r.channelType ?? "whatsapp_baileys", r.externalThreadId ?? "",
        r.name ?? null, r.phone ?? null, r.email ?? null, r.company ?? null, r.need ?? null,
        r.rawReply ?? "", r.status ?? "new", r.createdAt, r.updatedAt ?? r.createdAt,
      ],
    );
    synced.pollVote = await batchUpsert(
      client,
      "PollVote",
      ["id", "tenantId", "pollTemplateId", "dispatchId", "pollMessageId", "voterId", "chatId", "selectedOptionsJson", "votedAt", "updatedAt"],
      ["pollTemplateId", "voterId"],
      ["dispatchId", "pollMessageId", "selectedOptionsJson", "votedAt", "updatedAt"],
      voteRows,
      (r) => [
        r.id, r.tenantId, r.pollTemplateId, r.dispatchId ?? null, r.pollMessageId ?? "",
        r.voterId, r.chatId ?? "", r.selectedOptionsJson ?? "[]", r.votedAt, r.updatedAt ?? r.votedAt,
      ],
    );

    await db
      .prepare('INSERT OR REPLACE INTO "ChatSyncMeta" ("key", "value", "updatedAt") VALUES (?1, ?2, ?3)')
      .bind("lastSyncedAt", syncStartedAt, syncStartedAt)
      .run();

    // Prune rows > 30 days from D1 after successful sync to Neon to keep D1 well under 5 GB.
    const pruneCutoff = new Date(Date.now() - 30 * 86400_000).toISOString();
    await Promise.all([
      db.prepare('DELETE FROM "MessageLog" WHERE "createdAt" < ?1').bind(pruneCutoff).run(),
      db.prepare('DELETE FROM "AiUsageLog" WHERE "createdAt" < ?1').bind(pruneCutoff).run(),
    ]).catch(() => {});

    return { ok: true, lastSyncedAt, nextSyncedAt: syncStartedAt, synced };
  } finally {
    await client.end().catch(() => {});
  }
}

const worker = {
  async scheduled(_event, env, ctx) {
    ctx.waitUntil(
      runChatSync(env)
        .then((r) => console.log("[chat-sync]", JSON.stringify(r)))
        .catch((e) => console.error("[chat-sync] fatal:", e)),
    );
  },

  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === "GET" && url.pathname === "/health") {
      return Response.json({ ok: true, service: "chat-sync-pintasend" });
    }
    if (request.method === "POST" && url.pathname === "/sync") {
      const token = url.searchParams.get("token") ?? request.headers.get("x-sync-token") ?? "";
      if (!env.CHAT_SYNC_TOKEN || token !== env.CHAT_SYNC_TOKEN) {
        return Response.json({ ok: false, error: "Unauthorized" }, { status: 401 });
      }
      const res = await runChatSync(env);
      return Response.json(res, { status: res.ok ? 200 : 500 });
    }
    return new Response("Not Found", { status: 404 });
  },
};

export default worker;
