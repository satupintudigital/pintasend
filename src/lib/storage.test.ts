import { describe, it, expect, vi, beforeEach } from "vitest";
import { query, queryOne } from "@/lib/db";
import { queryChatD1, getChatD1 } from "@/lib/d1Chat";
import { deleteMediaObject } from "@/lib/r2";
import { kvDelete, kvGetRaw, kvPutRaw } from "@/lib/cache/kv";
import {
  checkStorageQuota,
  cleanupOldMedia,
  deleteMediaAsset,
  getStorageQuota,
  maybeRunAutoCleanup,
  setStorageAutoCleanup,
} from "./storage";

vi.mock("@/lib/db", () => ({ query: vi.fn(), queryOne: vi.fn() }));
vi.mock("@/lib/d1Chat", () => ({ getChatD1: vi.fn(), queryChatD1: vi.fn() }));
vi.mock("@/lib/r2", () => ({ deleteMediaObject: vi.fn() }));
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
    vi.mocked(deleteMediaObject).mockResolvedValue(undefined);
    vi.mocked(kvPutRaw).mockResolvedValue(undefined);
    vi.mocked(kvDelete).mockResolvedValue(undefined);
  });

  it("getStorageQuota menambahkan paket + addon Extra Storage dan menghitung pemakaian", async () => {
    vi.mocked(queryOne)
      .mockResolvedValueOnce({ planMb: 1024 })
      .mockResolvedValueOnce({ used: String(512 * MB) });
    vi.mocked(query).mockResolvedValueOnce([
      { key: "extra_storage_5gb" },
      { key: "random_delay" },
    ]);

    const quota = await getStorageQuota("t1");
    expect(quota.planMb).toBe(1024);
    expect(quota.addonMb).toBe(5120);
    expect(quota.limitMb).toBe(6144);
    expect(quota.usedBytes).toBe(512 * MB);
    expect(quota.usedMb).toBe(512);
    expect(quota.percent).toBeCloseTo(8.3, 1);
  });

  it("getStorageQuota fallback 1024 MB bila tenant tanpa plan", async () => {
    vi.mocked(queryOne)
      .mockResolvedValueOnce({ planMb: null })
      .mockResolvedValueOnce({ used: 0 });
    vi.mocked(query).mockResolvedValueOnce([]);
    const quota = await getStorageQuota("t1");
    expect(quota.limitMb).toBe(1024);
    expect(quota.usedBytes).toBe(0);
  });

  it("checkStorageQuota menolak 413 jika upload melewati kuota", async () => {
    vi.mocked(queryOne)
      .mockResolvedValueOnce({ planMb: 100 })
      .mockResolvedValueOnce({ used: String(100 * MB - 1000) });
    vi.mocked(query).mockResolvedValueOnce([]);
    const result = await checkStorageQuota("t1", 2048);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.status).toBe(413);
      expect(result.error).toContain("Kuota penyimpanan penuh");
      expect(result.error).toContain("upgrade");
    }
  });

  it("checkStorageQuota lolos jika masih muat", async () => {
    vi.mocked(queryOne)
      .mockResolvedValueOnce({ planMb: 100 })
      .mockResolvedValueOnce({ used: String(10 * MB) });
    vi.mocked(query).mockResolvedValueOnce([]);
    const result = await checkStorageQuota("t1", 1024);
    expect(result.ok).toBe(true);
  });

  it("deleteMediaAsset menghapus objek R2 lalu baris DB", async () => {
    vi.mocked(queryOne).mockResolvedValueOnce(baseAsset);
    vi.mocked(query).mockResolvedValueOnce([]);

    const res = await deleteMediaAsset("t1", "asset-1");
    expect(res.ok).toBe(true);
    expect(deleteMediaObject).toHaveBeenCalledWith("t1/inbox/file.png");
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining('DELETE FROM "MediaAsset"'),
      ["asset-1", "t1"],
    );
  });

  it("deleteMediaAsset mengembalikan not_found untuk asset tenant lain", async () => {
    vi.mocked(queryOne).mockResolvedValueOnce(undefined);
    const res = await deleteMediaAsset("t1", "nope");
    expect(res).toEqual({ ok: false, reason: "not_found" });
    expect(deleteMediaObject).not.toHaveBeenCalled();
  });

  it("cleanupOldMedia menghapus file lama dari R2 dan DB", async () => {
    vi.mocked(query)
      .mockResolvedValueOnce([baseAsset, { ...baseAsset, id: "asset-2", r2Key: "k2", sizeBytes: 1024 }])
      .mockResolvedValueOnce([]);

    const res = await cleanupOldMedia("t1", 90);
    expect(res).toEqual({ deletedCount: 2, freedBytes: 3072 });
    expect(deleteMediaObject).toHaveBeenCalledTimes(2);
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
