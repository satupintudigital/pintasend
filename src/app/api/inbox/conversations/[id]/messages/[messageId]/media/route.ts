import { canViewConversation, forbidden } from "@/lib/abac";
import { gateway, GatewayError } from "@/lib/gateway";
import { changesChatD1, getChatD1, queryChatD1One } from "@/lib/d1Chat";
import { query, queryOne } from "@/lib/db";
import { buildStructuredFolderPath } from "@/lib/inbox/mediaDownload";
import { getMediaObject, putMediaObject } from "@/lib/r2";
import { checkStorageQuota, recordMediaAsset } from "@/lib/storage";
import { loadMemberInboxAccess, requireInboxPrincipal } from "../../../../../_access";

interface ConversationRow {
  id: string;
  tenantId: string;
  externalThreadId: string;
  assignedAgentId: string | null;
  teamId: string | null;
  channelType: string;
  channelExternalId: string;
  contactName?: string | null;
  contactChatId?: string | null;
}

interface MessageRow {
  id: string;
  mediaUrl: string | null;
  messageId: string | null;
  type: string | null;
  body?: string | null;
  mimetype?: string | null;
  createdAt?: string | Date | null;
}

// Menyajikan media sebuah pesan: URL langsung bila ada, atau proxy ke Gateway
// untuk pesan WhatsApp masuk yang medianya tersimpan di sisi Gateway.
export async function GET(
  req: Request,
  context: { params: Promise<{ id: string; messageId: string }> },
) {
  const authResult = await requireInboxPrincipal();
  if (!authResult.ok) return authResult.response;
  const { principal } = authResult;
  const { id, messageId } = await context.params;

  try {
    const d1 = await getChatD1();
    const conv = d1
      ? await queryChatD1One<ConversationRow>(
          'SELECT c.id, c."tenantId", c."externalThreadId", c."assignedAgentId", c."teamId", ' +
            'ca.type AS "channelType", ca."externalId" AS "channelExternalId" ' +
            'FROM "Conversation" c ' +
            'JOIN "ChannelAccount" ca ON ca.id = c."channelAccountId" ' +
            'WHERE c.id = ?1 AND c."tenantId" = ?2 LIMIT 1',
          [id, principal.tenantId],
          d1,
        )
      : await queryOne<ConversationRow>(
          'SELECT c.id, c."tenantId", c."externalThreadId", c."assignedAgentId", c."teamId", ' +
            'ca.type AS "channelType", ca."externalId" AS "channelExternalId" ' +
            'FROM "Conversation" c ' +
            'JOIN "ChannelAccount" ca ON ca.id = c."channelAccountId" ' +
            'WHERE c.id = $1 AND c."tenantId" = $2 LIMIT 1',
          [id, principal.tenantId],
        );
    if (!conv) return new Response("Not found", { status: 404 });

    const { scope, memberTeamIds } = await loadMemberInboxAccess(principal);
    if (
      !canViewConversation(
        principal,
        scope,
        { tenantId: conv.tenantId, assignedAgentId: conv.assignedAgentId, teamId: conv.teamId },
        memberTeamIds,
      )
    ) {
      return forbidden();
    }

    const msg = d1
      ? await queryChatD1One<MessageRow>(
          'SELECT id, "mediaUrl", "messageId", type FROM "MessageLog" WHERE id = ?1 AND "conversationId" = ?2 AND "tenantId" = ?3 LIMIT 1',
          [messageId, conv.id, conv.tenantId],
          d1,
        )
      : await queryOne<MessageRow>(
          'SELECT id, "mediaUrl", "messageId", type FROM "MessageLog" WHERE id = $1 AND "conversationId" = $2 AND "tenantId" = $3 LIMIT 1',
          [messageId, conv.id, conv.tenantId],
        );
    if (!msg) return new Response("Not found", { status: 404 });

    const reqUrl = new URL(req.url);
    const wantDownload = reqUrl.searchParams.get("download") === "1";
    const requestedName = reqUrl.searchParams.get("filename");

    if (msg.mediaUrl) {
      const target = new URL(msg.mediaUrl, req.url);
      if (wantDownload && target.pathname.startsWith("/api/media/")) {
        target.searchParams.set("download", "1");
        if (requestedName) target.searchParams.set("filename", requestedName);
      }
      return Response.redirect(target.toString(), 302);
    }

    if (conv.channelType !== "whatsapp_baileys" || !msg.messageId) {
      return new Response("Media tidak tersedia", { status: 404 });
    }

    const upstream = await gateway.getMedia(
      conv.channelExternalId,
      conv.externalThreadId,
      msg.messageId,
    );
    if (!upstream.ok) {
      return new Response("Media tidak tersedia", { status: upstream.status === 404 ? 404 : 502 });
    }
    const headers: Record<string, string> = {
      "content-type": upstream.headers.get("content-type") || "application/octet-stream",
      "cache-control": "private, max-age=300",
      "x-content-type-options": "nosniff",
    };
    if (wantDownload) {
      const safeName = (requestedName || `PintaSend_${msg.type || "media"}_${msg.id}`)
        .replace(/[\r\n"\\/;]/g, "_")
        .replace(/[^\x20-\x7e]/g, "_")
        .slice(0, 140);
      headers["content-disposition"] = `attachment; filename="${safeName}"`;
    }
    return new Response(upstream.body, {
      status: 200,
      headers,
    });
  } catch (err) {
    if (err instanceof GatewayError) {
      return new Response("Media tidak tersedia", { status: 502 });
    }
    console.error("api/inbox/conversations/[id]/messages/[messageId]/media GET:", err);
    return new Response("Gagal memuat media", { status: 500 });
  }
}

// Menyimpan media pesan ke storage tenant (R2 PINTSEND_MEDIA + MediaAsset)
// dengan struktur path rapi: <tenantId>/<Channel>/<Kontak>/<YYYY-MM>/<id>-<ts>_<nama>.<ext>
export async function POST(
  req: Request,
  context: { params: Promise<{ id: string; messageId: string }> },
) {
  const authResult = await requireInboxPrincipal();
  if (!authResult.ok) return authResult.response;
  const { principal } = authResult;
  const { id, messageId } = await context.params;

  try {
    const d1 = await getChatD1();
    const conv = d1
      ? await queryChatD1One<ConversationRow>(
          'SELECT c.id, c."tenantId", c."externalThreadId", c."assignedAgentId", c."teamId", ' +
            'ca.type AS "channelType", ca."externalId" AS "channelExternalId", ' +
            'ct.name AS "contactName", ct."chatId" AS "contactChatId" ' +
            'FROM "Conversation" c ' +
            'JOIN "ChannelAccount" ca ON ca.id = c."channelAccountId" ' +
            'LEFT JOIN "Contact" ct ON ct.id = c."contactId" ' +
            'WHERE c.id = ?1 AND c."tenantId" = ?2 LIMIT 1',
          [id, principal.tenantId],
          d1,
        )
      : await queryOne<ConversationRow>(
          'SELECT c.id, c."tenantId", c."externalThreadId", c."assignedAgentId", c."teamId", ' +
            'ca.type AS "channelType", ca."externalId" AS "channelExternalId", ' +
            'ct.name AS "contactName", ct."chatId" AS "contactChatId" ' +
            'FROM "Conversation" c ' +
            'JOIN "ChannelAccount" ca ON ca.id = c."channelAccountId" ' +
            'LEFT JOIN "Contact" ct ON ct.id = c."contactId" ' +
            'WHERE c.id = $1 AND c."tenantId" = $2 LIMIT 1',
          [id, principal.tenantId],
        );
    if (!conv) return Response.json({ error: "Percakapan tidak ditemukan" }, { status: 404 });

    const { scope, memberTeamIds } = await loadMemberInboxAccess(principal);
    if (
      !canViewConversation(
        principal,
        scope,
        { tenantId: conv.tenantId, assignedAgentId: conv.assignedAgentId, teamId: conv.teamId },
        memberTeamIds,
      )
    ) {
      return forbidden();
    }

    const msg = d1
      ? await queryChatD1One<MessageRow>(
          'SELECT id, "mediaUrl", "messageId", type, body, mimetype, "createdAt" FROM "MessageLog" WHERE id = ?1 AND "conversationId" = ?2 AND "tenantId" = ?3 LIMIT 1',
          [messageId, conv.id, conv.tenantId],
          d1,
        )
      : await queryOne<MessageRow>(
          'SELECT id, "mediaUrl", "messageId", type, body, mimetype, "createdAt" FROM "MessageLog" WHERE id = $1 AND "conversationId" = $2 AND "tenantId" = $3 LIMIT 1',
          [messageId, conv.id, conv.tenantId],
        );
    if (!msg) return Response.json({ error: "Pesan tidak ditemukan" }, { status: 404 });

    const createdAtIso =
      msg.createdAt instanceof Date
        ? msg.createdAt.toISOString()
        : typeof msg.createdAt === "string"
          ? msg.createdAt
          : null;

    const folder = buildStructuredFolderPath({
      url: msg.mediaUrl || `/api/inbox/conversations/${conv.id}/messages/${msg.id}/media`,
      channelType: conv.channelType,
      contactName: conv.contactName || conv.contactChatId || conv.externalThreadId,
      contactIdentifier: conv.contactChatId || conv.externalThreadId,
      createdAt: createdAtIso,
      originalName: msg.body?.trim() || null,
      mimetype: msg.mimetype ?? null,
      mediaType: msg.type ?? null,
    });
    const shortId = msg.id.replace(/[^a-zA-Z0-9]/g, "").slice(-6) || "media";
    const r2Key = `${conv.tenantId}/${folder.segments.slice(1).join("/")}/${shortId}-${folder.leafFilename}`;
    const displayPath = `${folder.segments.slice(1).join("/")}/${shortId}-${folder.leafFilename}`;

    const existing = await queryOne<{
      id: string;
      r2Key: string;
      filename: string;
      sizeBytes: number;
    }>(
      'SELECT id, "r2Key", filename, "sizeBytes" FROM "MediaAsset" WHERE "tenantId" = $1 AND "r2Key" = $2 LIMIT 1',
      [conv.tenantId, r2Key],
    );
    if (existing) {
      return Response.json({
        ok: true,
        alreadySaved: true,
        data: {
          r2Key: existing.r2Key,
          mediaUrl: `/api/media/${existing.r2Key}`,
          filename: existing.filename,
          displayPath,
          sizeBytes: Number(existing.sizeBytes) || 0,
        },
      });
    }

    let bytes: Uint8Array | null = null;
    let mime = (msg.mimetype || "application/octet-stream").split(";")[0].trim().toLowerCase();

    if (msg.mediaUrl) {
      const parsed = new URL(msg.mediaUrl, req.url);
      if (parsed.pathname.startsWith("/api/media/")) {
        const srcKey = decodeURIComponent(parsed.pathname.slice("/api/media/".length));
        const obj = await getMediaObject(srcKey);
        if (obj) {
          bytes = new Uint8Array(obj.data);
          mime = obj.contentType || mime;
        }
      } else {
        const fetched = await fetch(parsed.toString());
        if (fetched.ok) {
          bytes = new Uint8Array(await fetched.arrayBuffer());
          mime = (fetched.headers.get("content-type") || mime).split(";")[0].trim().toLowerCase();
        }
      }
    } else if (conv.channelType === "whatsapp_baileys" && msg.messageId) {
      const upstream = await gateway.getMedia(
        conv.channelExternalId,
        conv.externalThreadId,
        msg.messageId,
      );
      if (upstream.ok) {
        bytes = new Uint8Array(await upstream.arrayBuffer());
        mime = (upstream.headers.get("content-type") || mime).split(";")[0].trim().toLowerCase();
      }
    }

    if (!bytes || bytes.byteLength === 0) {
      return Response.json({ error: "Media tidak tersedia untuk disimpan" }, { status: 404 });
    }

    const quotaCheck = await checkStorageQuota(conv.tenantId, bytes.byteLength).catch(() => null);
    if (quotaCheck && !quotaCheck.ok) {
      return Response.json(
        { error: quotaCheck.error, code: "STORAGE_QUOTA_EXCEEDED", quota: quotaCheck.quota },
        { status: 413 },
      );
    }

    await putMediaObject(r2Key, bytes, mime);
    await recordMediaAsset({
      tenantId: conv.tenantId,
      r2Key,
      filename: `${shortId}-${folder.leafFilename}`,
      mimeType: mime,
      sizeBytes: bytes.byteLength,
      conversationId: conv.id,
      uploadedByUserId: principal.id,
      source: "inbox_download",
    });

    const savedUrl = `/api/media/${r2Key}`;
    if (!msg.mediaUrl) {
      if (d1) {
        await changesChatD1(
          'UPDATE "MessageLog" SET "mediaUrl" = ?1 WHERE id = ?2 AND "tenantId" = ?3 AND "mediaUrl" IS NULL',
          [savedUrl, msg.id, conv.tenantId],
          d1,
        ).catch(() => undefined);
      } else {
        await query(
          'UPDATE "MessageLog" SET "mediaUrl" = $1 WHERE id = $2 AND "tenantId" = $3 AND "mediaUrl" IS NULL',
          [savedUrl, msg.id, conv.tenantId],
        ).catch(() => undefined);
      }
    }

    return Response.json(
      {
        ok: true,
        alreadySaved: false,
        data: {
          r2Key,
          mediaUrl: savedUrl,
          filename: `${shortId}-${folder.leafFilename}`,
          displayPath,
          sizeBytes: bytes.byteLength,
        },
      },
      { status: 201 },
    );
  } catch (err) {
    if (err instanceof GatewayError) {
      return Response.json({ error: "Media gateway tidak tersedia" }, { status: 502 });
    }
    console.error("api/inbox/conversations/[id]/messages/[messageId]/media POST:", err);
    return Response.json({ error: "Gagal menyimpan media ke storage" }, { status: 500 });
  }
}
