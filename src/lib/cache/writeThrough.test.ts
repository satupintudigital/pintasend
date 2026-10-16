import { describe, expect, it, vi, beforeEach } from "vitest";
import { writeThrough } from "./writeThrough";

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

describe("cache/writeThrough", () => {
  beforeEach(() => {
    fakeKv.store.clear();
    vi.clearAllMocks();
  });

  it("mutate dijalankan sekali dan hasilnya dikembalikan", async () => {
    const mutate = vi.fn(async () => "result");
    const out = await writeThrough({ mutate, invalidateKeys: [] });
    expect(out).toBe("result");
    expect(mutate).toHaveBeenCalledTimes(1);
  });

  it("meng-invalidate semua key yang diminta", async () => {
    fakeKv.store.set("a", "1");
    fakeKv.store.set("b", "2");
    await writeThrough({ mutate: async () => null, invalidateKeys: ["a", "b"] });
    expect(fakeKv.store.has("a")).toBe(false);
    expect(fakeKv.store.has("b")).toBe(false);
  });

  it("toD1 dipanggil dengan hasil mutate", async () => {
    const toD1 = vi.fn(async () => {});
    await writeThrough({ mutate: async () => "res", invalidateKeys: [], toD1 });
    expect(toD1).toHaveBeenCalledWith("res");
  });

  it("mutate throw → error diteruskan, TIDAK invalidate / TIDAK toD1", async () => {
    fakeKv.store.set("a", "1");
    const toD1 = vi.fn(async () => {});
    await expect(
      writeThrough({
        mutate: async () => {
          throw new Error("neon down");
        },
        invalidateKeys: ["a"],
        toD1,
      }),
    ).rejects.toThrow("neon down");
    expect(fakeKv.store.has("a")).toBe(true);
    expect(toD1).not.toHaveBeenCalled();
  });

  it("toD1 throw → tetap invalidate KV dan tetap kembalikan hasil (best-effort)", async () => {
    fakeKv.store.set("a", "1");
    const out = await writeThrough({
      mutate: async () => "res",
      invalidateKeys: ["a"],
      toD1: async () => {
        throw new Error("d1 down");
      },
    });
    expect(out).toBe("res");
    expect(fakeKv.store.has("a")).toBe(false);
  });

  it("tanpa toD1 → tetap invalidate dan kembalikan hasil", async () => {
    fakeKv.store.set("a", "1");
    const out = await writeThrough({ mutate: async () => "res", invalidateKeys: ["a"] });
    expect(out).toBe("res");
    expect(fakeKv.store.has("a")).toBe(false);
  });
});
