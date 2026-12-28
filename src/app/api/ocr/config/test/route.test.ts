import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = {
  requireInboxPrincipal: vi.fn(),
  kvGetRaw: vi.fn(),
  kvPutRaw: vi.fn(),
  checkOcrAccess: vi.fn(),
  getOcrTenantConfig: vi.fn(),
  runOcrDryRun: vi.fn(),
};

vi.mock("@/app/api/inbox/_access", () => ({
  requireInboxPrincipal: () => mocks.requireInboxPrincipal(),
}));

vi.mock("@/lib/cache/kv", () => ({
  kvGetRaw: (...args: unknown[]) => mocks.kvGetRaw(...args),
  kvPutRaw: (...args: unknown[]) => mocks.kvPutRaw(...args),
}));

vi.mock("@/lib/ocr/gate", () => ({
  checkOcrAccess: (...args: unknown[]) => mocks.checkOcrAccess(...args),
}));

vi.mock("@/lib/ocr/config", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/ocr/config")>();
  return {
    ...actual,
    getOcrTenantConfig: (...args: unknown[]) => mocks.getOcrTenantConfig(...args),
  };
});

vi.mock("@/lib/ocr/pipeline", () => ({
  runOcrDryRun: (...args: unknown[]) => mocks.runOcrDryRun(...args),
}));

import { POST } from "./route";
import { getDefaultOcrTenantConfig } from "@/lib/ocr/config";
import { MAX_OCR_IMAGE_BYTES } from "@/lib/ocr/mediaGuard";

const JPEG_BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
const PDF_BYTES = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34]); // %PDF-1.4

function makePrincipal(role: "member" | "supervisor" | "tenant_admin" | "owner" | "platform_admin" = "owner") {
  return {
    ok: true as const,
    principal: {
      id: "u1",
      email: "owner@example.com",
      name: "Owner",
      role,
      tenantId: "t-ocr-test",
    },
  };
}

function makeMultipartRequest(opts: {
  fileBytes?: Uint8Array;
  fileName?: string;
  fileType?: string;
  config?: string;
  caption?: string;
}) {
  const fd = new FormData();
  if (opts.fileBytes) {
    const copy = new Uint8Array(opts.fileBytes);
    const blob = new Blob([copy.buffer], { type: opts.fileType ?? "image/jpeg" });
    fd.append("file", blob, opts.fileName ?? "sample.jpg");
  }
  if (opts.config !== undefined) {
    fd.append("config", opts.config);
  }
  if (opts.caption !== undefined) {
    fd.append("caption", opts.caption);
  }
  return new Request("http://localhost/api/ocr/config/test", {
    method: "POST",
    body: fd,
  });
}

describe("POST /api/ocr/config/test", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.kvGetRaw.mockResolvedValue(null);
    mocks.kvPutRaw.mockResolvedValue(undefined);
    mocks.checkOcrAccess.mockResolvedValue({
      allowed: true,
      tier: "smart",
      source: "addon",
      used: 2,
      max: 1000,
      baseQuota: 1000,
      overflowUsed: 0,
      overflowAiUnits: 0,
      periodKey: "2026-12",
      reason: "ok",
    });
    mocks.getOcrTenantConfig.mockResolvedValue(getDefaultOcrTenantConfig("t-ocr-test"));
  });

  it("returns 401 when unauthenticated", async () => {
    mocks.requireInboxPrincipal.mockResolvedValueOnce({
      ok: false,
      response: Response.json({ error: "Unauthorized" }, { status: 401 }),
    });

    const res = await POST(makeMultipartRequest({ fileBytes: JPEG_BYTES }));
    expect(res.status).toBe(401);
  });

  it("returns 403 for member or supervisor roles", async () => {
    mocks.requireInboxPrincipal.mockResolvedValueOnce(makePrincipal("member"));
    const res1 = await POST(makeMultipartRequest({ fileBytes: JPEG_BYTES }));
    expect(res1.status).toBe(403);

    mocks.requireInboxPrincipal.mockResolvedValueOnce(makePrincipal("supervisor"));
    const res2 = await POST(makeMultipartRequest({ fileBytes: JPEG_BYTES }));
    expect(res2.status).toBe(403);
  });

  it("returns 429 when hourly rate limit of 5/hr/tenant is exceeded", async () => {
    mocks.requireInboxPrincipal.mockResolvedValueOnce(makePrincipal("owner"));
    mocks.kvGetRaw.mockResolvedValueOnce("5");

    const res = await POST(makeMultipartRequest({ fileBytes: JPEG_BYTES }));
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBeTruthy();
    expect(mocks.runOcrDryRun).not.toHaveBeenCalled();
  });

  it("returns 403 when tenant does not have OCR access", async () => {
    mocks.requireInboxPrincipal.mockResolvedValueOnce(makePrincipal("owner"));
    mocks.checkOcrAccess.mockResolvedValueOnce({
      allowed: false,
      tier: null,
      source: null,
      used: 0,
      max: 0,
      baseQuota: 0,
      overflowUsed: 0,
      overflowAiUnits: 0,
      periodKey: null,
      reason: "addon_required",
    });

    const res = await POST(makeMultipartRequest({ fileBytes: JPEG_BYTES }));
    expect(res.status).toBe(403);
    expect(mocks.runOcrDryRun).not.toHaveBeenCalled();
  });

  it("returns 400 when file is missing, oversized, non-raster, or draft config is invalid", async () => {
    mocks.requireInboxPrincipal.mockResolvedValue(makePrincipal("tenant_admin"));

    const resMissing = await POST(makeMultipartRequest({}));
    expect(resMissing.status).toBe(400);

    const oversized = new Uint8Array(MAX_OCR_IMAGE_BYTES + 1);
    oversized.set(JPEG_BYTES, 0);
    const resOversized = await POST(makeMultipartRequest({ fileBytes: oversized }));
    expect(resOversized.status).toBe(400);

    const resPdf = await POST(
      makeMultipartRequest({ fileBytes: PDF_BYTES, fileName: "fake.jpg", fileType: "image/jpeg" }),
    );
    expect(resPdf.status).toBe(400);

    const resBadConfig = await POST(
      makeMultipartRequest({ fileBytes: JPEG_BYTES, config: "{broken" }),
    );
    expect(resBadConfig.status).toBe(400);

    const resBadRef = await POST(
      makeMultipartRequest({
        fileBytes: JPEG_BYTES,
        config: JSON.stringify({ referenceFieldKey: "nonexistent_field" }),
      }),
    );
    expect(resBadRef.status).toBe(400);

    expect(mocks.runOcrDryRun).not.toHaveBeenCalled();
  });

  it("returns 200 with dry-run extraction result and increments KV rate limit", async () => {
    mocks.requireInboxPrincipal.mockResolvedValueOnce(makePrincipal("owner"));
    mocks.kvGetRaw.mockResolvedValueOnce("1");
    mocks.runOcrDryRun.mockResolvedValueOnce({
      ok: true,
      status: "valid",
      modelUsed: "gemini-3.5-flash-lite",
      confidence: 0.94,
      isTargetDocument: true,
      referenceKey: "TRX-999",
      extracted: { no_referensi: "TRX-999", nominal: 150000 },
      note: "Bukti transfer jelas dan terbaca.",
      anomalies: [],
      shouldEscalate: false,
      latencyMs: 410,
    });

    const res = await POST(
      makeMultipartRequest({
        fileBytes: JPEG_BYTES,
        caption: "Bukti bayar",
        config: JSON.stringify({
          businessName: "Toko Maju",
          purpose: "Verifikasi transfer",
        }),
      }),
    );

    expect(res.status).toBe(200);
    expect(mocks.kvPutRaw).toHaveBeenCalledWith(
      expect.stringMatching(/^ocr:rl:test:t-ocr-test:/),
      "2",
      3600,
    );
    expect(mocks.runOcrDryRun).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: "t-ocr-test",
        tier: "smart",
        caption: "Bukti bayar",
        userId: "u1",
        config: expect.objectContaining({
          businessName: "Toko Maju",
          purpose: "Verifikasi transfer",
        }),
      }),
    );

    const json = (await res.json()) as {
      ok: boolean;
      dryRun: boolean;
      tier: string;
      status: string;
      referenceKey: string;
      confidence: number;
    };
    expect(json.ok).toBe(true);
    expect(json.dryRun).toBe(true);
    expect(json.tier).toBe("smart");
    expect(json.status).toBe("valid");
    expect(json.referenceKey).toBe("TRX-999");
    expect(json.confidence).toBe(0.94);
  });
});
