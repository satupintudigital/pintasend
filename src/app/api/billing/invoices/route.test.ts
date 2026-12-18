import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "./route";
import { auth } from "@/lib/auth";
import { query } from "@/lib/db";

vi.mock("@/lib/auth", () => ({
  auth: vi.fn(),
}));

vi.mock("@/lib/db", () => ({
  query: vi.fn(),
}));

describe("GET /api/billing/invoices", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns 401 when unauthenticated and 403 for operator role", async () => {
    vi.mocked(auth).mockResolvedValueOnce(null as never);
    const r401 = await GET(new Request("https://pintasend.test/api/billing/invoices"));
    expect(r401.status).toBe(401);

    vi.mocked(auth).mockResolvedValueOnce({
      user: { id: "u2", tenantId: "t1", role: "agent" },
    } as never);
    const r403 = await GET(new Request("https://pintasend.test/api/billing/invoices"));
    expect(r403.status).toBe(403);
  });

  it("unifies Order and unlinked Invoice rows, computes summary, filters by status/search, and paginates", async () => {
    vi.mocked(auth).mockResolvedValue({
      user: { id: "u1", tenantId: "t1", role: "owner" },
    } as never);

    vi.mocked(query)
      .mockResolvedValueOnce([
        {
          id: "ord-1",
          kind: "first_subscription",
          status: "paid",
          invoiceId: null,
          amount: 199000,
          itemsJson: JSON.stringify([{ type: "plan", name: "Paket Latte", quantity: 1, unitPrice: 199000 }]),
          periodStart: "2026-11-01T00:00:00Z",
          periodEnd: "2026-12-01T00:00:00Z",
          payMethod: "QRIS",
          payCode: null,
          checkoutUrl: null,
          expiresAt: null,
          paidAt: "2026-11-01T01:00:00Z",
          createdAt: "2026-11-01T00:05:00Z",
        },
        {
          id: "ord-2",
          kind: "renewal_subscription",
          status: "pending",
          invoiceId: "inv-1",
          amount: 199000,
          itemsJson: JSON.stringify([{ type: "plan", name: "Perpanjangan Paket Latte", quantity: 1, unitPrice: 199000 }]),
          periodStart: "2026-12-01T00:00:00Z",
          periodEnd: "2027-01-01T00:00:00Z",
          payMethod: "BRIVA",
          payCode: "123456",
          checkoutUrl: "https://tripay.co.id/checkout/T123",
          expiresAt: "2026-12-19T00:00:00Z",
          paidAt: null,
          createdAt: "2026-12-18T00:05:00Z",
        },
      ])
      .mockResolvedValueOnce([
        // inv-1 is already linked by ord-2 -> must be deduplicated!
        {
          id: "inv-1",
          planId: "p1",
          planName: "Paket Latte",
          priceMonthly: 199000,
          periodStart: "2026-12-01T00:00:00Z",
          periodEnd: "2027-01-01T00:00:00Z",
          status: "issued",
          paidAt: null,
          createdAt: "2026-12-18T00:00:00Z",
        },
        // inv-2 has no order -> included!
        {
          id: "inv-2",
          planId: "p1",
          planName: "Paket Mocha",
          priceMonthly: 399000,
          periodStart: "2026-10-01T00:00:00Z",
          periodEnd: "2026-11-01T00:00:00Z",
          status: "issued",
          paidAt: null,
          createdAt: "2026-10-01T00:00:00Z",
        },
      ]);

    const res = await GET(
      new Request("https://pintasend.test/api/billing/invoices?status=unpaid&page=1&pageSize=1"),
    );
    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      ok: boolean;
      data: {
        summary: { unpaidCount: number; unpaidAmount: number; paidCount: number; paidAmount: number; totalCount: number };
        items: Array<{ id: string; status: string; title: string }>;
        pagination: { page: number; pageSize: number; total: number; totalPages: number };
      };
    };

    expect(json.ok).toBe(true);
    expect(json.data.summary).toEqual({
      unpaidCount: 2,
      unpaidAmount: 598000,
      paidCount: 1,
      paidAmount: 199000,
      totalCount: 3,
    });
    expect(json.data.pagination).toEqual({
      page: 1,
      pageSize: 1,
      total: 2,
      totalPages: 2,
    });
    expect(json.data.items).toHaveLength(1);
    expect(json.data.items[0].id).toBe("ord-2");
    expect(json.data.items[0].status).toBe("unpaid");
  });
});
