import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "./route";
import { auth } from "@/lib/auth";

vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/cf", () => ({ getOptionalBinding: vi.fn().mockResolvedValue(null) }));
vi.mock("@/lib/rate-limit", () => ({
  checkRateLimit: vi.fn().mockResolvedValue({ allowed: true }),
  rateLimitResponse: vi.fn(),
}));
vi.mock("@/lib/ai/spendCap", () => ({
  checkTenantSpendCap: vi.fn().mockResolvedValue({ allowed: true }),
  bumpMonthlyAiSpendCache: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/lib/ai/knowledgeStore", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/ai/knowledgeStore")>();
  return {
    ...actual,
    listKnowledgeEntries: vi.fn().mockResolvedValue([
      { id: "k1", title: "Harga Paket", category: "Harga", content: "Paket mulai Rp 50.000" },
    ]),
  };
});
vi.mock("@/lib/ai/modelAliases", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/ai/modelAliases")>();
  return {
    ...actual,
    listLlmModelMappings: vi.fn().mockResolvedValue([
      {
        id: "m1",
        provider: "google",
        realModel: "gemini-3.5-flash-lite",
        displayName: "Basic LLM",
        inputCostPer1MUsd: 0.075,
        outputCostPer1MUsd: 0.3,
        realInputCostPer1MUsd: 0.075,
        realOutputCostPer1MUsd: 0.3,
        isDefault: true,
        baseUrl: null,
        apiKeyEnv: null,
        isActive: true,
        createdAt: "",
        updatedAt: "",
      },
    ]),
  };
});
vi.mock("@/lib/db", () => ({
  queryOne: vi.fn().mockResolvedValue({ name: "Toko Kopi Nusantara" }),
  query: vi.fn().mockResolvedValue([]),
}));
vi.mock("@/lib/d1Chat", () => ({ getChatD1: vi.fn().mockResolvedValue(null) }));
vi.mock("@/lib/workSignal", () => ({ markWorkSignal: vi.fn().mockResolvedValue(undefined) }));

function makeRequest(body: unknown) {
  return new Request("http://localhost/api/bot/ai-config/generate-prompt", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

describe("POST /api/bot/ai-config/generate-prompt", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env.GEMINI_API_KEY;
    delete process.env.GOOGLE_API_KEY;
  });

  it("returns 401 when unauthenticated", async () => {
    vi.mocked(auth).mockResolvedValue(null as never);
    const res = await POST(makeRequest({ businessType: "Kedai kopi" }));
    expect(res.status).toBe(401);
  });

  it("returns 400 when businessType is missing", async () => {
    vi.mocked(auth).mockResolvedValue({
      user: { id: "u1", tenantId: "t1", role: "owner" },
    } as never);
    const res = await POST(makeRequest({ businessType: "   " }));
    expect(res.status).toBe(400);
  });

  it("returns 503 when GEMINI_API_KEY is missing", async () => {
    vi.mocked(auth).mockResolvedValue({
      user: { id: "u1", tenantId: "t1", role: "owner" },
    } as never);
    const res = await POST(makeRequest({ businessType: "Kedai kopi & pastry" }));
    expect(res.status).toBe(503);
  });

  it("returns personaName and systemPrompt from Gemini", async () => {
    vi.mocked(auth).mockResolvedValue({
      user: { id: "u1", tenantId: "t1", role: "owner" },
    } as never);
    process.env.GEMINI_API_KEY = "test-gemini-key";

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      personaName: "Kopi Asisten",
                      systemPrompt: "Anda adalah asisten resmi Toko Kopi Nusantara.",
                    }),
                  },
                ],
              },
            },
          ],
        }),
        { status: 200 },
      ),
    );

    const res = await POST(
      makeRequest({
        businessName: "Toko Kopi Nusantara",
        businessType: "Kedai kopi & pastry",
        tone: "ramah",
        businessHours: "Senin-Sabtu 08.00-20.00 WIB",
      }),
    );
    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      ok: boolean;
      data: { personaName: string; systemPrompt: string; knowledgeUsed: number; model: string };
    };
    expect(json.ok).toBe(true);
    expect(json.data.personaName).toBe("Kopi Asisten");
    expect(json.data.systemPrompt).toBe("Anda adalah asisten resmi Toko Kopi Nusantara.");
    expect(json.data.knowledgeUsed).toBe(1);
    expect(json.data.model).toBe("Basic LLM");
    expect(json.data.model).not.toMatch(/gemini/i);
    const sentPrompt = String(fetchSpy.mock.calls[0]?.[1]?.body ?? "");
    expect(sentPrompt).toContain("Harga Paket");
    expect(sentPrompt).toContain("Kedai kopi &amp; pastry".replace("&amp;", "&"));
    fetchSpy.mockRestore();
  });
});
