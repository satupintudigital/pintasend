import { describe, expect, it } from "vitest";
import { computeSlaMetrics, formatSlaRemaining } from "./slaMath";

const policy = { firstResponseTargetMin: 5, resolutionTargetMin: 60, isActive: true };
const created = "2026-12-17T00:00:00.000Z";

describe("computeSlaMetrics", () => {
  it("SLA respons AI: on_track, warning, lalu breached", () => {
    const onTrack = computeSlaMetrics({
      status: "open",
      createdAt: created,
      policy,
      now: Date.parse("2026-12-17T00:02:00.000Z"),
    });
    expect(onTrack?.ai).toMatchObject({ key: "ai_first_response", state: "on_track", targetMin: 5 });
    expect(onTrack?.ai.remainingSec).toBe(180);
    expect(onTrack?.active?.key).toBe("ai_first_response");

    const warn = computeSlaMetrics({
      status: "open",
      createdAt: created,
      policy,
      now: Date.parse("2026-12-17T00:04:00.000Z"),
    });
    expect(warn?.ai.state).toBe("warning");
    expect(warn?.ai.percent).toBe(80);

    const breach = computeSlaMetrics({
      status: "open",
      createdAt: created,
      policy,
      now: Date.parse("2026-12-17T00:06:00.000Z"),
    });
    expect(breach?.ai.state).toBe("breached");
  });

  it("setelah AI membalas, SLA respons AI selesai dan SLA operator belum mulai tanpa operator", () => {
    const m = computeSlaMetrics({
      status: "open",
      createdAt: created,
      firstResponseAt: "2026-12-17T00:01:00.000Z",
      policy,
      now: Date.parse("2026-12-17T00:30:00.000Z"),
    });
    expect(m?.ai).toMatchObject({ state: "done", met: true, elapsedSec: 60 });
    expect(m?.operator).toBeNull();
    expect(m?.active).toBeNull();
    expect(m?.totalSec).toBe(1800);
  });

  it("SLA operator dihitung dari operatorHandledAt sampai resolved", () => {
    const m = computeSlaMetrics({
      status: "open",
      createdAt: created,
      firstResponseAt: "2026-12-17T00:01:00.000Z",
      operatorHandledAt: "2026-12-17T00:10:00.000Z",
      policy,
      now: Date.parse("2026-12-17T00:40:00.000Z"),
    });
    expect(m?.operator).toMatchObject({ key: "operator_handling", state: "on_track", elapsedSec: 1800 });
    expect(m?.active?.key).toBe("operator_handling");

    const done = computeSlaMetrics({
      status: "resolved",
      createdAt: created,
      firstResponseAt: "2026-12-17T00:01:00.000Z",
      operatorHandledAt: "2026-12-17T00:10:00.000Z",
      resolvedAt: "2026-12-17T00:50:00.000Z",
      policy,
      now: Date.parse("2026-12-17T02:00:00.000Z"),
    });
    expect(done?.operator).toMatchObject({ state: "done", met: true, elapsedSec: 2400 });
    expect(done?.totalDone).toBe(true);
    expect(done?.totalSec).toBe(3000);
    expect(done?.active).toBeNull();
  });

  it("operator breach dihitung melewati target", () => {
    const m = computeSlaMetrics({
      status: "open",
      createdAt: created,
      firstResponseAt: "2026-12-17T00:01:00.000Z",
      operatorHandledAt: "2026-12-17T00:10:00.000Z",
      policy,
      now: Date.parse("2026-12-17T01:20:00.000Z"),
    });
    expect(m?.operator?.state).toBe("breached");
  });

  it("formatSlaRemaining", () => {
    expect(formatSlaRemaining(45)).toBe("45d");
    expect(formatSlaRemaining(300)).toBe("5m");
    expect(formatSlaRemaining(3660)).toBe("1j 1m");
  });
});
