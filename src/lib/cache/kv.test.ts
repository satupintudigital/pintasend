import { describe, expect, it, vi, beforeEach } from "vitest";
import { getKv, kvGetRaw, kvPutRaw, kvDelete } from "./kv";

const fakeKv = {
  store: new Map<string, string>(),
  lastPut: null as { key: string; ttl?: number } | null,
  get: vi.fn(async (k: string) => fakeKv.store.get(k) ?? null),
  put: vi.fn(async (k: string, v: string, opts?: { expirationTtl?: number }) => {
    fakeKv.store.set(k, v);
    fakeKv.lastPut = { key: k, ttl: opts?.expirationTtl };
  }),
  delete: vi.fn(async (k: string) => {
    fakeKv.store.delete(k);
  }),
};

let bindingAvailable = true;
vi.mock("@/lib/cf", () => ({
  getBinding: vi.fn(async (name: string) => {
    if (!bindingAvailable) throw new Error("binding tidak tersedia");
    if (name === "PINTSEND_CACHE") return fakeKv;
    throw new Error(`binding ${name} tidak ada`);
  }),
}));

describe("cache/kv", () => {
  beforeEach(() => {
    fakeKv.store.clear();
    fakeKv.lastPut = null;
    bindingAvailable = true;
    vi.clearAllMocks();
  });

  it("kvGetRaw mengembalikan nilai yang tersimpan", async () => {
    fakeKv.store.set("k", "hello");
    expect(await kvGetRaw("k")).toBe("hello");
  });

  it("kvGetRaw untuk key kosong → null", async () => {
    expect(await kvGetRaw("missing")).toBeNull();
  });

  it("kvPutRaw menyimpan nilai dengan expirationTtl >= 60", async () => {
    await kvPutRaw("k", "v", 30);
    expect(fakeKv.store.get("k")).toBe("v");
    expect(fakeKv.lastPut?.ttl).toBeGreaterThanOrEqual(60);
  });

  it("kvPutRaw menghormati TTL > 60", async () => {
    await kvPutRaw("k", "v", 120);
    expect(fakeKv.lastPut?.ttl).toBe(120);
  });

  it("kvDelete menghapus key", async () => {
    fakeKv.store.set("k", "v");
    await kvDelete("k");
    expect(fakeKv.store.has("k")).toBe(false);
  });

  it("binding tidak tersedia → semua operasi no-op aman (tidak throw)", async () => {
    bindingAvailable = false;
    expect(await getKv()).toBeNull();
    expect(await kvGetRaw("k")).toBeNull();
    await expect(kvPutRaw("k", "v", 60)).resolves.toBeUndefined();
    await expect(kvDelete("k")).resolves.toBeUndefined();
  });
});
