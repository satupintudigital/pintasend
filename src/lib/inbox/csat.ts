// CSAT (Customer Satisfaction) — simpan rating 1–5 per percakapan.

import { queryOne } from "@/lib/db";
import { getChatD1, queryChatD1, queryChatD1One } from "@/lib/d1Chat";
import { getChannelAdapter } from "@/lib/channels/registry";
import { insertMessageLog } from "@/lib/messageStore";
import { publishRealtimeEvent } from "@/lib/realtime/publisher";
import { uuidv7 } from "@/lib/uuidv7";

export interface CsatInput {
  tenantId: string;
  conversationId: string;
  rating: number;
  comment?: string | null;
  agentId?: string | null;
}

export function normalizeCsatRating(raw: unknown): number | null {
  const n = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isInteger(n) || n < 1 || n > 5) return null;
  return n;
}

/**
 * Kirim pesan ajakan CSAT 1–5 untuk kanal WhatsApp setelah percakapan resolved.
 * Best-effort — kegagalan kirim tidak menggagalkan resolve.
 */
export async function sendWhatsappCsatPrompt(tenantId: string, conversationId: string): Promise<void> {
  try {
    const prompt = "Terima kasih telah menghubungi kami! Balas angka 1–5 untuk menilai layanan kami (1 = sangat buruk, 5 = sangat baik).";
    const d1 = await getChatD1();
    const conv = d1
      ? await queryChatD1One<{
          id: string;
          externalThreadId: string;
          channelAccountId: string;
          channelType: string;
          channelExternalId: string;
          channelConfigJson: string;
        }>(
          'SELECT c.id, c."externalThreadId", c."channelAccountId", ca.type AS "channelType", ca."externalId" AS "channelExternalId", ca."configJson" AS "channelConfigJson" ' +
            'FROM "Conversation" c JOIN "ChannelAccount" ca ON ca.id = c."channelAccountId" ' +
            'WHERE c.id = ?1 AND c."tenantId" = ?2 LIMIT 1',
          [conversationId, tenantId],
          d1,
        ).catch(() => undefined)
      : await queryOne<{
          id: string;
          externalThreadId: string;
          channelAccountId: string;
          channelType: string;
          channelExternalId: string;
          channelConfigJson: string;
        }>(
          'SELECT c.id, c."externalThreadId", c."channelAccountId", ca.type AS "channelType", ca."externalId" AS "channelExternalId", ca."configJson" AS "channelConfigJson" ' +
            'FROM "Conversation" c JOIN "ChannelAccount" ca ON ca.id = c."channelAccountId" ' +
            'WHERE c.id = $1 AND c."tenantId" = $2 LIMIT 1',
          [conversationId, tenantId],
        ).catch(() => undefined);
    if (!conv || conv.channelType !== "whatsapp_baileys") return;

    const adapter = getChannelAdapter(conv.channelType);
    if (!adapter) return;
    const res = await adapter.sendMessage(
      {
        id: conv.channelAccountId,
        tenantId,
        type: conv.channelType,
        externalId: conv.channelExternalId,
        configJson: conv.channelConfigJson,
      },
      { id: conv.id, externalThreadId: conv.externalThreadId },
      { body: prompt, type: "text" },
    );
    if (res.status === "failed") return;
    const messageId = res.externalMessageId ?? `csat_${uuidv7()}`;
    await insertMessageLog({
      tenantId,
      direction: "outgoing",
      chatId: conv.externalThreadId,
      body: prompt,
      type: "text",
      status: "sent",
      messageId,
      sentAt: new Date(),
      quotaCount: 1,
      conversationId: conv.id,
      channelAccountId: conv.channelAccountId,
      senderType: "bot",
      externalMessageId: res.externalMessageId,
    }).catch(() => {});
    await publishRealtimeEvent({
      tenantId,
      type: "message.created",
      payload: {
        conversationId: conv.id,
        messageId,
        body: prompt,
        type: "text",
        direction: "outgoing",
        senderType: "bot",
      },
    }).catch(() => {});
  } catch (err) {
    console.error("sendWhatsappCsatPrompt:", err);
  }
}

export async function submitCsat(input: CsatInput): Promise<{ id: string; rating: number } | null> {
  const rating = normalizeCsatRating(input.rating);
  if (!rating) return null;
  const comment = typeof input.comment === "string" ? input.comment.trim().slice(0, 1000) || null : null;

  const d1 = await getChatD1();
  let agentId = input.agentId ?? null;
  if (agentId === null) {
    const conv = d1
      ? await queryChatD1One<{ assignedAgentId: string | null; tenantId: string }>(
          'SELECT "assignedAgentId", "tenantId" FROM "Conversation" WHERE id = ?1 AND "tenantId" = ?2 LIMIT 1',
          [input.conversationId, input.tenantId],
          d1,
        ).catch(() => undefined)
      : await queryOne<{ assignedAgentId: string | null; tenantId: string }>(
          'SELECT "assignedAgentId", "tenantId" FROM "Conversation" WHERE id = $1 AND "tenantId" = $2 LIMIT 1',
          [input.conversationId, input.tenantId],
        ).catch(() => undefined);
    agentId = conv?.assignedAgentId ?? null;
  }

  const id = uuidv7();
  const row = d1
    ? await queryChatD1One<{ id: string; rating: number }>(
        'INSERT INTO "CsatResponse" (id, "tenantId", "conversationId", "agentId", rating, comment, "createdAt") ' +
          "VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7) " +
          'ON CONFLICT ("conversationId") DO UPDATE SET rating = excluded.rating, comment = excluded.comment, "agentId" = excluded."agentId" ' +
          "RETURNING id, rating",
        [id, input.tenantId, input.conversationId, agentId, rating, comment, new Date().toISOString()],
        d1,
      )
    : await queryOne<{ id: string; rating: number }>(
        'INSERT INTO "CsatResponse" (id, "tenantId", "conversationId", "agentId", rating, comment, "createdAt") ' +
          "VALUES ($1, $2, $3, $4, $5, $6, NOW()) " +
          'ON CONFLICT ("conversationId") DO UPDATE SET rating = EXCLUDED.rating, comment = EXCLUDED.comment, "agentId" = EXCLUDED."agentId" ' +
          "RETURNING id, rating",
        [id, input.tenantId, input.conversationId, agentId, rating, comment],
      );
  return row ?? null;
}

/**
 * Tangkap balasan CSAT via WhatsApp: pesan angka 1–5 setelah percakapan resolved.
 * Mengembalikan conversationId bila berhasil disimpan, atau null.
 */
export async function maybeCaptureWhatsappCsat(input: {
  tenantId: string;
  chatId: string;
  body: string;
}): Promise<{ conversationId: string } | null> {
  const rating = normalizeCsatRating(input.body.trim());
  if (!rating) return null;
  try {
    const d1 = await getChatD1();
    let conv: { id: string; assignedAgentId: string | null } | undefined;
    if (d1) {
      conv = await queryChatD1One<{ id: string; assignedAgentId: string | null }>(
        'SELECT c.id, c."assignedAgentId" FROM "Conversation" c ' +
          'JOIN "Contact" ct ON ct.id = c."contactId" ' +
          'WHERE c."tenantId" = ?1 AND c.status = \'resolved\' AND (ct."chatId" = ?2 OR c."externalThreadId" = ?2) ' +
          'ORDER BY c."resolvedAt" DESC, c."updatedAt" DESC LIMIT 1',
        [input.tenantId, input.chatId],
        d1,
      ).catch(() => undefined);
      if (!conv) return null;
      const existing = await queryChatD1One<{ id: string }>(
        'SELECT id FROM "ConversationEvent" WHERE "conversationId" = ?1 AND "eventType" = \'csat.captured\' LIMIT 1',
        [conv.id],
        d1,
      ).catch(() => undefined);
      if (existing) return null;
      const existingCsat = await queryChatD1One<{ id: string }>(
        'SELECT id FROM "CsatResponse" WHERE "conversationId" = ?1 LIMIT 1',
        [conv.id],
        d1,
      ).catch(() => undefined);
      if (existingCsat) return null;
      const saved = await submitCsat({
        tenantId: input.tenantId,
        conversationId: conv.id,
        rating,
        agentId: conv.assignedAgentId,
      });
      if (!saved) return null;
      await queryChatD1(
        'INSERT INTO "ConversationEvent" (id, "tenantId", "conversationId", "eventType", "metaJson", "createdAt") VALUES (?1, ?2, ?3, ?4, ?5, ?6)',
        [uuidv7(), input.tenantId, conv.id, "csat.captured", JSON.stringify({ rating, source: "whatsapp" }), new Date().toISOString()],
        d1,
      ).catch(() => {});
      return { conversationId: conv.id };
    }

    conv = await queryOne<{ id: string; assignedAgentId: string | null }>(
      'SELECT c.id, c."assignedAgentId" FROM "Conversation" c ' +
        'JOIN "Contact" ct ON ct.id = c."contactId" ' +
        'WHERE c."tenantId" = $1 AND c.status = \'resolved\' AND (ct."chatId" = $2 OR c."externalThreadId" = $2) ' +
        'ORDER BY c."resolvedAt" DESC, c."updatedAt" DESC LIMIT 1',
      [input.tenantId, input.chatId],
    );
    if (!conv) return null;
    const existingCsat = await queryOne<{ id: string }>(
      'SELECT id FROM "CsatResponse" WHERE "conversationId" = $1 LIMIT 1',
      [conv.id],
    ).catch(() => undefined);
    if (existingCsat) return null;
    const saved = await submitCsat({
      tenantId: input.tenantId,
      conversationId: conv.id,
      rating,
      agentId: conv.assignedAgentId,
    });
    return saved ? { conversationId: conv.id } : null;
  } catch (err) {
    console.error("maybeCaptureWhatsappCsat:", err);
    return null;
  }
}
