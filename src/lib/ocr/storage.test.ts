import { beforeEach, describe, expect, it, vi } from "vitest";
import { SYSTEM_R2_STORAGE_ID } from "@/lib/storage/providers";

const mockPutObjectToDefault = vi.hoisted(() => vi.fn());
const mockGetObjectByStorage = vi.hoisted(() => vi.fn());
const mockDeleteObjectByStorage = vi.hoisted(() => vi.fn());
const mockCheckStorageQuota = vi.hoisted(() => vi.fn());
const mockRecordMediaAsset = vi.hoisted(() => vi.fn());
const mockGetMediaAssetById = vi.hoisted(() => vi.fn());
const mockResolveMediaAssetByKey = vi.hoisted(() => vi.fn());

vi.mock("@/lib/storage/router", () => ({
  putObjectToDefault: mockPutObjectToDefault,
  getObjectByStorage: mockGetObjectByStorage,
  deleteObjectByStorage: mockDeleteObjectByStorage,
}));

vi.mock("@/lib/storage", () => ({
  checkStorageQuota: mockCheckStorageQuota,
  recordMediaAsset: mockRecordMediaAsset,
  getMediaAssetById: mockGetMediaAssetById,
  resolveMediaAssetByKey: mockResolveMediaAssetByKey,
}));

import {
  buildOcrStorageKey,
  deleteOcrBinary,
  getOcrBinary,
  putOcrBinary,
} from "./storage";

describe("ocr storage wrapper", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCheckStorageQuota.mockResolvedValue({ ok: true, quota: {} });
    mockPutObjectToDefault.mockResolvedValue({
      storageId: "s3-default-1",
      objectKey: "tenants/ten_1/ocr/2026-12/aabbccddeeff-rec_1.jpg",
      sizeBytes: 4,
      sha256: "aabbccddeeff00112233",
    });
    mockRecordMediaAsset.mockResolvedValue({
      id: "asset-ocr-1",
      storageId: "s3-default-1",
      objectKey: "tenants/ten_1/ocr/2026-12/aabbccddeeff-rec_1.jpg",
      mediaUrl: "/api/media/a/asset-ocr-1",
    });
    mockGetMediaAssetById.mockResolvedValue(null);
    mockResolveMediaAssetByKey.mockResolvedValue(null);
  });

  it("buildOcrStorageKey formats tenants/<tenantId>/ocr/<YYYY-MM>/<sha12>-<id>.<ext>", () => {
    const fixedDate = new Date("2026-12-28T10:00:00.000Z");
    const key = buildOcrStorageKey(
      "ten_abc",
      "abcdef1234567890fedcba",
      "rec_01",
      "image/png",
      fixedDate,
    );
    expect(key).toBe("tenants/ten_abc/ocr/2026-12/abcdef123456-rec_01.png");

    const heicKey = buildOcrStorageKey(
      "ten_abc",
      "1122334455667788",
      "rec_02",
      "image/heic",
      fixedDate,
    );
    expect(heicKey).toBe("tenants/ten_abc/ocr/2026-12/112233445566-rec_02.heic");
  });

  it("putOcrBinary saves via StorageRouter and records media asset with source='ocr'", async () => {
    const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]);
    const fixedDate = new Date("2026-12-28T10:00:00.000Z");

    const res = await putOcrBinary({
      tenantId: "ten_1",
      sha256: "aabbccddeeff00112233",
      recordId: "rec_1",
      bytes,
      mimeType: "image/jpeg",
      conversationId: "conv_1",
      now: fixedDate,
    });

    expect(res).toEqual({
      mediaAssetId: "asset-ocr-1",
      storageId: "s3-default-1",
      r2Key: "tenants/ten_1/ocr/2026-12/aabbccddeeff-rec_1.jpg",
      skippedReason: null,
    });
    expect(mockCheckStorageQuota).toHaveBeenCalledWith("ten_1", bytes.byteLength);
    expect(mockPutObjectToDefault).toHaveBeenCalledWith({
      objectKey: "tenants/ten_1/ocr/2026-12/aabbccddeeff-rec_1.jpg",
      data: bytes,
      contentType: "image/jpeg",
    });
    expect(mockRecordMediaAsset).toHaveBeenCalledWith({
      tenantId: "ten_1",
      storageId: "s3-default-1",
      objectKey: "tenants/ten_1/ocr/2026-12/aabbccddeeff-rec_1.jpg",
      r2Key: "tenants/ten_1/ocr/2026-12/aabbccddeeff-rec_1.jpg",
      sha256: "aabbccddeeff00112233",
      filename: "aabbccddeeff-rec_1.jpg",
      mimeType: "image/jpeg",
      sizeBytes: bytes.byteLength,
      conversationId: "conv_1",
      source: "ocr",
    });
  });

  it("putOcrBinary skips upload with quota_exceeded without calling StorageRouter", async () => {
    mockCheckStorageQuota.mockResolvedValue({
      ok: false,
      status: 413,
      error: "full",
      quota: {},
    });

    const res = await putOcrBinary({
      tenantId: "ten_1",
      sha256: "aabbccddeeff00112233",
      recordId: "rec_2",
      bytes: new Uint8Array([1, 2, 3]),
      mimeType: "image/png",
    });

    expect(res).toEqual({
      mediaAssetId: null,
      storageId: null,
      r2Key: null,
      skippedReason: "quota_exceeded",
    });
    expect(mockPutObjectToDefault).not.toHaveBeenCalled();
    expect(mockRecordMediaAsset).not.toHaveBeenCalled();
  });

  it("putOcrBinary returns storage_error when putObjectToDefault throws", async () => {
    mockPutObjectToDefault.mockRejectedValue(new Error("S3 unavailable"));

    const res = await putOcrBinary({
      tenantId: "ten_1",
      sha256: "aabbccddeeff00112233",
      recordId: "rec_3",
      bytes: new Uint8Array([1, 2, 3]),
      mimeType: "image/webp",
    });

    expect(res).toEqual({
      mediaAssetId: null,
      storageId: null,
      r2Key: null,
      skippedReason: "storage_error",
    });
    expect(mockRecordMediaAsset).not.toHaveBeenCalled();
  });

  it("putOcrBinary returns storage_error when checkStorageQuota throws", async () => {
    mockCheckStorageQuota.mockRejectedValue(new Error("Neon timeout"));

    const res = await putOcrBinary({
      tenantId: "ten_1",
      sha256: "aabbccddeeff00112233",
      recordId: "rec_4",
      bytes: new Uint8Array([1, 2, 3]),
      mimeType: "image/jpeg",
    });

    expect(res).toEqual({
      mediaAssetId: null,
      storageId: null,
      r2Key: null,
      skippedReason: "storage_error",
    });
    expect(mockPutObjectToDefault).not.toHaveBeenCalled();
  });

  it("getOcrBinary supports string key fallback and object ref via MediaAsset", async () => {
    mockGetObjectByStorage.mockResolvedValue({
      data: new Uint8Array([9, 8, 7]),
      contentType: "image/png",
      contentLength: 3,
    });

    // Plain string key with no MediaAsset row -> falls back to SYSTEM_R2_STORAGE_ID
    const fetched = await getOcrBinary("ten_1/ocr/2026-12/abc-1.png");
    expect(mockGetObjectByStorage).toHaveBeenCalledWith(
      SYSTEM_R2_STORAGE_ID,
      "ten_1/ocr/2026-12/abc-1.png",
    );
    expect(fetched?.contentType).toBe("image/png");
    expect(Array.from(fetched?.data ?? [])).toEqual([9, 8, 7]);

    // Object ref with mediaAssetId -> resolves via getMediaAssetById
    mockGetMediaAssetById.mockResolvedValueOnce({
      id: "asset-ocr-9",
      storageId: "s3-prov-9",
      objectKey: "tenants/ten_1/ocr/2026-12/xyz-9.png",
      r2Key: "tenants/ten_1/ocr/2026-12/xyz-9.png",
    });
    await getOcrBinary({ mediaAssetId: "asset-ocr-9" });
    expect(mockGetObjectByStorage).toHaveBeenLastCalledWith(
      "s3-prov-9",
      "tenants/ten_1/ocr/2026-12/xyz-9.png",
    );

    mockGetObjectByStorage.mockResolvedValueOnce(null);
    expect(await getOcrBinary("missing")).toBeNull();
  });

  it("deleteOcrBinary supports string key and object ref via StorageRouter", async () => {
    mockDeleteObjectByStorage.mockResolvedValue(undefined);

    await deleteOcrBinary("ten_1/ocr/2026-12/abc-1.png");
    expect(mockDeleteObjectByStorage).toHaveBeenCalledWith(
      SYSTEM_R2_STORAGE_ID,
      "ten_1/ocr/2026-12/abc-1.png",
    );

    await deleteOcrBinary({
      storageId: "s3-prov-2",
      r2Key: "tenants/ten_1/ocr/2026-12/abc-2.png",
    });
    expect(mockDeleteObjectByStorage).toHaveBeenLastCalledWith(
      "s3-prov-2",
      "tenants/ten_1/ocr/2026-12/abc-2.png",
    );
  });
});
