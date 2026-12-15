import { getChannelAdapter } from "@/lib/channels/registry";
import { query } from "@/lib/db";
import { insertMessageLog } from "@/lib/messageStore";
import { publishRealtimeEvent } from "@/lib/realtime/publisher";
import { uuidv7 } from "@/lib/uuidv7";
import { callGeminiJson, recordAiUsage } from "./gemini";
import {
  getAiBotConfig,
  listKnowledgeEntries,
  selectRelevantKnowledge,
} from "./knowledgeStore";

export interface AutoReplyInput {
  tenantId: string;
  conversationId: string;
  assignedAgentId: string | null;
  botPaused: boolean;
  channelAccountId: string;
  channelType: string;
  channelExternalId: string;
  channelConfigJson: string;
  externalThreadId: string;
  incomingText: string;
  contactName?: string | null;
}

interface AiReplyJson {
  reply?: unknown;
  shouldEscalate?: unknown;
}

function matchesEscalationKeyword(text: string, keywords: string[]): boolean {
  const lower = text.toLowerCase();
  return keywords.some((kw) => {
    const k = kw.trim().toLowerCase();
    return k.length > 0 && lower.includes(k);
  });
}

async function sendAndRecordBotMessage(
  input: AutoReplyInput,
  replyText: string,
): Promise<boolean> {
  const adapter = getChannelAdapter(input.channelType);
  if (!adapter) return false;

  const sendRes = await adapter.sendMessage(
    {
      id: input.channelAccountId,
      tenantId: input.tenantId,
      type: input.channelType,
      externalId: input.channelExternalId,
      configJson: input.channelConfigJson,
    },
    { id: input.conversationId, externalThreadId: input.externalThreadId },
    { body: replyText, type: "text", senderName: "Asisten AI" },
  );

  if (sendRes.status === "failed") return false;

  const now = new Date();
  await insertMessageLog({
    tenantId: input.tenantId,
    direction: "outgoing",
    chatId: input.externalThreadId,
    body: replyText,
    type: "text",
    status: "sent",
    messageId: sendRes.externalMessageId ?? null,
    sentAt: now,
    conversationId: input.conversationId,
    channelAccountId: input.channelAccountId,
    senderType: "bot",
    externalMessageId: sendRes.externalMessageId ?? null,
    quotaCount: input.channelType === "whatsapp_baileys" ? 1 : 0,
  });

  await publishRealtimeEvent({
    tenantId: input.tenantId,
    type: "message.created",
    payload: {
      conversationId: input.conversationId,
      messageId: sendRes.externalMessageId ?? null,
      body: replyText,
      type: "text",
      direction: "outgoing",
      senderType: "bot",
      createdAt: now.toISOString(),
    },
  }).catch(() => {});

  return true;
}

async function escalateToOperator(
  input: AutoReplyInput,
  escalationMessage: string,
  reason: string,
): Promise<void> {
  await sendAndRecordBotMessage(input, escalationMessage);

  await query(
    'UPDATE "Conversation" SET "botPaused" = true, status = \'pending\', "updatedAt" = NOW() WHERE id = $1 AND "tenantId" = $2',
    [input.conversationId, input.tenantId],
  );

  await query(
    'INSERT INTO "ConversationEvent" (id, "tenantId", "conversationId", "eventType", "metaJson") VALUES ($1, $2, $3, $4, $5)',
    [uuidv7(), input.tenantId, input.conversationId, "ai_escalation", JSON.stringify({ reason })],
  );

  await publishRealtimeEvent({
    tenantId: input.tenantId,
    type: "conversation.updated",
    payload: {
      conversationId: input.conversationId,
      botPaused: true,
      status: "pending",
    },
  }).catch(() => {});
}

export async function generateKnowledgeReplyPreview(input: {
  tenantId: string;
  userId?: string | null;
  conversationId?: string | null;
  question: string;
  contactName?: string | null;
  historyText?: string;
  feature: "auto_reply" | "playground";
}): Promise<{
  ok: boolean;
  reply?: string;
  shouldEscalate?: boolean;
  usedEntries: Array<{ id: string; title: string }>;
  error?: string;
}> {
  const [config, allEntries] = await Promise.all([
    getAiBotConfig(input.tenantId),
    listKnowledgeEntries(input.tenantId, true),
  ]);

  const relevant = selectRelevantKnowledge(allEntries, input.question, 8);
  const kbBlock =
    relevant.length > 0
      ? relevant
          .map((e, i) => `[${i + 1}] (${e.category}) ${e.title}:\n${e.content}`)
          .join("\n\n")
      : "(Knowledge Base kosong — jika tidak yakin, set shouldEscalate: true)";

  const prompt = [
    `Persona: ${config.personaName}`,
    `Instruksi Sistem: ${config.systemPrompt}`,
    `Kontak: ${input.contactName || "Pelanggan"}`,
    "",
    "=== KNOWLEDGE BASE ===",
    kbBlock,
    "======================",
    input.historyText ? `\n=== RIWAYAT CHAT TERAKHIR ===\n${input.historyText}\n` : "",
    `Pertanyaan Pelanggan: ${input.question}`,
    "",
    "Aturan Wajib:",
    "1. Jawab HANYA berdasarkan Knowledge Base dan riwayat chat di atas. Jangan mengarang harga, kebijakan, atau janji.",
    '2. Jika informasi tidak ada di Knowledge Base atau pelanggan meminta berbicara dengan manusia/CS/admin, set "shouldEscalate": true.',
    '3. Kembalikan HANYA JSON valid: {"reply":"teks jawaban singkat & jelas","shouldEscalate":false}',
  ].join("\n");

  const res = await callGeminiJson<AiReplyJson>({ prompt, temperature: 0.3 });

  await recordAiUsage({
    tenantId: input.tenantId,
    userId: input.userId ?? null,
    conversationId: input.conversationId ?? null,
    feature: input.feature,
    model: res.model,
    usage: res.usage,
    latencyMs: res.latencyMs,
    status: res.ok ? "success" : "error",
    errorMessage: res.error ?? null,
  });

  if (!res.ok || !res.data) {
    return {
      ok: false,
      usedEntries: relevant.map((e) => ({ id: e.id, title: e.title })),
      error: res.error ?? "Gagal mendapatkan respons AI",
    };
  }

  const reply = typeof res.data.reply === "string" ? res.data.reply.trim() : "";
  const shouldEscalate = Boolean(res.data.shouldEscalate);
  return {
    ok: Boolean(reply || shouldEscalate),
    reply,
    shouldEscalate,
    usedEntries: relevant.map((e) => ({ id: e.id, title: e.title })),
  };
}

export async function maybeRunAiAutoReply(input: AutoReplyInput): Promise<{ handled: boolean; escalated?: boolean }> {
  if (input.assignedAgentId !== null || input.botPaused) {
    return { handled: false };
  }
  const text = input.incomingText.trim();
  if (!text) return { handled: false };

  const config = await getAiBotConfig(input.tenantId);
  if (!config.isActive || !config.channels.includes(input.channelType)) {
    return { handled: false };
  }

  if (matchesEscalationKeyword(text, config.escalationKeywords)) {
    await escalateToOperator(input, config.escalationMessage, "keyword");
    return { handled: true, escalated: true };
  }

  const historyRows = await query<{ direction: string; body: string }>(
    'SELECT direction, body FROM "MessageLog" ' +
      'WHERE "conversationId" = $1 AND "tenantId" = $2 AND "isInternalNote" = false ' +
      'ORDER BY "createdAt" DESC LIMIT 12',
    [input.conversationId, input.tenantId],
  );
  const historyText = historyRows
    .reverse()
    .map((m) => `${m.direction === "incoming" ? "Pelanggan" : "Asisten"}: ${m.body}`)
    .join("\n");

  const ai = await generateKnowledgeReplyPreview({
    tenantId: input.tenantId,
    conversationId: input.conversationId,
    question: text,
    contactName: input.contactName,
    historyText,
    feature: "auto_reply",
  });

  if (!ai.ok) return { handled: false };

  if (ai.shouldEscalate) {
    await escalateToOperator(input, config.escalationMessage, "out_of_kb");
    return { handled: true, escalated: true };
  }

  if (!ai.reply) return { handled: false };
  const sent = await sendAndRecordBotMessage(input, ai.reply);
  return { handled: sent, escalated: false };
}
