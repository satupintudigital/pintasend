import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getChatD1: vi.fn(),
  queryChatD1: vi.fn(),
  queryChatD1One: vi.fn(),
  changesChatD1: vi.fn(),
  queryOne: vi.fn(),
  markWorkSignal: vi.fn(),
  releaseOcrSlot: vi.fn(),
  uuidv7: vi.fn(() => "ocr-job-uuid-1"),
}));

vi.mock("@/lib/d1Chat", () => ({
  getChatD1: mocks.getChatD1,
  queryChatD1: mocks.queryChatD1,
  queryChatD1One: mocks.queryChatD1One,
  changesChatD1: mocks.changesChatD1,
}));

vi.mock("@/lib/db", () => ({
  queryOne: mocks.queryOne,
}));

vi.mock("@/lib/workSignal", () => ({
  markWorkSignal: mocks.markWorkSignal,
}));

vi.mock("@/lib/ocr/gate", () => ({
  releaseOcrSlot: mocks.releaseOcrSlot,
}));

vi.mock("@/lib/uuidv7", () => ({
  uuidv7: mocks.uuidv7,
}));

import {
  OCR_MAX_RETRIES,
  OCR_RETRY_DELAY_MS,
  countPendingOcrRetryJobs,
  enqueueOcrRetryJob,
  processDueOcrRetryJobs,
  type OcrRetryJobRow,
} from "./retryQueue";

const makeJob = (overrides?: Partial<OcrRetryJobRow>): OcrRetryJobRow => ({
  id: "ocr-job-1",
  tenantId: "tenant-1",
  conversationId: "conv-1",
  channelType: "whatsapp_baileys",
  externalThreadId: "628111222333@s.whatsapp.net",
  deviceId: "dev-1",
  messageId: "msg-1",
  r2Key: "ocr/tenant-1/2026-12/sample.jpg",
  mimeType: "image/jpeg",
  tier: "standard",
  periodKey: "2026-12",
  lastStatusCode: 503,
  lastError: "Gemini overloaded",
  status: "pending",
  retryCount: 0,
  scheduledAt: "2026-12-28T00:05:00.000Z",
  createdAt: "2026-12-28T00:00:00.000Z",
  updatedAt: "2026-12-28T00:00:00.000Z",
  ...overrides,
});

describe("ocr/retryQueue", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getChatD1.mockResolvedValue({ prepare: vi.fn() });
    mocks.queryChatD1.mockResolvedValue([]);
    mocks.queryChatD1One.mockResolvedValue({ assignedAgentId: null, status: "open" });
    mocks.changesChatD1.mockResolvedValue(1);
    mocks.queryOne.mockResolvedValue({ assignedAgentId: null, status: "open" });
    mocks.markWorkSignal.mockResolvedValue(undefined);
    mocks.releaseOcrSlot.mockResolvedValue(0);
    mocks.uuidv7.mockReturnValue("ocr-job-uuid-1");
  });

  it("exports expected constants", () => {
    expect(OCR_RETRY_DELAY_MS).toBe(5 * 60 * 1000);
    expect(OCR_MAX_RETRIES).toBe(2);
  });

  it("enqueues job into D1 OcrRetryJob and calls markWorkSignal('ai-retry', ...)", async () => {
    const before = Date.now();
    const res = await enqueueOcrRetryJob({
      tenantId: "tenant-1",
      conversationId: "conv-1",
      channelType: "whatsapp_baileys",
      externalThreadId: "628111222333@s.whatsapp.net",
      deviceId: "dev-1",
      messageId: "msg-1",
      r2Key: "ocr/tenant-1/2026-12/sample.jpg",
      mimeType: "image/jpeg",
      tier: "standard",
      periodKey: "2026-12",
      lastStatusCode: 503,
      lastError: "UNAVAILABLE",
    });

    expect(res).not.toBeNull();
    expect(res!.id).toBe("ocr-job-uuid-1");
    const scheduledMs = new Date(res!.scheduledAt).getTime();
    expect(scheduledMs - before).toBeGreaterThanOrEqual(OCR_RETRY_DELAY_MS - 1000);
    expect(scheduledMs - before).toBeLessThanOrEqual(OCR_RETRY_DELAY_MS + 5000);

    expect(mocks.queryChatD1).toHaveBeenCalledTimes(1);
    const [sql, params] = mocks.queryChatD1.mock.calls[0] as [string, unknown[]];
    expect(sql).toContain('INSERT INTO "OcrRetryJob"');
    expect(params).toContain("ocr-job-uuid-1");
    expect(params).toContain("tenant-1");
    expect(params).toContain("ocr/tenant-1/2026-12/sample.jpg");
    expect(params).toContain("2026-12");

    expect(mocks.markWorkSignal).toHaveBeenCalledTimes(1);
    expect(mocks.markWorkSignal).toHaveBeenCalledWith("ai-retry", expect.any(Number));
    const signaledAt = mocks.markWorkSignal.mock.calls[0][1] as number;
    expect(Math.abs(signaledAt - scheduledMs)).toBeLessThanOrEqual(10);
  });

  it("returns null from enqueueOcrRetryJob when D1 binding is missing", async () => {
    mocks.getChatD1.mockResolvedValueOnce(null);
    const res = await enqueueOcrRetryJob({
      tenantId: "tenant-1",
      conversationId: "conv-1",
      channelType: "livechat",
      externalThreadId: "lc-1",
      r2Key: "ocr/tenant-1/2026-12/sample.jpg",
      mimeType: "image/png",
      tier: "basic",
      periodKey: "2026-12",
    });
    expect(res).toBeNull();
    expect(mocks.queryChatD1).not.toHaveBeenCalled();
    expect(mocks.markWorkSignal).not.toHaveBeenCalled();
  });

  it("counts pending OCR retry jobs", async () => {
    mocks.queryChatD1.mockResolvedValueOnce([{ cnt: 4 }]);
    const count = await countPendingOcrRetryJobs();
    expect(count).toBe(4);
    expect(mocks.queryChatD1.mock.calls[0][0]).toContain('FROM "OcrRetryJob"');
  });

  it("cancels job and releases OCR slot when D1 conversation is assigned to an operator", async () => {
    mocks.queryChatD1
      .mockResolvedValueOnce([makeJob()])
      .mockResolvedValueOnce([]);
    mocks.queryChatD1One.mockResolvedValueOnce({ assignedAgentId: "agent-42", status: "open" });
    const runner = vi.fn();

    const summary = await processDueOcrRetryJobs(10, runner);
    expect(summary.due).toBe(1);
    expect(summary.cancelledHandled).toBe(1);
    expect(summary.sent).toBe(0);
    expect(runner).not.toHaveBeenCalled();
    expect(mocks.queryOne).not.toHaveBeenCalled();
    expect(mocks.releaseOcrSlot).toHaveBeenCalledWith("tenant-1", "2026-12");

    const updateCall = mocks.queryChatD1.mock.calls[1] as [string, unknown[]];
    expect(updateCall[0]).toContain('UPDATE "OcrRetryJob"');
    expect(updateCall[1][0]).toBe("cancelled_handled");
  });

  it("cancels job and releases OCR slot when conversation is resolved", async () => {
    mocks.queryChatD1
      .mockResolvedValueOnce([makeJob()])
      .mockResolvedValueOnce([]);
    mocks.queryChatD1One.mockResolvedValueOnce({ assignedAgentId: null, status: "resolved" });
    const runner = vi.fn();

    const summary = await processDueOcrRetryJobs(10, runner);
    expect(summary.cancelledHandled).toBe(1);
    expect(runner).not.toHaveBeenCalled();
    expect(mocks.releaseOcrSlot).toHaveBeenCalledWith("tenant-1", "2026-12");
  });

  it("falls back to Neon Conversation and cancels when closed", async () => {
    mocks.queryChatD1
      .mockResolvedValueOnce([makeJob()])
      .mockResolvedValueOnce([]);
    mocks.queryChatD1One.mockResolvedValueOnce(undefined);
    mocks.queryOne.mockResolvedValueOnce({ assignedAgentId: null, status: "closed" });
    const runner = vi.fn();

    const summary = await processDueOcrRetryJobs(10, runner);
    expect(mocks.queryChatD1One).toHaveBeenCalledTimes(1);
    expect(mocks.queryOne).toHaveBeenCalledTimes(1);
    expect(summary.cancelledHandled).toBe(1);
    expect(runner).not.toHaveBeenCalled();
    expect(mocks.releaseOcrSlot).toHaveBeenCalledWith("tenant-1", "2026-12");
  });

  it("queries MessageLog scoped by tenantId and cancels job when operator sent an outgoing reply", async () => {
    mocks.queryChatD1
      .mockResolvedValueOnce([makeJob()])
      .mockResolvedValueOnce([{ direction: "outgoing", senderType: "agent", isInternalNote: 0 }])
      .mockResolvedValueOnce([]);
    const runner = vi.fn();

    const summary = await processDueOcrRetryJobs(10, runner);
    expect(summary.cancelledHandled).toBe(1);
    expect(runner).not.toHaveBeenCalled();
    expect(mocks.releaseOcrSlot).toHaveBeenCalledWith("tenant-1", "2026-12");

    const msgQueryCall = mocks.queryChatD1.mock.calls[1] as [string, unknown[]];
    expect(msgQueryCall[0]).toContain('FROM "MessageLog"');
    expect(msgQueryCall[0]).toContain('"tenantId" = ?');
    expect(msgQueryCall[1]).toEqual(["conv-1", "tenant-1", "2026-12-28T00:00:00.000Z"]);
  });

  it("marks job sent and does NOT release OCR slot when runner returns { handled: true }", async () => {
    mocks.queryChatD1
      .mockResolvedValueOnce([makeJob()])
      .mockResolvedValueOnce([
        { direction: "incoming", senderType: "contact", isInternalNote: 0 },
        { direction: "incoming", senderType: "system", isInternalNote: 1 },
      ])
      .mockResolvedValueOnce([]);
    const runner = vi.fn().mockResolvedValue({ handled: true });

    const summary = await processDueOcrRetryJobs(10, runner);
    expect(summary.due).toBe(1);
    expect(summary.sent).toBe(1);
    expect(runner).toHaveBeenCalledTimes(1);
    expect(mocks.queryOne).not.toHaveBeenCalled();
    expect(mocks.releaseOcrSlot).not.toHaveBeenCalled();

    const updateCall = mocks.queryChatD1.mock.calls[2] as [string, unknown[]];
    expect(updateCall[0]).toContain('UPDATE "OcrRetryJob"');
    expect(updateCall[1][0]).toBe("sent");
    expect(updateCall[1][1]).toBe(1);
  });

  it("reschedules job with retryCount + 1 and markWorkSignal without releasing slot when retryable and below OCR_MAX_RETRIES", async () => {
    const before = Date.now();
    mocks.queryChatD1
      .mockResolvedValueOnce([makeJob({ retryCount: 0 })])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([]);
    const runner = vi.fn().mockResolvedValue({
      handled: false,
      retryable: true,
      error: "HTTP 503 temporary",
    });

    const summary = await processDueOcrRetryJobs(10, runner);
    expect(summary.rescheduled).toBe(1);
    expect(summary.failed).toBe(0);
    expect(mocks.releaseOcrSlot).not.toHaveBeenCalled();

    const updateCall = mocks.queryChatD1.mock.calls[2] as [string, unknown[]];
    expect(updateCall[0]).toContain('SET "status" = \'pending\'');
    expect(updateCall[1][0]).toBe(1); // retryCount + 1
    const nextScheduledMs = new Date(updateCall[1][1] as string).getTime();
    expect(nextScheduledMs - before).toBeGreaterThanOrEqual(OCR_RETRY_DELAY_MS - 1000);
    expect(nextScheduledMs - before).toBeLessThanOrEqual(OCR_RETRY_DELAY_MS + 5000);
    expect(updateCall[1][2]).toBe("HTTP 503 temporary");

    expect(mocks.markWorkSignal).toHaveBeenCalledWith("ai-retry", expect.any(Number));
  });

  it("marks failed and releases OCR slot when retryCount + 1 >= OCR_MAX_RETRIES", async () => {
    mocks.queryChatD1
      .mockResolvedValueOnce([makeJob({ retryCount: OCR_MAX_RETRIES - 1 })])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([]);
    const runner = vi.fn().mockResolvedValue({
      handled: false,
      retryable: true,
      error: "Still 503",
    });

    const summary = await processDueOcrRetryJobs(10, runner);
    expect(summary.failed).toBe(1);
    expect(summary.rescheduled).toBe(0);
    expect(mocks.releaseOcrSlot).toHaveBeenCalledWith("tenant-1", "2026-12");
    expect(mocks.markWorkSignal).not.toHaveBeenCalled();

    const updateCall = mocks.queryChatD1.mock.calls[2] as [string, unknown[]];
    expect(updateCall[1][0]).toBe("failed");
    expect(updateCall[1][1]).toBe(OCR_MAX_RETRIES);
  });

  it("marks failed and releases OCR slot on non-retryable error or runner exception", async () => {
    mocks.queryChatD1
      .mockResolvedValueOnce([
        makeJob({ id: "job-nonretry", retryCount: 0, periodKey: "2026-12" }),
        makeJob({ id: "job-throw", retryCount: 0, periodKey: "2026-12" }),
      ])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([]);

    const runner = vi
      .fn()
      .mockResolvedValueOnce({ handled: false, retryable: false, error: "Invalid image" })
      .mockRejectedValueOnce(new Error("R2 read crash"));

    const summary = await processDueOcrRetryJobs(10, runner);
    expect(summary.due).toBe(2);
    expect(summary.failed).toBe(2);
    expect(mocks.releaseOcrSlot).toHaveBeenCalledTimes(2);
    expect(mocks.releaseOcrSlot).toHaveBeenNthCalledWith(1, "tenant-1", "2026-12");
    expect(mocks.releaseOcrSlot).toHaveBeenNthCalledWith(2, "tenant-1", "2026-12");
  });

  it("marks failed WITHOUT releasing OCR slot when runner returns slotAlreadyReleased: true", async () => {
    mocks.queryChatD1
      .mockResolvedValueOnce([makeJob({ id: "job-released", retryCount: 0, periodKey: "2026-12" })])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([]);
    const runner = vi.fn().mockResolvedValueOnce({
      handled: false,
      retryable: false,
      slotAlreadyReleased: true,
      error: "Stage 2 failed",
    });

    const summary = await processDueOcrRetryJobs(10, runner);
    expect(summary.due).toBe(1);
    expect(summary.failed).toBe(1);
    expect(mocks.releaseOcrSlot).not.toHaveBeenCalled();

    const updateCall = mocks.queryChatD1.mock.calls[2] as [string, unknown[]];
    expect(updateCall[1][0]).toBe("failed");
  });

  it("skips a job when atomic claim returns 0 changes (already claimed by another worker)", async () => {
    mocks.queryChatD1.mockResolvedValueOnce([makeJob({ id: "job-raced" })]);
    // First changesChatD1 call is recoverStaleProcessingJobs (0), second is atomic claim (0)
    mocks.changesChatD1.mockResolvedValueOnce(0).mockResolvedValueOnce(0);
    const runner = vi.fn();

    const summary = await processDueOcrRetryJobs(10, runner);
    expect(summary.due).toBe(1);
    expect(summary.sent).toBe(0);
    expect(summary.rescheduled).toBe(0);
    expect(summary.cancelledHandled).toBe(0);
    expect(summary.failed).toBe(0);
    expect(runner).not.toHaveBeenCalled();
    expect(mocks.releaseOcrSlot).not.toHaveBeenCalled();
    expect(mocks.queryChatD1).toHaveBeenCalledTimes(1);

    const claimCall = mocks.changesChatD1.mock.calls[1] as [string, unknown[]];
    expect(claimCall[0]).toContain("SET \"status\" = 'processing'");
    expect(claimCall[0]).toContain("WHERE \"id\" = ? AND \"status\" = 'pending'");
    expect(claimCall[1][1]).toBe("job-raced");
  });

  it("counts only due pending jobs when dueOnly is true", async () => {
    mocks.queryChatD1.mockResolvedValueOnce([{ cnt: 2 }]);
    const count = await countPendingOcrRetryJobs({ dueOnly: true });
    expect(count).toBe(2);
    const [sql, params] = mocks.queryChatD1.mock.calls[0] as [string, unknown[]];
    expect(sql).toContain('"scheduledAt" <= ?');
    expect(params).toHaveLength(1);
  });
});
