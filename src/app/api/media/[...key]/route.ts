import { getMediaObject } from "@/lib/r2";
import { resolveMediaAssetByKey } from "@/lib/storage";
import { isValidObjectKey } from "@/lib/storage/paths";
import { getObjectByStorage } from "@/lib/storage/router";
import { buildMediaProxyResponse } from "../_response";

// Menyajikan objek media berdasarkan key (kompatibilitas URL lama /api/media/...).
// Prioritas: resolusi via MediaAsset (objectKey / r2Key / legacyKey) -> router
// storage; fallback ke R2 langsung hanya bila belum ada baris MediaAsset.
export async function GET(
  req: Request,
  context: { params: Promise<{ key: string[] }> },
) {
  const { key } = await context.params;
  const objectKey = (key ?? []).join("/");
  if (!isValidObjectKey(objectKey)) {
    return new Response("Not found", { status: 404 });
  }

  try {
    const asset = await resolveMediaAssetByKey(objectKey);
    if (asset) {
      const media = await getObjectByStorage(asset.storageId, asset.objectKey);
      if (!media) {
        return new Response("Not found", { status: 404 });
      }
      return buildMediaProxyResponse(req, {
        data: media.data,
        contentType:
          (asset.mimeType || "").trim() ||
          media.contentType ||
          "application/octet-stream",
        fallbackFilename:
          asset.filename || objectKey.split("/").pop() || "media",
      });
    }

    const media = await getMediaObject(objectKey);
    if (!media) {
      return new Response("Not found", { status: 404 });
    }

    return buildMediaProxyResponse(req, {
      data: media.data,
      contentType: media.contentType || "application/octet-stream",
      fallbackFilename: objectKey.split("/").pop() || "media",
    });
  } catch (err) {
    console.error("api/media GET:", err);
    return new Response("Gagal memuat media", { status: 500 });
  }
}
