import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "./route";
import { resolveMediaAssetByKey } from "@/lib/storage";
import { getObjectByStorage } from "@/lib/storage/router";
import { getMediaObject } from "@/lib/r2";

vi.mock("@/lib/storage", () => ({
  resolveMediaAssetByKey: vi.fn(),
}));

vi.mock("@/lib/storage/router", () => ({
  getObjectByStorage: vi.fn(),
}));

vi.mock("@/lib/r2", () => ({
  getMediaObject: vi.fn(),
}));

const SAMPLE_ASSET = {
  id: "0194b1e0-1234-7abc-8def-0123456789ab",
  tenantId: "t1",
  r2Key: "tenants/t1/inbox/whatsapp/andi/2026-12/asset-foto.jpg",
  storageId: "s3-secondary",
  objectKey: "tenants/t1/inbox/whatsapp/andi/2026-12/asset-foto.jpg",
  legacyKey: "inbox/t1/legacy-foto.jpg",
  sha256: null,
  sourceMessageId: null,
  mediaUrl: "/api/media/a/0194b1e0-1234-7abc-8def-0123456789ab",
  filename: "foto.jpg",
  mimeType: "image/jpeg",
  sizeBytes: 3,
  conversationId: null,
  uploadedByUserId: null,
  source: "inbox",
  createdAt: "2026-12-29T00:00:00.000Z",
};

describe("GET /api/media/[...key]", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("resolves legacyKey via MediaAsset and serves from getObjectByStorage without R2 fallback", async () => {
    vi.mocked(resolveMediaAssetByKey).mockResolvedValue(SAMPLE_ASSET);
    vi.mocked(getObjectByStorage).mockResolvedValue({
      data: new Uint8Array([1, 2, 3]),
      contentType: "image/jpeg",
      contentLength: 3,
    });

    const res = await GET(
      new Request("http://localhost/api/media/inbox/t1/legacy-foto.jpg"),
      { params: Promise.resolve({ key: ["inbox", "t1", "legacy-foto.jpg"] }) },
    );

    expect(res.status).toBe(200);
    expect(resolveMediaAssetByKey).toHaveBeenCalledWith(
      "inbox/t1/legacy-foto.jpg",
    );
    expect(getObjectByStorage).toHaveBeenCalledWith(
      "s3-secondary",
      SAMPLE_ASSET.objectKey,
    );
    expect(getMediaObject).not.toHaveBeenCalled();

    expect(res.headers.get("content-type")).toBe("image/jpeg");
    expect(res.headers.get("cache-control")).toBe(
      "public, max-age=31536000, immutable",
    );
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(Array.from(new Uint8Array(await res.arrayBuffer()))).toEqual([
      1, 2, 3,
    ]);
  });

  it("returns 404 without falling back to R2 when DB row exists but object is missing", async () => {
    vi.mocked(resolveMediaAssetByKey).mockResolvedValue(SAMPLE_ASSET);
    vi.mocked(getObjectByStorage).mockResolvedValue(null);

    const res = await GET(
      new Request("http://localhost/api/media/inbox/t1/legacy-foto.jpg"),
      { params: Promise.resolve({ key: ["inbox", "t1", "legacy-foto.jpg"] }) },
    );

    expect(res.status).toBe(404);
    expect(getMediaObject).not.toHaveBeenCalled();
  });

  it("falls back to getMediaObject only when no MediaAsset row exists", async () => {
    vi.mocked(resolveMediaAssetByKey).mockResolvedValue(null);
    vi.mocked(getMediaObject).mockResolvedValue({
      data: new Uint8Array([9, 8, 7]).buffer,
      contentType: "image/webp",
    });

    const res = await GET(
      new Request("http://localhost/api/media/legacy/old-photo.webp"),
      { params: Promise.resolve({ key: ["legacy", "old-photo.webp"] }) },
    );

    expect(res.status).toBe(200);
    expect(resolveMediaAssetByKey).toHaveBeenCalledWith("legacy/old-photo.webp");
    expect(getObjectByStorage).not.toHaveBeenCalled();
    expect(getMediaObject).toHaveBeenCalledWith("legacy/old-photo.webp");
    expect(res.headers.get("content-type")).toBe("image/webp");
    expect(Array.from(new Uint8Array(await res.arrayBuffer()))).toEqual([
      9, 8, 7,
    ]);
  });

  it("returns 404 when neither MediaAsset nor R2 object exists", async () => {
    vi.mocked(resolveMediaAssetByKey).mockResolvedValue(null);
    vi.mocked(getMediaObject).mockResolvedValue(null);

    const res = await GET(
      new Request("http://localhost/api/media/legacy/missing.png"),
      { params: Promise.resolve({ key: ["legacy", "missing.png"] }) },
    );

    expect(res.status).toBe(404);
  });

  it.each([
    [["..", "secret.txt"]],
    [[]],
    [["a", "", "b"]],
    [[".", "file.png"]],
  ])("returns 404 for invalid key segments %j", async (segments) => {
    const res = await GET(
      new Request("http://localhost/api/media/invalid"),
      { params: Promise.resolve({ key: segments }) },
    );

    expect(res.status).toBe(404);
    expect(resolveMediaAssetByKey).not.toHaveBeenCalled();
    expect(getMediaObject).not.toHaveBeenCalled();
  });

  it("sanitizes ?download=1&filename=... header", async () => {
    vi.mocked(resolveMediaAssetByKey).mockResolvedValue(null);
    vi.mocked(getMediaObject).mockResolvedValue({
      data: new Uint8Array([4, 5]).buffer,
      contentType: "application/pdf",
    });

    const res = await GET(
      new Request(
        "http://localhost/api/media/legacy/doc.pdf?download=1&filename=bad%0d%0aheader.pdf",
      ),
      { params: Promise.resolve({ key: ["legacy", "doc.pdf"] }) },
    );

    expect(res.status).toBe(200);
    const cd = res.headers.get("content-disposition");
    expect(cd).toMatch(/^attachment; filename="[^"\r\n/\\;]+"$/);
  });
});
