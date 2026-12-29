import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "./route";
import { getMediaAssetById } from "@/lib/storage";
import { getObjectByStorage } from "@/lib/storage/router";

vi.mock("@/lib/storage", () => ({
  getMediaAssetById: vi.fn(),
}));

vi.mock("@/lib/storage/router", () => ({
  getObjectByStorage: vi.fn(),
}));

const VALID_UUID = "0194b1e0-1234-7abc-8def-0123456789ab";

const SAMPLE_ASSET = {
  id: VALID_UUID,
  tenantId: "tenant-secret-id",
  r2Key: "tenants/tenant-secret-id/inbox/whatsapp/budi/2026-12/0194b1e0-foto.png",
  storageId: "minio-prod-s3",
  objectKey:
    "tenants/tenant-secret-id/inbox/whatsapp/budi/2026-12/0194b1e0-foto.png",
  legacyKey: null,
  sha256: "abc123",
  sourceMessageId: null,
  mediaUrl: `/api/media/a/${VALID_UUID}`,
  filename: "foto-ktp.png",
  mimeType: "image/png",
  sizeBytes: 4,
  conversationId: null,
  uploadedByUserId: null,
  source: "inbox",
  createdAt: "2026-12-29T00:00:00.000Z",
};

describe("GET /api/media/a/[assetId]", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("serves valid UUID from non-default S3 provider without leaking provider details", async () => {
    vi.mocked(getMediaAssetById).mockResolvedValue(SAMPLE_ASSET);
    vi.mocked(getObjectByStorage).mockResolvedValue({
      data: new Uint8Array([137, 80, 78, 71]),
      contentType: "application/octet-stream",
      contentLength: 4,
    });

    const res = await GET(
      new Request(`http://localhost/api/media/a/${VALID_UUID}`),
      { params: Promise.resolve({ assetId: VALID_UUID }) },
    );

    expect(res.status).toBe(200);
    expect(getMediaAssetById).toHaveBeenCalledWith(VALID_UUID);
    expect(getObjectByStorage).toHaveBeenCalledWith(
      "minio-prod-s3",
      SAMPLE_ASSET.objectKey,
    );

    expect(res.headers.get("content-type")).toBe("image/png");
    expect(res.headers.get("cache-control")).toBe(
      "public, max-age=31536000, immutable",
    );
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("content-disposition")).toBeNull();

    const body = new Uint8Array(await res.arrayBuffer());
    expect(Array.from(body)).toEqual([137, 80, 78, 71]);

    const serializedHeaders = Array.from(res.headers.entries())
      .map(([k, v]) => `${k}:${v}`)
      .join("\n")
      .toLowerCase();
    for (const secret of [
      "minio-prod-s3",
      "tenant-secret-id",
      "tenants/",
      "objectkey",
      "storageid",
      "bucket",
      "endpoint",
      "provider",
    ]) {
      expect(serializedHeaders).not.toContain(secret);
    }
  });

  it("sanitizes ?download=1&filename=... against header injection", async () => {
    vi.mocked(getMediaAssetById).mockResolvedValue(SAMPLE_ASSET);
    vi.mocked(getObjectByStorage).mockResolvedValue({
      data: new Uint8Array([1, 2, 3]),
      contentType: "image/png",
      contentLength: 3,
    });

    const res = await GET(
      new Request(
        `http://localhost/api/media/a/${VALID_UUID}?download=1&filename=evil%0d%0aX-Injected:%201%22%3Bpath%2F..%2F%C3%A9.png`,
      ),
      { params: Promise.resolve({ assetId: VALID_UUID }) },
    );

    expect(res.status).toBe(200);
    const cd = res.headers.get("content-disposition");
    expect(cd).toBeTruthy();
    expect(cd).toMatch(/^attachment; filename="[^"\r\n/\\;]+"$/);
  });

  it("uses asset.filename when ?download=1 has no filename param", async () => {
    vi.mocked(getMediaAssetById).mockResolvedValue(SAMPLE_ASSET);
    vi.mocked(getObjectByStorage).mockResolvedValue({
      data: new Uint8Array([1, 2]),
      contentType: "image/png",
      contentLength: 2,
    });

    const res = await GET(
      new Request(`http://localhost/api/media/a/${VALID_UUID}?download=1`),
      { params: Promise.resolve({ assetId: VALID_UUID }) },
    );

    expect(res.status).toBe(200);
    expect(res.headers.get("content-disposition")).toBe(
      'attachment; filename="foto-ktp.png"',
    );
  });

  it.each(["not-a-uuid", "../etc/passwd", "12345", `${VALID_UUID}-extra`])(
    "returns 404 for invalid UUID %s without hitting storage",
    async (badId) => {
      const res = await GET(
        new Request(`http://localhost/api/media/a/${encodeURIComponent(badId)}`),
        { params: Promise.resolve({ assetId: badId }) },
      );

      expect(res.status).toBe(404);
      expect(getMediaAssetById).not.toHaveBeenCalled();
      expect(getObjectByStorage).not.toHaveBeenCalled();
    },
  );

  it("returns 404 when MediaAsset row is missing", async () => {
    vi.mocked(getMediaAssetById).mockResolvedValue(null);

    const res = await GET(
      new Request(`http://localhost/api/media/a/${VALID_UUID}`),
      { params: Promise.resolve({ assetId: VALID_UUID }) },
    );

    expect(res.status).toBe(404);
    expect(getObjectByStorage).not.toHaveBeenCalled();
  });

  it("returns 404 when object is missing in storage provider", async () => {
    vi.mocked(getMediaAssetById).mockResolvedValue(SAMPLE_ASSET);
    vi.mocked(getObjectByStorage).mockResolvedValue(null);

    const res = await GET(
      new Request(`http://localhost/api/media/a/${VALID_UUID}`),
      { params: Promise.resolve({ assetId: VALID_UUID }) },
    );

    expect(res.status).toBe(404);
  });

  it("does not leak provider, endpoint, bucket, objectKey, or tenantId on internal error", async () => {
    vi.mocked(getMediaAssetById).mockResolvedValue(SAMPLE_ASSET);
    vi.mocked(getObjectByStorage).mockRejectedValue(
      new Error(
        `S3 GET https://s3.internal.local/secret-bucket/${SAMPLE_ASSET.objectKey} failed for provider minio-prod-s3`,
      ),
    );

    const res = await GET(
      new Request(`http://localhost/api/media/a/${VALID_UUID}`),
      { params: Promise.resolve({ assetId: VALID_UUID }) },
    );

    expect(res.status).toBe(500);
    const text = (await res.text()).toLowerCase();
    for (const secret of [
      "s3.internal.local",
      "secret-bucket",
      "minio-prod-s3",
      "tenant-secret-id",
      "tenants/",
    ]) {
      expect(text).not.toContain(secret);
    }
  });
});
