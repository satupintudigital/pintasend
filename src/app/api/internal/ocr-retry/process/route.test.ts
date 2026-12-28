import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "./route";

const mocks = {
  requireInboxPrincipal: vi.fn(),
  runOcrRetryBatch: vi.fn(),
  countPendingOcrRetryJobs: vi.fn(),
};

vi.mock("@/app/api/inbox/_access", () => ({
  requireInboxPrincipal: () => mocks.requireInboxPrincipal(),
}));
vi.mock("@/lib/ocr/retryRunner", () => ({
  runOcrRetryBatch: (...args: unknown[]) => mocks.runOcrRetryBatch(...args),
}));
vi.mock("@/lib/ocr/retryQueue", () => ({
  countPendingOcrRetryJobs: (...args: unknown[]) => mocks.countPendingOcrRetryJobs(...args),
}));

describe("POST /api/internal/ocr-retry/process", () => {
  const originalSecret = process.env.CRON_SECRET;

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.CRON_SECRET = "test-cron-secret";
  });

  afterEach(() => {
    if (originalSecret === undefined) {
      delete process.env.CRON_SECRET;
    } else {
      process.env.CRON_SECRET = originalSecret;
    }
  });

  it("401 tanpa x-cron-secret dan tanpa session valid", async () => {
    mocks.requireInboxPrincipal.mockResolvedValueOnce({
      ok: false,
      response: Response.json({ error: "Unauthorized" }, { status: 401 }),
    });

    const req = new Request("http://localhost/api/internal/ocr-retry/process", {
      method: "POST",
    });
    const res = await POST(req);
    expect(res.status).toBe(401);
    expect(mocks.runOcrRetryBatch).not.toHaveBeenCalled();
  });

  it("200 memproses antrean OCR dengan x-cron-secret valid", async () => {
    mocks.runOcrRetryBatch.mockResolvedValueOnce({
      due: 2,
      sent: 1,
      rescheduled: 1,
      cancelledHandled: 0,
      failed: 0,
    });
    mocks.countPendingOcrRetryJobs.mockResolvedValueOnce(1);

    const req = new Request("http://localhost/api/internal/ocr-retry/process", {
      method: "POST",
      headers: { "x-cron-secret": "test-cron-secret" },
    });
    const res = await POST(req);
    expect(res.status).toBe(200);
    expect(mocks.requireInboxPrincipal).not.toHaveBeenCalled();
    expect(mocks.runOcrRetryBatch).toHaveBeenCalledWith(20);
    expect(await res.json()).toEqual({
      ok: true,
      hasMore: true,
      data: {
        due: 2,
        sent: 1,
        rescheduled: 1,
        cancelledHandled: 0,
        failed: 0,
      },
    });
  });

  it("500 saat runner gagal", async () => {
    mocks.runOcrRetryBatch.mockRejectedValueOnce(new Error("boom"));

    const req = new Request("http://localhost/api/internal/ocr-retry/process", {
      method: "POST",
      headers: { "x-cron-secret": "test-cron-secret" },
    });
    const res = await POST(req);
    expect(res.status).toBe(500);
  });
});
