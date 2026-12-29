import { canViewConversation, forbidden } from "@/lib/abac";
import { gateway, GatewayError } from "@/lib/gateway";
import { changesChatD1, getChatD1, queryChatD1One } from "@/lib/d1Chat";
import { query, queryOne } from "@/lib/db";
import {
  checkStorageQuota,
  findMediaAssetBySourceMessage,
  getMediaAssetById,
  recordMediaAsset,
  resolveMediaAssetByKey,
} from "@/lib/storage";
import { buildCanonicalObjectKey, buildMediaProxyUrl } from "@/lib/storage/paths";
import { getObjectByStorage, putObjectToDefault } from "@/lib/storage/router";
import { uuidv7 } from "@/lib/uuidv7";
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

function isImageCandidate(type?: string | null, mime?: string | null): boolean {
  const normMime = (mime ?? "").split(";")[0]?.trim().toLowerCase() ?? "";
  if (normMime.startsWith("image/")) return true;
  const t = (type ?? "").toLowerCase();
  return t === "image" || t === "sticker";
}

function parseMediaProxyPathname(
  mediaUrl: string | null | undefined,
  baseUrl: string,
): string | null {
  if (!mediaUrl) return null;
  try {
    const parsed = new URL(mediaUrl, baseUrl);
    return parsed.pathname.startsWith("/api/media/") ? parsed.pathname : null;
  } catch {
    return null;
  }
}

function toDisplayPath(objectKey: string): string {
  return objectKey.replace(/^tenants\/[^/]+\//, "").replace(/^[^/]+\//, (m) =>
    objectKey.startsWith("tenants/") ? "" : m,
  );
}

// Menyimpan media pesan ke storage tenant (default provider + MediaAsset)
// dengan canonical key: tenants/<tenantId>/inbox/<channel>/<contact>/<YYYY-MM>/<assetId>-<nama>.<ext>
export async function POST(
  req: Request,
  context: { params: Promise<{ id: string; messageId: string }> },
) {
  const authResult = await requireInboxPrincipal();
  if (!authResult.ok) return authResult.response;
  const { principal } = authResult;
  const { id, messageId } = await context.params;

  let auto = false;
  try {
    const body = (await req.json()) as { auto?: unknown } | null;
    auto = Boolean(body?.auto);
  } catch {
    auto = false;
  }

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

    // Idempotent dedup: cek berdasarkan sourceMessageId terlebih dahulu.
    const existing = await findMediaAssetBySourceMessage(conv.tenantId, msg.id);
    if (existing) {
      const existingUrl = existing.mediaUrl || buildMediaProxyUrl(existing.id);
      return Response.json({
        ok: true,
        alreadySaved: true,
        data: {
          assetId: existing.id,
          objectKey: existing.objectKey,
          r2Key: existing.r2Key,
          mediaUrl: existingUrl,
          filename: existing.filename,
          displayPath: toDisplayPath(existing.objectKey),
          sizeBytes: Number(existing.sizeBytes) || 0,
        },
      });
    }

    const mediaProxyPath = parseMediaProxyPathname(msg.mediaUrl, req.url);
    if (mediaProxyPath) {
      const assetId = mediaProxyPath.startsWith("/api/media/a/")
        ? decodeURIComponent(mediaProxyPath.slice("/api/media/a/".length))
        : null;
      const matched = assetId ? await getMediaAssetById(assetId).catch(() => null) : null;
      return Response.json({
        ok: true,
        alreadySaved: true,
        data: matched
          ? {
              assetId: matched.id,
              objectKey: matched.objectKey,
              r2Key: matched.r2Key,
              mediaUrl: matched.mediaUrl || buildMediaProxyUrl(matched.id),
              filename: matched.filename,
              displayPath: toDisplayPath(matched.objectKey),
              sizeBytes: Number(matched.sizeBytes) || 0,
            }
          : {
              ...(assetId ? { assetId } : {}),
              mediaUrl: msg.mediaUrl,
            },
      });
    }

    if (auto && !isImageCandidate(msg.type, msg.mimetype)) {
      return Response.json({ ok: true, skipped: true, reason: "not_image" });
    }

    const createdAtIso =
      msg.createdAt instanceof Date
        ? msg.createdAt.toISOString()
        : typeof msg.createdAt === "string"
          ? msg.createdAt
          : null;

    let bytes: Uint8Array | null = null;
    let mime = (msg.mimetype || "application/octet-stream").split(";")[0].trim().toLowerCase();

    if (msg.mediaUrl) {
      const parsed = new URL(msg.mediaUrl, req.url);
      if (parsed.pathname.startsWith("/api/media/a/")) {
        const assetId = decodeURIComponent(parsed.pathname.slice("/api/media/a/".length));
        const asset = await getMediaAssetById(assetId);
        if (asset) {
          const obj = await getObjectByStorage(asset.storageId, asset.objectKey);
          if (obj) {
            bytes = obj.data;
            mime = obj.contentType || mime;
          }
        }
      } else if (parsed.pathname.startsWith("/api/media/")) {
        const srcKey = decodeURIComponent(parsed.pathname.slice("/api/media/".length));
        const asset = await resolveMediaAssetByKey(srcKey);
        if (asset) {
          const obj = await getObjectByStorage(asset.storageId, asset.objectKey);
          if (obj) {
            bytes = obj.data;
            mime = obj.contentType || mime;
          }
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
      if (auto) {
        return Response.json({ ok: true, skipped: true, reason: "storage_error" });
      }
      return Response.json({ error: "Media tidak tersedia untuk disimpan" }, { status: 404 });
    }

    if (auto && !isImageCandidate(msg.type, mime)) {
      return Response.json({ ok: true, skipped: true, reason: "not_image" });
    }

    const quotaCheck = await checkStorageQuota(conv.tenantId, bytes.byteLength).catch(() => null);
    if (quotaCheck && !quotaCheck.ok) {
      if (auto) {
        return Response.json({ ok: true, skipped: true, reason: "quota_exceeded" });
      }
      return Response.json(
        { error: quotaCheck.error, code: "STORAGE_QUOTA_EXCEEDED", quota: quotaCheck.quota },
        { status: 413 },
      );
    }

    const assetId = uuidv7();
    const objectKey = buildCanonicalObjectKey({
      module: "inbox",
      tenantId: conv.tenantId,
      now: createdAtIso ? new Date(createdAtIso) : new Date(),
      mimeType: mime,
      originalName: msg.body?.trim() || null,
      mediaType: msg.type ?? null,
      assetId,
      channelType: conv.channelType,
      contactName: conv.contactName || conv.contactChatId || conv.externalThreadId,
      contactIdentifier: conv.contactChatId || conv.externalThreadId,
    });
    const leafFilename = objectKey.split("/").pop() || `${assetId}.bin`;
    const displayPath = toDisplayPath(objectKey);

    let savedUrl = buildMediaProxyUrl(assetId);
    let storedKey = objectKey;
    try {
      const stored = await putObjectToDefault({
        objectKey,
        data: bytes,
        contentType: mime,
      });
      storedKey = stored.objectKey;
      const recorded = await recordMediaAsset({
        id: assetId,
        tenantId: conv.tenantId,
        r2Key: stored.objectKey,
        storageId: stored.storageId,
        objectKey: stored.objectKey,
        sha256: stored.sha256,
        sourceMessageId: msg.id,
        filename: leafFilename,
        mimeType: mime,
        sizeBytes: bytes.byteLength,
        conversationId: conv.id,
        uploadedByUserId: principal.id,
        source: auto ? "inbox_preview" : "inbox_download",
      });
      savedUrl = recorded.mediaUrl || buildMediaProxyUrl(assetId);
    } catch (storageErr) {
      if (auto) {
        console.error("inbox media auto-save storage error:", storageErr);
        return Response.json({ ok: true, skipped: true, reason: "storage_error" });
      }
      throw storageErr;
    }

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
          assetId,
          objectKey: storedKey,
          r2Key: storedKey,
          mediaUrl: savedUrl,
          filename: leafFilename,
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
