import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  run: vi.fn().mockResolvedValue({}),
  prepare: vi.fn(),
  queryChatD1: vi.fn(),
  changesChatD1: vi.fn(),
  getAiBotConfig: vi.fn(),
}));

mocks.prepare.mockReturnValue({
  bind: vi.fn().mockReturnValue({ run: mocks.run }),
});

vi.mock("@/lib/d1Chat", () => ({
  getChatD1: vi.fn().mockResolvedValue({ prepare: mocks.prepare }),
  queryChatD1: mocks.queryChatD1,
  changesChatD1: mocks.changesChatD1,
}));

vi.mock("./knowledgeStore", () => ({
  getAiBotConfig: mocks.getAiBotConfig,
}));

vi.mock("@/lib/workSignal", () => ({
  markWorkSignal: vi.fn().mockResolvedValue(undefined),
}));

import {
  AI_RETRY_DELAY_MS,
  enqueueAiRetryJob,
  isRetryableAiStatus,
  processDueAiRetryJobs,
  type AiRetryJobRow,
} from "./retryQueue";

const makeJob = (overrides?: Partial<AiRetryJobRow>): AiRetryJobRow => ({
  id: "job1",
  tenantId: "t1",
  conversationId: "c1",
  channelType: "whatsapp_baileys",
  externalThreadId: "628111@s.whatsapp.net",
  deviceId: "d1",
  contactName: "Budi",
  incomingText: "S1 Agribisnis",
  triggerMessageCreatedAt: "2026-12-27T00:00:00.000Z",
  lastStatusCode: 503,
  lastError: "UNAVAILABLE",
  status: "pending",
  retryCount: 0,
  scheduledAt: "2026-12-27T00:05:00.000Z",
  createdAt: "2026-12-27T00:00:00.000Z",
  updatedAt: "2026-12-27T00:00:00.000Z",
  ...overrides,
});

describe("retryQueue", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getAiBotConfig.mockResolvedValue({ isActive: true });
    mocks.changesChatD1.mockResolvedValue(1);
    mocks.prepare.mockReturnValue({
      bind: vi.fn().mockReturnValue({ run: mocks.run }),
    });
  });

  it("identifies retryable HTTP statuses", () => {
    expect(isRetryableAiStatus(503)).toBe(true);
    expect(isRetryableAiStatus(429)).toBe(true);
    expect(isRetryableAiStatus(504)).toBe(true);
    expect(isRetryableAiStatus(400)).toBe(false);
    expect(isRetryableAiStatus(null)).toBe(false);
  });

  it("enqueues job scheduled 5 minutes ahead", async () => {
    const before = Date.now();
    const res = await enqueueAiRetryJob({
      tenantId: "t1",
      conversationId: "c1",
      channelType: "whatsapp_baileys",
      externalThreadId: "628111@s.whatsapp.net",
      incomingText: "S1 Agribisnis",
      lastStatusCode: 503,
    });
    expect(res).not.toBeNull();
    const diff = new Date(res!.scheduledAt).getTime() - before;
    expect(diff).toBeGreaterThanOrEqual(AI_RETRY_DELAY_MS - 1000);
    expect(diff).toBeLessThanOrEqual(AI_RETRY_DELAY_MS + 5000);
    expect(mocks.queryChatD1).toHaveBeenCalledTimes(1);
  });

  it("cancels job when user sent a newer incoming message", async () => {
    mocks.queryChatD1
      .mockResolvedValueOnce([makeJob()])
      .mockResolvedValueOnce([{ direction: "incoming", senderType: "contact" }]);
    const runner = vi.fn();

    const summary = await processDueAiRetryJobs(10, runner);
    expect(summary.cancelledSuperseded).toBe(1);
    expect(summary.sent).toBe(0);
    expect(runner).not.toHaveBeenCalled();
  });

  it("cancels job when operator already replied", async () => {
    mocks.queryChatD1
      .mockResolvedValueOnce([makeJob()])
      .mockResolvedValueOnce([{ direction: "outgoing", senderType: "agent" }]);
    const runner = vi.fn();

    const summary = await processDueAiRetryJobs(10, runner);
    expect(summary.cancelledHandled).toBe(1);
    expect(runner).not.toHaveBeenCalled();
  });

  it("cancels job when AI bot is disabled", async () => {
    mocks.queryChatD1.mockResolvedValueOnce([makeJob()]);
    mocks.getAiBotConfig.mockResolvedValueOnce({ isActive: false });
    const runner = vi.fn();

    const summary = await processDueAiRetryJobs(10, runner);
    expect(summary.cancelledDisabled).toBe(1);
    expect(runner).not.toHaveBeenCalled();
  });

  it("executes runner and marks job sent when guards pass", async () => {
    mocks.queryChatD1
      .mockResolvedValueOnce([makeJob()])
      .mockResolvedValueOnce([]);
    const runner = vi.fn().mockResolvedValue({ handled: true });

    const summary = await processDueAiRetryJobs(10, runner);
    expect(summary.sent).toBe(1);
    expect(runner).toHaveBeenCalledTimes(1);
    expect(mocks.changesChatD1).toHaveBeenCalledWith(
      expect.stringContaining("SET \"status\" = 'processing'"),
      expect.any(Array),
    );
    expect(mocks.queryChatD1).toHaveBeenCalledWith(
      expect.stringContaining('"MessageLog"'),
      expect.any(Array),
    );
  });

  it("skips job already claimed by another concurrent tick", async () => {
    mocks.queryChatD1.mockResolvedValueOnce([makeJob()]);
    mocks.changesChatD1.mockResolvedValueOnce(0);
    const runner = vi.fn();

    const summary = await processDueAiRetryJobs(10, runner);
    expect(summary.skippedClaimed).toBe(1);
    expect(summary.sent).toBe(0);
    expect(runner).not.toHaveBeenCalled();
    expect(mocks.getAiBotConfig).not.toHaveBeenCalled();
  });
});
