// Backfill idempoten: hubungkan MessageLog existing (yang conversationId IS NULL)
// ke ChannelAccount, Contact, ContactIdentity, dan Conversation agar langsung
// muncul di /dashboard/inbox.
//
// Pemakaian: node prisma/backfill-omnichannel-conversations.mjs
import { Client } from "@neondatabase/serverless";
import "dotenv/config";
import { randomUUID } from "node:crypto";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL tidak diset");

const client = new Client(url);
await client.connect();

try {
  // 1. Pastikan setiap Device punya ChannelAccount (whatsapp_baileys)
  const devices = await client.query(
    'SELECT id, "tenantId", label, "sessionId" FROM "Device"',
  );
  const channelByDeviceId = new Map();
  const channelByTenantFirst = new Map();

  for (const d of devices.rows) {
    const existing = await client.query(
      'SELECT id FROM "ChannelAccount" WHERE "tenantId" = $1 AND type = $2 AND "externalId" = $3 LIMIT 1',
      [d.tenantId, "whatsapp_baileys", d.sessionId],
    );
    let caId = existing.rows[0]?.id;
    if (!caId) {
      caId = randomUUID();
      await client.query(
        'INSERT INTO "ChannelAccount" (id, "tenantId", type, name, "externalId", "deviceId", status) VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT ("tenantId", type, "externalId") DO NOTHING',
        [caId, d.tenantId, "whatsapp_baileys", d.label || "WhatsApp", d.sessionId, d.id, "active"],
      );
      const reread = await client.query(
        'SELECT id FROM "ChannelAccount" WHERE "tenantId" = $1 AND type = $2 AND "externalId" = $3 LIMIT 1',
        [d.tenantId, "whatsapp_baileys", d.sessionId],
      );
      caId = reread.rows[0]?.id;
    }
    if (caId) {
      channelByDeviceId.set(d.id, caId);
      if (!channelByTenantFirst.has(d.tenantId)) {
        channelByTenantFirst.set(d.tenantId, caId);
      }
    }
  }

  // 2. Ambil semua thread unik dari MessageLog yang belum punya conversationId
  //    (abaikan grup @g.us dan status@broadcast).
  const threads = await client.query(
    `SELECT DISTINCT ON ("tenantId", "chatId")
       "tenantId",
       "chatId",
       "deviceId",
       direction,
       body,
       "createdAt"
     FROM "MessageLog"
     WHERE "conversationId" IS NULL
       AND "chatId" IS NOT NULL
       AND "chatId" <> ''
       AND "chatId" NOT LIKE '%@g.us'
       AND "chatId" NOT LIKE 'status@%'
     ORDER BY "tenantId", "chatId", "createdAt" DESC`,
  );

  let createdConvs = 0;
  let updatedMsgs = 0;

  for (const t of threads.rows) {
    let channelAccountId =
      (t.deviceId && channelByDeviceId.get(t.deviceId)) ||
      channelByTenantFirst.get(t.tenantId);

    if (!channelAccountId) {
      // Tenant punya MessageLog tapi Device sudah dihapus — buat ChannelAccount fallback
      const fallbackExt = "legacy-wa";
      const ex = await client.query(
        'SELECT id FROM "ChannelAccount" WHERE "tenantId" = $1 AND type = $2 AND "externalId" = $3 LIMIT 1',
        [t.tenantId, "whatsapp_baileys", fallbackExt],
      );
      channelAccountId = ex.rows[0]?.id;
      if (!channelAccountId) {
        channelAccountId = randomUUID();
        await client.query(
          'INSERT INTO "ChannelAccount" (id, "tenantId", type, name, "externalId", status) VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT ("tenantId", type, "externalId") DO NOTHING',
          [channelAccountId, t.tenantId, "whatsapp_baileys", "WhatsApp (Legacy)", fallbackExt, "disconnected"],
        );
      }
    }

    // Contact + ContactIdentity
    const cRes = await client.query(
      'SELECT id FROM "Contact" WHERE "tenantId" = $1 AND "chatId" = $2 LIMIT 1',
      [t.tenantId, t.chatId],
    );
    let contactId = cRes.rows[0]?.id;
    if (!contactId) {
      contactId = randomUUID();
      await client.query(
        'INSERT INTO "Contact" (id, "tenantId", "chatId") VALUES ($1, $2, $3) ON CONFLICT ("tenantId", "chatId") DO NOTHING',
        [contactId, t.tenantId, t.chatId],
      );
      const cr = await client.query(
        'SELECT id FROM "Contact" WHERE "tenantId" = $1 AND "chatId" = $2 LIMIT 1',
        [t.tenantId, t.chatId],
      );
      contactId = cr.rows[0]?.id;
    }

    await client.query(
      'INSERT INTO "ContactIdentity" (id, "tenantId", "contactId", "channelType", "externalUserId") VALUES ($1, $2, $3, $4, $5) ON CONFLICT ("tenantId", "channelType", "externalUserId") DO NOTHING',
      [randomUUID(), t.tenantId, contactId, "whatsapp_baileys", t.chatId],
    );

    // Conversation
    const existingConv = await client.query(
      `SELECT id FROM "Conversation"
       WHERE "tenantId" = $1 AND "channelAccountId" = $2 AND "externalThreadId" = $3
         AND status IN ('open', 'pending', 'snoozed')
       LIMIT 1`,
      [t.tenantId, channelAccountId, t.chatId],
    );
    let conversationId = existingConv.rows[0]?.id;
    if (!conversationId) {
      conversationId = randomUUID();
      const preview = String(t.body ?? "").slice(0, 140);
      await client.query(
        `INSERT INTO "Conversation"
          (id, "tenantId", "channelAccountId", "contactId", "externalThreadId", status, "lastMessageAt", "lastMessagePreview", "lastDirection")
         VALUES ($1, $2, $3, $4, $5, 'open', $6, $7, $8)
         ON CONFLICT ("tenantId", "channelAccountId", "externalThreadId") WHERE status IN ('open', 'pending', 'snoozed')
         DO NOTHING`,
        [conversationId, t.tenantId, channelAccountId, contactId, t.chatId, t.createdAt, preview, t.direction || "incoming"],
      );
      const rc = await client.query(
        `SELECT id FROM "Conversation"
         WHERE "tenantId" = $1 AND "channelAccountId" = $2 AND "externalThreadId" = $3
           AND status IN ('open', 'pending', 'snoozed')
         LIMIT 1`,
        [t.tenantId, channelAccountId, t.chatId],
      );
      conversationId = rc.rows[0]?.id;
      createdConvs++;
    }

    const upd = await client.query(
      `UPDATE "MessageLog"
       SET "conversationId" = $1,
           "channelAccountId" = $2,
           "senderType" = COALESCE("senderType", CASE WHEN direction = 'incoming' THEN 'contact' ELSE 'agent' END)
       WHERE "tenantId" = $3 AND "chatId" = $4 AND "conversationId" IS NULL`,
      [conversationId, channelAccountId, t.tenantId, t.chatId],
    );
    updatedMsgs += upd.rowCount ?? 0;
  }

  console.log(`Selesai backfill: ${createdConvs} Conversation dibuat, ${updatedMsgs} MessageLog ditautkan.`);
} finally {
  await client.end();
}
