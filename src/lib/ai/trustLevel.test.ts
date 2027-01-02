import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  applyTrustPenalty,
  checkAndRecoverAiLock,
  detectLocalSpamOrGibberish,
} from "./trustLevel";
import { query } from "@/lib/db";

vi.mock("@/lib/d1Chat", () => ({
  getChatD1: vi.fn().mockResolvedValue(null),
  queryChatD1: vi.fn(),
  queryChatD1One: vi.fn(),
}));

vi.mock("@/lib/db", () => ({
  query: vi.fn().mockResolvedValue([]),
  queryOne: vi.fn(),
}));

describe("detectLocalSpamOrGibberish", () => {
  it("allows normal customer questions", () => {
    const now = Date.now();
    const res = detectLocalSpamOrGibberish(
      "Halo kak, harga paket starter berapa ya?",
      [{ body: "Pagi", createdAt: new Date(now - 60_000).toISOString() }],
      now,
    );
    expect(res).toEqual({ isSpam: false });
  });

  it("does not penalize polite thank-you and prayer closing bursts (ITSI regression)", () => {
    const now = Date.now();
    const recent = [
      { body: "baik kakak, kira kira pertnyaan saya cukup disini saja dlu", createdAt: new Date(now - 24_000).toISOString() },
      { body: "terimakasih banyak kak", createdAt: new Date(now - 21_000).toISOString() },
      { body: "semoga bisa bergabung menjadi bagian dari ITSI", createdAt: new Date(now - 6_000).toISOString() },
      { body: "aamiin", createdAt: new Date(now - 4_800).toISOString() },
    ];
    const res = detectLocalSpamOrGibberish("berharap banget kakk", recent, now);
    expect(res).toEqual({ isSpam: false });
  });

  it("detects burst spam (>= 8 non-benign incoming messages within 30s)", () => {
    const now = Date.now();
    const recent = [
      { body: "spam1", createdAt: new Date(now - 2_000).toISOString() },
      { body: "spam2", createdAt: new Date(now - 5_000).toISOString() },
      { body: "spam3", createdAt: new Date(now - 8_000).toISOString() },
      { body: "spam4", createdAt: new Date(now - 11_000).toISOString() },
      { body: "spam5", createdAt: new Date(now - 14_000).toISOString() },
      { body: "spam6", createdAt: new Date(now - 18_000).toISOString() },
      { body: "spam7", createdAt: new Date(now - 22_000).toISOString() },
    ];
    const res = detectLocalSpamOrGibberish("spam8", recent, now);
    expect(res.isSpam).toBe(true);
    expect(res.reason).toBe("burst_spam");
  });

  it("detects repeated identical messages (>= 3 within 5 minutes)", () => {
    const now = Date.now();
    const recent = [
      { body: "halo halo", createdAt: new Date(now - 30_000).toISOString() },
      { body: "Halo halo ", createdAt: new Date(now - 90_000).toISOString() },
    ];
    const res = detectLocalSpamOrGibberish("HALO HALO", recent, now);
    expect(res.isSpam).toBe(true);
    expect(res.reason).toBe("repeated_spam");
  });

  it("detects symbol-only or repeated-character gibberish", () => {
    expect(detectLocalSpamOrGibberish("???????", []).isSpam).toBe(true);
    expect(detectLocalSpamOrGibberish("aaaaaaaaaa", []).isSpam).toBe(true);
    expect(detectLocalSpamOrGibberish("08123456789", []).isSpam).toBe(false);
  });
});

describe("checkAndRecoverAiLock & applyTrustPenalty", () => {
  beforeEach(() => vi.clearAllMocks());

  it("reports locked when aiLockedUntil is in the future", async () => {
    const future = new Date(Date.now() + 3600_000).toISOString();
    const res = await checkAndRecoverAiLock("t1", "c1", {
      contactId: "c1",
      trustLevel: 1,
      aiLockedUntil: future,
      violationCount: 4,
    });
    expect(res.locked).toBe(true);
    expect(query).not.toHaveBeenCalled();
  });

  it("auto-recovers to level 5 when 72h lock has expired", async () => {
    const past = new Date(Date.now() - 1000).toISOString();
    const res = await checkAndRecoverAiLock("t1", "c1", {
      contactId: "c1",
      trustLevel: 1,
      aiLockedUntil: past,
      violationCount: 4,
    });
    expect(res.locked).toBe(false);
    expect(res.recovered).toBe(true);
    expect(res.trustLevel).toBe(5);
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining('SET "trustLevel" = 5, "aiLockedUntil" = NULL'),
      ["c1", "t1"],
    );
  });

  it("locks contact for 72 hours when penalty drops level to 1", async () => {
    const now = Date.now();
    const res = await applyTrustPenalty("t1", "c1", 2, 3, now);
    expect(res.trustLevel).toBe(1);
    expect(res.justLocked).toBe(true);
    expect(res.violationCount).toBe(4);
    expect(res.aiLockedUntil).toBeTruthy();
    const lockMs = new Date(res.aiLockedUntil!).getTime() - now;
    expect(lockMs).toBeGreaterThanOrEqual(71.9 * 3600_000);
    expect(lockMs).toBeLessThanOrEqual(72.1 * 3600_000);
  });
});
