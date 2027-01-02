// Ingest webhook dari Gateway — endpoint publik yang didaftarkan ke Gateway
// untuk setiap session device (POST /api/sessions/:id/webhooks).
//
// Alur:
//   1. Terima raw body + header `x-openwa-signature: sha256=<hmac>`.
//   2. Verifikasi signature dulu (secret deterministik per session) — SEMUA
//      lookup DB hanya terjadi setelah signature valid. Ini membuat endpoint
//      aman dari spam lookup tak terautentikasi.
//   3. Lookup device by sessionId (baca D1 = 0 Neon; fallback Neon + clone D1).
//   4. Baca konfigurasi webhook tenant (D1). Jika tidak ada / nonaktif / event
//      tidak disubscribe → ack 200 (Gateway tidak perlu retry).
//   5. Tulis event ke OUTBOX (WebhookDelivery, status pending) lalu coba
//      deliver SEKALI secara sinkron (timeout 5 dtk). Gagal → baris tetap
//      pending + nextAttemptAt = backoff; worker HTTP on-demand (workers/webhook-delivery)
//      menuntaskan retry (+30s, +5m, lalu dead-letter). Selalu balas 2xx agar
//      Gateway tidak retry (retry Gateway = event duplikat — retry ditangani
//      outbox). Detail: src/lib/webhookDelivery.ts.
//
// Selalu balas 2xx setelah verifikasi lolos agar Gateway tidak retry duplicate;
// Gateway sendiri sudah retry (retryCount=3) ke endpoint ini bila request masuk
// gagal/5xx.
//
// X-Request-Id: dipakai dari header masuk (valid) atau generate uuidv7; diecho
// di header respons & dipakai sebagai korelasi semua log event request (lihat
// src/lib/requestLogger.ts). Log terstruktur (JSON per baris) memudahkan tracing
// event per request di agregator log.

import { gatewayWebhookSecret } from "@/lib/gateway";
import { hmacSha256Hex, verifySignature } from "@/lib/hmac";
import { changesD1, queryD1One } from "@/lib/d1";
import { cloneDeviceToD1, getDeviceBySessionId, gatewayRestrictionToJson } from "@/lib/devices";
import { enqueueDeviceNeonSync } from "@/lib/deviceNeonSync";
import { getWebhookForTenant } from "@/lib/webhookStore";
import { evaluateFilters } from "@/lib/webhookFilters";
import { isSafeWebhookUrl } from "@/lib/ssrf";
import { deleteCachedDevice, deleteCachedDeviceList } from "@/lib/deviceCache";
import { runAfterResponse } from "@/lib/cf";
import {
  hasInboundMessageByExternalId,
  insertMessageLog,
  isMessageDeliveryStatus,
  mergeMessageReaction,
  setMessageReactions,
  updateMessageDeliveryStatus,
} from "@/lib/messageStore";
import { getRequestId, logEvent } from "@/lib/requestLogger";
import { getBotRulesCached, matchBotRule } from "@/lib/botRules";
import { maybeRunAiAutoReply } from "@/lib/ai/autoResponder";
import { coalesceAndRunAiTurn } from "@/lib/ai/turnCoalescer";
import {
  MEDIA_BLOCKED_AI_MESSAGE,
  OCR_NOT_CONFIGURED_MESSAGE,
  OCR_QUOTA_EXCEEDED_MESSAGE,
} from "@/lib/ai/inputGuard";
import { isOcrImageMedia } from "@/lib/ocr/gate";
import { MAX_OCR_IMAGE_BYTES, readResponseBytesLimited } from "@/lib/ocr/mediaGuard";
import { runOcrPipeline } from "@/lib/ocr/pipeline";
import { getTenantConfig } from "@/lib/tenantConfig";
import { kvGetRaw, kvPutRaw } from "@/lib/cache/kv";
import { maybeSendAutoGreeting } from "@/lib/inbox/businessHours";
import { maybeCaptureWhatsappCsat } from "@/lib/inbox/csat";
import { extractAttribution } from "@/lib/inbox/attribution";
import {
  assignConversationToTeam,
  attachConversationAttribution,
  ensureDeviceChannelAccount,
  resolveOrCreateContact,
  resolveOrCreateConversation,
  type ConversationRow,
} from "@/lib/inbox/conversationStore";
import { publishRealtimeEvent } from "@/lib/realtime/publisher";
import { gateway, GatewayError } from "@/lib/gateway";
import { isTenantTrialExpired, stopTenantDevicesForExpiredTrial } from "@/lib/trialEnforcement";
import {
  extractPhoneCusFromWebhookData,
  isLidJid,
  phoneToCusJid,
} from "@/lib/whatsappJid";
import {
  deliverWebhookOnce,
  enqueueWebhookDelivery,
  markWebhookDelivery,
  nextRetryDelayMs,
  DELIVERY_MAX_ATTEMPTS,
} from "@/lib/webhookDelivery";
import { markWorkSignal } from "@/lib/workSignal";

interface DeviceD1Row {
  id: string;
  tenantId: string;
  label: string;
  sessionId: string;
  webhookId: string | null;
  status: string;
}

export async function POST(req: Request) {
  const requestId = getRequestId(req);

  // Raw body WAJIB dipertahankan untuk verifikasi HMAC (jangan re-parse/reserialize).
  const raw = await req.text();
  if (!raw) {
    logEvent("warn", "webhook_invalid_body", requestId, { reason: "empty body" });
    return Response.json(
      { ok: false, error: "empty body" },
      { status: 400, headers: { "x-request-id": requestId } },
    );
  }

  let payload: {
    event?: unknown;
    sessionId?: unknown;
    timestamp?: unknown;
    data?: unknown;
  };
  try {
    payload = JSON.parse(raw);
  } catch {
    logEvent("warn", "webhook_invalid_body", requestId, { reason: "invalid json" });
    return Response.json(
      { ok: false, error: "invalid json" },
      { status: 400, headers: { "x-request-id": requestId } },
    );
  }

  // Envelope Gateway: { event, sessionId, timestamp, data }. Parsing defensif.
  const dataObj = (payload.data ?? {}) as { sessionId?: unknown; event?: unknown };
  const sessionId =
    (typeof payload.sessionId === "string" && payload.sessionId) ||
    (typeof dataObj.sessionId === "string" ? dataObj.sessionId : "") ||
    "";
  const event =
    (typeof payload.event === "string" && payload.event) ||
    (typeof dataObj.event === "string" ? dataObj.event : "") ||
    "";
  if (!sessionId) {
    logEvent("warn", "webhook_missing_session", requestId);
    return Response.json(
      { ok: false, error: "sessionId tidak ada" },
      { status: 400, headers: { "x-request-id": requestId } },
    );
  }

  // 1. Verifikasi signature — SEBELUM lookup apa pun. Secret diturunkan dari
  //    sessionId di payload (bukan dari DB), jadi tidak perlu DB dulu.
  const signature = req.headers.get("x-openwa-signature");
  const valid = await verifySignature(await gatewayWebhookSecret(sessionId), raw, signature);
  if (!valid) {
    logEvent("warn", "webhook_signature_invalid", requestId, { sessionId });
    return Response.json(
      { ok: false, error: "signature tidak valid" },
      { status: 401, headers: { "x-request-id": requestId } },
    );
  }

  // 2. Lookup device by session — D1 dulu (0 Neon per event), Neon sebagai
  //    fallback saat D1 belum punya (device baru sebelum resync) + clone balik.
  let device = await queryD1One<DeviceD1Row>(
    "SELECT id, tenantId, label, sessionId, webhookId, status FROM Device WHERE sessionId = ?",
    [sessionId],
  );
  if (!device) {
    const dev = await getDeviceBySessionId(sessionId);
    if (dev) {
      device = {
        id: dev.id,
        tenantId: dev.tenantId,
        label: dev.label,
        sessionId: dev.sessionId,
        webhookId: dev.webhookId,
        status: dev.status,
      };
      await cloneDeviceToD1(dev).catch((e) =>
        logEvent("error", "webhook_clone_failed", requestId, { tenantId: dev.tenantId, detail: String(e) }),
      );
    }
  }
  if (!device) {
    // Session tidak terdaftar di PintaSend — ack diam-diam agar Gateway tidak retry
    // berulang. Verifikasi dulu ke engine sebelum menulis log supaya Observability
    // tidak dibanjiri false positive (event sesi basi/asing yang tidak bisa
    // diatribusikan ke tenant mana pun tercatat ~1x/menit sebagai error):
    //   • engine juga tidak mengenal session (404) → sesi basi/asing → warn;
    //   • engine masih mengenal session → Device hilang dari DB (riwayat/pesan
    //     tenant hilang) → insiden nyata → error.
    let level: "warn" | "error" = "warn";
    let detail = "session tidak dikenal engine (stale/asing)";
    try {
      await gateway.getSession(sessionId);
      level = "error";
      detail = "session hidup di engine tapi tidak ada di DB";
    } catch (e) {
      if (!(e instanceof GatewayError && e.status === 404)) {
        detail = `verifikasi ke engine gagal: ${String(e)}`;
      }
    }
    logEvent(level, "webhook_unknown_session", requestId, { sessionId, detail });
    return Response.json({ ok: true, skipped: "unknown session" }, { headers: { "x-request-id": requestId } });
  }

  // Masa demo tenant sudah habis: hentikan seluruh proses (bot, AI, OCR) dan
  // putuskan koneksi WhatsApp device tenant.
  if (await isTenantTrialExpired(device.tenantId)) {
    runAfterResponse(stopTenantDevicesForExpiredTrial(device.tenantId).catch(() => {}));
    logEvent("info", "webhook_trial_expired_skipped", requestId, { tenantId: device.tenantId });
    return Response.json({ ok: true, skipped: "trial expired" }, { headers: { "x-request-id": requestId } });
  }

  // 2b. Catat pesan MASUK ke riwayat (best-effort — gagal log tidak menghalangi
  //     forwarding). Diletakkan SEBELUM cek konfigurasi webhook agar riwayat
  //     tetap tercatat walau tenant belum punya URL forwarding.
  if (event === "message.received") {
    const d = (payload.data ?? {}) as Record<string, unknown>;
    // Pesan media: Gateway menaruh detail di `data.media` ({ mimetype, filename,
    // data?, omitted?, sizeBytes? }); caption bisa di `data.caption`/`data.body`.
    const media = (d.media ?? {}) as Record<string, unknown>;
    const isMedia =
      typeof d.type === "string" &&
      ["image", "video", "audio", "voice", "document", "sticker"].includes(d.type.toLowerCase());
    const caption = typeof d.caption === "string" ? d.caption : "";
    const mediaFilename = typeof media.filename === "string" ? media.filename : "";
    const buttonObj =
      d.button && typeof d.button === "object" ? (d.button as Record<string, unknown>) : null;
    const buttonText =
      (buttonObj && typeof buttonObj.text === "string" && buttonObj.text) ||
      (buttonObj && typeof buttonObj.id === "string" && buttonObj.id) ||
      "";
    const pollVoteObj =
      d.pollVote && typeof d.pollVote === "object"
        ? (d.pollVote as Record<string, unknown>)
        : null;
    const pollOptionsRaw = Array.isArray(d.selectedOptions)
      ? d.selectedOptions
      : Array.isArray(pollVoteObj?.selectedOptions)
        ? (pollVoteObj.selectedOptions as unknown[])
        : [];
    const pollChoice =
      typeof pollOptionsRaw[0] === "string" ? pollOptionsRaw[0] : "";
    const bodyText =
      (typeof d.body === "string" && d.body ? d.body : caption) ||
      buttonText ||
      pollChoice ||
      (isMedia ? mediaFilename : "");
    const chatId =
      (typeof d.chatId === "string" ? d.chatId : "") ||
      (typeof d.from === "string" ? d.from : "") ||
      "";
    const externalMessageId = typeof d.id === "string" ? d.id : null;

    if (externalMessageId && (await hasInboundMessageByExternalId(device.tenantId, externalMessageId))) {
      logEvent("info", "webhook_duplicate_inbound_skipped", requestId, {
        tenantId: device.tenantId,
        externalMessageId,
      });
      return Response.json(
        { ok: true, skipped: "duplicate" },
        { headers: { "x-request-id": requestId } },
      );
    }

    // Tangkap balasan CSAT angka 1–5 untuk percakapan yang sudah resolved.
    if (!Boolean(d.fromMe) && chatId && /^[1-5]$/.test(bodyText.trim())) {
      const csat = await maybeCaptureWhatsappCsat({
        tenantId: device.tenantId,
        chatId,
        body: bodyText,
      }).catch(() => null);
      if (csat) {
        logEvent("info", "csat_captured", requestId, {
          tenantId: device.tenantId,
          conversationId: csat.conversationId,
          rating: Number(bodyText.trim()),
        });
      }
    }

    let channelAccountId: string | null = null;
    let conv: ConversationRow | null = null;
    if (chatId && !chatId.includes("@g.us") && !chatId.includes("status")) {
      try {
        const ca = await ensureDeviceChannelAccount({
          tenantId: device.tenantId,
          deviceId: device.id,
          sessionId: device.sessionId,
          label: device.label ?? device.sessionId,
        });
        channelAccountId = ca.id;
        const contactObj =
          d.contact && typeof d.contact === "object"
            ? (d.contact as Record<string, unknown>)
            : {};
        const rawPushName =
          (typeof d.pushName === "string" && d.pushName) ||
          (typeof d.notifyName === "string" && d.notifyName) ||
          (typeof contactObj.pushName === "string" && contactObj.pushName) ||
          (typeof contactObj.name === "string" && contactObj.name) ||
          "";
        const contactName = rawPushName.trim() && rawPushName.trim() !== "." ? rawPushName.trim() : null;
        // Bila WhatsApp mengirim privacy ID (@lid), resolve ke nomor asli (@c.us)
        // agar Kontak & Campaign menyimpan nomor WhatsApp yang bisa dipakai.
        // Conversation.externalThreadId & ContactIdentity.externalUserId tetap @lid
        // supaya balasan ke thread yang sama berjalan normal.
        let resolvedContactChatId = chatId;
        if (isLidJid(chatId)) {
          const fromPayload = extractPhoneCusFromWebhookData(d);
          if (fromPayload) {
            resolvedContactChatId = fromPayload;
          } else {
            const cacheKey = `lid:pn:${device.sessionId}:${chatId}`;
            const cachedPn = await kvGetRaw(cacheKey).catch(() => undefined);
            if (cachedPn && cachedPn !== "null") {
              resolvedContactChatId = cachedPn;
            } else if (cachedPn !== "null") {
              try {
                const resolved = await gateway.resolveContactPhone(device.sessionId, chatId);
                const cus = phoneToCusJid(resolved?.phone);
                if (cus) {
                  resolvedContactChatId = cus;
                  await kvPutRaw(cacheKey, cus, 30 * 86400).catch(() => undefined);
                } else {
                  await kvPutRaw(cacheKey, "null", 600).catch(() => undefined);
                }
              } catch (lidErr) {
                logEvent("warn", "webhook_lid_resolve_failed", requestId, {
                  tenantId: device.tenantId,
                  sessionId: device.sessionId,
                  detail: String(lidErr),
                });
              }
            }
          }
        }
        const contact = await resolveOrCreateContact({
          tenantId: device.tenantId,
          channelType: "whatsapp_baileys",
          externalUserId: chatId,
          name: contactName,
          chatId: resolvedContactChatId,
        });
        conv = await resolveOrCreateConversation({
          tenantId: device.tenantId,
          channelAccountId: ca.id,
          contactId: contact.id,
          externalThreadId: chatId,
        });
        if (!Boolean(d.fromMe) && conv) {
          const { recordContactResponseIfActive } = await import("@/lib/outreachGate");
          await recordContactResponseIfActive(device.tenantId, contact.id).catch(() => {});
          const attribution = extractAttribution({
            body: bodyText,
            metadata: d.metadata ?? d,
          });
          if (attribution) {
            await attachConversationAttribution({
              tenantId: device.tenantId,
              conversationId: conv.id,
              attribution,
            }).catch((attrErr) =>
              logEvent("warn", "webhook_attribution_failed", requestId, {
                tenantId: device.tenantId,
                detail: String(attrErr),
              }),
            );
          }
        }
      } catch (e) {
        logEvent("warn", "webhook_conversation_resolve_failed", requestId, {
          tenantId: device.tenantId,
          detail: String(e),
        });
      }
    }

    const inboundMimetype =
      (typeof media.mimetype === "string" ? media.mimetype : "") ||
      (typeof d.mimetype === "string" ? d.mimetype : null);
    const inboundCreatedAt = new Date().toISOString();
    const inboundLogId = await insertMessageLog({
      tenantId: device.tenantId,
      deviceId: device.id,
      deviceLabel: device.label ?? null,
      direction: "incoming",
      chatId,
      body: bodyText, // insertMessageLog memotong ke MAX_BODY_LENGTH
      type: typeof d.type === "string" ? d.type : null,
      // Pesan masuk tidak punya ack pengiriman; engine biasanya tidak mengirim
      // `status`, jadi catat `received` agar riwayat tidak tampil "unknown".
      status: typeof d.status === "string" && d.status ? d.status : "received",
      messageId: externalMessageId,
      // Tidak ada URL publik dari event — hanya mimetype (+ filename via body).
      mediaUrl: null,
      mimetype: inboundMimetype,
      conversationId: conv?.id ?? null,
      channelAccountId,
      senderType: Boolean(d.fromMe) ? "agent" : "contact",
      externalMessageId,
    }).catch((e) => {
      logEvent("error", "webhook_log_failed", requestId, { tenantId: device.tenantId, detail: String(e) });
      return "";
    });

    if (conv) {
      try {
        await publishRealtimeEvent({
          tenantId: device.tenantId,
          type: "message.created",
          payload: {
            // id = baris MessageLog lokal; dipakai klien untuk URL proxy media
            // (/api/inbox/conversations/:id/messages/:messageRowId/media).
            id: inboundLogId || undefined,
            messageId: externalMessageId,
            conversationId: conv.id,
            body: bodyText,
            type: typeof d.type === "string" ? d.type : null,
            direction: "incoming",
            senderType: Boolean(d.fromMe) ? "agent" : "contact",
            mimetype: inboundMimetype,
            createdAt: inboundCreatedAt,
          },
        });
      } catch (rtErr) {
        logEvent("warn", "webhook_realtime_publish_failed", requestId, {
          tenantId: device.tenantId,
          detail: String(rtErr),
        });
      }
    }

    if (
      !Boolean(d.fromMe) &&
      typeof d.chatId === "string" &&
      !d.chatId.includes("@g.us") &&
      !d.chatId.includes("status")
    ) {
      try {
        const replyChatId =
          typeof d.chatId === "string" ? d.chatId : typeof d.from === "string" ? d.from : "";

        // Jika percakapan masih ditangani sistem otomatis (belum di-claim operator)
        // dan user mengirim media non-teks, blokir pemrosesan AI/BotRule dan beri
        // pemberitahuan sopan (cooldown 5 menit per percakapan).
        if (isMedia && conv && conv.assignedAgentId === null) {
          if (replyChatId) {
            const mediaGuardKey = `media-guard:${device.tenantId}:${conv.id}`;
            const declaredType = typeof d.type === "string" ? d.type : null;
            const isImageMedia = isOcrImageMedia({
              type: declaredType,
              mimetype: inboundMimetype,
            });

            if (isImageMedia) {
              const ocrResult = await runOcrPipeline({
                tenantId: device.tenantId,
                conversationId: conv.id,
                channelType: "whatsapp_baileys",
                externalThreadId: conv.externalThreadId,
                deviceId: device.id,
                messageId: externalMessageId,
                caption: bodyText || null,
                declaredType,
                declaredMimetype: inboundMimetype,
                fetchBytes: async () => {
                  if (!externalMessageId) throw new Error("missing_message_id");
                  const mediaRes = await gateway.getMedia(sessionId, replyChatId, externalMessageId);
                  if (!mediaRes.ok) throw new Error(`media_fetch_http_${mediaRes.status}`);
                  const bytes = await readResponseBytesLimited(mediaRes, MAX_OCR_IMAGE_BYTES);
                  return {
                    bytes,
                    contentType: mediaRes.headers.get("content-type") ?? inboundMimetype,
                  };
                },
              });

              if (
                ocrResult.status === "denied" ||
                ocrResult.status === "unsupported_media" ||
                ocrResult.status === "not_configured"
              ) {
                const inCooldown = await kvGetRaw(mediaGuardKey).catch(() => null);
                if (!inCooldown) {
                  let blockMessage = MEDIA_BLOCKED_AI_MESSAGE;
                  if (ocrResult.status === "denied" && ocrResult.reason === "quota_exceeded") {
                    blockMessage = OCR_QUOTA_EXCEEDED_MESSAGE;
                  } else if (ocrResult.status === "not_configured") {
                    blockMessage = ocrResult.replyText ?? OCR_NOT_CONFIGURED_MESSAGE;
                  }
                  const blockRes = await gateway.sendText(sessionId, replyChatId, blockMessage).catch(() => null);
                  const blockMsgId = blockRes?.messageId ?? blockRes?.id ?? null;
                  await insertMessageLog({
                    tenantId: device.tenantId,
                    deviceId: device.id,
                    deviceLabel: device.label ?? null,
                    direction: "outgoing",
                    chatId: replyChatId,
                    body: blockMessage,
                    type: "text",
                    status: "sent",
                    messageId: blockMsgId,
                    sentAt: new Date(),
                    conversationId: conv.id,
                    channelAccountId,
                    senderType: "bot",
                    externalMessageId: blockMsgId,
                  }).catch(() => {});
                  await kvPutRaw(mediaGuardKey, "1", 300).catch(() => {});
                }
              } else {
                if (ocrResult.internalNote) {
                  await insertMessageLog({
                    tenantId: device.tenantId,
                    deviceId: device.id,
                    deviceLabel: device.label ?? null,
                    direction: "incoming",
                    chatId: replyChatId,
                    body: ocrResult.internalNote,
                    type: "text",
                    status: "received",
                    messageId: `ocr_note_${externalMessageId ?? Date.now()}`,
                    sentAt: new Date(),
                    conversationId: conv.id,
                    channelAccountId,
                    senderType: "system",
                    isInternalNote: true,
                    quotaCount: 0,
                  }).catch(() => {});
                }

                let aiHandled = false;
                if (ocrResult.shouldPassToAi && !conv.botPaused && channelAccountId) {
                  const tenantCfg = await getTenantConfig(device.tenantId).catch(() => null);
                  if (tenantCfg?.addons?.aiChatAssistant) {
                    const aiRes = await maybeRunAiAutoReply({
                      tenantId: device.tenantId,
                      conversationId: conv.id,
                      assignedAgentId: conv.assignedAgentId,
                      botPaused: conv.botPaused,
                      channelAccountId,
                      channelType: "whatsapp_baileys",
                      channelExternalId: device.sessionId,
                      channelConfigJson: "{}",
                      externalThreadId: conv.externalThreadId,
                      incomingText: [bodyText, ocrResult.aiContextSummary].filter(Boolean).join("\n\n"),
                      contactName: null,
                    }).catch((aiErr) => {
                      logEvent("warn", "ai_ocr_auto_reply_failed", requestId, {
                        tenantId: device.tenantId,
                        detail: String(aiErr),
                      });
                      return { handled: false };
                    });
                    aiHandled = Boolean(aiRes?.handled);
                  }
                }

                if (!aiHandled && ocrResult.replyText) {
                  const replyRes = await gateway.sendText(sessionId, replyChatId, ocrResult.replyText).catch(() => null);
                  const replyMsgId = replyRes?.messageId ?? replyRes?.id ?? null;
                  await insertMessageLog({
                    tenantId: device.tenantId,
                    deviceId: device.id,
                    deviceLabel: device.label ?? null,
                    direction: "outgoing",
                    chatId: replyChatId,
                    body: ocrResult.replyText,
                    type: "text",
                    status: "sent",
                    messageId: replyMsgId,
                    sentAt: new Date(),
                    conversationId: conv.id,
                    channelAccountId,
                    senderType: "bot",
                    externalMessageId: replyMsgId,
                  }).catch(() => {});
                }
              }
            } else {
              const inCooldown = await kvGetRaw(mediaGuardKey).catch(() => null);
              if (!inCooldown) {
                const blockMessage = MEDIA_BLOCKED_AI_MESSAGE;
                const blockRes = await gateway.sendText(sessionId, replyChatId, blockMessage).catch(() => null);
                const blockMsgId = blockRes?.messageId ?? blockRes?.id ?? null;
                await insertMessageLog({
                  tenantId: device.tenantId,
                  deviceId: device.id,
                  deviceLabel: device.label ?? null,
                  direction: "outgoing",
                  chatId: replyChatId,
                  body: blockMessage,
                  type: "text",
                  status: "sent",
                  messageId: blockMsgId,
                  sentAt: new Date(),
                  conversationId: conv.id,
                  channelAccountId,
                  senderType: "bot",
                  externalMessageId: blockMsgId,
                }).catch(() => {});
                await kvPutRaw(mediaGuardKey, "1", 300).catch(() => {});
              }
            }
          }
        } else {
          if (conv && replyChatId && !conv.botPaused) {
          await maybeSendAutoGreeting({
            tenantId: device.tenantId,
            conversationId: conv.id,
            botPaused: conv.botPaused,
            send: async (text) => {
              const greetRes = await gateway.sendText(sessionId, replyChatId, text);
              const greetMsgId = greetRes?.messageId ?? greetRes?.id ?? `greet_${Date.now()}`;
              const greetLogId = await insertMessageLog({
                tenantId: device.tenantId,
                deviceId: device.id,
                deviceLabel: device.label ?? null,
                direction: "outgoing",
                chatId: replyChatId,
                body: text,
                type: "text",
                status: typeof greetRes?.status === "string" ? greetRes.status : "sent",
                messageId: greetMsgId,
                sentAt: new Date(),
                conversationId: conv.id,
                channelAccountId,
                senderType: "bot",
                externalMessageId: greetMsgId,
              }).catch((logErr) => {
                logEvent("error", "auto_greeting_log_failed", requestId, {
                  tenantId: device.tenantId,
                  detail: String(logErr),
                });
                return "";
              });
              await publishRealtimeEvent({
                tenantId: device.tenantId,
                type: "message.created",
                payload: {
                  id: greetLogId || undefined,
                  messageId: greetMsgId,
                  conversationId: conv.id,
                  body: text,
                  type: "text",
                  direction: "outgoing",
                  senderType: "bot",
                },
              }).catch(() => {});
            },
          }).catch((greetErr) =>
            logEvent("warn", "auto_greeting_failed", requestId, {
              tenantId: device.tenantId,
              detail: String(greetErr),
            }),
          );
        }
        const matched = !conv?.botPaused
          ? matchBotRule(await getBotRulesCached(device.tenantId), bodyText)
          : null;
        if (matched) {
          if (matched.action === "assign_team" && matched.teamId && conv && channelAccountId) {
            await assignConversationToTeam({
              tenantId: device.tenantId,
              conversationId: conv.id,
              channelAccountId,
              teamId: matched.teamId,
            }).catch((routeErr) =>
              logEvent("warn", "bot_rule_assign_team_failed", requestId, {
                tenantId: device.tenantId,
                ruleId: matched.id,
                teamId: matched.teamId,
                detail: String(routeErr),
              }),
            );
          }
          const replyChatId = typeof d.chatId === "string" ? d.chatId : (typeof d.from === "string" ? d.from : "");
          if (replyChatId && matched.response.trim()) {
            const botResult = await gateway.sendText(sessionId, replyChatId, matched.response);
            const botMessageId = botResult?.messageId ?? botResult?.id ?? null;
            // Balasan bot juga pesan keluar — catat ke riwayat agar terlihat di
            // dashboard (jalur ini tidak lewat sendMessage, jadi log manual).
            const botLogId = await insertMessageLog({
              tenantId: device.tenantId,
              deviceId: device.id,
              deviceLabel: device.label ?? null,
              direction: "outgoing",
              chatId: replyChatId,
              body: matched.response,
              type: "text",
              status: typeof botResult?.status === "string" ? botResult.status : "sent",
              messageId: botMessageId,
              sentAt: new Date(),
              conversationId: conv?.id ?? null,
              channelAccountId,
              senderType: "bot",
              externalMessageId: botMessageId,
            }).catch((logErr) => {
              logEvent("error", "bot_reply_log_failed", requestId, {
                tenantId: device.tenantId,
                detail: String(logErr),
              });
              return "";
            });
            if (conv) {
              try {
                await publishRealtimeEvent({
                  tenantId: device.tenantId,
                  type: "message.created",
                  payload: {
                    id: botLogId || undefined,
                    messageId: botMessageId,
                    conversationId: conv.id,
                    body: matched.response,
                    type: "text",
                    direction: "outgoing",
                    senderType: "bot",
                  },
                });
              } catch (rtErr) {
                logEvent("warn", "webhook_realtime_publish_failed", requestId, {
                  tenantId: device.tenantId,
                  detail: String(rtErr),
                });
              }
            }
            logEvent("info", "bot_rule_matched", requestId, {
              tenantId: device.tenantId,
              ruleId: matched.id,
              ruleName: matched.name,
              chatId: replyChatId,
            });
          }
        } else if (conv && channelAccountId) {
          const runDirectAi = (combinedText: string) =>
            maybeRunAiAutoReply({
              tenantId: device.tenantId,
              conversationId: conv.id,
              assignedAgentId: conv.assignedAgentId,
              botPaused: conv.botPaused,
              channelAccountId,
              channelType: "whatsapp_baileys",
              channelExternalId: device.sessionId,
              channelConfigJson: "{}",
              externalThreadId: conv.externalThreadId,
              incomingText: combinedText,
              contactName: null,
            });
          const aiWork = inboundLogId
            ? coalesceAndRunAiTurn({
                tenantId: device.tenantId,
                conversationId: conv.id,
                triggerMessageId: inboundLogId,
                fallbackText: bodyText,
                runTurn: (combinedText) => runDirectAi(combinedText),
              })
            : runDirectAi(bodyText);
          await runAfterResponse(
            aiWork.catch((aiErr) =>
              logEvent("warn", "ai_auto_reply_failed", requestId, {
                tenantId: device.tenantId,
                detail: String(aiErr),
              }),
            ),
          );
          }
        }
      } catch (botErr) {
        logEvent("error", "bot_rule_execution_failed", requestId, {
          tenantId: device.tenantId,
          detail: String(botErr),
        });
      }
    }
  }
  // 2c. Ack pengiriman: `message.ack` (delivered/read) & `message.failed`
  //     (failed) memajukan status pesan KELUAR di riwayat. Ditempatkan SEBELUM
  //     cek konfigurasi webhook agar status riwayat tetap ter-update walau
  //     tenant belum punya URL forwarding (konsisten dgn pencatatan pesan masuk).
  //     Envelope Gateway: data = { id, messageId, status, ack } — status netral
  //     (delivered/read/failed/sent/pending); hanya 3 yang memajukan status.
  if (event === "message.ack" || event === "message.failed") {
    const d = (payload.data ?? {}) as Record<string, unknown>;
    const ackMessageId =
      (typeof d.messageId === "string" && d.messageId) ||
      (typeof d.id === "string" && d.id) ||
      "";
    const ackStatus = typeof d.status === "string" ? d.status.toLowerCase() : "";
    if (ackMessageId && isMessageDeliveryStatus(ackStatus)) {
      const changed = await updateMessageDeliveryStatus(device.tenantId, ackMessageId, ackStatus).catch(
        (e) => {
          logEvent("error", "webhook_ack_update_failed", requestId, {
            tenantId: device.tenantId,
            deviceId: device.id,
            messageId: ackMessageId,
            status: ackStatus,
            detail: String(e),
          });
          return false;
        },
      );
      if (changed) {
        await publishRealtimeEvent({
          tenantId: device.tenantId,
          type: "message.status",
          payload: { messageId: ackMessageId, status: ackStatus },
        }).catch((e) =>
          logEvent("warn", "webhook_ack_realtime_failed", requestId, {
            tenantId: device.tenantId,
            detail: String(e),
          }),
        );
      }
    }
  }

  // 2d. Reaksi pesan: `message.reaction` mencatat reaksi emoji pada pesan ke
  //     MessageLog.reaction (JSON map senderId→emoji). Snapshot lengkap
  //     (`reactions`) dipakai bila tersedia; selain itu merge satu sender.
  if (event === "message.reaction") {
    const d = (payload.data ?? {}) as Record<string, unknown>;
    const reactionMessageId =
      (typeof d.messageId === "string" && d.messageId) ||
      (typeof d.id === "string" && d.id) ||
      "";
    const senderId = typeof d.senderId === "string" ? d.senderId : "";
    const reaction = typeof d.reaction === "string" ? d.reaction : "";
    if (reactionMessageId) {
      const snapshot = d.reactions;
      const apply = (() => {
        if (snapshot && typeof snapshot === "object" && !Array.isArray(snapshot)) {
          const map: Record<string, string> = {};
          for (const [k, v] of Object.entries(snapshot as Record<string, unknown>)) {
            if (typeof v === "string" && v.length > 0) map[k] = v;
          }
          return setMessageReactions(device.tenantId, reactionMessageId, map);
        }
        if (senderId) return mergeMessageReaction(device.tenantId, reactionMessageId, senderId, reaction);
        return Promise.resolve(false);
      })();
      await apply.catch((e) =>
        logEvent("error", "webhook_reaction_update_failed", requestId, {
          tenantId: device.tenantId,
          messageId: reactionMessageId,
          detail: String(e),
        }),
      );
    }
  }

  // 2d-bis. Pilihan Poll WhatsApp (`poll.vote`): catat pilihan voter ke Inbox
  //         dan picu auto-reply tombol/AI jika percakapan belum di-assign.
  if (event === "poll.vote") {
    const d = (payload.data ?? {}) as Record<string, unknown>;
    const chatId = typeof d.chatId === "string" ? d.chatId : "";
    const voterId = typeof d.voterId === "string" ? d.voterId : chatId;
    const pollMessageId = typeof d.pollMessageId === "string" ? d.pollMessageId : "";
    const pollName = typeof d.pollName === "string" ? d.pollName : "";
    const timestampMs = typeof d.timestampMs === "number" ? d.timestampMs : Date.now();
    const selectedOptions = Array.isArray(d.selectedOptions)
      ? d.selectedOptions.filter((x): x is string => typeof x === "string" && x.trim().length > 0)
      : [];

    if (chatId) {
      try {
        const ca = await ensureDeviceChannelAccount({
          tenantId: device.tenantId,
          deviceId: device.id,
          sessionId: device.sessionId,
          label: device.label ?? device.sessionId,
        });
        const contact = await resolveOrCreateContact({
          tenantId: device.tenantId,
          channelType: "whatsapp_baileys",
          externalUserId: voterId || chatId,
          name: null,
          chatId,
        });
        const { recordContactResponseIfActive } = await import("@/lib/outreachGate");
        await recordContactResponseIfActive(device.tenantId, contact.id).catch(() => {});
        const conv = await resolveOrCreateConversation({
          tenantId: device.tenantId,
          channelAccountId: ca.id,
          contactId: contact.id,
          externalThreadId: chatId,
        });

        const voteText =
          selectedOptions.length > 0
            ? `🗳️ Pilihan Poll (${pollName || "Poll"}): ${selectedOptions.join(", ")}`
            : `🗳️ Pilihan Poll dibatalkan (${pollName || "Poll"})`;
        const extVoteId = pollMessageId
          ? `vote_${pollMessageId}_${voterId}_${timestampMs}`
          : null;
        const voteNow = new Date();
        const voteMsgId = await insertMessageLog({
          tenantId: device.tenantId,
          deviceId: device.id,
          deviceLabel: device.label ?? null,
          direction: "incoming",
          chatId,
          body: voteText,
          type: "poll_vote",
          status: "received",
          sentAt: voteNow,
          conversationId: conv.id,
          channelAccountId: ca.id,
          senderType: "contact",
          externalMessageId: extVoteId,
        }).catch(() => "");

        if (pollMessageId) {
          const { upsertPollVoteByMessageId } = await import("@/lib/polls");
          await upsertPollVoteByMessageId({
            tenantId: device.tenantId,
            pollMessageId,
            voterId: voterId || chatId,
            chatId,
            selectedOptions,
            votedAt: new Date(timestampMs),
          }).catch(() => false);
        }

        await publishRealtimeEvent({
          tenantId: device.tenantId,
          type: "message.created",
          payload: {
            id: voteMsgId || undefined,
            conversationId: conv.id,
            body: voteText,
            type: "poll_vote",
            direction: "incoming",
            senderType: "contact",
            createdAt: voteNow.toISOString(),
          },
        }).catch(() => {});

        if (selectedOptions.length > 0 && conv.assignedAgentId === null) {
          const { maybeRunAiAutoReply } = await import("@/lib/ai/autoResponder");
          await runAfterResponse(
            maybeRunAiAutoReply({
              tenantId: device.tenantId,
              conversationId: conv.id,
              assignedAgentId: conv.assignedAgentId,
              botPaused: conv.botPaused,
              channelAccountId: ca.id,
              channelType: "whatsapp_baileys",
              channelExternalId: device.sessionId,
              channelConfigJson: "{}",
              externalThreadId: conv.externalThreadId,
              incomingText: selectedOptions[0],
              contactName: null,
            }).catch(() => {}),
          );
        }
      } catch (voteErr) {
        logEvent("warn", "webhook_poll_vote_failed", requestId, {
          tenantId: device.tenantId,
          detail: String(voteErr),
        });
      }
    }
  }

  // 2e. Pembatasan akun: `session.restriction` menulis kolom Device.restriction
  //     (D1 langsung, Neon via antrean KV) + invalidasi cache. Ditempatkan SEBELUM cek konfigurasi
  //     webhook agar status pembatasan tetap tercatat walau tenant belum
  //     subscribe event ini (konsisten dgn pencatatan pesan masuk / ack / reaksi).
  //     Data bisa { kind, code, expiresAt } atau dibungkus { restriction: {...} };
  //     `gatewayRestrictionToJson` menormalisasi keduanya (null = pembatasan dicabut).
  if (event === "session.restriction") {
    const restrictionJson = gatewayRestrictionToJson(payload.data);
    try {
      const now = new Date().toISOString();
      await changesD1("UPDATE Device SET restriction = ?, updatedAt = ? WHERE id = ?", [
        restrictionJson,
        now,
        device.id,
      ]);
      await deleteCachedDevice(device.tenantId, device.id).catch(() => {});
      await deleteCachedDeviceList(device.tenantId).catch(() => {});
      await enqueueDeviceNeonSync(device.id, {
        restriction: restrictionJson,
        updatedAt: now,
      }).catch(() => {});
    } catch (e) {
      logEvent("error", "webhook_restriction_update_failed", requestId, {
        tenantId: device.tenantId,
        deviceId: device.id,
        detail: String(e),
      });
    }
  }

  // 2f. Event session.status → segarkan status device di D1 + antrean Neon + invalidasi cache.
  //     Ditempatkan SEBELUM cek konfigurasi webhook agar status tersimpan di DB
  //     walau tenant belum setup forwarding / webhook belum aktif.
  if (event === "session.status") {
    const d = payload.data as { status?: unknown; phone?: unknown } | undefined;
    const newStatus = typeof d?.status === "string" ? d.status : null;
    if (newStatus) {
      try {
        const now = new Date().toISOString();
        const phone = typeof d?.phone === "string" ? d.phone : null;
        await changesD1(
          "UPDATE Device SET status = ?, phone = COALESCE(?, phone), updatedAt = ? WHERE sessionId = ?",
          [newStatus, phone, now, sessionId],
        ).catch(() => {});
        await deleteCachedDevice(device.tenantId, device.id).catch(() => {});
        await deleteCachedDeviceList(device.tenantId).catch(() => {});
        await enqueueDeviceNeonSync(device.id, {
          status: newStatus,
          ...(phone !== null ? { phone } : {}),
          updatedAt: now,
        }).catch(() => {});
      } catch (e) {
        logEvent("error", "webhook_status_update_failed", requestId, {
          tenantId: device.tenantId,
          deviceId: device.id,
          detail: String(e),
        });
      }
    }
  }

  // 3. Konfigurasi webhook tenant.
  const wh = await getWebhookForTenant(device.tenantId);
  if (!wh || !wh.active) {
    logEvent("info", "webhook_skipped", requestId, {
      tenantId: device.tenantId,
      reason: "no webhook configured",
    });
    return Response.json({ ok: true, skipped: "no webhook configured" }, { headers: { "x-request-id": requestId } });
  }
  if (event && !wh.events.includes(event)) {
    logEvent("info", "webhook_skipped", requestId, {
      tenantId: device.tenantId,
      reason: "event not subscribed",
      gatewayEvent: event,
    });
    return Response.json(
      { ok: true, skipped: "event not subscribed", event },
      { headers: { "x-request-id": requestId } },
    );
  }

  // 3c. Smart filters (opsional): pre-filter event KONTEN (message.received /
  //     message.edited) sebelum forwarding. Bila kondisi tidak lolos → skip
  //     forwarding (tetap 200, Gateway tidak retry). Event non-konten selalu lolos.
  if (!evaluateFilters(wh.filters, event, (payload.data ?? {}) as Record<string, unknown>)) {
    logEvent("info", "webhook_skipped", requestId, {
      tenantId: device.tenantId,
      reason: "filtered by smart filters",
      gatewayEvent: event,
    });
    return Response.json(
      { ok: true, skipped: "filtered", event },
      { headers: { "x-request-id": requestId } },
    );
  }

  // 4. Envelope delivery ke client + tanda tangan. SSRF guard (defense-in-depth;
  //    admin PUT sudah memvalidasi saat simpan, tapi konfigurasi bisa basi).
  if (!isSafeWebhookUrl(wh.url)) {
    logEvent("error", "webhook_skipped", requestId, {
      tenantId: device.tenantId,
      reason: "unsafe url",
    });
    return Response.json({ ok: true, skipped: "unsafe url" }, { headers: { "x-request-id": requestId } });
  }
  const envelope = {
    event,
    deviceId: device.id,
    sessionId,
    tenantId: device.tenantId,
    timestamp: typeof payload.timestamp === "number" ? payload.timestamp : Date.now(),
    data: payload.data ?? payload,
  };
  const body = JSON.stringify(envelope);
  const clientSig = `sha256=${await hmacSha256Hex(wh.secret, body)}`;

  // 5. OUTBOX: tulis baris pending dulu (durable), lalu coba deliver SEKALI.
  //    - INSERT ke Neon cepat & tidak bergantung pada ketersediaan client.
  //    - Attempt pertama sinkron (timeout 5 dtk) → latency rendah utk kasus normal.//     - Gagal → baris tetap pending + nextAttemptAt = backoff; worker HTTP on-demand
//       (workers/webhook-delivery) mengambil alih retry sampai MAX_ATTEMPTS.

  //    - Selalu balas 2xx setelah INSERT sukses agar Gateway TIDAK retry
  //      (retry Gateway = event duplikat; retry sudah ditangani outbox).
  let deliveryId: string | null = null;
  try {
    deliveryId = await enqueueWebhookDelivery({
      tenantId: device.tenantId,
      webhookId: wh.id,
      event,
      url: wh.url,
      payload: body,
      signature: clientSig,
    });
  } catch (e) {
    logEvent("error", "webhook_enqueue_failed", requestId, {
      tenantId: device.tenantId,
      detail: String(e),
    });
    return Response.json(
      { ok: false, error: "enqueue gagal" },
      { status: 500, headers: { "x-request-id": requestId } },
    );
  }
  logEvent("info", "webhook_enqueued", requestId, {
    tenantId: device.tenantId,
    deviceId: device.id,
    gatewayEvent: event,
    deliveryId,
  });

  const result = await deliverWebhookOnce(wh.url, body, clientSig, event);
  if (result.ok) {
    await markWebhookDelivery(deliveryId, { status: "delivered", attempts: 1 }).catch((e) =>
      logEvent("error", "webhook_mark_failed", requestId, { deliveryId, detail: String(e) }),
    );
    logEvent("info", "webhook_delivered", requestId, {
      tenantId: device.tenantId,
      gatewayEvent: event,
      deliveryId,
      status: result.status,
    });
  } else {
    // Gagal → attempt 1 tercatat, nextAttemptAt = now + 30s (backoff berikutnya
    // ditangani worker). Jika sudah maksimal (tidak mungkin di attempt 1, tapi
    // defensif) → dead-letter.
    const delayMs = nextRetryDelayMs(1);
    await markWebhookDelivery(deliveryId, {
      status: delayMs === null ? "failed" : "pending",
      attempts: 1,
      nextAttemptAt: delayMs === null ? null : new Date(Date.now() + delayMs),
      lastError: result.error ?? `HTTP ${result.status}`,
    }).catch((e) => logEvent("error", "webhook_mark_failed", requestId, { deliveryId, detail: String(e) }));
    // Retry berikutnya dijadwalkan → sinyalkan worker delivery (cron baca KV).
    if (delayMs !== null) {
      await markWorkSignal("webhook-delivery", Date.now() + delayMs).catch((e) =>
        logEvent("error", "webhook_signal_failed", requestId, { deliveryId, detail: String(e) }),
      );
    }
    logEvent("error", "webhook_delivery_failed", requestId, {
      tenantId: device.tenantId,
      gatewayEvent: event,
      deliveryId,
      status: result.status,
      error: result.error ?? null,
    });
  }

  return Response.json(
    {
      ok: true,
      event,
      delivered: result.ok,
      status: result.status,
      attempts: 1,
      maxAttempts: DELIVERY_MAX_ATTEMPTS,
    },
    { headers: { "x-request-id": requestId } },
  );
}
