import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/rate-limit", () => ({
  checkRateLimit: vi.fn(async () => ({ allowed: true, retryAfterSec: 0 })),
  clientIp: () => "127.0.0.1",
  rateLimitResponse: () => Response.json({ error: "rate limited" }, { status: 429 }),
}));
vi.mock("@/lib/audit", () => ({
  recordAuditFromSession: vi.fn(async () => undefined),
}));
vi.mock("@/lib/webhookDelivery", async () => {
  const actual = await vi.importActual<typeof import("@/lib/webhookDelivery")>(
    "@/lib/webhookDelivery",
  );
  return {
    ...actual,
    listWebhookDeliveriesForTenant: vi.fn(),
    getWebhookDeliveryForTenant: vi.fn(),
    deliverWebhookOnce: vi.fn(),
    markWebhookDelivery: vi.fn(async () => undefined),
  };
});

import { auth } from "@/lib/auth";
import { recordAuditFromSession } from "@/lib/audit";
import {
  deliverWebhookOnce,
  getWebhookDeliveryForTenant,
  listWebhookDeliveriesForTenant,
  markWebhookDelivery,
  type WebhookDeliveryRow,
} from "@/lib/webhookDelivery";
import { GET } from "./route";
import { POST as RETRY } from "./[id]/retry/route";

const mockedAuth = vi.mocked(auth);
const mockedList = vi.mocked(listWebhookDeliveriesForTenant);
const mockedGet = vi.mocked(getWebhookDeliveryForTenant);
const mockedDeliver = vi.mocked(deliverWebhookOnce);
const mockedMark = vi.mocked(markWebhookDelivery);
const mockedAudit = vi.mocked(recordAuditFromSession);

const session = (role: string, tenantId = "t1") =>
  ({ user: { id: "u1", email: "owner@t1.id", name: "Owner", role, tenantId } }) as never;

const sampleDelivery: WebhookDeliveryRow = {
  id: "del-1",
  tenantId: "t1",
  webhookId: "wh-1",
  event: "message.received",
  url: "https://example.com/hook",
  payload: '{"event":"message.received"}',
  signature: "sha256=abc",
  status: "failed",
  attempts: 3,
  nextAttemptAt: null,
  lastError: "HTTP 500",
  lastAttemptAt: "2026-12-27T10:00:00.000Z",
  createdAt: "2026-12-27T09:55:00.000Z",
  updatedAt: "2026-12-27T10:00:00.000Z",
};

describe("GET /api/admin/webhooks/logs", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns 401 without session and 403 for member/supervisor", async () => {
    mockedAuth.mockResolvedValueOnce(null as never);
    expect((await GET(new Request("http://localhost/api/admin/webhooks/logs"))).status).toBe(401);

    mockedAuth.mockResolvedValueOnce(session("member"));
    expect((await GET(new Request("http://localhost/api/admin/webhooks/logs"))).status).toBe(403);

    mockedAuth.mockResolvedValueOnce(session("supervisor"));
    expect((await GET(new Request("http://localhost/api/admin/webhooks/logs"))).status).toBe(403);
  });

  it("returns 400 on invalid status, sortBy, sortDir, or pageSize", async () => {
    mockedAuth.mockResolvedValue(session("owner"));

    expect(
      (await GET(new Request("http://localhost/api/admin/webhooks/logs?status=unknown"))).status,
    ).toBe(400);
    expect(
      (await GET(new Request("http://localhost/api/admin/webhooks/logs?sortBy=payload;DROP"))).status,
    ).toBe(400);
    expect(
      (await GET(new Request("http://localhost/api/admin/webhooks/logs?sortDir=sideways"))).status,
    ).toBe(400);
    expect(
      (await GET(new Request("http://localhost/api/admin/webhooks/logs?pageSize=500"))).status,
    ).toBe(400);
  });

  it("treats empty query params as defaults and returns paginated tenant-scoped logs", async () => {
    mockedAuth.mockResolvedValueOnce(session("tenant_admin", "tA"));
    const item = {
      id: sampleDelivery.id,
      tenantId: "tA",
      webhookId: sampleDelivery.webhookId,
      event: sampleDelivery.event,
      url: sampleDelivery.url,
      payload: sampleDelivery.payload,
      status: sampleDelivery.status,
      attempts: sampleDelivery.attempts,
      nextAttemptAt: sampleDelivery.nextAttemptAt,
      lastError: sampleDelivery.lastError,
      lastAttemptAt: sampleDelivery.lastAttemptAt,
      createdAt: sampleDelivery.createdAt,
      updatedAt: sampleDelivery.updatedAt,
    };
    mockedList.mockResolvedValueOnce({ items: [item], total: 1, page: 1, pageSize: 20 });

    const res = await GET(
      new Request(
        "http://localhost/api/admin/webhooks/logs?page=&pageSize=&status=&event=&q=&sortBy=&sortDir=",
      ),
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, items: [item], total: 1, page: 1, pageSize: 20 });
    expect(mockedList).toHaveBeenCalledWith("tA", {
      page: 1,
      pageSize: 20,
      status: undefined,
      event: undefined,
      q: undefined,
      sortBy: "createdAt",
      sortDir: "desc",
    });
  });

  it("passes whitelisted filters and sorting to store", async () => {
    mockedAuth.mockResolvedValueOnce(session("owner", "t1"));
    mockedList.mockResolvedValueOnce({ items: [], total: 0, page: 2, pageSize: 10 });

    const res = await GET(
      new Request(
        "http://localhost/api/admin/webhooks/logs?page=2&pageSize=10&status=failed&event=message.received&q=timeout&sortBy=attempts&sortDir=asc",
      ),
    );
    expect(res.status).toBe(200);
    expect(mockedList).toHaveBeenCalledWith("t1", {
      page: 2,
      pageSize: 10,
      status: "failed",
      event: "message.received",
      q: "timeout",
      sortBy: "attempts",
      sortDir: "asc",
    });
  });
});

describe("POST /api/admin/webhooks/logs/[id]/retry", () => {
  beforeEach(() => vi.clearAllMocks());

  const retryParams = (id = "del-1") => ({ params: Promise.resolve({ id }) });
  const retryReq = () =>
    new Request("http://localhost/api/admin/webhooks/logs/del-1/retry", { method: "POST" });

  it("returns 401 without session and 403 for member", async () => {
    mockedAuth.mockResolvedValueOnce(null as never);
    expect((await RETRY(retryReq(), retryParams())).status).toBe(401);

    mockedAuth.mockResolvedValueOnce(session("member"));
    expect((await RETRY(retryReq(), retryParams())).status).toBe(403);
  });

  it("returns 404 when delivery is not found for tenant", async () => {
    mockedAuth.mockResolvedValueOnce(session("owner", "t1"));
    mockedGet.mockResolvedValueOnce(undefined);

    const res = await RETRY(retryReq(), retryParams("del-other"));
    expect(res.status).toBe(404);
    expect(mockedGet).toHaveBeenCalledWith("del-other", "t1");
    expect(mockedDeliver).not.toHaveBeenCalled();
  });

  it("delivers immediately, marks delivered, audits, and returns ok + status", async () => {
    const sess = session("owner", "t1");
    mockedAuth.mockResolvedValueOnce(sess);
    mockedGet.mockResolvedValueOnce(sampleDelivery);
    mockedDeliver.mockResolvedValueOnce({ ok: true, status: 200, error: null });

    const res = await RETRY(retryReq(), retryParams("del-1"));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, status: "delivered" });
    expect(mockedDeliver).toHaveBeenCalledWith(
      sampleDelivery.url,
      sampleDelivery.payload,
      sampleDelivery.signature,
      sampleDelivery.event,
    );
    expect(mockedMark).toHaveBeenCalledWith("del-1", {
      status: "delivered",
      attempts: 4,
      nextAttemptAt: null,
      lastError: null,
    });
    expect(mockedAudit).toHaveBeenCalledWith(
      sess,
      expect.objectContaining({
        tenantId: "t1",
        action: "webhook.delivery.retry",
        targetType: "webhook_delivery",
        targetId: "del-1",
      }),
    );
  });

  it("marks failed when retry fails at/after max attempts and pending when below max", async () => {
    mockedAuth.mockResolvedValueOnce(session("tenant_admin", "t1"));
    mockedGet.mockResolvedValueOnce(sampleDelivery); // attempts: 3
    mockedDeliver.mockResolvedValueOnce({ ok: false, status: 503, error: "HTTP 503" });

    const rFailed = await RETRY(retryReq(), retryParams("del-1"));
    expect(rFailed.status).toBe(200);
    expect(await rFailed.json()).toEqual({ ok: true, status: "failed" });
    expect(mockedMark).toHaveBeenCalledWith("del-1", {
      status: "failed",
      attempts: 4,
      nextAttemptAt: null,
      lastError: "HTTP 503",
    });

    mockedAuth.mockResolvedValueOnce(session("tenant_admin", "t1"));
    mockedGet.mockResolvedValueOnce({ ...sampleDelivery, status: "pending", attempts: 1 });
    mockedDeliver.mockResolvedValueOnce({ ok: false, status: null, error: "timeout" });

    const rPending = await RETRY(retryReq(), retryParams("del-1"));
    expect(rPending.status).toBe(200);
    expect(await rPending.json()).toEqual({ ok: true, status: "pending" });
    expect(mockedMark).toHaveBeenLastCalledWith(
      "del-1",
      expect.objectContaining({
        status: "pending",
        attempts: 2,
        lastError: "timeout",
        nextAttemptAt: expect.any(Date),
      }),
    );
  });
});
