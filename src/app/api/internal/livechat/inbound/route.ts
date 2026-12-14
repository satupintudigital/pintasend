import { getOptionalBinding } from "@/lib/cf";
import { livechatAdapter, recordLivechatInboundMessage } from "@/lib/channels/livechat";
import { verifySignature } from "@/lib/hmac";

export async function POST(req: Request) {
  const secret =
    process.env.REALTIME_INTERNAL_SECRET ??
    (await getOptionalBinding<string>("REALTIME_INTERNAL_SECRET")) ??
    "";
  const rawBody = await req.text();
  const signature = req.headers.get("x-realtime-signature");

  if (!secret || !(await verifySignature(secret, rawBody, signature))) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(rawBody) as Record<string, unknown>;
  } catch {
    return Response.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const tenantId = typeof parsed.tenantId === "string" ? parsed.tenantId.trim() : "";
  const channelAccountId = typeof parsed.channelAccountId === "string" ? parsed.channelAccountId.trim() : "";
  const visitorSessionId = typeof parsed.visitorSessionId === "string" ? parsed.visitorSessionId.trim() : "";

  if (!tenantId || !channelAccountId || !visitorSessionId) {
    return Response.json(
      { error: "tenantId, channelAccountId, dan visitorSessionId wajib diisi" },
      { status: 400 },
    );
  }

  const normalized = await livechatAdapter.normalizeInbound(parsed, {
    id: channelAccountId,
    tenantId,
    type: "livechat",
    externalId: channelAccountId,
    configJson: "{}",
  });

  if (!normalized.body && !normalized.mediaUrl) {
    return Response.json({ error: "Pesan tidak boleh kosong" }, { status: 400 });
  }

  const saved = await recordLivechatInboundMessage({
    tenantId,
    channelAccountId,
    visitorSessionId: normalized.externalThreadId,
    body: normalized.body,
    type: normalized.type,
    mediaUrl: normalized.mediaUrl,
    mimetype: normalized.mimetype,
    senderName: normalized.senderName,
    externalMessageId: normalized.externalMessageId,
  });

  return Response.json(
    {
      ok: true,
      data: {
        messageId: saved.messageId,
        conversationId: saved.conversationId,
      },
    },
    { status: 201 },
  );
}
