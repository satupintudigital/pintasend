import {
  checkStorageQuota,
  getMediaAssetById,
  recordMediaAsset,
  resolveMediaAssetByKey,
} from "@/lib/storage";
import { buildCanonicalObjectKey } from "@/lib/storage/paths";
import { SYSTEM_R2_STORAGE_ID } from "@/lib/storage/providers";
import {
  deleteObjectByStorage,
  getObjectByStorage,
  putObjectToDefault,
} from "@/lib/storage/router";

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
  mediaAssetId: string | null;
  storageId: string | null;
  r2Key: string | null;
  skippedReason: OcrStorageSkipReason | null;
}

export type OcrBinaryRef =
  | string
  | {
      mediaAssetId?: string | null;
      storageId?: string | null;
      r2Key?: string | null;
    };

/** Bentuk key objek kanonik: `tenants/<tenantId>/ocr/<YYYY-MM>/<sha12>-<recordId>.<ext>`. */
export function buildOcrStorageKey(
  tenantId: string,
  sha256: string,
  recordId: string,
  mimeType: string,
  now = new Date(),
): string {
  return buildCanonicalObjectKey({
    module: "ocr",
    tenantId,
    sha256,
    recordId,
    mimeType,
    now,
  });
}

/**
 * Simpan binary gambar OCR ke default StorageProvider dengan cek kuota storage.
 * Soft-skip jika kuota penuh atau storage bermasalah agar pipeline OCR tetap berjalan.
 */
export async function putOcrBinary(input: PutOcrBinaryInput): Promise<PutOcrBinaryResult> {
  try {
    const quotaCheck = await checkStorageQuota(input.tenantId, input.bytes.byteLength);
    if (!quotaCheck.ok) {
      return { mediaAssetId: null, storageId: null, r2Key: null, skippedReason: "quota_exceeded" };
    }
  } catch (err) {
    console.error("ocr storage quota check:", err);
    return { mediaAssetId: null, storageId: null, r2Key: null, skippedReason: "storage_error" };
  }

  const r2Key = buildOcrStorageKey(
    input.tenantId,
    input.sha256,
    input.recordId,
    input.mimeType,
    input.now,
  );
  const filename = r2Key.split("/").pop() ?? "ocr.jpg";

  let storageId: string;
  let objectKey: string;
  let computedSha: string;
  try {
    const stored = await putObjectToDefault({
      objectKey: r2Key,
      data: input.bytes,
      contentType: input.mimeType,
    });
    storageId = stored.storageId;
    objectKey = stored.objectKey;
    computedSha = stored.sha256;
  } catch (err) {
    console.error("ocr storage putObjectToDefault:", err);
    return { mediaAssetId: null, storageId: null, r2Key: null, skippedReason: "storage_error" };
  }

  let mediaAssetId: string | null = null;
  try {
    const asset = await recordMediaAsset({
      tenantId: input.tenantId,
      storageId,
      objectKey,
      r2Key: objectKey,
      sha256: input.sha256 || computedSha,
      filename,
      mimeType: input.mimeType,
      sizeBytes: input.bytes.byteLength,
      conversationId: input.conversationId ?? null,
      source: "ocr",
    });
    mediaAssetId = asset.id;
  } catch (err) {
    console.error("ocr storage recordMediaAsset:", err);
  }

  return { mediaAssetId, storageId, r2Key: objectKey, skippedReason: null };
}

/** Ambil binary gambar OCR melalui MediaAsset & StorageRouter; kembalikan `null` jika tidak ditemukan. */
export async function getOcrBinary(
  ref: OcrBinaryRef,
): Promise<{ data: Uint8Array; contentType: string } | null> {
  let storageId: string | null = null;
  let objectKey: string | null = null;

  if (typeof ref === "string") {
    if (!ref) return null;
    const asset = await resolveMediaAssetByKey(ref).catch(() => null);
    storageId = asset?.storageId || SYSTEM_R2_STORAGE_ID;
    objectKey = asset?.objectKey || asset?.r2Key || ref;
  } else if (ref) {
    if (ref.mediaAssetId) {
      const asset = await getMediaAssetById(ref.mediaAssetId).catch(() => null);
      if (asset) {
        storageId = asset.storageId || SYSTEM_R2_STORAGE_ID;
        objectKey = asset.objectKey || asset.r2Key;
      }
    }
    if (!objectKey && ref.r2Key) {
      if (ref.storageId) {
        storageId = ref.storageId;
        objectKey = ref.r2Key;
      } else {
        const asset = await resolveMediaAssetByKey(ref.r2Key).catch(() => null);
        storageId = asset?.storageId || SYSTEM_R2_STORAGE_ID;
        objectKey = asset?.objectKey || asset?.r2Key || ref.r2Key;
      }
    }
  }

  if (!storageId || !objectKey) return null;
  const obj = await getObjectByStorage(storageId, objectKey);
  if (!obj) return null;
  return {
    data: new Uint8Array(obj.data),
    contentType: obj.contentType,
  };
}

/** Hapus binary gambar OCR melalui StorageRouter. */
export async function deleteOcrBinary(
  ref: string | { storageId?: string | null; r2Key?: string | null },
): Promise<void> {
  if (typeof ref === "string") {
    if (!ref) return;
    const asset = await resolveMediaAssetByKey(ref).catch(() => null);
    await deleteObjectByStorage(
      asset?.storageId || SYSTEM_R2_STORAGE_ID,
      asset?.objectKey || asset?.r2Key || ref,
    );
    return;
  }
  if (!ref?.r2Key) return;
  if (ref.storageId) {
    await deleteObjectByStorage(ref.storageId, ref.r2Key);
    return;
  }
  const asset = await resolveMediaAssetByKey(ref.r2Key).catch(() => null);
  await deleteObjectByStorage(
    asset?.storageId || SYSTEM_R2_STORAGE_ID,
    asset?.objectKey || asset?.r2Key || ref.r2Key,
  );
}
