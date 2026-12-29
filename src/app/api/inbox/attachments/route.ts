import { MultipartError, parseMultipartForm, sanitizeFilename } from "@/lib/multipart";
import { checkRateLimit, rateLimitResponse } from "@/lib/rate-limit";
import { checkStorageQuota, recordMediaAsset } from "@/lib/storage";
import { buildCanonicalObjectKey, buildMediaProxyUrl } from "@/lib/storage/paths";
import { putObjectToDefault } from "@/lib/storage/router";
import { uuidv7 } from "@/lib/uuidv7";
import { requireInboxPrincipal } from "../_access";

const MAX_FILE_BYTES = 10 * 1024 * 1024; // 10 MB

const ALLOWED_MIME_PREFIXES = ["image/", "audio/", "video/"];
const ALLOWED_EXACT_MIME = new Set([
  "application/pdf",
  "text/plain",
  "text/csv",
  "application/zip",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-powerpoint",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
]);

function isAllowedMime(mime: string): boolean {
  if (ALLOWED_EXACT_MIME.has(mime)) return true;
  return ALLOWED_MIME_PREFIXES.some((prefix) => mime.startsWith(prefix));
}

function mediaTypeOf(mime: string): "image" | "video" | "audio" | "document" {
  if (mime.startsWith("image/")) return "image";
  if (mime.startsWith("video/")) return "video";
  if (mime.startsWith("audio/")) return "audio";
  return "document";
}

export async function POST(req: Request) {
  const authResult = await requireInboxPrincipal();
  if (!authResult.ok) return authResult.response;
  const { principal } = authResult;

  const rl = await checkRateLimit(
    `inbox-attach:${principal.tenantId}:${principal.id}`,
    20,
    60_000,
  );
  if (!rl.allowed) return rateLimitResponse(rl.retryAfterSec);

  try {
    const contentType = req.headers.get("content-type");
    if (!contentType || !contentType.toLowerCase().includes("multipart/form-data")) {
      return Response.json({ error: "Gunakan multipart/form-data" }, { status: 400 });
    }

    const body = new Uint8Array(await req.arrayBuffer());
    if (body.byteLength > MAX_FILE_BYTES + 1024 * 64) {
      return Response.json({ error: "Ukuran file maksimal 10 MB" }, { status: 413 });
    }

    const form = parseMultipartForm(body, contentType, {
      maxFiles: 1,
      maxFileBytes: MAX_FILE_BYTES,
    });
    const file = form.files[0];
    if (!file || file.data.byteLength === 0) {
      return Response.json({ error: "File wajib diisi" }, { status: 400 });
    }
    if (file.data.byteLength > MAX_FILE_BYTES) {
      return Response.json({ error: "Ukuran file maksimal 10 MB" }, { status: 413 });
    }

    const mime = (file.contentType || "application/octet-stream").split(";")[0].trim().toLowerCase();
    if (!isAllowedMime(mime)) {
      return Response.json({ error: `Tipe file tidak didukung: ${mime}` }, { status: 400 });
    }

    // Kuota storage tenant (Plan.maxStorageMb + addon Extra Storage).
    // Fail-open bila query kuota gagal agar upload tidak terblokir total.
    const quotaCheck = await checkStorageQuota(principal.tenantId, file.data.byteLength).catch(
      (e) => {
        console.error("attachments quota check:", e);
        return null;
      },
    );
    if (quotaCheck && !quotaCheck.ok) {
      return Response.json(
        { error: quotaCheck.error, code: "STORAGE_QUOTA_EXCEEDED", quota: quotaCheck.quota },
        { status: 413 },
      );
    }

    const filename = sanitizeFilename(file.filename || "file");
    const assetId = uuidv7();
    const objectKey = buildCanonicalObjectKey({
      module: "attachments",
      tenantId: principal.tenantId,
      mimeType: mime,
      originalName: file.filename || filename,
      mediaType: mediaTypeOf(mime),
      assetId,
    });
    const stored = await putObjectToDefault({
      objectKey,
      data: file.data,
      contentType: mime,
    });
    await recordMediaAsset({
      id: assetId,
      tenantId: principal.tenantId,
      r2Key: stored.objectKey,
      storageId: stored.storageId,
      objectKey: stored.objectKey,
      sha256: stored.sha256,
      filename: file.filename || filename,
      mimeType: mime,
      sizeBytes: file.data.byteLength,
      uploadedByUserId: principal.id,
      source: "inbox",
    }).catch((e) => console.error("attachments recordMediaAsset:", e));
    const origin = new URL(req.url).origin;
    const proxyUrl = buildMediaProxyUrl(assetId);

    return Response.json(
      {
        ok: true,
        data: {
          assetId,
          url: `${origin}${proxyUrl}`,
          type: mediaTypeOf(mime),
          filename: file.filename || filename,
          mimetype: mime,
          size: file.data.byteLength,
        },
      },
      { status: 201 },
    );
  } catch (err) {
    if (err instanceof MultipartError) {
      return Response.json({ error: err.message }, { status: 400 });
    }
    console.error("api/inbox/attachments POST:", err);
    return Response.json({ error: "Gagal mengunggah lampiran" }, { status: 500 });
  }
}
