import { beforeEach, describe, expect, it, vi } from "vitest";

const kvGetMock = vi.fn();
const kvPutMock = vi.fn();
const getBindingMock = vi.fn();
const queryMock = vi.fn();
const markWorkSignalMock = vi.fn();

vi.mock("@/lib/cache/kv", () => ({
  kvGetRaw: (...a: unknown[]) => kvGetMock(...a),
  kvPutRaw: (...a: unknown[]) => kvPutMock(...a),
}));

vi.mock("@/lib/cf", () => ({
  getBinding: (...a: unknown[]) => getBindingMock(...a),
}));

vi.mock("@/lib/db", () => ({
  query: (...a: unknown[]) => queryMock(...a),
}));

vi.mock("@/lib/workSignal", () => ({
  markWorkSignal: (...a: unknown[]) => markWorkSignalMock(...a),
}));

import { enqueueDeviceNeonSync, flushDeviceNeonSync } from "./deviceNeonSync";

beforeEach(() => {
  vi.clearAllMocks();
  kvGetMock.mockResolvedValue(null);
  kvPutMock.mockResolvedValue(undefined);
  queryMock.mockResolvedValue([]);
  markWorkSignalMock.mockResolvedValue(undefined);
  getBindingMock.mockResolvedValue(null);
});

describe("enqueueDeviceNeonSync", () => {
  it("menggabungkan patch dengan antrean lama dan menandai sinyal deviceSync", async () => {
    kvGetMock.mockResolvedValue(
      JSON.stringify({
        status: "ready",
        phone: "+62812",
        restriction: '{"kind":"x"}',
        hasRestriction: true,
        updatedAt: "2026-11-15T01:00:00.000Z",
      }),
    );

    await enqueueDeviceNeonSync("dev-1", {
      status: "connecting",
      updatedAt: "2026-11-15T01:01:00.000Z",
    });

    expect(kvPutMock).toHaveBeenCalledTimes(1);
    const [key, raw, ttl] = kvPutMock.mock.calls[0] as [string, string, number];
    expect(key).toBe("neon:pending:device:dev-1");
    expect(ttl).toBe(3600);
    expect(JSON.parse(raw)).toEqual({
      status: "connecting",
      phone: "+62812",
      restriction: '{"kind":"x"}',
      hasRestriction: true,
      updatedAt: "2026-11-15T01:01:00.000Z",
    });
    expect(markWorkSignalMock).toHaveBeenCalledWith("device-sync");
  });

  it("patch restriction null tetap menandai hasRestriction agar bisa dicabut", async () => {
    kvGetMock.mockResolvedValue(
      JSON.stringify({ status: "ready", restriction: '{"kind":"x"}', hasRestriction: true }),
    );

    await enqueueDeviceNeonSync("dev-2", {
      restriction: null,
      updatedAt: "2026-11-15T01:02:00.000Z",
    });

    const raw = kvPutMock.mock.calls[0][1] as string;
    expect(JSON.parse(raw)).toMatchObject({
      status: "ready",
      restriction: null,
      hasRestriction: true,
      updatedAt: "2026-11-15T01:02:00.000Z",
    });
  });

  it("best-effort: kegagalan KV tidak melempar dan tidak menandai sinyal", async () => {
    kvPutMock.mockRejectedValue(new Error("kv down"));
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});

    await expect(
      enqueueDeviceNeonSync("dev-3", { status: "ready", updatedAt: "t" }),
    ).resolves.toBeUndefined();
    expect(markWorkSignalMock).not.toHaveBeenCalled();
    spy.mockRestore();
  });
});

describe("flushDeviceNeonSync", () => {
  it("menerapkan semua antrean ke Neon lalu menghapus kunci KV", async () => {
    const deleteMock = vi.fn(async () => {});
    getBindingMock.mockResolvedValue({
      list: vi.fn(async () => ({
        keys: [{ name: "neon:pending:device:dev-1" }, { name: "neon:pending:device:dev-2" }],
        list_complete: true,
      })),
      delete: deleteMock,
    });
    kvGetMock.mockImplementation(async (key: string) => {
      if (key === "neon:pending:device:dev-1") {
        return JSON.stringify({
          status: "ready",
          phone: "+62812",
          restriction: '{"kind":"x"}',
          hasRestriction: true,
          updatedAt: "2026-11-15T01:03:00.000Z",
        });
      }
      return JSON.stringify({
        status: "connecting",
        restriction: null,
        hasRestriction: false,
        updatedAt: "2026-11-15T01:04:00.000Z",
      });
    });

    const result = await flushDeviceNeonSync();

    expect(result).toEqual({ flushed: 2, hasMore: false });
    expect(queryMock).toHaveBeenCalledTimes(2);
    const [sql, params] = queryMock.mock.calls[0] as [string, unknown[]];
    expect(sql).toContain("CASE WHEN $4 THEN $5 ELSE restriction END");
    expect(params).toEqual([
      "dev-1",
      "ready",
      "+62812",
      true,
      '{"kind":"x"}',
      "2026-11-15T01:03:00.000Z",
    ]);
    expect(queryMock.mock.calls[1][1]).toEqual([
      "dev-2",
      "connecting",
      null,
      false,
      null,
      "2026-11-15T01:04:00.000Z",
    ]);
    expect(deleteMock).toHaveBeenCalledWith("neon:pending:device:dev-1");
    expect(deleteMock).toHaveBeenCalledWith("neon:pending:device:dev-2");
  });

  it("kunci gagal tetap disimpan dan hasMore true agar worker retry", async () => {
    const deleteMock = vi.fn(async () => {});
    getBindingMock.mockResolvedValue({
      list: vi.fn(async () => ({
        keys: [{ name: "neon:pending:device:ok" }, { name: "neon:pending:device:bad" }],
        list_complete: true,
      })),
      delete: deleteMock,
    });
    const payload = JSON.stringify({ status: "ready", updatedAt: "t" });
    kvGetMock.mockResolvedValue(payload);
    queryMock
      .mockResolvedValueOnce([])
      .mockRejectedValueOnce(new Error("neon error"));
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});

    const result = await flushDeviceNeonSync();

    expect(result).toEqual({ flushed: 1, hasMore: true });
    expect(deleteMock).toHaveBeenCalledTimes(1);
    expect(deleteMock).toHaveBeenCalledWith("neon:pending:device:ok");
    expect(deleteMock).not.toHaveBeenCalledWith("neon:pending:device:bad");
    spy.mockRestore();
  });

  it("antrean kosong → flushed 0, hasMore false", async () => {
    getBindingMock.mockResolvedValue({
      list: vi.fn(async () => ({ keys: [], list_complete: true })),
      delete: vi.fn(async () => {}),
    });

    expect(await flushDeviceNeonSync()).toEqual({ flushed: 0, hasMore: false });
    expect(queryMock).not.toHaveBeenCalled();
  });

  it("halaman list belum lengkap → hasMore true", async () => {
    getBindingMock.mockResolvedValue({
      list: vi.fn(async () => ({
        keys: [{ name: "neon:pending:device:dev-1" }],
        list_complete: false,
        cursor: "next",
      })),
      delete: vi.fn(async () => {}),
    });
    kvGetMock.mockResolvedValue(JSON.stringify({ status: "ready", updatedAt: "t" }));

    expect(await flushDeviceNeonSync()).toEqual({ flushed: 1, hasMore: true });
  });
});
