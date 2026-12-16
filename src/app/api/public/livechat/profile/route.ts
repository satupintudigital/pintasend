import { verifyVisitorToken } from "@/lib/channels/livechat";
import { getChatD1, queryChatD1, queryChatD1One } from "@/lib/d1Chat";
import { query, queryOne } from "@/lib/db";
import { resolveOrCreateContact } from "@/lib/inbox/conversationStore";
import { buildLivechatCorsHeaders, getLivechatWidgetByKey, isOriginAllowed } from "@/lib/inbox/livechatStore";
import { publishRealtimeEvent } from "@/lib/realtime/publisher";

function extractBearerToken(req: Request): string {
  const auth = req.headers.get("authorization") ?? "";
  if (auth.toLowerCase().startsWith("bearer ")) {
    return auth.slice(7).trim();
  }
  return req.headers.get("x-visitor-token")?.trim() ?? "";
}

export async function OPTIONS(req: Request) {
  const origin = req.headers.get("origin");
  return new Response(null, {
    status: 204,
    headers: buildLivechatCorsHeaders(origin),
  });
}

export async function PATCH(req: Request) {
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
    name?: unknown;
    email?: unknown;
    phone?: unknown;
  } | null;

  if (!body) {
    return Response.json({ error: "Body harus berupa JSON" }, { status: 400, headers: corsHeaders });
  }

  const name = typeof body.name === "string" ? body.name.trim().slice(0, 120) : "";
  const email = typeof body.email === "string" ? body.email.trim().slice(0, 160) : "";
  const phone = typeof body.phone === "string" ? body.phone.trim().slice(0, 40) : "";

  try {
    const contact = await resolveOrCreateContact({
      tenantId: claims.tenantId,
      channelType: "livechat",
      externalUserId: claims.visitorSessionId,
      name: name || null,
    });

    const noteParts: string[] = [];
    if (email) noteParts.push(`Email: ${email}`);
    if (phone) noteParts.push(`WA/Telp: ${phone}`);
    const notesText = noteParts.length > 0 ? noteParts.join(" · ") : null;

    const metaJson = JSON.stringify({ ...(email ? { email } : {}), ...(phone ? { phone } : {}) });
    const d1 = await getChatD1();
    let conv: { id: string } | undefined;
    if (d1) {
      const nowIso = new Date().toISOString();
      await queryChatD1(
        'UPDATE "Contact" SET name = COALESCE(NULLIF(?2, \'\'), name), notes = COALESCE(?3, notes), "updatedAt" = ?4 WHERE id = ?1 AND "tenantId" = ?5',
        [contact.id, name, notesText, nowIso, claims.tenantId],
        d1,
      );
      await queryChatD1(
        'UPDATE "ContactIdentity" SET "displayName" = COALESCE(NULLIF(?4, \'\'), "displayName"), "metadataJson" = ?5, "updatedAt" = ?6 ' +
          'WHERE "tenantId" = ?1 AND "channelType" = \'livechat\' AND "externalUserId" = ?2 AND "contactId" = ?3',
        [claims.tenantId, claims.visitorSessionId, contact.id, name, metaJson, nowIso],
        d1,
      );
      conv = await queryChatD1One<{ id: string }>(
        'SELECT id FROM "Conversation" WHERE "tenantId" = ?1 AND "channelAccountId" = ?2 AND "externalThreadId" = ?3 LIMIT 1',
        [claims.tenantId, claims.channelAccountId, claims.visitorSessionId],
        d1,
      );
    } else {
      await query(
        'UPDATE "Contact" SET name = COALESCE(NULLIF($2, \'\'), name), notes = COALESCE($3, notes), "updatedAt" = NOW() WHERE id = $1 AND "tenantId" = $4',
        [contact.id, name, notesText, claims.tenantId],
      );

      await query(
        'UPDATE "ContactIdentity" SET "displayName" = COALESCE(NULLIF($4, \'\'), "displayName"), "metadataJson" = $5 ' +
          'WHERE "tenantId" = $1 AND "channelType" = \'livechat\' AND "externalUserId" = $2 AND "contactId" = $3',
        [claims.tenantId, claims.visitorSessionId, contact.id, name, metaJson],
      );

      conv = await queryOne<{ id: string }>(
        'SELECT id FROM "Conversation" WHERE "tenantId" = $1 AND "channelAccountId" = $2 AND "externalThreadId" = $3 LIMIT 1',
        [claims.tenantId, claims.channelAccountId, claims.visitorSessionId],
      );
    }
    if (conv) {
      await publishRealtimeEvent({
        tenantId: claims.tenantId,
        type: "conversation.updated",
        payload: {
          conversationId: conv.id,
          contactName: name || contact.name,
        },
      }).catch(() => {});
    }

    return Response.json(
      { ok: true, data: { name, email, phone } },
      { status: 200, headers: corsHeaders },
    );
  } catch (err) {
    console.error("api/public/livechat/profile PATCH:", err);
    return Response.json(
      { error: "Gagal memperbarui identitas" },
      { status: 500, headers: corsHeaders },
    );
  }
}
