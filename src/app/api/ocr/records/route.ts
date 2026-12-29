import { requireInboxPrincipal } from "@/app/api/inbox/_access";
import {
  listOcrFingerprints,
  type OcrFingerprintStatus,
} from "@/lib/ocr/fingerprint";

const VALID_STATUSES = new Set<OcrFingerprintStatus>([
  "valid",
  "needs_review",
  "duplicate",
  "non_document",
]);

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 100;

export async function GET(req: Request) {
  const authResult = await requireInboxPrincipal();
  if (!authResult.ok) return authResult.response;
  const { principal } = authResult;

  const url = new URL(req.url);
  const rawStatus = url.searchParams.get("status")?.trim() ?? "";
  let statusFilter: OcrFingerprintStatus | undefined;
  if (rawStatus && rawStatus !== "all") {
    if (!VALID_STATUSES.has(rawStatus as OcrFingerprintStatus)) {
      return Response.json({ error: "Filter status tidak valid." }, { status: 400 });
    }
    statusFilter = rawStatus as OcrFingerprintStatus;
  }

  const rawLimit = url.searchParams.get("limit");
  let limit = DEFAULT_LIMIT;
  if (rawLimit !== null && rawLimit.trim() !== "") {
    const parsedLimit = Number(rawLimit);
    if (!Number.isInteger(parsedLimit) || parsedLimit < 1) {
      return Response.json({ error: "Parameter limit tidak valid." }, { status: 400 });
    }
    limit = Math.min(MAX_LIMIT, parsedLimit);
  }

  const rawOffset = url.searchParams.get("offset");
  let offset = 0;
  if (rawOffset !== null && rawOffset.trim() !== "") {
    const parsedOffset = Number(rawOffset);
    if (!Number.isInteger(parsedOffset) || parsedOffset < 0) {
      return Response.json({ error: "Parameter offset tidak valid." }, { status: 400 });
    }
    offset = parsedOffset;
  }

  try {
    const result = await listOcrFingerprints(principal.tenantId, {
      status: statusFilter,
      limit,
      offset,
    });
    const rows = result.rows.map((row) => {
      const { storageId, mediaAssetId, ...rest } = row;
      void storageId;
      void mediaAssetId;
      return rest;
    });
    return Response.json({
      ok: true,
      rows,
      total: result.total,
      limit,
      offset,
    });
  } catch (err) {
    console.error("api/ocr/records GET:", err);
    return Response.json({ error: "Gagal memuat riwayat OCR." }, { status: 500 });
  }
}
