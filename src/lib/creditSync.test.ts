import { describe, it, expect, vi, beforeEach } from "vitest";
import { flushCreditSyncToNeon } from "./creditSync";
import { query } from "@/lib/db";
import { queryD1, queryD1One } from "@/lib/d1";

vi.mock("@/lib/db", () => ({
  query: vi.fn(async () => []),
}));

vi.mock("@/lib/d1", () => ({
  queryD1: vi.fn(async () => []),
  queryD1One: vi.fn(async () => undefined),
}));

const nq = query as unknown as ReturnType<typeof vi.fn>;
const d1q = queryD1 as unknown as ReturnType<typeof vi.fn>;
const d1q1 = queryD1One as unknown as ReturnType<typeof vi.fn>;

beforeEach(() => {
  for (const fn of [nq, d1q, d1q1]) fn.mockReset();
  nq.mockResolvedValue([]);
  d1q.mockResolvedValue([]);
  d1q1.mockResolvedValue(undefined);
});

describe("flushCreditSyncToNeon", () => {
  it("D1 tidak tersedia → ok true, nol, hasMore false, Neon tak disentuh", async () => {
    d1q.mockRejectedValueOnce(new Error("D1 unavailable"));
    expect(await flushCreditSyncToNeon()).toEqual({ ok: true, flushed: 0, hasMore: false });
    expect(nq).not.toHaveBeenCalled();
  });

  it("salin ledger Neon, upsert saldo absolut D1, lalu tandai neonSynced=1", async () => {
    d1q.mockResolvedValueOnce([
      { id: "l1", tenantId: "t1", orderId: null, delta: -2, reason: "send", refId: "r1", createdAt: "2026-12-18T00:00:00.000Z" },
      { id: "l2", tenantId: "t1", orderId: null, delta: -1, reason: "send", refId: "r2", createdAt: "2026-12-18T00:00:01.000Z" },
    ]);
    d1q1.mockResolvedValueOnce({ balance: 97 }); // saldo absolut D1

    expect(await flushCreditSyncToNeon(2)).toEqual({ ok: true, flushed: 2, hasMore: true });

    const ledgerInsert = nq.mock.calls[0][0] as string;
    expect(ledgerInsert).toContain('INSERT INTO "CreditLedger"');
    expect(ledgerInsert).toContain('ON CONFLICT ("refId") WHERE "refId" IS NOT NULL DO NOTHING');
    expect(nq.mock.calls[0][1]).toEqual(["l1", "t1", null, -2, "send", "r1", "2026-12-18T00:00:00.000Z"]);

    const balanceUpsert = nq.mock.calls[2][0] as string;
    expect(balanceUpsert).toContain('INSERT INTO "TenantBalance"');
    expect(balanceUpsert).toContain("ON CONFLICT (\"tenantId\") DO UPDATE SET balance = EXCLUDED.balance");
    expect(nq.mock.calls[2][1]).toEqual(["t1", 97]);

    const mark = d1q.mock.calls[1];
    expect(mark[0]).toContain('UPDATE "CreditLedger" SET neonSynced = 1 WHERE id IN (?,?)');
    expect(mark[1]).toEqual(["l1", "l2"]);
  });

  it("gagal tulis Neon satu tenant → baris tidak ditandai synced, tenant lain tetap jalan", async () => {
    d1q.mockResolvedValueOnce([
      { id: "l1", tenantId: "t1", orderId: null, delta: -1, reason: "send", refId: "r1", createdAt: "2026-12-18T00:00:00.000Z" },
      { id: "l2", tenantId: "t2", orderId: null, delta: -1, reason: "send", refId: "r2", createdAt: "2026-12-18T00:00:01.000Z" },
    ]);
    d1q1.mockResolvedValueOnce({ balance: 7 }); // saldo absolut t2
    nq.mockRejectedValueOnce(new Error("Neon down")); // l1 insert gagal
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    const res = await flushCreditSyncToNeon(10);
    expect(res).toEqual({ ok: true, flushed: 1, hasMore: false });
    expect(d1q1.mock.calls[0][1]).toEqual(["t2"]); // t1 tidak sempat baca saldo
    // l2 sukses → ditandai; l1 tidak.
    const mark = d1q.mock.calls.find((c) => String(c[0]).includes("SET neonSynced = 1"));
    expect(mark?.[1]).toEqual(["l2"]);
    expect(errSpy).toHaveBeenCalled();
    errSpy.mockRestore();
  });
});
