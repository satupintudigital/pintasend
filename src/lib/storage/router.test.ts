import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockQuery,
  mockQueryOne,
  mockKvGetRaw,
  mockKvPutRaw,
  mockKvDelete,
  mockPutMediaObject,
  mockGetMediaObject,
  mockDeleteMediaObject,
  mockS3PutObject,
  mockS3GetObject,
  mockS3HeadObject,
  mockS3DeleteObject,
  mockEncryptStorageSecret,
  mockDecryptStorageSecret,
} = vi.hoisted(() => ({
  mockQuery: vi.fn(),
  mockQueryOne: vi.fn(),
  mockKvGetRaw: vi.fn(),
  mockKvPutRaw: vi.fn(),
  mockKvDelete: vi.fn(),
  mockPutMediaObject: vi.fn(),
  mockGetMediaObject: vi.fn(),
  mockDeleteMediaObject: vi.fn(),
  mockS3PutObject: vi.fn(),
  mockS3GetObject: vi.fn(),
  mockS3HeadObject: vi.fn(),
  mockS3DeleteObject: vi.fn(),
  mockEncryptStorageSecret: vi.fn(),
  mockDecryptStorageSecret: vi.fn(),
}));

vi.mock("@/lib/db", () => ({
  query: (...args: unknown[]) => mockQuery(...args),
  queryOne: (...args: unknown[]) => mockQueryOne(...args),
}));

vi.mock("@/lib/cache/kv", () => ({
  kvGetRaw: (...args: unknown[]) => mockKvGetRaw(...args),
  kvPutRaw: (...args: unknown[]) => mockKvPutRaw(...args),
  kvDelete: (...args: unknown[]) => mockKvDelete(...args),
}));

vi.mock("@/lib/r2", () => ({
  putMediaObject: (...args: unknown[]) => mockPutMediaObject(...args),
  getMediaObject: (...args: unknown[]) => mockGetMediaObject(...args),
  deleteMediaObject: (...args: unknown[]) => mockDeleteMediaObject(...args),
}));

vi.mock("./crypto", async () => {
  const actual = await vi.importActual<typeof import("./crypto")>("./crypto");
  return {
    ...actual,
    encryptStorageSecret: (...args: unknown[]) => mockEncryptStorageSecret(...args),
    decryptStorageSecret: (...args: unknown[]) => mockDecryptStorageSecret(...args),
  };
});

vi.mock("./s3Client", async () => {
  const actual = await vi.importActual<typeof import("./s3Client")>("./s3Client");
  return {
    ...actual,
    s3PutObject: (...args: unknown[]) => mockS3PutObject(...args),
    s3GetObject: (...args: unknown[]) => mockS3GetObject(...args),
    s3HeadObject: (...args: unknown[]) => mockS3HeadObject(...args),
    s3DeleteObject: (...args: unknown[]) => mockS3DeleteObject(...args),
  };
});

import {
  deleteStorageProvider,
  invalidateStorageProviderCache,
  setDefaultStorageProvider,
  SYSTEM_R2_SLUG,
  SYSTEM_R2_STORAGE_ID,
  toPublicStorageProvider,
  type StorageProviderRecord,
} from "./providers";
import {
  deleteObjectByStorage,
  getObjectByStorage,
  headObjectByStorage,
  putObjectToDefault,
  testProviderConnection,
} from "./router";
import { sha256Hex } from "./s3Client";

const R2_RECORD: StorageProviderRecord = {
  id: SYSTEM_R2_STORAGE_ID,
  slug: SYSTEM_R2_SLUG,
  name: "Cloudflare R2 (PINTSEND_MEDIA)",
  kind: "r2_binding",
  isSystem: true,
  isDefault: false,
  isActive: true,
  endpoint: null,
  region: "auto",
  bucket: null,
  keyPrefix: null,
  forcePathStyle: true,
  accessKeyId: null,
  secretAccessKeyEnc: null,
  lastTestStatus: null,
  lastTestAt: null,
  lastTestError: null,
  createdAt: "2026-12-29T00:00:00.000Z",
  updatedAt: "2026-12-29T00:00:00.000Z",
};

const S3_RECORD: StorageProviderRecord = {
  id: "01900000-0000-7000-8000-000000000099",
  slug: "backblaze-b2",
  name: "Backblaze B2",
  kind: "s3_compatible",
  isSystem: false,
  isDefault: true,
  isActive: true,
  endpoint: "https://s3.us-west-004.backblazeb2.com",
  region: "us-west-004",
  bucket: "pintasend-prod",
  keyPrefix: "prod",
  forcePathStyle: true,
  accessKeyId: "004abcdef1234567890",
  secretAccessKeyEnc: "v1:AAAA:BBBB",
  lastTestStatus: null,
  lastTestAt: null,
  lastTestError: null,
  createdAt: "2026-12-29T00:00:00.000Z",
  updatedAt: "2026-12-29T00:00:00.000Z",
};

describe("StorageProvider registry & StorageRouter", () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    mockKvGetRaw.mockResolvedValue(null);
    mockKvPutRaw.mockResolvedValue(undefined);
    mockKvDelete.mockResolvedValue(undefined);
    mockDecryptStorageSecret.mockResolvedValue("SUPER_SECRET_VALUE");
    mockEncryptStorageSecret.mockResolvedValue("v1:NEWIV:NEWCT");
    await invalidateStorageProviderCache();
  });

  it("toPublicStorageProvider never exposes secretAccessKeyEnc or raw accessKeyId", () => {
    const pub = toPublicStorageProvider(S3_RECORD, {
      assetCount: 42,
      totalBytes: 123456,
    });

    expect("secretAccessKeyEnc" in pub).toBe(false);
    expect("accessKeyId" in pub).toBe(false);
    expect(pub.hasSecret).toBe(true);
    expect(pub.accessKeyIdMasked).toBe("004a****7890");
    expect(pub.assetCount).toBe(42);
    expect(pub.totalBytes).toBe(123456);
    expect(JSON.stringify(pub)).not.toContain("v1:AAAA:BBBB");
    expect(JSON.stringify(pub)).not.toContain("004abcdef1234567890");
  });

  it("putObjectToDefault writes to s3_compatible default provider and returns digest metadata", async () => {
    mockQuery.mockResolvedValueOnce([R2_RECORD, S3_RECORD]);
    const payload = new TextEncoder().encode("hello multi-provider");
    const expectedSha = await sha256Hex(payload);
    mockS3PutObject.mockResolvedValueOnce({ etag: '"etag-1"', sha256: expectedSha });

    const res = await putObjectToDefault({
      objectKey: "tenants/t1/inbox/whatsapp/budi/2026-12/asset1-foto.jpg",
      data: payload,
      contentType: "image/jpeg",
    });

    expect(res).toEqual({
      storageId: S3_RECORD.id,
      objectKey: "tenants/t1/inbox/whatsapp/budi/2026-12/asset1-foto.jpg",
      sizeBytes: payload.byteLength,
      sha256: expectedSha,
    });
    expect(mockS3PutObject).toHaveBeenCalledWith(
      expect.objectContaining({
        endpoint: S3_RECORD.endpoint,
        region: S3_RECORD.region,
        bucket: S3_RECORD.bucket,
        keyPrefix: S3_RECORD.keyPrefix,
        forcePathStyle: true,
        accessKeyId: S3_RECORD.accessKeyId,
        secretAccessKey: "SUPER_SECRET_VALUE",
      }),
      "tenants/t1/inbox/whatsapp/budi/2026-12/asset1-foto.jpg",
      payload,
      "image/jpeg",
    );
    expect(mockPutMediaObject).not.toHaveBeenCalled();
  });

  it("putObjectToDefault falls back to SYSTEM_R2_STORAGE_ID when DB has no default row", async () => {
    mockQuery.mockResolvedValueOnce([
      { ...R2_RECORD, isDefault: false },
    ]);
    mockPutMediaObject.mockResolvedValueOnce(undefined);
    const payload = new TextEncoder().encode("fallback-r2");
    const expectedSha = await sha256Hex(payload);

    const res = await putObjectToDefault({
      objectKey: "tenants/t1/ocr/2026-12/abcdef123456-rec1.png",
      data: payload,
      contentType: "image/png",
    });

    expect(res.storageId).toBe(SYSTEM_R2_STORAGE_ID);
    expect(res.sha256).toBe(expectedSha);
    expect(res.sizeBytes).toBe(payload.byteLength);
    expect(mockPutMediaObject).toHaveBeenCalledWith(
      "tenants/t1/ocr/2026-12/abcdef123456-rec1.png",
      payload,
      "image/png",
    );
  });

  it("putObjectToDefault falls back to SYSTEM_R2_STORAGE_ID when DB throws", async () => {
    mockQuery.mockRejectedValueOnce(new Error("DB temporarily unreachable"));
    mockPutMediaObject.mockResolvedValueOnce(undefined);
    const payload = new Uint8Array([1, 2, 3, 4]);

    const res = await putObjectToDefault({
      objectKey: "tenants/t1/send/2026-12/a1-doc.pdf",
      data: payload,
      contentType: "application/pdf",
    });

    expect(res.storageId).toBe(SYSTEM_R2_STORAGE_ID);
    expect(mockPutMediaObject).toHaveBeenCalledTimes(1);
  });

  it("getObjectByStorage reads seamlessly from a non-default inactive provider", async () => {
    const inactiveS3: StorageProviderRecord = {
      ...S3_RECORD,
      isDefault: false,
      isActive: false,
    };
    const data = new TextEncoder().encode("historical-file");
    mockQuery.mockResolvedValueOnce([R2_RECORD, inactiveS3]);
    mockS3GetObject.mockResolvedValueOnce({
      data,
      contentType: "text/plain",
      contentLength: data.byteLength,
      etag: '"e1"',
    });

    const res = await getObjectByStorage(
      inactiveS3.id,
      "tenants/t1/attachments/2026-11/old.txt",
    );

    expect(res).not.toBeNull();
    expect(res?.contentType).toBe("text/plain");
    expect(res?.contentLength).toBe(data.byteLength);
    expect(new TextDecoder().decode(res?.data)).toBe("historical-file");
  });

  it("headObjectByStorage and deleteObjectByStorage dispatch to both r2_binding and s3_compatible", async () => {
    mockQuery.mockResolvedValueOnce([R2_RECORD, S3_RECORD]);

    const r2Bytes = new TextEncoder().encode("r2-body");
    mockGetMediaObject.mockResolvedValueOnce({
      data: r2Bytes.buffer.slice(r2Bytes.byteOffset, r2Bytes.byteOffset + r2Bytes.byteLength),
      contentType: "image/webp",
    });
    mockDeleteMediaObject.mockResolvedValueOnce(undefined);

    const r2Head = await headObjectByStorage(SYSTEM_R2_STORAGE_ID, "tenants/t1/a.webp");
    expect(r2Head).toEqual({ contentLength: r2Bytes.byteLength, contentType: "image/webp" });

    await deleteObjectByStorage(SYSTEM_R2_STORAGE_ID, "tenants/t1/a.webp");
    expect(mockDeleteMediaObject).toHaveBeenCalledWith("tenants/t1/a.webp");

    mockS3HeadObject.mockResolvedValueOnce({
      contentLength: 555,
      contentType: "application/pdf",
      etag: '"s3e"',
    });
    mockS3DeleteObject.mockResolvedValueOnce(undefined);

    const s3Head = await headObjectByStorage(S3_RECORD.id, "tenants/t1/b.pdf");
    expect(s3Head).toEqual({ contentLength: 555, contentType: "application/pdf" });

    await deleteObjectByStorage(S3_RECORD.id, "tenants/t1/b.pdf");
    expect(mockS3DeleteObject).toHaveBeenCalledWith(
      expect.objectContaining({ bucket: S3_RECORD.bucket }),
      "tenants/t1/b.pdf",
    );
  });

  it("testProviderConnection runs PUT -> HEAD -> GET (byte verify) -> DELETE and records ok status", async () => {
    let writtenBytes: Uint8Array = new Uint8Array();
    let writtenKey = "";
    mockS3PutObject.mockImplementationOnce(async (_cfg, key, data) => {
      writtenKey = key;
      writtenBytes = new Uint8Array(data);
      return { etag: '"hc"', sha256: await sha256Hex(data) };
    });
    mockS3HeadObject.mockImplementationOnce(async (_cfg, key) => {
      expect(key).toBe(writtenKey);
      return { contentLength: writtenBytes.byteLength, contentType: "text/plain", etag: '"hc"' };
    });
    mockS3GetObject.mockImplementationOnce(async (_cfg, key) => {
      expect(key).toBe(writtenKey);
      return {
        data: writtenBytes,
        contentType: "text/plain",
        contentLength: writtenBytes.byteLength,
        etag: '"hc"',
      };
    });
    mockS3DeleteObject.mockResolvedValueOnce(undefined);
    mockQuery.mockResolvedValueOnce([]);

    const result = await testProviderConnection(S3_RECORD);

    expect(result.ok).toBe(true);
    expect(writtenKey).toMatch(/^_pintasend_healthcheck\/[0-9a-f-]{36}\.txt$/);
    expect(mockS3PutObject).toHaveBeenCalledTimes(1);
    expect(mockS3HeadObject).toHaveBeenCalledTimes(1);
    expect(mockS3GetObject).toHaveBeenCalledTimes(1);
    expect(mockS3DeleteObject).toHaveBeenCalledWith(
      expect.anything(),
      writtenKey,
    );
    expect(mockQuery).toHaveBeenCalledWith(
      expect.stringContaining('UPDATE "StorageProvider"'),
      [S3_RECORD.id, "ok", null],
    );
    expect(mockKvDelete).toHaveBeenCalledWith("platform:storage:providers:v1");
  });

  it("testProviderConnection records error when GET bytes do not match", async () => {
    mockS3PutObject.mockResolvedValueOnce({ etag: '"hc"', sha256: "abc" });
    mockS3HeadObject.mockResolvedValueOnce({ contentLength: 10, contentType: "text/plain", etag: '"hc"' });
    mockS3GetObject.mockResolvedValueOnce({
      data: new TextEncoder().encode("corrupted"),
      contentType: "text/plain",
      contentLength: 9,
      etag: '"hc"',
    });
    mockS3DeleteObject.mockResolvedValueOnce(undefined);
    mockQuery.mockResolvedValueOnce([]);

    const result = await testProviderConnection(S3_RECORD);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.toLowerCase()).toContain("tidak cocok");
    }
    expect(mockS3DeleteObject).toHaveBeenCalledTimes(1);
    expect(mockQuery).toHaveBeenCalledWith(
      expect.stringContaining('UPDATE "StorageProvider"'),
      [S3_RECORD.id, "error", expect.any(String)],
    );
  });

  it("setDefaultStorageProvider clears old default, sets new default, and invalidates cache", async () => {
    const newDefault = { ...R2_RECORD, isDefault: true };
    mockQueryOne
      .mockResolvedValueOnce(R2_RECORD) // lookup target
      .mockResolvedValueOnce(S3_RECORD) // lookup current default
      .mockResolvedValueOnce(newDefault); // UPDATE target RETURNING *
    mockQuery.mockResolvedValueOnce([]); // UPDATE old default to false

    const res = await setDefaultStorageProvider(R2_RECORD.id);

    expect(res.id).toBe(R2_RECORD.id);
    expect(res.isDefault).toBe(true);
    expect(mockQuery).toHaveBeenCalledWith(
      expect.stringContaining('"isDefault" = false'),
      [R2_RECORD.id],
    );
    expect(mockQueryOne).toHaveBeenLastCalledWith(
      expect.stringContaining('"isDefault" = true'),
      [R2_RECORD.id],
    );
    expect(mockKvDelete).toHaveBeenCalledWith("platform:storage:providers:v1");
  });

  it("deleteStorageProvider returns 409 for isSystem, isDefault, or assetCount > 0", async () => {
    mockQueryOne.mockResolvedValueOnce({ ...R2_RECORD, isDefault: false });
    expect(await deleteStorageProvider(R2_RECORD.id)).toEqual(
      expect.objectContaining({ ok: false, status: 409 }),
    );

    mockQueryOne.mockResolvedValueOnce({ ...S3_RECORD, isSystem: false, isDefault: true });
    expect(await deleteStorageProvider(S3_RECORD.id)).toEqual(
      expect.objectContaining({ ok: false, status: 409 }),
    );

    mockQueryOne
      .mockResolvedValueOnce({ ...S3_RECORD, isSystem: false, isDefault: false })
      .mockResolvedValueOnce({ cnt: 3 });
    expect(await deleteStorageProvider(S3_RECORD.id)).toEqual(
      expect.objectContaining({ ok: false, status: 409 }),
    );
  });
});
