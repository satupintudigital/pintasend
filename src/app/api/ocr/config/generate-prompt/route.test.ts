import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = {
  requireInboxPrincipal: vi.fn(),
  kvGetRaw: vi.fn(),
  kvPutRaw: vi.fn(),
  getOcrTenantConfig: vi.fn(),
  callGeminiJson: vi.fn(),
  recordAiUsage: vi.fn(),
};

vi.mock("@/app/api/inbox/_access", () => ({
  requireInboxPrincipal: () => mocks.requireInboxPrincipal(),
}));

vi.mock("@/lib/cache/kv", () => ({
  kvGetRaw: (...args: unknown[]) => mocks.kvGetRaw(...args),
  kvPutRaw: (...args: unknown[]) => mocks.kvPutRaw(...args),
}));

vi.mock("@/lib/ocr/config", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/ocr/config")>();
  return {
    ...actual,
    getOcrTenantConfig: (...args: unknown[]) => mocks.getOcrTenantConfig(...args),
  };
});

vi.mock("@/lib/ai/gemini", () => ({
  callGeminiJson: (...args: unknown[]) => mocks.callGeminiJson(...args),
  recordAiUsage: (...args: unknown[]) => mocks.recordAiUsage(...args),
}));

import { POST } from "./route";
import { getDefaultOcrTenantConfig } from "@/lib/ocr/config";

function makePrincipal(role: "member" | "supervisor" | "tenant_admin" | "owner" | "platform_admin" = "owner") {
  return {
    ok: true as const,
    principal: {
      id: "u1",
      email: "owner@example.com",
      name: "Owner",
      role,
      tenantId: "t-ocr-gen",
    },
  };
}

function makeRequest(body: unknown) {
  return new Request("http://localhost/api/ocr/config/generate-prompt", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

describe("POST /api/ocr/config/generate-prompt", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.kvGetRaw.mockResolvedValue(null);
    mocks.kvPutRaw.mockResolvedValue(undefined);
    mocks.recordAiUsage.mockResolvedValue(undefined);
    mocks.getOcrTenantConfig.mockResolvedValue(getDefaultOcrTenantConfig("t-ocr-gen"));
  });

  it("returns 401 when unauthenticated", async () => {
    mocks.requireInboxPrincipal.mockResolvedValueOnce({
      ok: false,
      response: Response.json({ error: "Unauthorized" }, { status: 401 }),
    });

    const res = await POST(makeRequest({ purpose: "Cek bukti transfer" }));
    expect(res.status).toBe(401);
  });

  it("returns 403 for member or supervisor roles", async () => {
    mocks.requireInboxPrincipal.mockResolvedValueOnce(makePrincipal("member"));
    const res1 = await POST(makeRequest({ purpose: "Cek bukti transfer" }));
    expect(res1.status).toBe(403);

    mocks.requireInboxPrincipal.mockResolvedValueOnce(makePrincipal("supervisor"));
    const res2 = await POST(makeRequest({ purpose: "Cek bukti transfer" }));
    expect(res2.status).toBe(403);
    expect(mocks.callGeminiJson).not.toHaveBeenCalled();
  });

  it("returns 429 when hourly rate limit of 10/hr/tenant is exceeded", async () => {
    mocks.requireInboxPrincipal.mockResolvedValueOnce(makePrincipal("owner"));
    mocks.kvGetRaw.mockResolvedValueOnce("10");

    const res = await POST(makeRequest({ purpose: "Cek bukti transfer" }));
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBeTruthy();
    expect(mocks.kvPutRaw).not.toHaveBeenCalled();
    expect(mocks.callGeminiJson).not.toHaveBeenCalled();
  });

  it("returns 400 on invalid payload or empty purpose", async () => {
    mocks.requireInboxPrincipal.mockResolvedValueOnce(makePrincipal("tenant_admin"));
    const resBadJson = await POST(makeRequest("invalid"));
    expect(resBadJson.status).toBe(400);

    mocks.requireInboxPrincipal.mockResolvedValueOnce(makePrincipal("tenant_admin"));
    const resEmptyPurpose = await POST(makeRequest({ purpose: "   " }));
    expect(resEmptyPurpose.status).toBe(400);

    mocks.requireInboxPrincipal.mockResolvedValueOnce(makePrincipal("tenant_admin"));
    const resBadPreset = await POST(makeRequest({ businessPreset: "unknown_preset" }));
    expect(resBadPreset.status).toBe(400);
  });

  it("returns 503 when AI provider is unavailable and records error usage", async () => {
    mocks.requireInboxPrincipal.mockResolvedValueOnce(makePrincipal("owner"));
    mocks.callGeminiJson.mockResolvedValueOnce({
      ok: false,
      provider: "google",
      model: "gemini-3.5-flash-lite",
      usage: { promptTokens: 0, candidatesTokens: 0, totalTokens: 0 },
      latencyMs: 12,
      statusCode: 503,
      error: "GEMINI_API_KEY missing",
    });

    const res = await POST(
      makeRequest({
        businessName: "Toko Berkah",
        businessPreset: "toko_transfer",
        purpose: "Verifikasi bukti transfer",
      }),
    );
    expect(res.status).toBe(503);
    expect(mocks.recordAiUsage).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: "t-ocr-gen",
        feature: "ocr_vision",
        status: "error",
      }),
    );
  });

  it("returns 200 with generated systemPrompt and replyTemplates and increments KV rate limit", async () => {
    mocks.requireInboxPrincipal.mockResolvedValueOnce(makePrincipal("owner"));
    mocks.kvGetRaw.mockResolvedValueOnce("3");
    mocks.callGeminiJson.mockResolvedValueOnce({
      ok: true,
      provider: "google",
      model: "gemini-3.5-flash-lite",
      usage: { promptTokens: 120, candidatesTokens: 90, totalTokens: 210 },
      latencyMs: 320,
      data: {
        systemPrompt: "Periksa bukti transfer Toko Berkah secara akurat.",
        replyTemplates: {
          valid: "Terima kasih, bukti valid (Ref: {{reference}}).",
          needsReview: "Butuh pengecekan manual ({{note}}).",
          duplicate: "Bukti sudah pernah dikirim ({{reference}}).",
          nonDocument: "Mohon kirim foto bukti transfer yang jelas.",
          failed: "Maaf gagal membaca gambar.",
        },
      },
    });

    const res = await POST(
      makeRequest({
        businessName: "Toko Berkah",
        businessPreset: "toko_transfer",
        purpose: "Verifikasi bukti transfer pembelian",
        escalationKeywords: ["pending", "kurang"],
      }),
    );

    expect(res.status).toBe(200);
    expect(mocks.kvPutRaw).toHaveBeenCalledWith(
      expect.stringMatching(/^ocr:rl:generate-prompt:t-ocr-gen:/),
      "4",
      3600,
    );
    expect(mocks.callGeminiJson).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: "t-ocr-gen",
        feature: "ocr_vision",
      }),
    );
    expect(mocks.recordAiUsage).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: "t-ocr-gen",
        userId: "u1",
        feature: "ocr_vision",
        status: "success",
      }),
    );

    const json = (await res.json()) as {
      ok: boolean;
      systemPrompt: string;
      replyTemplates: Record<string, string>;
      usage: { totalTokens: number };
    };
    expect(json.ok).toBe(true);
    expect(json.systemPrompt).toContain("Toko Berkah");
    expect(json.replyTemplates.valid).toContain("{{reference}}");
    expect(json.usage.totalTokens).toBe(210);
  });
});
