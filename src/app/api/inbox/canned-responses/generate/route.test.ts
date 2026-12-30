import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "./route";
import { auth } from "@/lib/auth";

vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/cf", () => ({ getOptionalBinding: vi.fn().mockResolvedValue(null) }));
vi.mock("@/lib/ai/spendCap", () => ({
  checkTenantSpendCap: vi.fn().mockResolvedValue({ allowed: true }),
}));
vi.mock("@/lib/ai/gemini", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/ai/gemini")>();
  return { ...actual, recordAiUsage: vi.fn().mockResolvedValue(undefined) };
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

describe("POST /api/inbox/canned-responses/generate", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env.GEMINI_API_KEY;
    delete process.env.GOOGLE_API_KEY;
  });

  it("returns 401 when unauthenticated", async () => {
    vi.mocked(auth).mockResolvedValue(null as never);
    const res = await POST(
      new Request("http://localhost/api/inbox/canned-responses/generate", {
        method: "POST",
        body: JSON.stringify({ prompt: "konfirmasi order" }),
      }),
    );
    expect(res.status).toBe(401);
  });

  it("returns 503 when GEMINI_API_KEY is missing", async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: "u1", tenantId: "t1", role: "owner" } } as never);
    const res = await POST(
      new Request("http://localhost/api/inbox/canned-responses/generate", {
        method: "POST",
        body: JSON.stringify({ prompt: "konfirmasi order" }),
      }),
    );
    expect(res.status).toBe(503);
  });

  it("calls gemini-3.5-flash-lite and returns parsed template", async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: "u1", tenantId: "t1", role: "owner" } } as never);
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
                      shortcut: "Konfirmasi Order!",
                      title: "Konfirmasi Pesanan",
                      body: "Halo {{nama}}, pesanan {{no_order}} sudah kami terima.",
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
      new Request("http://localhost/api/inbox/canned-responses/generate", {
        method: "POST",
        body: JSON.stringify({ prompt: "konfirmasi pesanan", tone: "ramah" }),
      }),
    );
    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      ok: boolean;
      data: { shortcut: string; title: string; body: string; model: string };
    };
    expect(json.ok).toBe(true);
    expect(json.data.shortcut).toBe("konfirmasi-order");
    expect(json.data.title).toBe("Konfirmasi Pesanan");
    expect(json.data.model).toBe("Basic LLM");
    expect(json.data.model).not.toMatch(/gemini/i);
    expect(fetchSpy.mock.calls[0]?.[0]).toContain("gemini-3.5-flash-lite:generateContent");
    fetchSpy.mockRestore();
  });
});
