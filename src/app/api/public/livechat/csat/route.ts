import { verifyVisitorToken } from "@/lib/channels/livechat";
import { getChatD1, queryChatD1One } from "@/lib/d1Chat";
import { queryOne } from "@/lib/db";
import { normalizeCsatRating, submitCsat } from "@/lib/inbox/csat";
import {
  buildLivechatCorsHeaders,
  getLivechatWidgetByKey,
  isOriginAllowed,
} from "@/lib/inbox/livechatStore";

function extractBearerToken(req: Request): string {
  const auth = req.headers.get("authorization") ?? "";
  if (auth.toLowerCase().startsWith("bearer ")) return auth.slice(7).trim();
  return req.headers.get("x-visitor-token")?.trim() ?? "";
}

export async function OPTIONS(req: Request) {
  const origin = req.headers.get("origin");
  return new Response(null, { status: 204, headers: buildLivechatCorsHeaders(origin) });
}

export async function POST(req: Request) {
  const origin = req.headers.get("origin");
  const corsHeaders = buildLivechatCorsHeaders(origin);

  const token = extractBearerToken(req);
  const claims = await verifyVisitorToken(token);
  if (!claims) {
    return Response.json({ error: "Token visitor tidak valid" }, { status: 401, headers: corsHeaders });
  }

  const widget = await getLivechatWidgetByKey(claims.widgetKey);
  if (!widget || !widget.isActive) {
    return Response.json({ error: "Widget tidak ditemukan" }, { status: 404, headers: corsHeaders });
  }
  let isSameOrigin = false;
  if (origin) {
    try {
      isSameOrigin = new URL(req.url).origin === origin;
    } catch {}
  }
  if (!isSameOrigin && !isOriginAllowed(origin ?? "", widget.allowedDomains)) {
    return Response.json({ error: "Origin tidak diizinkan" }, { status: 403, headers: corsHeaders });
  }

  const body = (await req.json().catch(() => null)) as {
    rating?: unknown;
    comment?: unknown;
    conversationId?: unknown;
  } | null;
  const rating = normalizeCsatRating(body?.rating);
  if (!rating) {
    return Response.json({ error: "Rating wajib angka 1–5" }, { status: 400, headers: corsHeaders });
  }
  const comment = typeof body?.comment === "string" ? body.comment : null;

  try {
    const d1 = await getChatD1();
    const conv = d1
      ? await queryChatD1One<{ id: string; assignedAgentId: string | null }>(
          'SELECT id, "assignedAgentId" FROM "Conversation" WHERE "tenantId" = ?1 AND "channelAccountId" = ?2 AND "externalThreadId" = ?3 ORDER BY "updatedAt" DESC LIMIT 1',
          [claims.tenantId, claims.channelAccountId, claims.visitorSessionId],
          d1,
        )
      : await queryOne<{ id: string; assignedAgentId: string | null }>(
          'SELECT id, "assignedAgentId" FROM "Conversation" WHERE "tenantId" = $1 AND "channelAccountId" = $2 AND "externalThreadId" = $3 ORDER BY "updatedAt" DESC LIMIT 1',
          [claims.tenantId, claims.channelAccountId, claims.visitorSessionId],
        );
    if (!conv) {
      return Response.json({ error: "Percakapan tidak ditemukan" }, { status: 404, headers: corsHeaders });
    }
    const saved = await submitCsat({
      tenantId: claims.tenantId,
      conversationId: conv.id,
      rating,
      comment,
      agentId: conv.assignedAgentId,
    });
    if (!saved) {
      return Response.json({ error: "Gagal menyimpan penilaian" }, { status: 500, headers: corsHeaders });
    }
    return Response.json({ ok: true, data: { rating: saved.rating } }, { status: 201, headers: corsHeaders });
  } catch (err) {
    console.error("api/public/livechat/csat POST:", err);
    return Response.json({ error: "Gagal menyimpan penilaian" }, { status: 500, headers: corsHeaders });
  }
}
