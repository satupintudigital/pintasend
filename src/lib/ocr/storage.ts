import { inferMediaExtension } from "@/lib/inbox/mediaDownload";
import { currentMonthKey } from "@/lib/quotaCounter";
import { deleteMediaObject, getMediaObject, putMediaObject } from "@/lib/r2";
import { checkStorageQuota, recordMediaAsset } from "@/lib/storage";

export type OcrStorageSkipReason = "quota_exceeded" | "storage_error";

export interface PutOcrBinaryInput {
  tenantId: string;
  sha256: string;
  recordId: string;
  bytes: Uint8Array;
  mimeType: string;
  conversationId?: string | null;
  now?: Date;
}

export interface PutOcrBinaryResult {
  r2Key: string | null;
  skippedReason: OcrStorageSkipReason | null;
}

function sanitizeSegment(raw: string, fallback: string): string {
  const cleaned = raw.trim().replace(/[^a-zA-Z0-9_-]/g, "_");
  return cleaned || fallback;
}

function resolveOcrExtension(mimeType: string): string {
  const normMime = (mimeType || "image/jpeg").split(";")[0]?.trim().toLowerCase() || "image/jpeg";
  const inferred = inferMediaExtension(null, normMime, "image");
  if (normMime === "image/heic" && inferred === "jpg") return "heic";
  if (normMime === "image/heif" && inferred === "jpg") return "heif";
  return inferred;
}

/** Bentuk key objek R2 terstruktur: `<tenantId>/ocr/<YYYY-MM>/<sha12>-<recordId>.<ext>`. */
export function buildOcrStorageKey(
  tenantId: string,
  sha256: string,
  recordId: string,
  mimeType: string,
  now = new Date(),
): string {
  const safeTenant = sanitizeSegment(tenantId, "tenant");
  const monthKey = currentMonthKey(now);
  const sha12 =
    sha256
      .trim()
      .toLowerCase()
      .replace(/[^a-f0-9]/g, "")
      .slice(0, 12) || "000000000000";
  const safeRecordId = sanitizeSegment(recordId, "record");
  const ext = resolveOcrExtension(mimeType);
  return `${safeTenant}/ocr/${monthKey}/${sha12}-${safeRecordId}.${ext}`;
}

/**
 * Simpan binary gambar OCR ke R2 `PINTSEND_MEDIA` dengan cek kuota storage.
 * Soft-skip jika kuota penuh atau R2 bermasalah agar pipeline OCR tetap berjalan.
 */
export async function putOcrBinary(input: PutOcrBinaryInput): Promise<PutOcrBinaryResult> {
  try {
    const quotaCheck = await checkStorageQuota(input.tenantId, input.bytes.byteLength);
    if (!quotaCheck.ok) {
      return { r2Key: null, skippedReason: "quota_exceeded" };
    }
  } catch (err) {
    console.error("ocr storage quota check:", err);
    return { r2Key: null, skippedReason: "storage_error" };
  }

  const r2Key = buildOcrStorageKey(
    input.tenantId,
    input.sha256,
    input.recordId,
    input.mimeType,
    input.now,
  );
  const filename = r2Key.split("/").pop() ?? `${sanitizeSegment(input.recordId, "ocr")}.jpg`;

  try {
    await putMediaObject(r2Key, input.bytes, input.mimeType);
  } catch (err) {
    console.error("ocr storage putMediaObject:", err);
    return { r2Key: null, skippedReason: "storage_error" };
  }

  await recordMediaAsset({
    tenantId: input.tenantId,
    r2Key,
    filename,
    mimeType: input.mimeType,
    sizeBytes: input.bytes.byteLength,
    conversationId: input.conversationId ?? null,
    source: "ocr",
  }).catch((err) => {
    console.error("ocr storage recordMediaAsset:", err);
  });

  return { r2Key, skippedReason: null };
}

/** Ambil binary gambar OCR dari R2 `PINTSEND_MEDIA`; kembalikan `null` jika tidak ditemukan. */
export async function getOcrBinary(
  r2Key: string,
): Promise<{ data: Uint8Array; contentType: string } | null> {
  if (!r2Key) return null;
  const obj = await getMediaObject(r2Key);
  if (!obj) return null;
  return {
    data: new Uint8Array(obj.data),
    contentType: obj.contentType,
  };
}

/** Hapus binary gambar OCR dari R2 `PINTSEND_MEDIA`. */
export async function deleteOcrBinary(r2Key: string): Promise<void> {
  if (!r2Key) return;
  await deleteMediaObject(r2Key);
}
