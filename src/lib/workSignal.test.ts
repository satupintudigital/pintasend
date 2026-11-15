import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const kvGetMock = vi.fn();
const kvPutMock = vi.fn();
const kvDeleteMock = vi.fn();

vi.mock("@/lib/cache", () => ({
  kvGetRaw: (...a: unknown[]) => kvGetMock(...a),
  kvPutRaw: (...a: unknown[]) => kvPutMock(...a),
  kvDelete: (...a: unknown[]) => kvDeleteMock(...a),
}));

import {
  WORK_KEYS,
  clearWorkSignal,
  markWorkSignal,
  readWorkSignal,
  workSignalTtlSeconds,
} from "./workSignal";

beforeEach(() => {
  vi.clearAllMocks();
  kvGetMock.mockResolvedValue(null);
  kvPutMock.mockResolvedValue(undefined);
  kvDeleteMock.mockResolvedValue(undefined);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("kunci sinyal", () => {
  it("sama persis dengan kunci yang dibaca worker (workers/shared/work.js)", () => {
    expect(WORK_KEYS.campaignDispatch).toBe("work:campaign-dispatch");
    expect(WORK_KEYS.webhookDelivery).toBe("work:webhook-delivery");
  });
});

describe("markWorkSignal", () => {
  it("menulis timestamp bangun + TTL sampai 1 jam setelahnya", async () => {
    vi.useFakeTimers();
    const now = new Date("2026-11-15T01:00:00Z").getTime();
    vi.setSystemTime(now);
    await markWorkSignal("campaign-dispatch", now + 90_000);

    expect(kvPutMock).toHaveBeenCalledTimes(1);
    const [key, value, ttl] = kvPutMock.mock.calls[0] as [string, string, number];
    expect(key).toBe("work:campaign-dispatch");
    expect(JSON.parse(value)).toEqual({ at: now + 90_000 });
    expect(ttl).toBe(90 + 3600);
  });

  it("tidak pernah memakai TTL di bawah batas KV 60 detik", () => {
    // Jauh di masa lalu (melewati kelonggaran 1 jam) → tetap 60 dtk.
    expect(workSignalTtlSeconds(Date.now() - 2 * 3600 * 1000)).toBe(60);
    // Sedikit di masa lalu → masih ada kelonggaran 1 jam.
    expect(workSignalTtlSeconds(Date.now() - 5_000)).toBeGreaterThan(3500);
  });
});

describe("readWorkSignal", () => {
  it("mengembalikan null saat KV kosong atau rusak", async () => {
    expect(await readWorkSignal("webhook-delivery")).toBeNull();
    kvGetMock.mockResolvedValue("rusak");
    expect(await readWorkSignal("webhook-delivery")).toBeNull();
  });

  it("mengembalikan timestamp at", async () => {
    kvGetMock.mockResolvedValue(JSON.stringify({ at: 123 }));
    expect(await readWorkSignal("webhook-delivery")).toBe(123);
  });
});

describe("clearWorkSignal", () => {
  it("menghapus kunci", async () => {
    await clearWorkSignal("campaign-dispatch");
    expect(kvDeleteMock).toHaveBeenCalledWith("work:campaign-dispatch");
  });
});
