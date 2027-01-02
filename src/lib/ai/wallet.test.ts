import { describe, it, expect, vi, beforeEach } from "vitest";
import { query, queryOne } from "@/lib/db";
import {
  computeAiWalletTopupCreditIdr,
  computeDiscountedAiChargeIdr,
  creditAiWallet,
  debitAiWallet,
  refundAiWallet,
} from "./wallet";

vi.mock("@/lib/db", () => ({ query: vi.fn(), queryOne: vi.fn() }));
vi.mock("@/lib/uuidv7", () => ({ uuidv7: () => "wl-uuid-1" }));

describe("AI Wallet 1:1 (-35% prepaid discount)", () => {
  beforeEach(() => vi.clearAllMocks());

  it("computeAiWalletTopupCreditIdr: bonus nominal, nominal lain 1:1", () => {
    expect(computeAiWalletTopupCreditIdr(99_000)).toBe(100_000);
    expect(computeAiWalletTopupCreditIdr(250_000)).toBe(260_000);
    expect(computeAiWalletTopupCreditIdr(500_000)).toBe(540_000);
    expect(computeAiWalletTopupCreditIdr(1_000_000)).toBe(1_100_000);
    expect(computeAiWalletTopupCreditIdr(50_000)).toBe(50_000);
    expect(computeAiWalletTopupCreditIdr(0)).toBe(0);
  });

  it("menghitung tarif diskon prepaid -35% dengan benar", () => {
    expect(computeDiscountedAiChargeIdr(0)).toBe(0);
    expect(computeDiscountedAiChargeIdr(362)).toBe(235);
    expect(computeDiscountedAiChargeIdr(544)).toBe(354);
    expect(computeDiscountedAiChargeIdr(1)).toBe(1);
  });

  it("creditAiWallet menambah saldo 1:1 dan idempoten via refId", async () => {
    vi.mocked(query).mockResolvedValueOnce([{ id: "l1" }]);
    vi.mocked(queryOne).mockResolvedValueOnce({ balanceIdr: 99000 });
    const res1 = await creditAiWallet({
      tenantId: "t1",
      amountIdr: 99000,
      orderId: "ord-1",
      refId: "order:ord-1",
    });
    expect(res1).toEqual({ ok: true, duplicate: false, balanceIdr: 99000 });

    // Duplikat refId -> tidak memanggil UPDATE TenantAiWallet lagi
    vi.mocked(query).mockResolvedValueOnce([]);
    vi.mocked(queryOne).mockResolvedValueOnce({ balanceIdr: 99000 });
    const res2 = await creditAiWallet({
      tenantId: "t1",
      amountIdr: 99000,
      orderId: "ord-1",
      refId: "order:ord-1",
    });
    expect(res2).toEqual({ ok: true, duplicate: true, balanceIdr: 99000 });
  });

  it("debitAiWallet atomik menolak saat saldo kurang", async () => {
    vi.mocked(queryOne)
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce({ balanceIdr: 100 });
    const res = await debitAiWallet({
      tenantId: "t1",
      amountIdr: 500,
      reason: "ocr_overage",
      refId: "ocr:1",
    });
    expect(res).toEqual({ ok: false, balanceIdr: 100, insufficient: true });
    expect(query).not.toHaveBeenCalled();
  });

  it("debitAiWallet mengurangi saldo & mencatat ledger saat saldo cukup", async () => {
    vi.mocked(queryOne).mockResolvedValueOnce({ balanceIdr: 4500 });
    vi.mocked(query).mockResolvedValueOnce([]);
    const res = await debitAiWallet({
      tenantId: "t1",
      amountIdr: 500,
      reason: "ocr_overage",
      feature: "ocr_vision",
      refId: "ocr:2",
    });
    expect(res).toEqual({ ok: true, balanceIdr: 4500, insufficient: false });
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO "AiWalletLedger"'),
      expect.arrayContaining(["t1", -500, "ocr_overage", "ocr:2"]),
    );
  });

  it("refundAiWallet memakai prefix refId refund:", async () => {
    vi.mocked(query).mockResolvedValueOnce([{ id: "l-ref" }]);
    vi.mocked(queryOne).mockResolvedValueOnce({ balanceIdr: 5000 });
    const res = await refundAiWallet({
      tenantId: "t1",
      amountIdr: 500,
      feature: "ocr_vision",
      refId: "ocr:2",
    });
    expect(res).toEqual({ ok: true, duplicate: false, balanceIdr: 5000 });
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO "AiWalletLedger"'),
      expect.arrayContaining(["refund", "refund:ocr:2"]),
    );
  });
});
