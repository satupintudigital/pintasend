import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Mock KV + Neon: counter kuota harus bisa diuji tanpa binding Cloudflare.
const kvGetMock = vi.fn();
const kvPutMock = vi.fn();
const queryMock = vi.fn();

vi.mock("@/lib/cache", () => ({
  kvGetRaw: (...a: unknown[]) => kvGetMock(...a),
  kvPutRaw: (...a: unknown[]) => kvPutMock(...a),
  kvDelete: vi.fn(),
}));

vi.mock("@/lib/db", () => ({
  query: (...a: unknown[]) => queryMock(...a),
  queryOne: vi.fn(),
}));

import {
  currentMonthKey,
  incrementMessageCount,
  readMessageCount,
  secondsUntilMonthEndWib,
} from "./quotaCounter";

beforeEach(() => {
  vi.clearAllMocks();
  kvGetMock.mockResolvedValue(null);
  kvPutMock.mockResolvedValue(undefined);
  queryMock.mockResolvedValue([{ count: 0 }]);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("currentMonthKey — kunci kuota per bulan kalender WIB", () => {
  it("memakai bulan WIB, bukan bulan UTC", () => {
    vi.useFakeTimers();
    // 31 Des 2026 17:30 UTC = 1 Jan 2027 00:30 WIB.
    vi.setSystemTime(new Date("2026-12-31T17:30:00Z"));
    expect(currentMonthKey()).toBe("2027-01");
  });
});

describe("secondsUntilMonthEndWib", () => {
  it("menghitung sampai awal bulan berikutnya (WIB) — bukan 60 detik", () => {
    const ttl = secondsUntilMonthEndWib(new Date("2026-11-15T00:00:00+07:00"));
    // 15 Nov → 1 Des 2026 00:00 WIB = 16 hari.
    expect(ttl).toBe(16 * 24 * 3600);
  });
});

describe("incrementMessageCount — counter bertahan sampai akhir bulan", () => {
  it("menambah nilai yang ada dan memakai TTL akhir bulan", async () => {
    kvGetMock.mockResolvedValue("4");
    await incrementMessageCount("t1");
    const [key, value, ttl] = kvPutMock.mock.calls.at(-1) as [string, string, number];
    expect(key).toBe(`quota:msgcount:t1:${currentMonthKey()}`);
    expect(value).toBe("5");
    expect(ttl).toBeGreaterThan(3600);
  });

  it("menambah sebesar jumlah pesan dalam satu batch (bukan selalu 1)", async () => {
    kvGetMock.mockResolvedValue("10");
    await incrementMessageCount("t1", 25);
    const [, value] = kvPutMock.mock.calls.at(-1) as [string, string];
    expect(value).toBe("35");
  });
});

describe("readMessageCount — self-healing dari Neon saat KV kosong", () => {
  it("KV hit → tidak menyentuh Neon", async () => {
    kvGetMock.mockResolvedValue("7");
    expect(await readMessageCount("t1")).toBe(7);
    expect(queryMock).not.toHaveBeenCalled();
  });

  it("KV miss → hitung pesan keluar non-gagal bulan ini, lalu seed KV", async () => {
    kvGetMock.mockResolvedValue(null);
    queryMock.mockResolvedValue([{ count: 42 }]);

    expect(await readMessageCount("t1")).toBe(42);

    const [sql, params] = queryMock.mock.calls[0] as [string, unknown[]];
    // Pesan masuk dan pesan gagal tidak boleh memakan kuota.
    expect(sql).toContain("outgoing");
    expect(sql).toContain("failed");
    expect(params[0]).toBe("t1");
    expect(String(params[1])).toMatch(/^\d{4}-\d{2}-01T00:00:00\+07:00$/);

    const [key, value, ttl] = kvPutMock.mock.calls.at(-1) as [string, string, number];
    expect(key).toBe(`quota:msgcount:t1:${currentMonthKey()}`);
    expect(value).toBe("42");
    expect(ttl).toBeGreaterThan(3600);
  });
});
