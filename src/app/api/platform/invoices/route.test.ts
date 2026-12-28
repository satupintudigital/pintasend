import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/audit", () => ({ recordAuditFromSession: vi.fn() }));
vi.mock("@/lib/db", () => ({ query: vi.fn() }));
vi.mock("@/lib/platform", () => ({ listPlans: vi.fn() }));
vi.mock("@/lib/invoices", () => ({
  generateMonthlyInvoices: vi.fn(),
  listInvoices: vi.fn(),
  createManualInvoice: vi.fn(),
  voidInvoice: vi.fn(),
  markInvoicePaid: vi.fn(),
  exportInvoicesCsv: vi.fn(),
}));

import { auth } from "@/lib/auth";
import { query } from "@/lib/db";
import {
  generateMonthlyInvoices,
  listInvoices,
  createManualInvoice,
  voidInvoice,
  markInvoicePaid,
  exportInvoicesCsv,
} from "@/lib/invoices";
import { GET as LIST, POST as CREATE } from "./route";
import { POST as GENERATE } from "./generate/route";
import { GET as EXPORT } from "./export/route";
import { POST as ACT, DELETE as REMOVE } from "./[id]/route";

const mockedAuth = vi.mocked(auth);
const mockedQuery = vi.mocked(query);
const mockedList = vi.mocked(listInvoices);
const mockedCreate = vi.mocked(createManualInvoice);
const mockedGenerate = vi.mocked(generateMonthlyInvoices);
const mockedVoid = vi.mocked(voidInvoice);
const mockedPaid = vi.mocked(markInvoicePaid);
const mockedCsv = vi.mocked(exportInvoicesCsv);

const platformSession = {
  user: { id: "u-p", email: "platform@pintasend.test", role: "platform_admin", tenantId: "t-platform" },
};
const ownerSession = {
  user: { id: "u1", email: "owner@x.y", role: "owner", tenantId: "t1" },
};

function jsonReq(body: unknown) {
  return new Request("http://x/api/platform/invoices", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

beforeEach(() => vi.clearAllMocks());

describe("guard", () => {
  it("401/403 untuk akses non-platform", async () => {
    const req = new Request("http://x/api/platform/invoices");
    mockedAuth.mockResolvedValue(null as never);
    expect((await LIST(req)).status).toBe(401);
    mockedAuth.mockResolvedValue(ownerSession as never);
    expect((await LIST(req)).status).toBe(403);
  });
});

describe("GET /api/platform/invoices (list)", () => {
  it("200 — filter diteruskan ke service", async () => {
    mockedAuth.mockResolvedValue(platformSession as never);
    mockedList.mockResolvedValue({ invoices: [], total: 0 });
    const res = await LIST(
      new Request("http://x/api/platform/invoices?status=issued&page=1&limit=20"),
    );
    expect(res.status).toBe(200);
    expect(mockedList).toHaveBeenCalledWith(
      expect.objectContaining({ status: "issued", page: 1, limit: 20 }),
    );
  });
});

describe("POST /api/platform/invoices/generate", () => {
  it("201 generate periode valid", async () => {
    mockedAuth.mockResolvedValue(platformSession as never);
    mockedGenerate.mockResolvedValue({ created: 3, skipped: 1 });
    const res = await GENERATE(jsonReq({ year: 2026, month: 9 }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.created).toBe(3);
  });

  it("400 periode tidak valid", async () => {
    mockedAuth.mockResolvedValue(platformSession as never);
    const res = await GENERATE(jsonReq({ year: 2026, month: 13 }));
    expect(res.status).toBe(400);
    expect(mockedGenerate).not.toHaveBeenCalled();
  });
});

describe("POST /api/platform/invoices/[id] (void/mark_paid)", () => {
  it("void & mark_paid delegasi ke service", async () => {
    mockedAuth.mockResolvedValue(platformSession as never);
    mockedVoid.mockResolvedValue({ ok: true });
    mockedPaid.mockResolvedValue({ ok: true });
    const params = { params: Promise.resolve({ id: "i1" }) };
    expect((await ACT(jsonReq({ action: "void" }), params)).status).toBe(200);
    expect(mockedVoid).toHaveBeenCalledWith("i1");
    expect((await ACT(jsonReq({ action: "mark_paid" }), params)).status).toBe(200);
    expect(mockedPaid).toHaveBeenCalledWith("i1");
  });

  it("action tak dikenal → 400", async () => {
    mockedAuth.mockResolvedValue(platformSession as never);
    const params = { params: Promise.resolve({ id: "i1" }) };
    expect((await ACT(jsonReq({ action: "hapus" }), params)).status).toBe(400);
  });
});

describe("GET /api/platform/invoices/export", () => {
  it("200 CSV", async () => {
    mockedAuth.mockResolvedValue(platformSession as never);
    mockedList.mockResolvedValue({ invoices: [], total: 0 });
    mockedCsv.mockReturnValue("periodeStart,tenantId\n");
    const res = await EXPORT(new Request("http://x/api/platform/invoices/export"));
    expect(res.status).toBe(200);
    expect(await res.text()).toContain("periodeStart");
  });
});

describe("POST /api/platform/invoices (manual create)", () => {
  const validPayload = {
    tenantId: "t1",
    planId: "p1",
    planName: "Pro",
    priceMonthly: 150000,
    periodStart: "2026-12-01T00:00:00.000Z",
    periodEnd: "2027-01-01T00:00:00.000Z",
  };

  it("401 tanpa session; 403 bukan platform_admin", async () => {
    mockedAuth.mockResolvedValue(null as never);
    expect((await CREATE(jsonReq(validPayload))).status).toBe(401);
    mockedAuth.mockResolvedValue(ownerSession as never);
    expect((await CREATE(jsonReq(validPayload))).status).toBe(403);
  });

  it("400 payload tidak valid atau periodEnd <= periodStart", async () => {
    mockedAuth.mockResolvedValue(platformSession as never);
    expect((await CREATE(jsonReq({ tenantId: "t1" }))).status).toBe(400);
    expect(
      (
        await CREATE(
          jsonReq({
            ...validPayload,
            periodStart: "2027-01-01T00:00:00.000Z",
            periodEnd: "2026-12-01T00:00:00.000Z",
          }),
        )
      ).status,
    ).toBe(400);
    expect(mockedCreate).not.toHaveBeenCalled();
  });

  it("409 duplicate tenant+periodStart", async () => {
    mockedAuth.mockResolvedValue(platformSession as never);
    mockedCreate.mockResolvedValue({ ok: false, reason: "conflict" });
    expect((await CREATE(jsonReq(validPayload))).status).toBe(409);
  });

  it("404 jika tenant tidak ditemukan", async () => {
    mockedAuth.mockResolvedValue(platformSession as never);
    mockedCreate.mockResolvedValue({ ok: false, reason: "tenant_not_found" });
    expect((await CREATE(jsonReq(validPayload))).status).toBe(404);
  });

  it("201 membuat invoice manual", async () => {
    mockedAuth.mockResolvedValue(platformSession as never);
    mockedCreate.mockResolvedValue({
      ok: true,
      invoice: {
        id: "inv-1",
        tenantId: "t1",
        tenantName: "Toko A",
        planId: "p1",
        planName: "Pro",
        priceMonthly: 150000,
        periodStart: validPayload.periodStart,
        periodEnd: validPayload.periodEnd,
        status: "issued",
        paidAt: null,
        createdAt: "2026-12-28T00:00:00.000Z",
      },
    });
    const res = await CREATE(jsonReq(validPayload));
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.invoice.id).toBe("inv-1");
  });
});

describe("DELETE /api/platform/invoices/[id] (void-only)", () => {
  const params = { params: Promise.resolve({ id: "i1" }) };
  const delReq = () => new Request("http://x/api/platform/invoices/i1", { method: "DELETE" });

  it("401 tanpa session; 403 bukan platform_admin", async () => {
    mockedAuth.mockResolvedValue(null as never);
    expect((await REMOVE(delReq(), params)).status).toBe(401);
    mockedAuth.mockResolvedValue(ownerSession as never);
    expect((await REMOVE(delReq(), params)).status).toBe(403);
  });

  it("404 jika invoice tidak ditemukan", async () => {
    mockedAuth.mockResolvedValue(platformSession as never);
    mockedQuery.mockResolvedValue([]);
    expect((await REMOVE(delReq(), params)).status).toBe(404);
  });

  it("409 jika invoice sudah paid", async () => {
    mockedAuth.mockResolvedValue(platformSession as never);
    mockedQuery.mockResolvedValue([{ id: "i1", status: "paid" }]);
    expect((await REMOVE(delReq(), params)).status).toBe(409);
    expect(mockedVoid).not.toHaveBeenCalled();
  });

  it("200 void invoice issued berhasil", async () => {
    mockedAuth.mockResolvedValue(platformSession as never);
    mockedQuery.mockResolvedValue([{ id: "i1", status: "issued" }]);
    mockedVoid.mockResolvedValue({ ok: true });
    const res = await REMOVE(delReq(), params);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(mockedVoid).toHaveBeenCalledWith("i1");
  });
});
