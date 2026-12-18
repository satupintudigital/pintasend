import { describe, it, expect, vi, beforeEach } from "vitest";
import { getBalance, addCredit, spendCredit, prepaidSendGate } from "./credit";
import { query, queryOne } from "@/lib/db";
import { queryD1, queryD1One } from "@/lib/d1";
import { kvDelete } from "@/lib/cache";
import { markWorkSignal } from "@/lib/workSignal";

vi.mock("@/lib/db", () => ({
  query: vi.fn(async () => []),
  queryOne: vi.fn(async () => undefined),
}));

vi.mock("@/lib/d1", () => ({
  queryD1: vi.fn(async () => []),
  queryD1One: vi.fn(async () => undefined),
}));

vi.mock("@/lib/cache", () => ({
  readCached: vi.fn(async (opts: { fromD1: () => Promise<unknown>; fromNeon: () => Promise<unknown> }) => {
    const d1 = await opts.fromD1();
    if (d1 !== null && d1 !== undefined) return d1;
    const neon = await opts.fromNeon();
    return neon ?? null;
  }),
  kvDelete: vi.fn(async () => {}),
}));

vi.mock("@/lib/workSignal", () => ({
  markWorkSignal: vi.fn(async () => {}),
}));

const nq = query as unknown as ReturnType<typeof vi.fn>;
const nq1 = queryOne as unknown as ReturnType<typeof vi.fn>;
const d1q = queryD1 as unknown as ReturnType<typeof vi.fn>;
const d1q1 = queryD1One as unknown as ReturnType<typeof vi.fn>;
const kvDel = kvDelete as unknown as ReturnType<typeof vi.fn>;
const signal = markWorkSignal as unknown as ReturnType<typeof vi.fn>;

beforeEach(() => {
  for (const fn of [nq, nq1, d1q, d1q1, kvDel, signal]) fn.mockReset();
  d1q.mockResolvedValue([]);
  d1q1.mockResolvedValue(undefined);
  nq.mockResolvedValue([]);
  nq1.mockResolvedValue(undefined);
  kvDel.mockResolvedValue(undefined);
  signal.mockResolvedValue(undefined);
});

describe("credit (saldo prepaid)", () => {
  describe("getBalance", () => {
    it("D1-first: baca TenantBalance D1 tanpa menyentuh Neon", async () => {
      d1q1.mockResolvedValueOnce({ balance: 150 });
      expect(await getBalance("t1")).toBe(150);
      expect(d1q1.mock.calls[0][0]).toContain('SELECT balance FROM "TenantBalance"');
      expect(d1q1.mock.calls[0][1]).toEqual(["t1"]);
      expect(nq1).not.toHaveBeenCalled();
    });

    it("D1 baris hilang → hydrate dari Neon lalu INSERT OR REPLACE", async () => {
      d1q1.mockResolvedValueOnce(undefined);
      nq1.mockResolvedValueOnce({ balance: 150 });
      expect(await getBalance("t1")).toBe(150);
      expect(nq1.mock.calls[0][1]).toEqual(["t1"]);
      const hydrate = d1q.mock.calls[0];
      expect(hydrate[0]).toContain('INSERT OR REPLACE INTO "TenantBalance"');
      expect(hydrate[1][0]).toBe("t1");
      expect(hydrate[1][1]).toBe(150);
      expect(typeof hydrate[1][2]).toBe("string");
    });

    it("D1 tidak tersedia → fallback Neon (queryNeon)", async () => {
      d1q1.mockRejectedValueOnce(new Error("D1 unavailable"));
      nq1.mockResolvedValueOnce({ balance: 90 });
      expect(await getBalance("t1")).toBe(90);
      expect(nq1.mock.calls[0][0]).toContain('FROM "TenantBalance" WHERE "tenantId" = $1');
      expect(d1q).not.toHaveBeenCalled();
    });

    it("default 0 bila Neon tidak punya baris", async () => {
      d1q1.mockResolvedValueOnce(undefined);
      nq1.mockResolvedValueOnce(undefined);
      expect(await getBalance("t1")).toBe(0);
      expect(d1q.mock.calls[0][1][1]).toBe(0);
    });
  });

  describe("addCredit", () => {
    it("Neon (SSOT) lalu mirror ke D1 dengan neonSynced=1", async () => {
      nq.mockResolvedValueOnce([{ balance: 250 }]); // RETURNING balance
      const balance = await addCredit({ tenantId: "t1", messages: 250, orderId: "ord-1" });
      expect(balance).toBe(250);
      const upsert = nq.mock.calls[0][0] as string;
      expect(upsert).toContain('INSERT INTO "TenantBalance"');
      expect(upsert).toContain('ON CONFLICT ("tenantId") DO UPDATE');
      expect(nq.mock.calls[0][1]).toEqual(["t1", 250]);
      const ledger = nq.mock.calls[1][0] as string;
      expect(ledger).toContain('INSERT INTO "CreditLedger"');
      expect(ledger).toContain("DO NOTHING");
      expect(nq.mock.calls[1][1]).toEqual([expect.any(String), "t1", "ord-1", 250, "topup", "ord-1"]);

      expect(d1q.mock.calls[0][0]).toContain('INSERT INTO "TenantBalance" (tenantId, balance, updatedAt)');
      expect(d1q.mock.calls[0][0]).toContain("ON CONFLICT(tenantId) DO UPDATE SET balance");
      expect(d1q.mock.calls[0][1][0]).toBe("t1");
      expect(d1q.mock.calls[0][1][1]).toBe(250);
      const d1Ledger = d1q.mock.calls[1][0] as string;
      expect(d1Ledger).toContain("INSERT OR IGNORE INTO");
      expect(d1Ledger).toContain("neonSynced)");
      expect(d1Ledger).toContain("VALUES (?, ?, ?, ?, ?, ?, ?, 1)");
      expect(d1q.mock.calls[1][1][1]).toBe("t1");
      expect(d1q.mock.calls[1][1][2]).toBe("ord-1");
      expect(kvDel).toHaveBeenCalledWith("balance:t1");
    });

    it("D1 tidak tersedia → top-up tetap sukses lewat Neon", async () => {
      nq.mockResolvedValueOnce([{ balance: 10 }]);
      d1q.mockRejectedValue(new Error("D1 unavailable"));
      expect(await addCredit({ tenantId: "t1", messages: 10 })).toBe(10);
      expect(nq).toHaveBeenCalledTimes(2);
    });
  });

  describe("spendCredit (D1-first)", () => {
    it("cukup → UPDATE atomik D1, ledger neonSynced=0, signal creditSync; Neon tak disentuh", async () => {
      d1q1.mockResolvedValueOnce({ balance: 50 }); // RETURNING balance
      const res = await spendCredit({ tenantId: "t1", messages: 1, refId: "msg-1" });
      expect(res).toEqual({ ok: true, balance: 50 });
      const upd = d1q1.mock.calls[0][0] as string;
      expect(upd).toContain('UPDATE "TenantBalance"');
      expect(upd).toContain("balance >= ?");
      expect(upd).toContain("RETURNING balance");
      expect(d1q1.mock.calls[0][1].slice(2)).toEqual(["t1", 1]);
      const ledger = d1q.mock.calls[0][0] as string;
      expect(ledger).toContain('INSERT OR IGNORE INTO "CreditLedger"');
      expect(ledger).toContain("VALUES (?, ?, NULL, ?, ?, ?, ?, 0)");
      expect(d1q.mock.calls[0][1].slice(1)).toEqual(["t1", -1, "send", "msg-1", expect.any(String)]);
      expect(kvDel).toHaveBeenCalledWith("balance:t1");
      expect(signal).toHaveBeenCalledWith("credit-sync");
      expect(nq).not.toHaveBeenCalled();
      expect(nq1).not.toHaveBeenCalled();
    });

    it("saldo kurang → ok false, balance D1, tanpa ledger/signal/Neon", async () => {
      d1q1.mockResolvedValueOnce(undefined); // update 0 baris
      d1q1.mockResolvedValueOnce({ balance: 2 }); // SELECT balance
      const res = await spendCredit({ tenantId: "t1", messages: 5, refId: "msg-2" });
      expect(res).toEqual({ ok: false, balance: 2 });
      expect(d1q).not.toHaveBeenCalled();
      expect(signal).not.toHaveBeenCalled();
      expect(nq).not.toHaveBeenCalled();
    });

    it("baris D1 hilang → hydrate dari Neon lalu retry potong sekali", async () => {
      d1q1.mockResolvedValueOnce(undefined); // update 0 baris
      d1q1.mockResolvedValueOnce(undefined); // SELECT balance: tidak ada
      nq1.mockResolvedValueOnce({ balance: 3 }); // Neon SSOT
      d1q1.mockResolvedValueOnce({ balance: 2 }); // retry UPDATE
      const res = await spendCredit({ tenantId: "t1", messages: 1, refId: "msg-3" });
      expect(res).toEqual({ ok: true, balance: 2 });
      const hydrate = d1q.mock.calls[0];
      expect(hydrate[0]).toContain('INSERT OR REPLACE INTO "TenantBalance"');
      expect(hydrate[1][0]).toBe("t1");
      expect(hydrate[1][1]).toBe(3);
      expect(d1q.mock.calls[1][0]).toContain('INSERT OR IGNORE INTO "CreditLedger"');
      expect(signal).toHaveBeenCalledWith("credit-sync");
    });

    it("D1 tidak tersedia → fallback jalur Neon (UPDATE + ledger)", async () => {
      d1q1.mockRejectedValue(new Error("D1 unavailable"));
      nq.mockResolvedValueOnce([{ balance: 50 }]);
      const res = await spendCredit({ tenantId: "t1", messages: 1, refId: "msg-4" });
      expect(res).toEqual({ ok: true, balance: 50 });
      const upd = nq.mock.calls[0][0] as string;
      expect(upd).toContain('UPDATE "TenantBalance"');
      expect(upd).toContain("balance >= $2");
      expect(upd).toContain("RETURNING balance");
      const ledger = nq.mock.calls[1][0] as string;
      expect(ledger).toContain('INSERT INTO "CreditLedger"');
      expect(ledger).toContain('ON CONFLICT ("refId")');
      expect(nq.mock.calls[1][1]).toEqual([expect.any(String), "t1", -1, "send", "msg-4"]);
      expect(d1q).not.toHaveBeenCalled();
      expect(signal).not.toHaveBeenCalled();
    });

    it("D1 tidak tersedia + saldo Neon kurang → ok false tanpa ledger", async () => {
      d1q1.mockRejectedValue(new Error("D1 unavailable"));
      nq.mockResolvedValueOnce([]); // 0 baris RETURNING
      nq1.mockResolvedValueOnce({ balance: 1 }); // getBalance → Neonn (D1 juga gagal)
      const res = await spendCredit({ tenantId: "t1", messages: 5, refId: "msg-5" });
      expect(res.ok).toBe(false);
      expect(nq).toHaveBeenCalledTimes(1); // tidak ada insert ledger
    });
  });

  describe("prepaidSendGate", () => {
    it("plan subscription → selalu lolos tanpa sentuh DB", async () => {
      const res = await prepaidSendGate("subscription", "t1");
      expect(res).toEqual({ ok: true });
      expect(d1q1).not.toHaveBeenCalled();
      expect(nq1).not.toHaveBeenCalled();
    });

    it("plan prepaid saldo cukup (≥ needed) → lolos", async () => {
      d1q1.mockResolvedValueOnce({ balance: 5 });
      expect(await prepaidSendGate("prepaid", "t1", 1)).toEqual({ ok: true });
      d1q1.mockResolvedValueOnce({ balance: 100 });
      expect(await prepaidSendGate("prepaid", "t1", 100)).toEqual({ ok: true });
      expect(d1q1.mock.calls[0][1]).toEqual(["t1"]);
    });

    it("plan prepaid saldo kurang → INSUFFICIENT_CREDIT + balance", async () => {
      d1q1.mockResolvedValueOnce({ balance: 0 });
      expect(await prepaidSendGate("prepaid", "t1", 1)).toEqual({
        ok: false,
        code: "INSUFFICIENT_CREDIT",
        balance: 0,
      });
      d1q1.mockResolvedValueOnce({ balance: 2 });
      const res = await prepaidSendGate("prepaid", "t1", 5);
      expect(res.ok).toBe(false);
      if (!res.ok) expect(res.code).toBe("INSUFFICIENT_CREDIT");
    });

    it("tanpa plan (kind null) → lolos", async () => {
      expect(await prepaidSendGate(null, "t1", 1)).toEqual({ ok: true });
      expect(d1q1).not.toHaveBeenCalled();
    });
  });
});
