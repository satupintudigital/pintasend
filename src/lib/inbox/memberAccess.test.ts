import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  invalidateMemberInboxAccess,
  memberAccessKey,
  readMemberAccessCache,
  writeMemberAccessCache,
} from "./memberAccess";

const mocks = vi.hoisted(() => ({
  store: new Map<string, string>(),
  kvDelete: vi.fn(async (k: string) => {
    mocks.store.delete(k);
  }),
  query: vi.fn(async (): Promise<Array<{ id: string }>> => []),
}));

vi.mock("@/lib/cache/kv", () => ({
  kvGetRaw: vi.fn(async (k: string) => mocks.store.get(k) ?? null),
  kvPutRaw: vi.fn(async (k: string, v: string) => {
    mocks.store.set(k, v);
  }),
  kvDelete: mocks.kvDelete,
}));

vi.mock("@/lib/db", () => ({
  query: mocks.query,
}));

describe("memberAccess cache", () => {
  beforeEach(() => {
    mocks.store.clear();
    vi.clearAllMocks();
  });

  it("write lalu read mengembalikan nilai yang sama", async () => {
    const value = { scope: "team" as const, memberTeamIds: ["tm1", "tm2"] };
    await writeMemberAccessCache("t1", "u1", value);
    expect(mocks.store.has(memberAccessKey("t1", "u1"))).toBe(true);
    await expect(readMemberAccessCache("t1", "u1")).resolves.toEqual(value);
  });

  it("mengabaikan payload rusak dan kedaluwarsa (>120s)", async () => {
    const key = memberAccessKey("t1", "u1");
    mocks.store.set(key, "not-json");
    await expect(readMemberAccessCache("t1", "u1")).resolves.toBeNull();

    mocks.store.set(
      key,
      JSON.stringify({
        v: { scope: "all", memberTeamIds: [] },
        ts: Date.now() - 121_000,
      }),
    );
    await expect(readMemberAccessCache("t1", "u1")).resolves.toBeNull();
  });

  it("invalidate dengan userIds menghapus key tanpa query Neon", async () => {
    await writeMemberAccessCache("t1", "u1", { scope: "assigned_only", memberTeamIds: [] });
    await writeMemberAccessCache("t1", "u2", { scope: "assigned_only", memberTeamIds: [] });
    await invalidateMemberInboxAccess("t1", ["u1"]);
    expect(mocks.query).not.toHaveBeenCalled();
    expect(mocks.store.has(memberAccessKey("t1", "u1"))).toBe(false);
    expect(mocks.store.has(memberAccessKey("t1", "u2"))).toBe(true);
  });

  it("invalidate tenant-wide query User lalu hapus semua key", async () => {
    await writeMemberAccessCache("t1", "u1", { scope: "all", memberTeamIds: [] });
    await writeMemberAccessCache("t1", "u2", { scope: "team", memberTeamIds: ["tm1"] });
    mocks.query.mockResolvedValueOnce([{ id: "u1" }, { id: "u2" }]);
    await invalidateMemberInboxAccess("t1");
    expect(mocks.query).toHaveBeenCalledWith('SELECT id FROM "User" WHERE "tenantId" = $1', ["t1"]);
    expect(mocks.store.has(memberAccessKey("t1", "u1"))).toBe(false);
    expect(mocks.store.has(memberAccessKey("t1", "u2"))).toBe(false);
  });

  it("error query Neon ditelan saat invalidate", async () => {
    mocks.query.mockRejectedValueOnce(new Error("db down"));
    await expect(invalidateMemberInboxAccess("t1")).resolves.toBeUndefined();
  });
});
