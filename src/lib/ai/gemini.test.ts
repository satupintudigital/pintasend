import { beforeEach, describe, expect, it, vi } from "vitest";
import { callGeminiJson } from "./gemini";
import { callLlmJson } from "./modelRouter";

vi.mock("./modelRouter", () => ({
  callLlmJson: vi.fn(),
}));

describe("callGeminiJson", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("delegates to callLlmJson with tenantId, feature, and modelId", async () => {
    vi.mocked(callLlmJson).mockResolvedValueOnce({
      ok: true,
      provider: "google",
      model: "gemini-2.5-flash",
      data: { reply: "Halo!" },
      usage: { promptTokens: 10, candidatesTokens: 5, totalTokens: 15 },
      latencyMs: 120,
      attempts: 1,
    });

    const res = await callGeminiJson<{ reply: string }>({
      prompt: "test",
      tenantId: "t1",
      feature: "auto_reply",
      modelId: "m1",
      temperature: 0.3,
    });

    expect(res.ok).toBe(true);
    expect(res.data?.reply).toBe("Halo!");
    expect(callLlmJson).toHaveBeenCalledWith({
      prompt: "test",
      tenantId: "t1",
      feature: "auto_reply",
      modelId: "m1",
      temperature: 0.3,
    });
  });

  it("propagates 503 failure when no active models are configured", async () => {
    vi.mocked(callLlmJson).mockResolvedValueOnce({
      ok: false,
      provider: "google",
      model: "",
      usage: { promptTokens: 0, candidatesTokens: 0, totalTokens: 0 },
      latencyMs: 0,
      statusCode: 503,
      error: "Belum ada model LLM aktif yang dikonfigurasi pada platform.",
      attempts: 0,
    });

    const res = await callGeminiJson<{ reply: string }>({ prompt: "test" });
    expect(res.ok).toBe(false);
    expect(res.statusCode).toBe(503);
    expect(res.attempts).toBe(0);
  });
});
