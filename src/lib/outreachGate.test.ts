import { beforeEach, describe, expect, it, vi } from "vitest";

const { query, queryOne } = vi.hoisted(() => ({ query: vi.fn(), queryOne: vi.fn() }));
const { queryD1, queryD1One } = vi.hoisted(() => ({ queryD1: vi.fn(), queryD1One: vi.fn() }));
const { kvGetRaw, kvPutRaw, kvDelete } = vi.hoisted(() => ({
  kvGetRaw: vi.fn(),
  kvPutRaw: vi.fn(),
  kvDelete: vi.fn(),
}));

vi.mock("@/lib/db", () => ({ query, queryOne }));
vi.mock("@/lib/d1", () => ({ queryD1, queryD1One }));
vi.mock("@/lib/cache/kv", () => ({ kvGetRaw, kvPutRaw, kvDelete }));

import {
  DEFAULT_OUTREACH_SETTINGS,
  clampOutreachSettings,
  deriveOutreachStatus,
  evaluateOutreachSendOutcome,
  formatOutreachSkipReason,
  getTenantOutreachSettings,
  isContactOutreachPaused,
  loadPausedContactMap,
  recordContactResponseIfActive,
  recordOutreachSentBatch,
  resetContactOutreach,
  updateTenantOutreachSettings,
} from "./outreachGate";

describe("evaluateOutreachSendOutcome", () => {
  const baseTime = new Date("2026-12-30T02:00:00.000Z");

  it("increments from 0 to 1 on first send without pausing", () => {
    const out = evaluateOutreachSendOutcome(null, DEFAULT_OUTREACH_SETTINGS, baseTime);
    expect(out.changed).toBe(true);
    expect(out.noResponseCount).toBe(1);
    expect(out.outreachPausedUntil).toBeNull();
    expect(out.lastOutreachSentAt).toBe(baseTime.toISOString());
  });

  it("ignores send within minGapHours and preserves original anchor timestamp", () => {
    const oneHourLater = new Date(baseTime.getTime() + 60 * 60 * 1000);
    const out = evaluateOutreachSendOutcome(
      {
        noResponseCount: 1,
        lastOutreachSentAt: baseTime.toISOString(),
        outreachPausedUntil: null,
        lastFlagReason: null,
      },
      DEFAULT_OUTREACH_SETTINGS,
      oneHourLater,
    );
    expect(out.changed).toBe(false);
    expect(out.noResponseCount).toBe(1);
    expect(out.lastOutreachSentAt).toBe(baseTime.toISOString());
  });

  it("flags and pauses after maxNoResponse reached past minGapHours", () => {
    const nextDay = new Date(baseTime.getTime() + 24 * 60 * 60 * 1000);
    const out = evaluateOutreachSendOutcome(
      {
        noResponseCount: 1,
        lastOutreachSentAt: baseTime.toISOString(),
        outreachPausedUntil: null,
        lastFlagReason: null,
      },
      DEFAULT_OUTREACH_SETTINGS,
      nextDay,
    );
    expect(out.changed).toBe(true);
    expect(out.noResponseCount).toBe(2);
    expect(out.lastFlagReason).toBe("2x tanpa respons");
    expect(out.outreachPausedUntil).toBe(
      new Date(nextDay.getTime() + 30 * 86_400_000).toISOString(),
    );
  });

  it("recovers automatically after cooldown expires and counts as attempt 1", () => {
    const pastPause = new Date(baseTime.getTime() - 1000);
    const out = evaluateOutreachSendOutcome(
      {
        noResponseCount: 2,
        lastOutreachSentAt: new Date(baseTime.getTime() - 31 * 86_400_000).toISOString(),
        outreachPausedUntil: pastPause.toISOString(),
        lastFlagReason: "2x tanpa respons",
      },
      DEFAULT_OUTREACH_SETTINGS,
      baseTime,
    );
    expect(out.changed).toBe(true);
    expect(out.noResponseCount).toBe(1);
    expect(out.outreachPausedUntil).toBeNull();
    expect(out.lastFlagReason).toBeNull();
  });

  it("is a no-op when gate is disabled", () => {
    const out = evaluateOutreachSendOutcome(
      null,
      { ...DEFAULT_OUTREACH_SETTINGS, enabled: false },
      baseTime,
    );
    expect(out.changed).toBe(false);
  });
});

describe("helpers & caching", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("short-circuits inbound response when D1 mirror has no row (0 Neon queries)", async () => {
    queryD1One.mockResolvedValueOnce(undefined);
    const reset = await recordContactResponseIfActive("t1", "c1", new Date("2026-12-30T02:00:00Z"));
    expect(reset).toBe(false);
    expect(query).not.toHaveBeenCalled();
  });

  it("deletes D1 mirror and resets Neon when contact is active in D1", async () => {
    queryD1One.mockResolvedValueOnce({ hit: 1 });
    queryD1.mockResolvedValueOnce([]);
    query.mockResolvedValueOnce([]);
    const reset = await recordContactResponseIfActive("t1", "c1", new Date("2026-12-30T02:00:00Z"));
    expect(reset).toBe(true);
    expect(queryD1).toHaveBeenCalledTimes(1);
    expect(query).toHaveBeenCalledTimes(1);
  });

  it("reads settings from KV without hitting Neon", async () => {
    kvGetRaw.mockResolvedValueOnce(
      JSON.stringify({ v: { enabled: true, maxNoResponse: 3, cooldownDays: 14, minGapHours: 12 }, ts: Date.now() }),
    );
    const cfg = await getTenantOutreachSettings("t1");
    expect(cfg.maxNoResponse).toBe(3);
    expect(queryOne).not.toHaveBeenCalled();
  });

  it("invalidates KV on updateTenantOutreachSettings", async () => {
    queryOne.mockResolvedValueOnce({
      enabled: false,
      maxNoResponse: 3,
      cooldownDays: 14,
      minGapHours: 12,
    });
    const updated = await updateTenantOutreachSettings("t1", {
      enabled: false,
      maxNoResponse: 3,
      cooldownDays: 14,
      minGapHours: 12,
    });
    expect(updated.enabled).toBe(false);
    expect(kvDelete).toHaveBeenCalledWith("outreach:cfg:t1");
  });

  it("resets Neon and D1 on manual resetContactOutreach", async () => {
    query.mockResolvedValueOnce([{ contactId: "c1" }]);
    queryD1.mockResolvedValueOnce([]);
    const affected = await resetContactOutreach("t1", ["c1"]);
    expect(affected).toBe(1);
    expect(queryD1).toHaveBeenCalledTimes(1);
  });

  it("derives status and skip reason accurately", () => {
    const now = new Date("2026-12-30T02:00:00Z");
    const future = "2027-01-29T02:00:00.000Z";
    expect(deriveOutreachStatus({ noResponseCount: 2, outreachPausedUntil: future }, now)).toBe("paused");
    expect(deriveOutreachStatus({ noResponseCount: 1, outreachPausedUntil: null }, now)).toBe("warning");
    expect(deriveOutreachStatus({ noResponseCount: 0, outreachPausedUntil: null }, now)).toBe("active");
    expect(isContactOutreachPaused({ outreachPausedUntil: future }, DEFAULT_OUTREACH_SETTINGS, now)).toBe(true);
    expect(formatOutreachSkipReason(2, future)).toContain("2x tanpa respons");
  });

  it("loads paused contacts into a map keyed by contactId", async () => {
    const now = new Date("2026-12-30T02:00:00Z");
    const pausedUntil = new Date("2027-01-29T02:00:00.000Z");
    query.mockResolvedValueOnce([
      { contactId: "c1", noResponseCount: 2, outreachPausedUntil: pausedUntil },
    ]);
    const map = await loadPausedContactMap("t1", ["c1", "c2", "c1"], now);
    expect(map.size).toBe(1);
    expect(map.get("c1")).toEqual({
      noResponseCount: 2,
      outreachPausedUntil: pausedUntil.toISOString(),
    });
  });

  it("upserts Neon and mirrors to D1 on recordOutreachSentBatch", async () => {
    const now = new Date("2026-12-30T02:00:00Z");
    query.mockResolvedValueOnce([
      {
        contactId: "c1",
        noResponseCount: 1,
        lastOutreachSentAt: now,
        outreachPausedUntil: null,
      },
    ]);
    queryD1.mockResolvedValueOnce([]);
    const count = await recordOutreachSentBatch("t1", ["c1", "c1"], DEFAULT_OUTREACH_SETTINGS, now);
    expect(count).toBe(1);
    expect(query).toHaveBeenCalledTimes(1);
    expect(queryD1).toHaveBeenCalledTimes(1);
  });

  it("leaves D1 mirror intact and returns false when Neon UPDATE throws in recordContactResponseIfActive", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    queryD1One.mockResolvedValueOnce({ hit: 1 });
    query.mockRejectedValueOnce(new Error("Neon timeout"));
    const reset = await recordContactResponseIfActive("t1", "c1", new Date("2026-12-30T02:00:00Z"));
    expect(reset).toBe(false);
    expect(query).toHaveBeenCalledTimes(1);
    expect(queryD1).not.toHaveBeenCalled();
    expect(warnSpy).toHaveBeenCalledTimes(1);
    warnSpy.mockRestore();
  });

  it("does not cache defaults to KV when Neon queryOne throws in getTenantOutreachSettings", async () => {
    kvGetRaw.mockResolvedValueOnce(null);
    queryOne.mockRejectedValueOnce(new Error("Neon unavailable"));
    const cfg = await getTenantOutreachSettings("t1");
    expect(cfg).toEqual(DEFAULT_OUTREACH_SETTINGS);
    expect(kvPutRaw).not.toHaveBeenCalled();
  });

  it("returns fallback in clampOutreachSettings for null, empty string, and booleans", () => {
    const clamped = clampOutreachSettings({
      maxNoResponse: null as unknown as number,
      cooldownDays: "" as unknown as number,
      minGapHours: true as unknown as number,
    });
    expect(clamped).toEqual(DEFAULT_OUTREACH_SETTINGS);

    const clampedFalse = clampOutreachSettings({
      maxNoResponse: "   " as unknown as number,
      cooldownDays: false as unknown as number,
      minGapHours: undefined,
    });
    expect(clampedFalse).toEqual(DEFAULT_OUTREACH_SETTINGS);
  });

  it("uses multi-row D1 INSERT (1 D1 query for 2 contacts) and skips when disabled or empty", async () => {
    const now = new Date("2026-12-30T02:00:00Z");
    expect(
      await recordOutreachSentBatch("t1", ["c1", "c2"], { ...DEFAULT_OUTREACH_SETTINGS, enabled: false }, now),
    ).toBe(0);
    expect(await recordOutreachSentBatch("t1", [], DEFAULT_OUTREACH_SETTINGS, now)).toBe(0);
    expect(query).not.toHaveBeenCalled();
    expect(queryD1).not.toHaveBeenCalled();

    query.mockResolvedValueOnce([
      { contactId: "c1", noResponseCount: 1, lastOutreachSentAt: now, outreachPausedUntil: null },
      { contactId: "c2", noResponseCount: 2, lastOutreachSentAt: now, outreachPausedUntil: now },
    ]);
    queryD1.mockResolvedValueOnce([]);
    const count = await recordOutreachSentBatch("t1", ["c1", "c2"], DEFAULT_OUTREACH_SETTINGS, now);
    expect(count).toBe(2);
    expect(queryD1).toHaveBeenCalledTimes(1);
    const [d1Sql, d1Params] = queryD1.mock.calls[0] as [string, unknown[]];
    expect(d1Sql).toContain("VALUES (?1, ?3, ?4, ?5, ?6, ?2), (?1, ?7, ?8, ?9, ?10, ?2)");
    expect(d1Params).toHaveLength(10);
  });

  it("chunks D1 upserts into <= 100 bound parameters for 25 rows in recordOutreachSentBatch", async () => {
    const now = new Date("2026-12-30T02:00:00Z");
    const contactIds = Array.from({ length: 25 }, (_, i) => `c${i + 1}`);
    const returnedRows = contactIds.map((contactId) => ({
      contactId,
      noResponseCount: 1,
      lastOutreachSentAt: now,
      outreachPausedUntil: null,
    }));
    query.mockResolvedValueOnce(returnedRows);
    queryD1.mockResolvedValue([]);

    const count = await recordOutreachSentBatch("t1", contactIds, DEFAULT_OUTREACH_SETTINGS, now);
    expect(count).toBe(25);
    expect(queryD1).toHaveBeenCalledTimes(2);
    for (const call of queryD1.mock.calls) {
      const [, params] = call as [string, unknown[]];
      expect(params.length).toBeLessThanOrEqual(100);
    }
    expect((queryD1.mock.calls[0] as [string, unknown[]])[1]).toHaveLength(82);
    expect((queryD1.mock.calls[1] as [string, unknown[]])[1]).toHaveLength(22);
  });

  it("uses single multi-row D1 IN (...) delete for multiple contacts in resetContactOutreach", async () => {
    query.mockResolvedValueOnce([{ contactId: "c1" }, { contactId: "c2" }]);
    queryD1.mockResolvedValueOnce([]);
    const affected = await resetContactOutreach("t1", ["c1", "c2", "c1"]);
    expect(affected).toBe(2);
    expect(queryD1).toHaveBeenCalledTimes(1);
    const [d1Sql, d1Params] = queryD1.mock.calls[0] as [string, unknown[]];
    expect(d1Sql).toBe('DELETE FROM "OutreachActiveGate" WHERE "tenantId" = ?1 AND "contactId" IN (?2, ?3)');
    expect(d1Params).toEqual(["t1", "c1", "c2"]);
  });
});
