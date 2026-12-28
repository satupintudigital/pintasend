import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = {
  requireInboxPrincipal: vi.fn(),
  getOcrFingerprintById: vi.fn(),
  getOcrBinary: vi.fn(),
};

vi.mock("@/app/api/inbox/_access", () => ({
  requireInboxPrincipal: () => mocks.requireInboxPrincipal(),
}));

vi.mock("@/lib/ocr/fingerprint", () => ({
  getOcrFingerprintById: (...args: unknown[]) => mocks.getOcrFingerprintById(...args),
}));

vi.mock("@/lib/ocr/storage", () => ({
  getOcrBinary: (...args: unknown[]) => mocks.getOcrBinary(...args),
}));

import { GET } from "./route";

function makePrincipal() {
  return {
    ok: true as const,
    principal: {
      id: "u1",
      email: "agent@example.com",
      name: "Agent",
      role: "member" as const,
      tenantId: "t-ocr-media",
    },
  };
}

function makeContext(id = "rec-1") {
  return { params: Promise.resolve({ id }) };
}

describe("GET /api/ocr/records/[id]/media", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns 401 when unauthenticated", async () => {
    mocks.requireInboxPrincipal.mockResolvedValueOnce({
      ok: false,
      response: Response.json({ error: "Unauthorized" }, { status: 401 }),
    });

    const res = await GET(
      new Request("http://localhost/api/ocr/records/rec-1/media"),
      makeContext("rec-1"),
    );
    expect(res.status).toBe(401);
  });

  it("returns 404 when record is missing", async () => {
    mocks.requireInboxPrincipal.mockResolvedValueOnce(makePrincipal());
    mocks.getOcrFingerprintById.mockResolvedValueOnce(null);

    const res = await GET(
      new Request("http://localhost/api/ocr/records/missing/media"),
      makeContext("missing"),
    );
    expect(res.status).toBe(404);
    expect(mocks.getOcrFingerprintById).toHaveBeenCalledWith("t-ocr-media", "missing");
  });

  it("returns 403 anti-IDOR if row.tenantId does not match principal.tenantId", async () => {
    mocks.requireInboxPrincipal.mockResolvedValueOnce(makePrincipal());
    mocks.getOcrFingerprintById.mockResolvedValueOnce({
      id: "rec-other",
      tenantId: "t-other-tenant",
      r2Key: "t-other-tenant/ocr/2026-12/abc-rec-other.jpg",
      mimeType: "image/jpeg",
    });

    const res = await GET(
      new Request("http://localhost/api/ocr/records/rec-other/media"),
      makeContext("rec-other"),
    );
    expect(res.status).toBe(403);
    expect(mocks.getOcrBinary).not.toHaveBeenCalled();
  });

  it("returns 404 when r2Key is null or object is missing in R2", async () => {
    mocks.requireInboxPrincipal.mockResolvedValueOnce(makePrincipal());
    mocks.getOcrFingerprintById.mockResolvedValueOnce({
      id: "rec-null-key",
      tenantId: "t-ocr-media",
      r2Key: null,
      mimeType: "image/jpeg",
    });

    const resNullKey = await GET(
      new Request("http://localhost/api/ocr/records/rec-null-key/media"),
      makeContext("rec-null-key"),
    );
    expect(resNullKey.status).toBe(404);
    expect(mocks.getOcrBinary).not.toHaveBeenCalled();

    mocks.requireInboxPrincipal.mockResolvedValueOnce(makePrincipal());
    mocks.getOcrFingerprintById.mockResolvedValueOnce({
      id: "rec-missing-r2",
      tenantId: "t-ocr-media",
      r2Key: "t-ocr-media/ocr/2026-12/abc-rec.png",
      mimeType: "image/png",
    });
    mocks.getOcrBinary.mockResolvedValueOnce(null);

    const resMissingR2 = await GET(
      new Request("http://localhost/api/ocr/records/rec-missing-r2/media"),
      makeContext("rec-missing-r2"),
    );
    expect(resMissingR2.status).toBe(404);
  });

  it("returns 200 with binary payload, Content-Type from stored record, and private Cache-Control", async () => {
    mocks.requireInboxPrincipal.mockResolvedValueOnce(makePrincipal());
    mocks.getOcrFingerprintById.mockResolvedValueOnce({
      id: "rec-ok",
      tenantId: "t-ocr-media",
      r2Key: "t-ocr-media/ocr/2026-12/abc-rec-ok.png",
      mimeType: "image/png",
    });
    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    mocks.getOcrBinary.mockResolvedValueOnce({
      data: pngBytes,
      contentType: "application/octet-stream",
    });

    const res = await GET(
      new Request("http://localhost/api/ocr/records/rec-ok/media"),
      makeContext("rec-ok"),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("image/png");
    expect(res.headers.get("Cache-Control")).toBe("private, max-age=300");
    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
    const body = new Uint8Array(await res.arrayBuffer());
    expect(Array.from(body)).toEqual(Array.from(pngBytes));
  });
});
