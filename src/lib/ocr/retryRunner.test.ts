import { beforeEach, describe, expect, it, vi } from "vitest";
import type { OcrRetryJobRow, OcrRetryRunner } from "./retryQueue";

const mocks = vi.hoisted(() => ({
  processDueOcrRetryJobs: vi.fn(),
  getOcrBinary: vi.fn(),
  runOcrPipeline: vi.fn(),
  insertMessageLog: vi.fn(),
  publishRealtimeEvent: vi.fn(),
  gatewaySendText: vi.fn(),
  queryD1One: vi.fn(),
  queryOne: vi.fn(),
}));

vi.mock("@/lib/ocr/retryQueue", () => ({
  OCR_MAX_RETRIES: 2,
  processDueOcrRetryJobs: (...args: unknown[]) => mocks.processDueOcrRetryJobs(...args),
}));
vi.mock("@/lib/ocr/storage", () => ({
  getOcrBinary: (...args: unknown[]) => mocks.getOcrBinary(...args),
}));
vi.mock("@/lib/ocr/pipeline", () => ({
  runOcrPipeline: (...args: unknown[]) => mocks.runOcrPipeline(...args),
}));
vi.mock("@/lib/messageStore", () => ({
  insertMessageLog: (...args: unknown[]) => mocks.insertMessageLog(...args),
}));
vi.mock("@/lib/realtime/publisher", () => ({
  publishRealtimeEvent: (...args: unknown[]) => mocks.publishRealtimeEvent(...args),
}));
vi.mock("@/lib/gateway", () => ({
  gateway: {
    sendText: (...args: unknown[]) => mocks.gatewaySendText(...args),
  },
}));
vi.mock("@/lib/d1", () => ({
  queryD1One: (...args: unknown[]) => mocks.queryD1One(...args),
}));
vi.mock("@/lib/db", () => ({
  queryOne: (...args: unknown[]) => mocks.queryOne(...args),
}));

import { runOcrRetryBatch } from "./retryRunner";

const makeJob = (overrides?: Partial<OcrRetryJobRow>): OcrRetryJobRow => ({
  id: "job-1",
  tenantId: "t-1",
  conversationId: "conv-1",
  channelType: "livechat",
  externalThreadId: "vs-123",
  deviceId: null,
  messageId: "msg-1",
  r2Key: "t-1/ocr/2026-12/abc.jpg",
  mimeType: "image/jpeg",
  tier: "smart",
  periodKey: "2026-12",
  lastStatusCode: 503,
  lastError: "busy",
  status: "pending",
  retryCount: 0,
  scheduledAt: "2026-12-28T00:05:00.000Z",
  createdAt: "2026-12-28T00:00:00.000Z",
  updatedAt: "2026-12-28T00:00:00.000Z",
  ...overrides,
});

describe("ocr/retryRunner", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getOcrBinary.mockResolvedValue({
      data: new Uint8Array([0xff, 0xd8, 0xff]),
      contentType: "image/jpeg",
    });
    mocks.insertMessageLog.mockResolvedValue("log-1");
    mocks.publishRealtimeEvent.mockResolvedValue({ ok: true, skipped: false });
    mocks.processDueOcrRetryJobs.mockImplementation(
      async (_limit: number, runner: OcrRetryRunner) => runner,
    );
  });

  async function invokeRunner(job: OcrRetryJobRow) {
    const runner = (await runOcrRetryBatch(20)) as unknown as OcrRetryRunner;
    return runner(job);
  }

  it.each([
    ["failed", "stage2_error"],
    ["not_configured", "config_missing"],
    ["unsupported_media", "bad_mime"],
  ] as const)(
    "returns slotAlreadyReleased: true for pipeline status %s",
    async (status, reason) => {
      mocks.runOcrPipeline.mockResolvedValueOnce({
        handled: false,
        status,
        tier: "smart",
        reason,
        internalNote: "",
        replyText: null,
        replyMode: null,
        shouldPassToAi: false,
        needsOperatorAttention: true,
      });

      const res = await invokeRunner(makeJob());
      expect(res).toEqual({
        handled: false,
        retryable: false,
        slotAlreadyReleased: true,
        error: reason,
      });
      expect(mocks.insertMessageLog).not.toHaveBeenCalled();
    },
  );

  it("returns handled: false without slotAlreadyReleased for denied status", async () => {
    mocks.runOcrPipeline.mockResolvedValueOnce({
      handled: false,
      status: "denied",
      tier: null,
      reason: "quota_exceeded",
      internalNote: "",
      replyText: null,
      replyMode: null,
      shouldPassToAi: false,
      needsOperatorAttention: true,
    });

    const res = await invokeRunner(makeJob());
    expect(res).toEqual({
      handled: false,
      retryable: false,
      error: "quota_exceeded",
    });
  });

  it("publishes livechatSessionKey for outgoing livechat bot replies", async () => {
    mocks.runOcrPipeline.mockResolvedValueOnce({
      handled: true,
      status: "valid",
      tier: "smart",
      internalNote: "[OCR] ok",
      replyText: "Bukti valid",
      replyMode: "template",
      shouldPassToAi: false,
      needsOperatorAttention: false,
    });

    const res = await invokeRunner(makeJob());
    expect(res).toEqual({ handled: true });
    expect(mocks.publishRealtimeEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: "t-1",
        type: "message.created",
        livechatSessionKey: "t-1:vs-123",
      }),
    );
  });

  it("passes allowReschedule: true when retryCount + 1 < OCR_MAX_RETRIES and maps retry_enqueued to retryable: true", async () => {
    mocks.runOcrPipeline.mockResolvedValueOnce({
      handled: true,
      status: "retry_enqueued",
      tier: "smart",
      reason: "Upstream 503",
      internalNote: "",
      replyText: null,
      replyMode: null,
      shouldPassToAi: false,
      needsOperatorAttention: false,
    });

    const res = await invokeRunner(makeJob({ retryCount: 0 }));
    expect(mocks.runOcrPipeline).toHaveBeenCalledWith(
      expect.objectContaining({
        isRetry: true,
        allowReschedule: true,
      }),
    );
    expect(res).toEqual({
      handled: false,
      retryable: true,
      error: "Upstream 503",
    });
  });

  it("passes allowReschedule: false when retryCount + 1 >= OCR_MAX_RETRIES", async () => {
    mocks.runOcrPipeline.mockResolvedValueOnce({
      handled: false,
      status: "failed",
      tier: "smart",
      reason: "Still 503",
      internalNote: "",
      replyText: null,
      replyMode: null,
      shouldPassToAi: false,
      needsOperatorAttention: true,
    });

    await invokeRunner(makeJob({ retryCount: 1 }));
    expect(mocks.runOcrPipeline).toHaveBeenCalledWith(
      expect.objectContaining({
        isRetry: true,
        allowReschedule: false,
      }),
    );
  });
});
