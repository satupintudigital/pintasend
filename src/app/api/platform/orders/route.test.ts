import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/audit", () => ({ recordAuditFromSession: vi.fn() }));
vi.mock("@/lib/platform", () => ({
  listPlatformOrdersPaginated: vi.fn(),
  cancelPlatformOrder: vi.fn(),
}));

import { auth } from "@/lib/auth";
import { recordAuditFromSession } from "@/lib/audit";
import { cancelPlatformOrder, listPlatformOrdersPaginated } from "@/lib/platform";
import { GET as LIST } from "./route";
import { POST as CANCEL } from "./[id]/cancel/route";

const mockedAuth = vi.mocked(auth);
const mockedAudit = vi.mocked(recordAuditFromSession);
const mockedList = vi.mocked(listPlatformOrdersPaginated);
const mockedCancel = vi.mocked(cancelPlatformOrder);

const platformSession = {
  user: { id: "u-p", email: "platform@pintasend.test", role: "platform_admin", tenantId: "t-platform" },
};
const ownerSession = {
  user: { id: "u1", email: "owner@x.y", role: "owner", tenantId: "t1" },
};
const params = { params: Promise.resolve({ id: "ord-1" }) };

beforeEach(() => vi.clearAllMocks());

describe("GET /api/platform/orders", () => {
  it("401 tanpa session; 403 bukan platform_admin", async () => {
    const req = new Request("http://x/api/platform/orders");
    mockedAuth.mockResolvedValue(null as never);
    expect((await LIST(req)).status).toBe(401);
    mockedAuth.mockResolvedValue(ownerSession as never);
    expect((await LIST(req)).status).toBe(403);
  });

  it("200 meneruskan filter, sort, dan pagination", async () => {
    mockedAuth.mockResolvedValue(platformSession as never);
    mockedList.mockResolvedValue({
      orders: [{ id: "ord-1", tenantName: "Toko A" } as never],
      total: 1,
      page: 2,
      pageSize: 10,
    });
    const res = await LIST(
      new Request(
        "http://x/api/platform/orders?q=Toko&status=pending&kind=topup&sortBy=amount&sortDir=asc&page=2&pageSize=10",
      ),
    );
    expect(res.status).toBe(200);
    expect(mockedList).toHaveBeenCalledWith({
      q: "Toko",
      status: "pending",
      kind: "topup",
      sortBy: "amount",
      sortDir: "asc",
      page: 2,
      pageSize: 10,
    });
    const body = await res.json();
    expect(body.total).toBe(1);
    expect(body.page).toBe(2);
    expect(body.pageSize).toBe(10);
  });

  it("400 jika sortBy tidak valid", async () => {
    mockedAuth.mockResolvedValue(platformSession as never);
    const res = await LIST(new Request("http://x/api/platform/orders?sortBy=drop_table"));
    expect(res.status).toBe(400);
    expect(mockedList).not.toHaveBeenCalled();
  });
});

describe("POST /api/platform/orders/[id]/cancel", () => {
  it("401 tanpa session; 403 bukan platform_admin", async () => {
    const req = new Request("http://x/api/platform/orders/ord-1/cancel", { method: "POST" });
    mockedAuth.mockResolvedValue(null as never);
    expect((await CANCEL(req, params)).status).toBe(401);
    mockedAuth.mockResolvedValue(ownerSession as never);
    expect((await CANCEL(req, params)).status).toBe(403);
  });

  it("404 jika order tidak ditemukan", async () => {
    mockedAuth.mockResolvedValue(platformSession as never);
    mockedCancel.mockResolvedValue({ ok: false, reason: "not_found" });
    const res = await CANCEL(
      new Request("http://x/api/platform/orders/ord-1/cancel", { method: "POST" }),
      params,
    );
    expect(res.status).toBe(404);
  });

  it("409 jika order bukan pending", async () => {
    mockedAuth.mockResolvedValue(platformSession as never);
    mockedCancel.mockResolvedValue({ ok: false, reason: "not_pending", status: "paid" });
    const res = await CANCEL(
      new Request("http://x/api/platform/orders/ord-1/cancel", { method: "POST" }),
      params,
    );
    expect(res.status).toBe(409);
  });

  it("200 cancel berhasil + catat audit", async () => {
    mockedAuth.mockResolvedValue(platformSession as never);
    mockedCancel.mockResolvedValue({ ok: true });
    const res = await CANCEL(
      new Request("http://x/api/platform/orders/ord-1/cancel", { method: "POST" }),
      params,
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(mockedAudit).toHaveBeenCalledWith(
      platformSession,
      expect.objectContaining({ action: "order.cancel", targetType: "order", targetId: "ord-1" }),
    );
  });
});
