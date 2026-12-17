import { getMediaObject } from "@/lib/r2";

function safeAttachmentFilename(raw: string | null): string {
  const cleaned = (raw ?? "media")
    .replace(/[\r\n"\\/;]/g, "_")
    .replace(/[^\x20-\x7e]/g, "_")
    .trim();
  return cleaned.slice(0, 140) || "media";
}

// Menyajikan objek media dari R2 berdasarkan key acak (uuidv7).
// Publik agar widget livechat dan Gateway WhatsApp dapat mengambil media.
export async function GET(
  req: Request,
  context: { params: Promise<{ key: string[] }> },
) {
  const { key } = await context.params;
  const objectKey = (key ?? []).join("/");
  if (!objectKey || objectKey.includes("..") || objectKey.startsWith("/")) {
    return new Response("Not found", { status: 404 });
  }

  try {
    const media = await getMediaObject(objectKey);
    if (!media) return new Response("Not found", { status: 404 });
    const reqUrl = new URL(req.url);
    const wantDownload = reqUrl.searchParams.get("download") === "1";
    const requestedName = reqUrl.searchParams.get("filename");
    const fallbackName = objectKey.split("/").pop() || "media";
    const headers: Record<string, string> = {
      "content-type": media.contentType,
      "cache-control": "public, max-age=31536000, immutable",
      "x-content-type-options": "nosniff",
    };
    if (wantDownload) {
      headers["content-disposition"] = `attachment; filename="${safeAttachmentFilename(requestedName || fallbackName)}"`;
    }
    return new Response(media.data, {
      status: 200,
      headers,
    });
  } catch (err) {
    console.error("api/media GET:", err);
    return new Response("Gagal memuat media", { status: 500 });
  }
}
