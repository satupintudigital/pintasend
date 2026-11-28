import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Mock D1 + Neon: counter kuota harus bisa diuji tanpa binding Cloudflare.
const d1QueryMock = vi.fn();
const d1OneMock = vi.fn();
const queryMock = vi.fn();

vi.mock("@/lib/d1", () => ({
  queryD1: (...a: unknown[]) => d1QueryMock(...a),
  queryD1One: (...a: unknown[]) => d1OneMock(...a),
}));

vi.mock("@/lib/db", () => ({
  query: (...a: unknown[]) => queryMock(...a),
  queryOne: vi.fn(),
}));

import {
  currentMonthKey,
  incrementMessageCount,
  readMessageCount,
} from "./quotaCounter";

beforeEach(() => {
  vi.clearAllMocks();
  d1QueryMock.mockResolvedValue([]);
  d1OneMock.mockResolvedValue(undefined);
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

describe("readMessageCount — counter D1, seed dari Neon saat baris belum ada", () => {
  it("baris D1 ada → tidak menyentuh Neon", async () => {
    d1OneMock.mockResolvedValue({ used: 7 });
    expect(await readMessageCount("t1")).toBe(7);
    expect(queryMock).not.toHaveBeenCalled();
    expect(d1QueryMock).not.toHaveBeenCalled();
  });

  it("baris D1 kosong → COUNT pesan keluar non-gagal bulan ini, lalu INSERT OR IGNORE", async () => {
    queryMock.mockResolvedValue([{ count: 42 }]);
    d1OneMock.mockResolvedValueOnce(undefined).mockResolvedValue({ used: 42 });

    expect(await readMessageCount("t1")).toBe(42);

    const [sql, params] = queryMock.mock.calls[0] as [string, unknown[]];
    // Pesan masuk dan pesan gagal tidak boleh memakan kuota.
    expect(sql).toContain("outgoing");
    expect(sql).toContain("failed");
    expect(params[0]).toBe("t1");
    expect(String(params[1])).toMatch(/^\d{4}-\d{2}-01T00:00:00\+07:00$/);

    const [insertSql, insertParams] = d1QueryMock.mock.calls.at(-1) as [string, unknown[]];
    expect(insertSql).toContain("INSERT OR IGNORE INTO MessageQuota");
    expect(insertParams.slice(0, 3)).toEqual(["t1", currentMonthKey(), 42]);
  });

  it("D1 tidak tersedia (dev lokal) → tetap jawab dari Neon", async () => {
    d1QueryMock.mockRejectedValue(new Error("binding tidak tersedia"));
    queryMock.mockResolvedValue([{ count: 9 }]);

    expect(await readMessageCount("t1")).toBe(9);
  });
});

describe("incrementMessageCount — UPDATE atomik, bukan read-modify-write", () => {
  it("menambah sebesar jumlah pesan lewat satu statement atomik", async () => {
    d1OneMock.mockResolvedValue({ used: 4 });
    await incrementMessageCount("t1", 25);

    const [sql, params] = d1QueryMock.mock.calls.at(-1) as [string, unknown[]];
    expect(sql).toContain("SET used = used + ?");
    expect(params).toEqual([25, expect.any(String), "t1", currentMonthKey()]);
  });

  it("baris belum ada → seed dulu, baru increment", async () => {
    d1OneMock.mockResolvedValueOnce(undefined).mockResolvedValue({ used: 0 });
    queryMock.mockResolvedValue([{ count: 0 }]);

    await incrementMessageCount("t1");

    const calls = d1QueryMock.mock.calls as [string, unknown[]][];
    expect(calls[0][0]).toContain("INSERT OR IGNORE INTO MessageQuota");
    expect(calls.at(-1)?.[0]).toContain("SET used = used + ?");
  });

  it("tanpa D1 → tidak melempar dan tidak menulis apa pun", async () => {
    d1QueryMock.mockRejectedValue(new Error("binding tidak tersedia"));
    await expect(incrementMessageCount("t1")).resolves.toBeUndefined();
  });

  it("count <= 0 → tidak menyentuh D1", async () => {
    await incrementMessageCount("t1", 0);
    expect(d1OneMock).not.toHaveBeenCalled();
    expect(d1QueryMock).not.toHaveBeenCalled();
  });
});
