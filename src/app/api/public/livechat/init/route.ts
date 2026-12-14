import { signVisitorToken } from "@/lib/channels/livechat";
import { buildLivechatCorsHeaders, getLivechatWidgetByKey, isOriginAllowed } from "@/lib/inbox/livechatStore";
import { uuidv7 } from "@/lib/uuidv7";

export async function OPTIONS(req: Request) {
  const origin = req.headers.get("origin");
  return new Response(null, {
    status: 204,
    headers: buildLivechatCorsHeaders(origin),
  });
}

export async function POST(req: Request) {
  const origin = req.headers.get("origin");
  const corsHeaders = buildLivechatCorsHeaders(origin);

  const body = (await req.json().catch(() => null)) as {
    widgetKey?: unknown;
    visitorSessionId?: unknown;
  } | null;

  const widgetKey = typeof body?.widgetKey === "string" ? body.widgetKey.trim() : "";
  if (!widgetKey) {
    return Response.json({ error: "widgetKey wajib diisi" }, { status: 400, headers: corsHeaders });
  }

  const widget = await getLivechatWidgetByKey(widgetKey);
  if (!widget || !widget.isActive) {
    return Response.json({ error: "Widget tidak ditemukan" }, { status: 404, headers: corsHeaders });
  }

  if (!isOriginAllowed(origin ?? "", widget.allowedDomains)) {
    return Response.json({ error: "Origin tidak diizinkan" }, { status: 403, headers: corsHeaders });
  }

  const requestedSessionId =
    typeof body?.visitorSessionId === "string" ? body.visitorSessionId.trim() : "";
  const visitorSessionId = requestedSessionId || uuidv7();

  const visitorToken = await signVisitorToken({
    visitorSessionId,
    widgetKey: widget.widgetKey,
    tenantId: widget.tenantId,
    channelAccountId: widget.channelAccountId,
  });

  return Response.json(
    {
      ok: true,
      visitorSessionId,
      visitorToken,
      theme: widget.theme,
      preChatForm: widget.preChatForm,
      offlineMessage: widget.offlineMessage,
    },
    { status: 200, headers: corsHeaders },
  );
}
