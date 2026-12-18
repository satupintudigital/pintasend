import { describe, expect, it, vi, beforeEach } from "vitest";
import {
  enqueueWebhookDelivery,
  deliverWebhookOnce,
  markWebhookDelivery,
  claimPendingDeliveries,
  cancelPendingDeliveriesForTenant,
  nextPendingDeliveryDueAt,
  nextRetryDelayMs,
  DELIVERY_MAX_ATTEMPTS,
} from "./webhookDelivery";

// Mock D1 (jalur utama) & Neon (fallback) — pola authStore.test.
const queryD1Mock = vi.fn();
const queryD1OneMock = vi.fn();
const changesD1Mock = vi.fn();
const queryMock = vi.fn();

vi.mock("@/lib/d1", () => ({
  queryD1: (...args: unknown[]) => queryD1Mock(...args),
  queryD1One: (...args: unknown[]) => queryD1OneMock(...args),
  changesD1: (...args: unknown[]) => changesD1Mock(...args),
}));

vi.mock("@/lib/db", () => ({
  query: (...args: unknown[]) => queryMock(...args),
  queryOne: vi.fn(async () => undefined),
}));

type QueryCall = [string, unknown[]];

const delivery = {
  tenantId: "t1",
  webhookId: "wh1",
  event: "message.received",
  url: "https://client.example.com/webhooks/pintasend",
  payload: '{"event":"message.received","data":{"body":"halo"}}',
  signature: "sha256=abc123",
};

beforeEach(() => {
  queryD1Mock.mockReset().mockResolvedValue([]);
  queryD1OneMock.mockReset().mockResolvedValue(undefined);
  changesD1Mock.mockReset().mockResolvedValue(1);
  queryMock.mockReset().mockResolvedValue([]);
});

describe("nextRetryDelayMs — backoff (pola akuntansi NalaNiaga)", () => {
  it("attempt 1 (immediate) → 0 ms", () => {
    expect(nextRetryDelayMs(0)).toBe(0);
  });

  it("setelah 1 gagal → +30 dtk", () => {
    expect(nextRetryDelayMs(1)).toBe(30_000);
  });

  it("setelah 2 gagal → +5 menit", () => {
    expect(nextRetryDelayMs(2)).toBe(300_000);
  });

  it("setelah >= 3 gagal → null (habis, dead-letter)", () => {
    expect(nextRetryDelayMs(3)).toBeNull();
    expect(nextRetryDelayMs(4)).toBeNull();
  });
});

describe("enqueueWebhookDelivery — INSERT outbox (pending)", () => {
  it("insert baris pending ke D1 dengan payload, signature & snapshot url", async () => {
    const id = await enqueueWebhookDelivery(delivery);
    expect(typeof id).toBe("string");

    expect(queryD1Mock).toHaveBeenCalledTimes(1);
    expect(queryMock).not.toHaveBeenCalled();
    const [sql, args] = queryD1Mock.mock.calls[0] as QueryCall;
    expect(sql).toContain('INSERT INTO "WebhookDelivery"');
    expect(sql).toContain("'pending'");
    expect(sql).toContain("VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', 0, ?, ?, ?)");
    expect(args).toContain(id);
    expect(args).toContain("t1");
    expect(args).toContain("wh1");
    expect(args).toContain("message.received");
    expect(args).toContain("https://client.example.com/webhooks/pintasend");
    expect(args).toContain(delivery.payload);
    expect(args).toContain("sha256=abc123");
    // nextAttemptAt, createdAt, updatedAt → ISO sekarang.
    for (const value of args.slice(7)) {
      expect(Number.isNaN(Date.parse(String(value)))).toBe(false);
    }
  });

  it("fallback ke Neon bila D1 throw (binding tidak tersedia)", async () => {
    queryD1Mock.mockRejectedValueOnce(new Error("Cloudflare binding tidak tersedia"));

    const id = await enqueueWebhookDelivery(delivery);

    expect(queryMock).toHaveBeenCalledTimes(1);
    const [sql, args] = queryMock.mock.calls[0] as QueryCall;
    expect(sql).toContain('INSERT INTO "WebhookDelivery"');
    expect(args).toContain(id);
    expect(args).toContain("t1");
    expect(args).toContain("wh1");
  });
});

describe("deliverWebhookOnce — fetch sinkron ke client", () => {
  it("HTTP 200 → ok true", async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => new Response("ok", { status: 200 }));
    const result = await deliverWebhookOnce(delivery.url, delivery.payload, delivery.signature, delivery.event, fetchImpl);

    expect(result.ok).toBe(true);
    expect(result.status).toBe(200);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(delivery.url);
    const headers = init.headers as Record<string, string>;
    expect(headers["x-pintasend-signature"]).toBe("sha256=abc123");
    expect(headers["x-pintasend-event"]).toBe("message.received");
    expect(init.body).toBe(delivery.payload);
  });

  it("HTTP 500 → ok false + status", async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => new Response("err", { status: 500 }));
    const result = await deliverWebhookOnce(delivery.url, delivery.payload, delivery.signature, delivery.event, fetchImpl);
    expect(result).toMatchObject({ ok: false, status: 500 });
  });

  it("fetch throw (jaringan down) → ok false, status null", async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => {
      throw new Error("ECONNREFUSED");
    });
    const result = await deliverWebhookOnce(delivery.url, delivery.payload, delivery.signature, delivery.event, fetchImpl);
    expect(result).toMatchObject({ ok: false, status: null });
    expect(result.error).toContain("ECONNREFUSED");
  });
});

describe("markWebhookDelivery — update status outbox", () => {
  it("update status/attempts/nextAttemptAt/lastError by id di D1", async () => {
    await markWebhookDelivery("d1", {
      status: "pending",
      attempts: 2,
      nextAttemptAt: new Date("2026-08-18T12:00:00.000Z"),
      lastError: "HTTP 500",
    });

    expect(changesD1Mock).toHaveBeenCalledTimes(1);
    expect(queryMock).not.toHaveBeenCalled();
    const [sql, args] = changesD1Mock.mock.calls[0] as QueryCall;
    expect(sql).toContain('UPDATE "WebhookDelivery"');
    expect(sql).toContain('"nextAttemptAt" = ?');
    expect(sql).toContain('"lastAttemptAt" = ?');
    expect(sql).toContain("WHERE id = ?");
    expect(args).toContain("d1");
    expect(args).toContain("pending");
    expect(args).toContain(2);
    expect(args).toContain("2026-08-18T12:00:00.000Z");
    expect(args).toContain("HTTP 500");
    // lastAttemptAt & updatedAt ISO.
    expect(Number.isNaN(Date.parse(String(args[4])))).toBe(false);
    expect(Number.isNaN(Date.parse(String(args[5])))).toBe(false);
  });

  it("nextAttemptAt null dikirim sebagai null", async () => {
    await markWebhookDelivery("d1", {
      status: "delivered",
      attempts: 1,
      nextAttemptAt: null,
      lastError: null,
    });

    const [, args] = changesD1Mock.mock.calls[0] as QueryCall;
    expect(args[2]).toBeNull();
    expect(args[3]).toBeNull();
  });

  it("fallback ke Neon bila D1 throw", async () => {
    changesD1Mock.mockRejectedValueOnce(new Error("D1 down"));
    await markWebhookDelivery("d1", {
      status: "pending",
      attempts: 2,
      nextAttemptAt: new Date("2026-08-18T12:00:00.000Z"),
      lastError: "HTTP 500",
    });

    expect(queryMock).toHaveBeenCalledTimes(1);
    const [sql, args] = queryMock.mock.calls[0] as QueryCall;
    expect(sql).toContain('UPDATE "WebhookDelivery"');
    expect(args).toContain("d1");
    expect(args).toContain("2026-08-18T12:00:00.000Z");
  });
});

describe("claimPendingDeliveries — batch utk worker on-demand", () => {
  it("D1: select pending yang sudah waktunya (nextAttemptAt <= ? ISO now)", async () => {
    queryD1Mock.mockResolvedValue([{ id: "d1", attempts: 1 }]);
    const rows = await claimPendingDeliveries(10);

    expect(rows).toEqual([{ id: "d1", attempts: 1 }]);
    expect(queryMock).not.toHaveBeenCalled();
    const [sql, args] = queryD1Mock.mock.calls[0] as QueryCall;
    expect(sql).toContain("status = 'pending'");
    expect(sql).toContain('("nextAttemptAt" IS NULL OR "nextAttemptAt" <= ?)');
    expect(sql).toContain("ORDER BY \"nextAttemptAt\" ASC LIMIT ?");
    expect(Number.isNaN(Date.parse(String(args[0])))).toBe(false);
    expect(args[1]).toBe(10);
  });

  it("fallback ke Neon bila D1 throw", async () => {
    queryD1Mock.mockRejectedValueOnce(new Error("D1 down"));
    queryMock.mockResolvedValueOnce([{ id: "d1", attempts: 1 }]);

    const rows = await claimPendingDeliveries(10);

    expect(rows).toEqual([{ id: "d1", attempts: 1 }]);
    const [sql, args] = queryMock.mock.calls[0] as QueryCall;
    expect(sql).toContain("status = 'pending'");
    expect(sql).toContain('"nextAttemptAt" <= now()');
    expect(sql).toContain("LIMIT");
    expect(args).toEqual([10]);
  });
});

describe("cancelPendingDeliveriesForTenant — webhook dihapus", () => {
  it("D1: pending tenant di-set failed (RETURNING id)", async () => {
    queryD1Mock.mockResolvedValue([{ id: "d1" }, { id: "d2" }]);
    const count = await cancelPendingDeliveriesForTenant("t1");

    expect(count).toBe(2);
    expect(queryMock).not.toHaveBeenCalled();
    const [sql, args] = queryD1Mock.mock.calls[0] as QueryCall;
    expect(sql).toContain('UPDATE "WebhookDelivery"');
    expect(sql).toContain("status = 'failed'");
    expect(sql).toContain("WHERE \"tenantId\" = ? AND status = 'pending' RETURNING id");
    expect(args).toContain("t1");
    expect(Number.isNaN(Date.parse(String(args[0])))).toBe(false);
  });

  it("fallback ke Neon bila D1 throw", async () => {
    queryD1Mock.mockRejectedValueOnce(new Error("D1 down"));
    queryMock.mockResolvedValueOnce([{ id: "d1" }]);

    const count = await cancelPendingDeliveriesForTenant("t1");

    expect(count).toBe(1);
    const [sql, args] = queryMock.mock.calls[0] as QueryCall;
    expect(sql).toContain('UPDATE "WebhookDelivery"');
    expect(sql).toContain("status = 'failed'");
    expect(args).toContain("t1");
  });
});

describe("nextPendingDeliveryDueAt — jadwal cron berikutnya", () => {
  it("D1: MIN(nextAttemptAt) baris pending", async () => {
    queryD1OneMock.mockResolvedValue({ next: "2026-08-18T12:00:00.000Z" });
    await expect(nextPendingDeliveryDueAt()).resolves.toBe("2026-08-18T12:00:00.000Z");
    const [sql] = queryD1OneMock.mock.calls[0] as QueryCall;
    expect(sql).toContain('MIN("nextAttemptAt")');
    expect(sql).toContain("status = 'pending'");
  });

  it("D1 tanpa baris pending → null", async () => {
    queryD1OneMock.mockResolvedValue(undefined);
    await expect(nextPendingDeliveryDueAt()).resolves.toBeNull();
  });

  it("D1 tidak tersedia → undefined", async () => {
    queryD1OneMock.mockRejectedValueOnce(new Error("D1 down"));
    await expect(nextPendingDeliveryDueAt()).resolves.toBeUndefined();
  });
});

describe("DELIVERY_MAX_ATTEMPTS", () => {
  it("3 percobaan (immediate + 30s + 5min) lalu dead-letter", () => {
    expect(DELIVERY_MAX_ATTEMPTS).toBe(3);
  });
});
