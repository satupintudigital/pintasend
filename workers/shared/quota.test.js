// Unit test helper kuota bersama worker — kunci bulan WIB + TTL akhir bulan,
// supaya campaign memakai counter yang sama dengan API (bukan COUNT semua arah).
import { describe, it, expect, vi } from "vitest";
import {
  bumpQuota,
  monthKeyWib,
  quotaKey,
  readQuotaUsed,
  secondsUntilMonthEndWib,
  seedQuota,
} from "./quota.js";

function memoryKv() {
  const store = new Map();
  return {
    store,
    get: vi.fn(async (k) => (store.has(k) ? store.get(k) : null)),
    put: vi.fn(async (k, v) => {
      store.set(k, v);
    }),
  };
}

describe("monthKeyWib", () => {
  it("memakai bulan WIB, bukan UTC", () => {
    // 31 Des 2026 17:30 UTC = 1 Jan 2027 00:30 WIB.
    expect(monthKeyWib(new Date("2026-12-31T17:30:00Z"))).toBe("2027-01");
  });
});

describe("secondsUntilMonthEndWib", () => {
  it("menghitung sampai awal bulan berikutnya, bukan 60 detik", () => {
    expect(secondsUntilMonthEndWib(new Date("2026-11-15T00:00:00+07:00"))).toBe(16 * 24 * 3600);
  });
});

describe("readQuotaUsed / bumpQuota / seedQuota", () => {
  it("KV kosong → null (pemanggil wajib fallback ke SQL)", async () => {
    const kv = memoryKv();
    expect(await readQuotaUsed(kv, "t1", new Date("2026-11-15T00:00:00+07:00"))).toBeNull();
  });

  it("nilai KV dibaca sebagai angka", async () => {
    const kv = memoryKv();
    kv.store.set(quotaKey("t1", new Date("2026-11-15T00:00:00+07:00")), "12");
    expect(await readQuotaUsed(kv, "t1", new Date("2026-11-15T00:00:00+07:00"))).toBe(12);
  });

  it("bump menambah nilai yang ada dengan TTL akhir bulan", async () => {
    const now = new Date("2026-11-15T00:00:00+07:00");
    const kv = memoryKv();
    await seedQuota(kv, "t1", 10, now);
    await bumpQuota(kv, "t1", 3, now);

    const [key, value, opts] = kv.put.mock.calls.at(-1);
    expect(key).toBe("quota:msgcount:t1:2026-11");
    expect(value).toBe("13");
    expect(opts.expirationTtl).toBe(16 * 24 * 3600);
  });

  it("tanpa binding KV → no-op (tidak melempar)", async () => {
    await expect(bumpQuota(null, "t1", 1)).resolves.toBeUndefined();
  });
});
