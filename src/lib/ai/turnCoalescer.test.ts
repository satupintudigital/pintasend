import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getChatD1: vi.fn(),
  queryChatD1: vi.fn(),
  queryChatD1One: vi.fn(),
  changesChatD1: vi.fn(),
}));

vi.mock("@/lib/d1Chat", () => ({
  getChatD1: mocks.getChatD1,
  queryChatD1: mocks.queryChatD1,
  queryChatD1One: mocks.queryChatD1One,
  changesChatD1: mocks.changesChatD1,
}));

import { coalesceAndRunAiTurn } from "./turnCoalescer";

describe("coalesceAndRunAiTurn", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getChatD1.mockResolvedValue({});
    mocks.changesChatD1.mockResolvedValue(1);
  });

  it("yields silently when a newer incoming message arrived before maxWaitMs", async () => {
    const now = Date.now();
    const runTurn = vi.fn();
    mocks.queryChatD1.mockResolvedValueOnce([
      { id: "m2", direction: "incoming", body: "Apakah ada jalur prestasi?", createdAt: new Date(now - 1000).toISOString() },
      { id: "m1", direction: "incoming", body: "Siang kak", createdAt: new Date(now - 5000).toISOString() },
    ]);

    const res = await coalesceAndRunAiTurn({
      tenantId: "t1",
      conversationId: "c1",
      triggerMessageId: "m1",
      fallbackText: "Siang kak",
      debounceMs: 0,
      maxWaitMs: 16_000,
      nowMs: now,
      runTurn,
    });

    expect(res).toEqual({ coalesced: true, handled: false });
    expect(runTurn).not.toHaveBeenCalled();
  });

  it("merges multiple consecutive unanswered incoming bubbles into one combined turn", async () => {
    const now = Date.now();
    const runTurn = vi.fn().mockResolvedValue({ handled: true });
    mocks.queryChatD1.mockResolvedValueOnce([
      { id: "m2", direction: "incoming", body: "Apakah ada jalur prestasi?", createdAt: new Date(now - 2000).toISOString() },
      { id: "m1", direction: "incoming", body: "Siang kak", createdAt: new Date(now - 6000).toISOString() },
      { id: "m0", direction: "outgoing", body: "Halo", createdAt: new Date(now - 60_000).toISOString() },
    ]);

    const res = await coalesceAndRunAiTurn({
      tenantId: "t1",
      conversationId: "c1",
      triggerMessageId: "m2",
      fallbackText: "Apakah ada jalur prestasi?",
      debounceMs: 0,
      maxWaitMs: 16_000,
      nowMs: now,
      runTurn,
    });

    expect(res).toEqual({ coalesced: false, handled: true });
    expect(runTurn).toHaveBeenCalledTimes(1);
    expect(runTurn).toHaveBeenCalledWith("Siang kak\nApakah ada jalur prestasi?", "m2");
  });

  it("forces processing when oldest unanswered bubble exceeds maxWaitMs", async () => {
    const now = Date.now();
    const runTurn = vi.fn().mockResolvedValue({ handled: true });
    mocks.queryChatD1.mockResolvedValueOnce([
      { id: "m2", direction: "incoming", body: "Lanjutan", createdAt: new Date(now - 1000).toISOString() },
      { id: "m1", direction: "incoming", body: "Awal", createdAt: new Date(now - 18_000).toISOString() },
    ]);

    const res = await coalesceAndRunAiTurn({
      tenantId: "t1",
      conversationId: "c1",
      triggerMessageId: "m1",
      fallbackText: "Awal",
      debounceMs: 0,
      maxWaitMs: 16_000,
      nowMs: now,
      runTurn,
    });

    expect(res).toEqual({ coalesced: false, handled: true });
    expect(runTurn).toHaveBeenCalledWith("Awal\nLanjutan", "m2");
  });

  it("skips when atomic AiTurnLock cannot be acquired", async () => {
    const now = Date.now();
    const runTurn = vi.fn();
    mocks.queryChatD1.mockResolvedValueOnce([
      { id: "m1", direction: "incoming", body: "Halo", createdAt: new Date(now - 2000).toISOString() },
    ]);
    mocks.changesChatD1.mockResolvedValueOnce(0);

    const res = await coalesceAndRunAiTurn({
      tenantId: "t1",
      conversationId: "c1",
      triggerMessageId: "m1",
      fallbackText: "Halo",
      debounceMs: 0,
      maxWaitMs: 16_000,
      nowMs: now,
      runTurn,
    });

    expect(res).toEqual({ coalesced: true, handled: false });
    expect(runTurn).not.toHaveBeenCalled();
  });

  it("falls back to direct execution when D1 is unavailable", async () => {
    mocks.getChatD1.mockResolvedValueOnce(null);
    const runTurn = vi.fn().mockResolvedValue({ handled: true });

    const res = await coalesceAndRunAiTurn({
      tenantId: "t1",
      conversationId: "c1",
      triggerMessageId: "m1",
      fallbackText: "Halo",
      debounceMs: 0,
      runTurn,
    });

    expect(res).toEqual({ coalesced: false, handled: true });
    expect(runTurn).toHaveBeenCalledWith("Halo", "m1");
  });
});
