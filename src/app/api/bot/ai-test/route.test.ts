import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "./route";
import { auth } from "@/lib/auth";
import { generateKnowledgeReplyPreview } from "@/lib/ai/autoResponder";

vi.mock("@/lib/auth", () => ({
  auth: vi.fn(),
}));

vi.mock("@/lib/ai/autoResponder", () => ({
  generateKnowledgeReplyPreview: vi.fn(),
}));

describe("POST /api/bot/ai-test", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(auth).mockResolvedValue({
      user: { id: "u1", tenantId: "t1", role: "owner" },
    } as never);
  });

  it("returns 429 with Spend Cap message when spend cap is exceeded", async () => {
    vi.mocked(generateKnowledgeReplyPreview).mockResolvedValueOnce({
      ok: false,
      usedEntries: [],
      error: "Batas pemakaian AI bulanan (Spend Cap) telah tercapai.",
    });

    const res = await POST(
      new Request("https://pintasend.test/api/bot/ai-test", {
        method: "POST",
        body: JSON.stringify({ question: "Halo" }),
      }),
    );
    expect(res.status).toBe(429);
    const json = (await res.json()) as { error: string };
    expect(json.error).toContain("Spend Cap");
  });

  it("returns 503 when GEMINI_API_KEY is missing", async () => {
    vi.mocked(generateKnowledgeReplyPreview).mockResolvedValueOnce({
      ok: false,
      usedEntries: [],
      error: "GEMINI_API_KEY belum dikonfigurasi pada server.",
    });

    const res = await POST(
      new Request("https://pintasend.test/api/bot/ai-test", {
        method: "POST",
        body: JSON.stringify({ question: "Halo" }),
      }),
    );
    expect(res.status).toBe(503);
  });

  it("returns 200 with reply preview on success", async () => {
    vi.mocked(generateKnowledgeReplyPreview).mockResolvedValueOnce({
      ok: true,
      reply: "Halo, ada yang bisa dibantu?",
      shouldEscalate: false,
      usedEntries: [{ id: "k1", title: "Salam" }],
    });

    const res = await POST(
      new Request("https://pintasend.test/api/bot/ai-test", {
        method: "POST",
        body: JSON.stringify({ question: "Halo" }),
      }),
    );
    expect(res.status).toBe(200);
    const json = (await res.json()) as { ok: boolean; data: { reply: string } };
    expect(json.ok).toBe(true);
    expect(json.data.reply).toBe("Halo, ada yang bisa dibantu?");
  });
});
