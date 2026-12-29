import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = {
  requireInboxPrincipal: vi.fn(),
  listOcrFingerprints: vi.fn(),
};

vi.mock("@/app/api/inbox/_access", () => ({
  requireInboxPrincipal: () => mocks.requireInboxPrincipal(),
}));

vi.mock("@/lib/ocr/fingerprint", () => ({
  listOcrFingerprints: (...args: unknown[]) => mocks.listOcrFingerprints(...args),
}));

import { GET } from "./route";

function makePrincipal(role: "member" | "supervisor" | "tenant_admin" | "owner" | "platform_admin" = "member") {
  return {
    ok: true as const,
    principal: {
      id: "u1",
      email: "agent@example.com",
      name: "Agent",
      role,
      tenantId: "t-ocr-rec",
    },
  };
}

describe("GET /api/ocr/records", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns 401 when unauthenticated", async () => {
    mocks.requireInboxPrincipal.mockResolvedValueOnce({
      ok: false,
      response: Response.json({ error: "Unauthorized" }, { status: 401 }),
    });

    const res = await GET(new Request("http://localhost/api/ocr/records"));
    expect(res.status).toBe(401);
  });

  it("returns 400 for invalid status filter or invalid pagination params", async () => {
    mocks.requireInboxPrincipal.mockResolvedValue(makePrincipal("member"));

    const resBadStatus = await GET(new Request("http://localhost/api/ocr/records?status=unknown"));
    expect(resBadStatus.status).toBe(400);

    const resBadLimit = await GET(new Request("http://localhost/api/ocr/records?limit=-5"));
    expect(resBadLimit.status).toBe(400);

    const resBadOffset = await GET(new Request("http://localhost/api/ocr/records?offset=abc"));
    expect(resBadOffset.status).toBe(400);

    expect(mocks.listOcrFingerprints).not.toHaveBeenCalled();
  });

  it("returns 200 with paginated tenant records and clamps limit to 100", async () => {
    mocks.requireInboxPrincipal.mockResolvedValueOnce(makePrincipal("member"));
    mocks.listOcrFingerprints.mockResolvedValueOnce({
      rows: [
        {
          id: "rec-1",
          tenantId: "t-ocr-rec",
          conversationId: "conv-1",
          messageId: "msg-1",
          sha256: "abc",
          referenceKey: "TRX1",
          r2Key: "t-ocr-rec/ocr/2026-12/abc-msg-1.jpg",
          mediaAssetId: "internal-asset-1",
          storageId: "internal-storage-1",
          mimeType: "image/jpeg",
          status: "valid",
          confidence: 0.95,
          summaryJson: '{"extracted":{"nominal":50000}}',
          reason: null,
          tier: "smart",
          modelUsed: "gemini-3.5-flash-lite",
          createdAt: "2026-12-28T10:00:00.000Z",
        },
      ],
      total: 1,
    });

    const res = await GET(
      new Request("http://localhost/api/ocr/records?status=valid&limit=250&offset=10"),
    );
    expect(res.status).toBe(200);
    expect(mocks.listOcrFingerprints).toHaveBeenCalledWith("t-ocr-rec", {
      status: "valid",
      limit: 100,
      offset: 10,
    });

    const json = (await res.json()) as {
      ok: boolean;
      rows: Array<Record<string, unknown>>;
      total: number;
      limit: number;
      offset: number;
    };
    expect(json.ok).toBe(true);
    expect(json.total).toBe(1);
    expect(json.limit).toBe(100);
    expect(json.offset).toBe(10);
    expect(json.rows[0]?.id).toBe("rec-1");
    expect(json.rows[0]?.storageId).toBeUndefined();
    expect(json.rows[0]?.mediaAssetId).toBeUndefined();
  });
});
