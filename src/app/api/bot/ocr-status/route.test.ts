import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "./route";

const mocks = {
  auth: vi.fn(),
  checkOcrAccess: vi.fn(),
};

vi.mock("@/lib/auth", () => ({
  auth: () => mocks.auth(),
}));
vi.mock("@/lib/ocr/gate", () => ({
  checkOcrAccess: (...args: unknown[]) => mocks.checkOcrAccess(...args),
}));

describe("GET /api/bot/ocr-status", () => {
  beforeEach(() => vi.clearAllMocks());

  it("401 tanpa session", async () => {
    mocks.auth.mockResolvedValueOnce(null);
    const res = await GET();
    expect(res.status).toBe(401);
  });

  it("403 tanpa tenantId di session", async () => {
    mocks.auth.mockResolvedValueOnce({ user: { id: "u1", tenantId: null } });
    const res = await GET();
    expect(res.status).toBe(403);
  });

  it("200 mengembalikan status OCR milik tenant session dengan pipelineReady: false", async () => {
    mocks.auth.mockResolvedValueOnce({ user: { id: "u1", tenantId: "t-123" } });
    mocks.checkOcrAccess.mockResolvedValueOnce({
      allowed: true,
      tier: "smart",
      source: "addon",
      used: 12,
      max: 1000,
      baseQuota: 1000,
      overflowUsed: 0,
      overflowAiUnits: 0,
      periodKey: "2026-12",
      reason: "ok",
    });

    const res = await GET();
    expect(res.status).toBe(200);
    expect(mocks.checkOcrAccess).toHaveBeenCalledWith("t-123");
    expect(await res.json()).toEqual({
      allowed: true,
      tier: "smart",
      source: "addon",
      used: 12,
      max: 1000,
      baseQuota: 1000,
      overflowUsed: 0,
      overflowAiUnits: 0,
      periodKey: "2026-12",
      reason: "ok",
      pipelineReady: false,
    });
  });
});
