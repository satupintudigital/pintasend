import { getMediaAssetById } from "@/lib/storage";
import { getObjectByStorage } from "@/lib/storage/router";
import { buildMediaProxyResponse } from "../../_response";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Menyajikan media secara opaque berdasarkan MediaAsset.id (UUID) tanpa
// membocorkan provider, bucket, endpoint, objectKey, maupun tenantId.
export async function GET(
  req: Request,
  context: { params: Promise<{ assetId: string }> },
) {
  const { assetId } = await context.params;
  if (typeof assetId !== "string" || !UUID_RE.test(assetId)) {
    return new Response("Not found", { status: 404 });
  }

  try {
    const asset = await getMediaAssetById(assetId);
    if (!asset) {
      return new Response("Not found", { status: 404 });
    }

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
      fallbackFilename: asset.filename || "media",
    });
  } catch (err) {
    console.error("api/media/a GET:", err);
    return new Response("Gagal memuat media", { status: 500 });
  }
}
