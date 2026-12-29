function safeAttachmentFilename(raw: string | null): string {
  const cleaned = (raw ?? "media")
    .replace(/[\r\n"\\/;]/g, "_")
    .replace(/[^\x20-\x7e]/g, "_")
    .trim();
  return cleaned.slice(0, 140) || "media";
}

/**
 * Builds an immutable, nosniff media proxy response without exposing storage internals.
 */
export function buildMediaProxyResponse(
  req: Request,
  payload: {
    data: Uint8Array | ArrayBuffer;
    contentType: string;
    fallbackFilename: string;
  },
): Response {
  const reqUrl = new URL(req.url);
  const wantDownload = reqUrl.searchParams.get("download") === "1";
  const requestedName = reqUrl.searchParams.get("filename");

  const headers: Record<string, string> = {
    "content-type": payload.contentType || "application/octet-stream",
    "cache-control": "public, max-age=31536000, immutable",
    "x-content-type-options": "nosniff",
  };
  if (wantDownload) {
    headers["content-disposition"] = `attachment; filename="${safeAttachmentFilename(
      requestedName || payload.fallbackFilename,
    )}"`;
  }

  const body =
    payload.data instanceof ArrayBuffer
      ? payload.data
      : new Uint8Array(payload.data);

  return new Response(body, { status: 200, headers });
}
