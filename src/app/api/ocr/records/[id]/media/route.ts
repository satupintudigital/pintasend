import { requireInboxPrincipal } from "@/app/api/inbox/_access";
import { forbidden } from "@/lib/abac";
import { getOcrFingerprintById } from "@/lib/ocr/fingerprint";
import { getOcrBinary } from "@/lib/ocr/storage";

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const authResult = await requireInboxPrincipal();
  if (!authResult.ok) return authResult.response;
  const { principal } = authResult;

  const { id } = await context.params;
  const recordId = typeof id === "string" ? id.trim() : "";
  if (!recordId) {
    return Response.json({ error: "ID rekaman OCR tidak valid." }, { status: 400 });
  }

  try {
    const row = await getOcrFingerprintById(principal.tenantId, recordId);
    if (!row) {
      return Response.json({ error: "Not found" }, { status: 404 });
    }
    if (row.tenantId !== principal.tenantId) {
      return forbidden("Akses ditolak.");
    }
    if (!row.r2Key && !row.mediaAssetId) {
      return Response.json({ error: "Media tidak tersedia" }, { status: 404 });
    }

    const binary = await getOcrBinary({
      mediaAssetId: row.mediaAssetId ?? null,
      storageId: row.storageId ?? null,
      r2Key: row.r2Key,
    });
    if (!binary) {
      return Response.json({ error: "Media tidak ditemukan" }, { status: 404 });
    }

    const contentType = row.mimeType || binary.contentType || "application/octet-stream";
    return new Response(new Uint8Array(binary.data), {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Cache-Control": "private, max-age=300",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (err) {
    console.error("api/ocr/records/[id]/media GET:", err);
    return Response.json({ error: "Gagal memuat media OCR." }, { status: 500 });
  }
}
