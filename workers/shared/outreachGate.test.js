import { describe, expect, it, vi } from "vitest";
import {
  DEFAULT_OUTREACH_SETTINGS,
  clampSettings,
  formatOutreachSkipReason,
  loadPausedContactMap,
  readOutreachSettings,
  recordOutreachSentBatch,
} from "./outreachGate.js";

describe("workers/shared/outreachGate", () => {
  it("reads cached settings from KV without querying Neon", async () => {
    const kv = {
      get: vi.fn(async () =>
        JSON.stringify({ v: { enabled: true, maxNoResponse: 3, cooldownDays: 15, minGapHours: 12 }, ts: Date.now() }),
      ),
      put: vi.fn(async () => {}),
    };
    const client = { query: vi.fn() };
    const cfg = await readOutreachSettings(kv, client, "t1");
    expect(cfg).toEqual({ enabled: true, maxNoResponse: 3, cooldownDays: 15, minGapHours: 12 });
    expect(client.query).not.toHaveBeenCalled();
  });

  it("falls back to defaults when KV and Neon are empty", async () => {
    const kv = { get: vi.fn(async () => null), put: vi.fn(async () => {}) };
    const client = { query: vi.fn(async () => ({ rows: [] })) };
    const cfg = await readOutreachSettings(kv, client, "t1");
    expect(cfg).toEqual(DEFAULT_OUTREACH_SETTINGS);
    expect(kv.put).toHaveBeenCalledTimes(1);
  });

  it("does not write fallback defaults to KV when Neon query throws", async () => {
    const kv = { get: vi.fn(async () => null), put: vi.fn(async () => {}) };
    const client = { query: vi.fn(async () => { throw new Error("Neon unavailable"); }) };
    const cfg = await readOutreachSettings(kv, client, "t1");
    expect(cfg).toEqual(DEFAULT_OUTREACH_SETTINGS);
    expect(kv.put).not.toHaveBeenCalled();
  });

  it("rejects null, empty/whitespace strings, and booleans in clampSettings", () => {
    expect(
      clampSettings({
        maxNoResponse: null,
        cooldownDays: "",
        minGapHours: true,
      }),
    ).toEqual(DEFAULT_OUTREACH_SETTINGS);

    expect(
      clampSettings({
        enabled: false,
        maxNoResponse: "   ",
        cooldownDays: false,
        minGapHours: undefined,
      }),
    ).toEqual({ ...DEFAULT_OUTREACH_SETTINGS, enabled: false });

    expect(
      clampSettings({
        maxNoResponse: 99,
        cooldownDays: 0,
        minGapHours: -5,
      }),
    ).toEqual({
      enabled: true,
      maxNoResponse: 10,
      cooldownDays: 1,
      minGapHours: 0,
    });
  });

  it("maps paused contacts and formats skip reason", async () => {
    const future = "2027-01-29T02:00:00.000Z";
    const client = {
      query: vi.fn(async () => ({
        rows: [{ contactId: "c1", noResponseCount: 2, outreachPausedUntil: future }],
      })),
    };
    const map = await loadPausedContactMap(client, "t1", ["c1", "c2"]);
    expect(map.has("c1")).toBe(true);
    expect(map.has("c2")).toBe(false);
    expect(formatOutreachSkipReason(2, future)).toContain("2x tanpa respons");
  });

  it("skips SQL write when disabled or contactIds empty", async () => {
    const client = { query: vi.fn() };
    expect(
      await recordOutreachSentBatch(client, null, "t1", ["c1"], { ...DEFAULT_OUTREACH_SETTINGS, enabled: false }, async () => "id"),
    ).toBe(0);
    expect(
      await recordOutreachSentBatch(client, null, "t1", [], DEFAULT_OUTREACH_SETTINGS, async () => "id"),
    ).toBe(0);
    expect(client.query).not.toHaveBeenCalled();
  });

  it("defensively clamps settings before SQL and chunks D1 upserts within 100 bound params", async () => {
    const now = new Date("2026-12-30T02:00:00.000Z");
    const contactIds = Array.from({ length: 25 }, (_, i) => `c${i + 1}`);
    const returnedRows = contactIds.map((contactId) => ({
      contactId,
      noResponseCount: 1,
      lastOutreachSentAt: now,
      outreachPausedUntil: null,
    }));

    const client = { query: vi.fn(async () => ({ rows: returnedRows })) };
    const boundCalls = [];
    const db = {
      prepare: vi.fn((sql) => ({
        bind: vi.fn((...args) => {
          boundCalls.push({ sql, args });
          return { run: vi.fn(async () => ({ meta: { changes: 1 } })) };
        }),
      })),
    };

    let seq = 0;
    const count = await recordOutreachSentBatch(
      client,
      db,
      "t1",
      contactIds,
      { enabled: true, maxNoResponse: null, cooldownDays: false, minGapHours: "  " },
      async () => `id-${++seq}`,
      now,
    );

    expect(count).toBe(25);
    expect(client.query).toHaveBeenCalledTimes(1);
    const [, neonValues] = client.query.mock.calls[0];
    expect(neonValues.slice(0, 5)).toEqual([
      "t1",
      now.toISOString(),
      DEFAULT_OUTREACH_SETTINGS.minGapHours,
      DEFAULT_OUTREACH_SETTINGS.maxNoResponse,
      DEFAULT_OUTREACH_SETTINGS.cooldownDays,
    ]);

    expect(db.prepare).toHaveBeenCalledTimes(2);
    expect(boundCalls).toHaveLength(2);
    for (const call of boundCalls) {
      expect(call.args.length).toBeLessThanOrEqual(100);
      expect(call.sql).toContain("(?1, ?3, ?4, ?5, ?6, ?2)");
    }
    expect(boundCalls[0].args).toHaveLength(82);
    expect(boundCalls[1].args).toHaveLength(22);
  });
});
