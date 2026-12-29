import { describe, it, expect, vi, beforeEach } from "vitest";
import { GET, PATCH, POST } from "./route";
import { DELETE } from "./[id]/route";
import { auth } from "@/lib/auth";
import {
  cleanupOldMedia,
  deleteMediaAsset,
  getStorageAutoCleanup,
  getStorageQuota,
  listMediaAssets,
  maybeRunAutoCleanup,
  setStorageAutoCleanup,
} from "@/lib/storage";

vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/storage", () => ({
  getStorageQuota: vi.fn(),
  listMediaAssets: vi.fn(),
  getStorageAutoCleanup: vi.fn(),
  setStorageAutoCleanup: vi.fn(),
  maybeRunAutoCleanup: vi.fn(),
  cleanupOldMedia: vi.fn(),
  deleteMediaAsset: vi.fn(),
}));

const MEMBER_OP1 = {
  user: { id: "u-op1", tenantId: "t1", role: "member", name: "OP1" },
} as never;

const quota = {
  planMb: 1024,
  addonMb: 0,
  limitMb: 1024,
  usedBytes: 1024,
  usedMb: 0,
  remainingBytes: 1024 * 1024 - 1024,
  percent: 0,
};

describe("/api/storage — akses operator (member)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(auth).mockResolvedValue(MEMBER_OP1);
    vi.mocked(maybeRunAutoCleanup).mockResolvedValue(undefined);
    vi.mocked(getStorageQuota).mockResolvedValue(quota);
    vi.mocked(listMediaAssets).mockResolvedValue([]);
    vi.mocked(getStorageAutoCleanup).mockResolvedValue(false);
    vi.mocked(setStorageAutoCleanup).mockResolvedValue(undefined);
    vi.mocked(cleanupOldMedia).mockResolvedValue({ deletedCount: 0, freedBytes: 0 });
    vi.mocked(deleteMediaAsset).mockResolvedValue({
      ok: true,
      asset: {
        id: "asset-1",
        tenantId: "t1",
        r2Key: "k",
        storageId: "sys-r2",
        objectKey: "k",
        legacyKey: null,
        sha256: null,
        sourceMessageId: null,
        mediaUrl: "/api/media/a/asset-1",
        filename: "a.png",
        mimeType: "image/png",
        sizeBytes: 10,
        conversationId: null,
        uploadedByUserId: "u-op1",
        source: "inbox",
        createdAt: "2026-12-01T00:00:00.000Z",
      },
    });
  });

  it("member dapat melihat kuota & daftar media tenant-nya tanpa membocorkan storageId/objectKey/legacyKey", async () => {
    vi.mocked(listMediaAssets).mockResolvedValueOnce([
      {
        id: "asset-1",
        tenantId: "t1",
        r2Key: "tenants/t1/inbox/a.png",
        storageId: "internal-storage-id",
        objectKey: "internal/object/key",
        legacyKey: "internal/legacy/key",
        sha256: null,
        sourceMessageId: null,
        mediaUrl: "/api/media/a/asset-1",
        filename: "a.png",
        mimeType: "image/png",
        sizeBytes: 10,
        conversationId: null,
        uploadedByUserId: "u-op1",
        source: "inbox",
        createdAt: "2026-12-01T00:00:00.000Z",
      },
    ]);
    const res = await GET(new Request("http://localhost/api/storage?sort=largest"));
    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      ok: boolean;
      data: {
        quota: { limitMb: number };
        assets: Array<Record<string, unknown>>;
      };
    };
    expect(json.ok).toBe(true);
    expect(json.data.quota.limitMb).toBe(1024);
    expect(json.data.assets[0]?.id).toBe("asset-1");
    expect(json.data.assets[0]?.storageId).toBeUndefined();
    expect(json.data.assets[0]?.objectKey).toBeUndefined();
    expect(json.data.assets[0]?.legacyKey).toBeUndefined();
    expect(listMediaAssets).toHaveBeenCalledWith("t1", { limit: 500, sort: "largest" });
  });

  it("member dapat mengubah auto-cleanup", async () => {
    const res = await PATCH(
      new Request("http://localhost/api/storage", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ autoCleanup: true }),
      }),
    );
    expect(res.status).toBe(200);
    expect(setStorageAutoCleanup).toHaveBeenCalledWith("t1", true);
  });

  it("member dapat menjalankan cleanup manual", async () => {
    const res = await POST(
      new Request("http://localhost/api/storage", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "cleanup", olderThanDays: 90 }),
      }),
    );
    expect(res.status).toBe(200);
    expect(cleanupOldMedia).toHaveBeenCalledWith("t1", 90);
  });

  it("member dapat menghapus media tenant-nya", async () => {
    const res = await DELETE(new Request("http://localhost/api/storage/asset-1", { method: "DELETE" }), {
      params: Promise.resolve({ id: "asset-1" }),
    });
    expect(res.status).toBe(200);
    expect(deleteMediaAsset).toHaveBeenCalledWith("t1", "asset-1");
  });

  it("tanpa sesi tetap 401", async () => {
    vi.mocked(auth).mockResolvedValue(null as never);
    const res = await GET(new Request("http://localhost/api/storage"));
    expect(res.status).toBe(401);
  });
});
