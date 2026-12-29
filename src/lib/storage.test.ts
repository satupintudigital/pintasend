import { describe, it, expect, vi, beforeEach } from "vitest";
import { query, queryOne } from "@/lib/db";
import { queryChatD1, getChatD1 } from "@/lib/d1Chat";
import { kvDelete, kvGetRaw, kvPutRaw } from "@/lib/cache/kv";
import { deleteObjectByStorage } from "@/lib/storage/router";
import { SYSTEM_R2_STORAGE_ID } from "@/lib/storage/providers";
import {
  checkStorageQuota,
  cleanupOldMedia,
  deleteMediaAsset,
  findMediaAssetBySourceMessage,
  getMediaAssetById,
  getStorageQuota,
  maybeRunAutoCleanup,
  recordMediaAsset,
  resolveMediaAssetByKey,
  setStorageAutoCleanup,
} from "./storage";

vi.mock("@/lib/db", () => ({ query: vi.fn(), queryOne: vi.fn() }));
vi.mock("@/lib/d1Chat", () => ({ getChatD1: vi.fn(), queryChatD1: vi.fn() }));
vi.mock("@/lib/storage/router", () => ({ deleteObjectByStorage: vi.fn() }));
vi.mock("@/lib/cache/kv", () => ({
  kvGetRaw: vi.fn(),
  kvPutRaw: vi.fn(),
  kvDelete: vi.fn(),
}));
vi.mock("@/lib/uuidv7", () => ({ uuidv7: () => "uuid-test-1" }));

const MB = 1024 * 1024;

const baseAsset = {
  id: "asset-1",
  tenantId: "t1",
  r2Key: "t1/inbox/file.png",
  storageId: SYSTEM_R2_STORAGE_ID,
  objectKey: "tenants/t1/inbox/whatsapp/budi/2026-01/asset-1-file.png",
  legacyKey: "t1/inbox/file.png",
  sha256: "abc123",
  sourceMessageId: "wamid-1",
  filename: "file.png",
  mimeType: "image/png",
  sizeBytes: 2048,
  conversationId: null,
  uploadedByUserId: "u1",
  source: "inbox",
  createdAt: new Date("2026-01-01T00:00:00Z"),
};

describe("storage quota & cleanup", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getChatD1).mockResolvedValue(null);
    vi.mocked(queryChatD1).mockResolvedValue([]);
    vi.mocked(deleteObjectByStorage).mockResolvedValue(undefined);
    vi.mocked(kvPutRaw).mockResolvedValue(undefined);
    vi.mocked(kvDelete).mockResolvedValue(undefined);
  });

  it("getStorageQuota menambahkan paket + addon Extra Storage dan menghitung pemakaian", async () => {
    vi.mocked(queryOne).mockResolvedValueOnce({
      planMb: 1024,
      used: String(512 * MB),
      addons: ["extra_storage_5gb", "random_delay"],
    });

    const quota = await getStorageQuota("t1");
    expect(queryOne).toHaveBeenCalledTimes(1);
    expect(quota.planMb).toBe(1024);
    expect(quota.addonMb).toBe(5120);
    expect(quota.limitMb).toBe(6144);
    expect(quota.usedBytes).toBe(512 * MB);
    expect(quota.usedMb).toBe(512);
    expect(quota.percent).toBeCloseTo(8.3, 1);
  });

  it("getStorageQuota fallback 1024 MB bila tenant tanpa plan", async () => {
    vi.mocked(queryOne).mockResolvedValueOnce({ planMb: null, used: 0, addons: [] });
    const quota = await getStorageQuota("t1");
    expect(queryOne).toHaveBeenCalledTimes(1);
    expect(quota.limitMb).toBe(1024);
    expect(quota.usedBytes).toBe(0);
  });

  it("checkStorageQuota menolak 413 jika upload melewati kuota", async () => {
    vi.mocked(queryOne).mockResolvedValueOnce({
      planMb: 100,
      used: String(100 * MB - 1000),
      addons: [],
    });
    const result = await checkStorageQuota("t1", 2048);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.status).toBe(413);
      expect(result.error).toContain("Kuota penyimpanan penuh");
      expect(result.error).toContain("upgrade");
    }
  });

  it("checkStorageQuota lolos jika masih muat", async () => {
    vi.mocked(queryOne).mockResolvedValueOnce({
      planMb: 100,
      used: String(10 * MB),
      addons: [],
    });
    const result = await checkStorageQuota("t1", 1024);
    expect(result.ok).toBe(true);
  });

  it("recordMediaAsset mengembalikan id, storageId, objectKey, dan mediaUrl", async () => {
    vi.mocked(query).mockResolvedValueOnce([]);
    const res = await recordMediaAsset({
      tenantId: "t1",
      r2Key: "tenants/t1/inbox/a.png",
      storageId: "s3-prov-1",
      objectKey: "tenants/t1/inbox/a.png",
      legacyKey: "t1/inbox/a.png",
      sha256: "deadbeef",
      sourceMessageId: "msg-99",
      filename: "a.png",
      mimeType: "image/png",
      sizeBytes: 1234,
      source: "inbox",
    });

    expect(res).toEqual({
      id: "uuid-test-1",
      storageId: "s3-prov-1",
      objectKey: "tenants/t1/inbox/a.png",
      mediaUrl: "/api/media/a/uuid-test-1",
    });
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining('"storageId"'),
      expect.arrayContaining(["uuid-test-1", "t1", "s3-prov-1", "tenants/t1/inbox/a.png", "deadbeef", "msg-99"]),
    );
  });

  it("getMediaAssetById mengembalikan MediaAssetRow terhidrasi dengan mediaUrl", async () => {
    vi.mocked(queryOne).mockResolvedValueOnce(baseAsset);
    const asset = await getMediaAssetById("asset-1");
    expect(asset?.id).toBe("asset-1");
    expect(asset?.storageId).toBe(SYSTEM_R2_STORAGE_ID);
    expect(asset?.objectKey).toBe(baseAsset.objectKey);
    expect(asset?.mediaUrl).toBe("/api/media/a/asset-1");
  });

  it("findMediaAssetBySourceMessage mencari berdasarkan tenantId dan sourceMessageId", async () => {
    vi.mocked(queryOne).mockResolvedValueOnce(baseAsset);
    const asset = await findMediaAssetBySourceMessage("t1", "wamid-1");
    expect(asset?.sourceMessageId).toBe("wamid-1");
    expect(queryOne).toHaveBeenCalledWith(
      expect.stringContaining('"sourceMessageId" = $2'),
      ["t1", "wamid-1"],
    );
  });

  it("resolveMediaAssetByKey memprioritaskan objectKey -> r2Key -> legacyKey", async () => {
    vi.mocked(queryOne).mockResolvedValueOnce(baseAsset);
    const asset = await resolveMediaAssetByKey("t1/inbox/file.png");
    expect(asset?.id).toBe("asset-1");
    expect(asset?.mediaUrl).toBe("/api/media/a/asset-1");
    const sql = vi.mocked(queryOne).mock.calls[0]?.[0] ?? "";
    expect(sql).toContain('WHEN "objectKey" = $1 THEN 1');
    expect(sql).toContain('WHEN "r2Key" = $1 THEN 2');
    expect(sql).toContain('ELSE 3');
  });

  it("deleteMediaAsset menghapus objek via StorageRouter lalu baris DB", async () => {
    vi.mocked(queryOne).mockResolvedValueOnce(baseAsset);
    vi.mocked(query).mockResolvedValueOnce([]);

    const res = await deleteMediaAsset("t1", "asset-1");
    expect(res.ok).toBe(true);
    expect(deleteObjectByStorage).toHaveBeenCalledWith(
      SYSTEM_R2_STORAGE_ID,
      baseAsset.objectKey,
    );
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining('DELETE FROM "MediaAsset"'),
      ["asset-1", "t1"],
    );
  });

  it("deleteMediaAsset mengembalikan not_found untuk asset tenant lain", async () => {
    vi.mocked(queryOne).mockResolvedValueOnce(undefined);
    const res = await deleteMediaAsset("t1", "nope");
    expect(res).toEqual({ ok: false, reason: "not_found" });
    expect(deleteObjectByStorage).not.toHaveBeenCalled();
  });

  it("cleanupOldMedia menghapus file lama via StorageRouter dan DB", async () => {
    vi.mocked(query)
      .mockResolvedValueOnce([
        baseAsset,
        {
          ...baseAsset,
          id: "asset-2",
          storageId: "s3-prov-2",
          objectKey: "tenants/t1/inbox/k2.png",
          r2Key: "k2",
          sizeBytes: 1024,
        },
      ])
      .mockResolvedValueOnce([]);

    const res = await cleanupOldMedia("t1", 90);
    expect(res).toEqual({ deletedCount: 2, freedBytes: 3072 });
    expect(deleteObjectByStorage).toHaveBeenCalledTimes(2);
    expect(deleteObjectByStorage).toHaveBeenNthCalledWith(
      1,
      SYSTEM_R2_STORAGE_ID,
      baseAsset.objectKey,
    );
    expect(deleteObjectByStorage).toHaveBeenNthCalledWith(
      2,
      "s3-prov-2",
      "tenants/t1/inbox/k2.png",
    );
    expect(query).toHaveBeenLastCalledWith(
      expect.stringContaining('DELETE FROM "MediaAsset"'),
      ["t1", ["asset-1", "asset-2"]],
    );
  });

  it("maybeRunAutoCleanup tidak berjalan bila opsi mati", async () => {
    vi.mocked(kvGetRaw).mockResolvedValueOnce(null);
    await maybeRunAutoCleanup("t1");
    expect(query).not.toHaveBeenCalled();
  });

  it("maybeRunAutoCleanup dibatasi 1x per 24 jam via KV", async () => {
    vi.mocked(kvGetRaw)
      .mockResolvedValueOnce("1")
      .mockResolvedValueOnce(String(Date.now()));
    await maybeRunAutoCleanup("t1");
    expect(query).not.toHaveBeenCalled();
  });

  it("setStorageAutoCleanup menulis/menghapus flag KV", async () => {
    await setStorageAutoCleanup("t1", true);
    expect(kvPutRaw).toHaveBeenCalledWith(
      "tenant:cfg:t1:storage_auto_cleanup",
      "1",
      expect.any(Number),
    );
    await setStorageAutoCleanup("t1", false);
    expect(kvDelete).toHaveBeenCalledWith("tenant:cfg:t1:storage_auto_cleanup");
  });
});
