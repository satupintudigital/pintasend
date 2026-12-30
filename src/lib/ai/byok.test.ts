import { describe, expect, it, vi, beforeEach } from "vitest";
import { query, queryOne } from "@/lib/db";
import { kvDelete, kvGetRaw, kvPutRaw } from "@/lib/cache/kv";
import { maskByokApiKey, saveTenantByokConfig, toPublicByok } from "./byok";

vi.mock("@/lib/db", () => ({ query: vi.fn(), queryOne: vi.fn() }));
vi.mock("@/lib/cache/kv", () => ({
  kvGetRaw: vi.fn(),
  kvPutRaw: vi.fn(),
  kvDelete: vi.fn(),
}));

describe("BYOK config & encryption", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(kvGetRaw).mockResolvedValue(null);
    vi.mocked(kvPutRaw).mockResolvedValue(undefined);
    vi.mocked(kvDelete).mockResolvedValue(undefined);
  });

  it("memasking API key dengan aman", () => {
    expect(maskByokApiKey("sk-1234567890abcdef")).toBe("sk-1••••cdef");
    expect(maskByokApiKey("short")).toBe("••••");
  });

  it("menolak provider custom tanpa baseUrl https://", async () => {
    const res = await saveTenantByokConfig({
      tenantId: "t1",
      provider: "custom",
      model: "my-model",
      baseUrl: "http://insecure.example.com",
      apiKey: "sk-1234567890abcdef",
    });
    expect(res.ok).toBe(false);
  });

  it("mengenkripsi key AES-256-GCM dan tidak pernah mengembalikan plaintext", async () => {
    vi.mocked(queryOne)
      .mockResolvedValueOnce(undefined) // getTenantByokRecord
      .mockImplementationOnce(async (_sql, params) => ({
        tenantId: "t1",
        provider: "openai",
        model: "gpt-4.1-mini",
        baseUrl: null,
        apiKeyEnc: String((params as unknown[])[4]),
        apiKeyMasked: String((params as unknown[])[5]),
        isActive: true,
        lastTestStatus: null,
        lastTestAt: null,
        lastTestError: null,
        updatedByUserId: "u1",
        updatedAt: "2026-12-29T09:00:00Z",
      }));

    const res = await saveTenantByokConfig({
      tenantId: "t1",
      provider: "openai",
      model: "gpt-4.1-mini",
      apiKey: "sk-1234567890abcdef",
      userId: "u1",
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.data.apiKeyMasked).toBe("sk-1••••cdef");
    expect(JSON.stringify(res.data)).not.toContain("sk-1234567890abcdef");
    expect(toPublicByok({ ...res.data, tenantId: "t1", apiKeyEnc: "v1:iv:ct", updatedByUserId: "u1" })).not.toHaveProperty("apiKeyEnc");
  });
});
