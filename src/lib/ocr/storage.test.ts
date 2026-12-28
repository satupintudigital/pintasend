import { beforeEach, describe, expect, it, vi } from "vitest";

const mockPutMediaObject = vi.hoisted(() => vi.fn());
const mockGetMediaObject = vi.hoisted(() => vi.fn());
const mockDeleteMediaObject = vi.hoisted(() => vi.fn());
const mockCheckStorageQuota = vi.hoisted(() => vi.fn());
const mockRecordMediaAsset = vi.hoisted(() => vi.fn());

vi.mock("@/lib/r2", () => ({
  putMediaObject: mockPutMediaObject,
  getMediaObject: mockGetMediaObject,
  deleteMediaObject: mockDeleteMediaObject,
}));

vi.mock("@/lib/storage", () => ({
  checkStorageQuota: mockCheckStorageQuota,
  recordMediaAsset: mockRecordMediaAsset,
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
    mockPutMediaObject.mockResolvedValue(undefined);
    mockRecordMediaAsset.mockResolvedValue(undefined);
  });

  it("buildOcrStorageKey formats <tenantId>/ocr/<YYYY-MM>/<sha12>-<id>.<ext>", () => {
    const fixedDate = new Date("2026-12-28T10:00:00.000Z");
    const key = buildOcrStorageKey(
      "ten_abc",
      "abcdef1234567890fedcba",
      "rec_01",
      "image/png",
      fixedDate,
    );
    expect(key).toBe("ten_abc/ocr/2026-12/abcdef123456-rec_01.png");

    const heicKey = buildOcrStorageKey(
      "ten_abc",
      "1122334455667788",
      "rec_02",
      "image/heic",
      fixedDate,
    );
    expect(heicKey).toBe("ten_abc/ocr/2026-12/112233445566-rec_02.heic");
  });

  it("putOcrBinary saves object and records media asset with source='ocr' when quota is OK", async () => {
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
      r2Key: "ten_1/ocr/2026-12/aabbccddeeff-rec_1.jpg",
      skippedReason: null,
    });
    expect(mockCheckStorageQuota).toHaveBeenCalledWith("ten_1", bytes.byteLength);
    expect(mockPutMediaObject).toHaveBeenCalledWith(
      "ten_1/ocr/2026-12/aabbccddeeff-rec_1.jpg",
      bytes,
      "image/jpeg",
    );
    expect(mockRecordMediaAsset).toHaveBeenCalledWith({
      tenantId: "ten_1",
      r2Key: "ten_1/ocr/2026-12/aabbccddeeff-rec_1.jpg",
      filename: "aabbccddeeff-rec_1.jpg",
      mimeType: "image/jpeg",
      sizeBytes: bytes.byteLength,
      conversationId: "conv_1",
      source: "ocr",
    });
  });

  it("putOcrBinary skips upload with quota_exceeded without calling putMediaObject", async () => {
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

    expect(res).toEqual({ r2Key: null, skippedReason: "quota_exceeded" });
    expect(mockPutMediaObject).not.toHaveBeenCalled();
    expect(mockRecordMediaAsset).not.toHaveBeenCalled();
  });

  it("putOcrBinary returns storage_error when putMediaObject throws", async () => {
    mockPutMediaObject.mockRejectedValue(new Error("R2 unavailable"));

    const res = await putOcrBinary({
      tenantId: "ten_1",
      sha256: "aabbccddeeff00112233",
      recordId: "rec_3",
      bytes: new Uint8Array([1, 2, 3]),
      mimeType: "image/webp",
    });

    expect(res).toEqual({ r2Key: null, skippedReason: "storage_error" });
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

    expect(res).toEqual({ r2Key: null, skippedReason: "storage_error" });
    expect(mockPutMediaObject).not.toHaveBeenCalled();
  });

  it("getOcrBinary and deleteOcrBinary delegate cleanly to R2 helpers", async () => {
    mockGetMediaObject.mockResolvedValue({
      data: new Uint8Array([9, 8, 7]).buffer,
      contentType: "image/png",
    });
    const fetched = await getOcrBinary("ten_1/ocr/2026-12/abc-1.png");
    expect(fetched?.contentType).toBe("image/png");
    expect(Array.from(fetched?.data ?? [])).toEqual([9, 8, 7]);

    mockGetMediaObject.mockResolvedValue(null);
    expect(await getOcrBinary("missing")).toBeNull();

    mockDeleteMediaObject.mockResolvedValue(undefined);
    await deleteOcrBinary("ten_1/ocr/2026-12/abc-1.png");
    expect(mockDeleteMediaObject).toHaveBeenCalledWith("ten_1/ocr/2026-12/abc-1.png");
  });
});
