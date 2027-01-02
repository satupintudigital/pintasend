import { auth } from "@/lib/auth";
import { forbidden, hasPermission, parsePrincipal, unauthorized } from "@/lib/abac";
import { MultipartError, parseMultipartForm, sanitizeFilename } from "@/lib/multipart";
import { checkRateLimit, rateLimitResponse } from "@/lib/rate-limit";
import { checkStorageQuota, recordMediaAsset } from "@/lib/storage";
import { buildMediaProxyUrl } from "@/lib/storage/paths";
import { putObjectToDefault } from "@/lib/storage/router";
import { uuidv7 } from "@/lib/uuidv7";

const MAX_FILE_BYTES = 5 * 1024 * 1024; // 5 MB

const ALLOWED_MIME_TO_EXT = new Map<string, string>([
  ["image/jpeg", "jpg"],
  ["image/png", "png"],
  ["image/webp", "webp"],
  ["image/gif", "gif"],
]);

export async function POST(req: Request) {
  const principal = parsePrincipal(await auth());
  if (!principal || !principal.tenantId) return unauthorized();
  if (!hasPermission(principal, "bot:manage")) {
    return forbidden(
      "Hanya Supervisor, Admin Tenant, atau Owner yang dapat mengunggah media Knowledge Base.",
    );
  }

  const rl = await checkRateLimit(
    `kb-media:${principal.tenantId}:${principal.id}`,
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
      return Response.json({ error: "Ukuran gambar maksimal 5 MB" }, { status: 413 });
    }

    const form = parseMultipartForm(body, contentType, {
      maxFiles: 1,
      maxFileBytes: MAX_FILE_BYTES,
    });
    const file = form.files[0];
    if (!file || file.data.byteLength === 0) {
      return Response.json({ error: "File gambar wajib diisi" }, { status: 400 });
    }
    if (file.data.byteLength > MAX_FILE_BYTES) {
      return Response.json({ error: "Ukuran gambar maksimal 5 MB" }, { status: 413 });
    }

    const mime = (file.contentType || "").split(";")[0].trim().toLowerCase();
    const ext = ALLOWED_MIME_TO_EXT.get(mime);
    if (!ext) {
      return Response.json(
        { error: "Format gambar tidak didukung. Gunakan JPG, PNG, WebP, atau GIF." },
        { status: 400 },
      );
    }

    // Fail-open bila pengecekan kuota storage gagal agar upload tidak terblokir total.
    const quotaCheck = await checkStorageQuota(principal.tenantId, file.data.byteLength).catch(
      (e) => {
        console.error("kb media quota check:", e);
        return null;
      },
    );
    if (quotaCheck && !quotaCheck.ok) {
      return Response.json(
        { error: quotaCheck.error, code: "STORAGE_QUOTA_EXCEEDED", quota: quotaCheck.quota },
        { status: 413 },
      );
    }

    const filename = sanitizeFilename(file.filename || `kb-image.${ext}`);
    const assetId = uuidv7();
    const objectKey = `kb/${principal.tenantId}/${assetId}.${ext}`;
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
      source: "knowledge_base",
    }).catch((e) => console.error("kb media recordMediaAsset:", e));

    return Response.json(
      {
        ok: true,
        url: buildMediaProxyUrl(assetId),
        filename: file.filename || filename,
        mimeType: mime,
        sizeBytes: file.data.byteLength,
      },
      { status: 201 },
    );
  } catch (err) {
    if (err instanceof MultipartError) {
      return Response.json({ error: err.message }, { status: 400 });
    }
    console.error("api/bot/knowledge/media POST:", err);
    return Response.json({ error: "Gagal mengunggah gambar Knowledge Base" }, { status: 500 });
  }
}
