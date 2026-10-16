import { describe, expect, it, vi, beforeEach } from "vitest";
import { readCached } from "./readCached";

const fakeKv = {
  store: new Map<string, string>(),
  get: vi.fn(async (k: string) => fakeKv.store.get(k) ?? null),
  put: vi.fn(async (k: string, v: string) => {
    fakeKv.store.set(k, v);
  }),
  delete: vi.fn(async (k: string) => {
    fakeKv.store.delete(k);
  }),
};
vi.mock("@/lib/cf", () => ({
  getBinding: vi.fn(async (name: string) => {
    if (name === "PINTSEND_CACHE") return fakeKv;
    throw new Error(`binding ${name} tidak ada`);
  }),
}));

const KEY = "device:id:t1:d1";
const TTL = 60;

describe("cache/readCached", () => {
  beforeEach(() => {
    fakeKv.store.clear();
    vi.clearAllMocks();
  });

  it("KV hit (fresh) → return tanpa memanggil D1/Neon", async () => {
    fakeKv.store.set(KEY, JSON.stringify({ v: "cached", ts: Date.now() }));
    const fromD1 = vi.fn();
    const fromNeon = vi.fn();
    const out = await readCached({ key: KEY, ttlSeconds: TTL, fromD1, fromNeon });
    expect(out).toBe("cached");
    expect(fromD1).not.toHaveBeenCalled();
    expect(fromNeon).not.toHaveBeenCalled();
  });

  it("KV miss → D1 hit → return nilai D1, isi KV, TANPA ke Neon", async () => {
    const fromD1 = vi.fn(async () => "from-d1");
    const fromNeon = vi.fn();
    const out = await readCached({ key: KEY, ttlSeconds: TTL, fromD1, fromNeon });
    expect(out).toBe("from-d1");
    expect(fromD1).toHaveBeenCalledTimes(1);
    expect(fromNeon).not.toHaveBeenCalled();
    expect(fakeKv.store.has(KEY)).toBe(true);
  });

  it("KV + D1 miss → Neon hit → return nilai Neon, panggil toD1, isi KV", async () => {
    const fromD1 = vi.fn(async () => null);
    const fromNeon = vi.fn(async () => "from-neon");
    const toD1 = vi.fn(async () => {});
    const out = await readCached({ key: KEY, ttlSeconds: TTL, fromD1, fromNeon, toD1 });
    expect(out).toBe("from-neon");
    expect(fromNeon).toHaveBeenCalledTimes(1);
    expect(toD1).toHaveBeenCalledWith("from-neon");
    expect(fakeKv.store.has(KEY)).toBe(true);
  });

  it("semua miss → null dan tidak cache apa pun", async () => {
    const out = await readCached({
      key: KEY,
      ttlSeconds: TTL,
      fromD1: async () => null,
      fromNeon: async () => null,
    });
    expect(out).toBeNull();
    expect(fakeKv.store.has(KEY)).toBe(false);
  });

  it("KV stale (TTL lewat) → dianggap miss, jatuh ke D1", async () => {
    vi.useFakeTimers();
    fakeKv.store.set(KEY, JSON.stringify({ v: "old", ts: Date.now() }));
    vi.advanceTimersByTime((TTL + 1) * 1000);
    const fromD1 = vi.fn(async () => "fresh");
    const out = await readCached({ key: KEY, ttlSeconds: TTL, fromD1, fromNeon: vi.fn() });
    expect(out).toBe("fresh");
    expect(fromD1).toHaveBeenCalled();
    vi.useRealTimers();
  });

  it("D1 hit TIDAK memanggil toD1 (hanya path Neon yang write-through ke D1)", async () => {
    const toD1 = vi.fn(async () => {});
    await readCached({
      key: KEY,
      ttlSeconds: TTL,
      fromD1: async () => "from-d1",
      fromNeon: vi.fn(),
      toD1,
    });
    expect(toD1).not.toHaveBeenCalled();
  });

  it("tanpa toD1 → Neon hit tetap return nilai", async () => {
    const out = await readCached({
      key: KEY,
      ttlSeconds: TTL,
      fromD1: async () => null,
      fromNeon: async () => "no-tod1",
    });
    expect(out).toBe("no-tod1");
  });

  it("undefined dari D1 diperlakukan sebagai miss", async () => {
    const fromNeon = vi.fn(async () => "from-neon");
    const out = await readCached({
      key: KEY,
      ttlSeconds: TTL,
      fromD1: async () => undefined,
      fromNeon,
    });
    expect(out).toBe("from-neon");
    expect(fromNeon).toHaveBeenCalled();
  });

  it("KV payload valid JSON tanpa `v` (shape mismatch) → jatuh ke D1, bukan hit", async () => {
    fakeKv.store.set(KEY, JSON.stringify({ devices: ["x"], ts: Date.now() }));
    const fromD1 = vi.fn(async () => "from-d1");
    const fromNeon = vi.fn(async () => "from-neon");
    const out = await readCached({ key: KEY, ttlSeconds: TTL, fromD1, fromNeon });
    expect(out).toBe("from-d1");
    expect(fromD1).toHaveBeenCalledTimes(1);
    expect(fromNeon).not.toHaveBeenCalled();
  });

  it("toD1 reject → tetap return nilai Neon dan cache ke KV (best-effort)", async () => {
    const fromD1 = vi.fn(async () => null);
    const fromNeon = vi.fn(async () => "from-neon");
    const toD1 = vi.fn(async () => {
      throw new Error("D1 write gagal");
    });
    const out = await readCached({ key: KEY, ttlSeconds: TTL, fromD1, fromNeon, toD1 });
    expect(out).toBe("from-neon");
    expect(toD1).toHaveBeenCalledWith("from-neon");
    expect(fakeKv.store.has(KEY)).toBe(true);
  });
});
