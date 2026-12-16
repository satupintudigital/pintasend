import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { callGeminiJson } from "./gemini";

vi.mock("@/lib/cf", () => ({
  getOptionalBinding: vi.fn().mockResolvedValue(null),
}));

vi.mock("@/lib/db", () => ({
  query: vi.fn().mockResolvedValue([]),
}));

describe("callGeminiJson", () => {
  const originalKey = process.env.GEMINI_API_KEY;

  beforeEach(() => {
    process.env.GEMINI_API_KEY = "test-gemini-key";
    vi.restoreAllMocks();
  });

  afterEach(() => {
    process.env.GEMINI_API_KEY = originalKey;
  });

  it("retries on 503 high demand and succeeds on the second attempt", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: { code: 503, message: "busy" } }), { status: 503 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            candidates: [{ content: { parts: [{ text: '{"reply":"Halo!"}' }] } }],
            usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5, totalTokenCount: 15 },
          }),
          { status: 200 },
        ),
      );
    vi.stubGlobal("fetch", fetchMock);

    const res = await callGeminiJson<{ reply: string }>({
      prompt: "test",
      retryDelayMs: 1,
    });

    expect(res.ok).toBe(true);
    expect(res.data?.reply).toBe("Halo!");
    expect(res.attempts).toBe(2);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("retries when LLM returns empty response or truncated JSON", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: "" }] } }] }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: '{"reply":' }] } }] }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            candidates: [{ content: { parts: [{ text: '{"reply":"Berhasil"}' }] } }],
            usageMetadata: { promptTokenCount: 20, candidatesTokenCount: 8, totalTokenCount: 28 },
          }),
          { status: 200 },
        ),
      );
    vi.stubGlobal("fetch", fetchMock);

    const res = await callGeminiJson<{ reply: string }>({
      prompt: "test",
      retryDelayMs: 1,
    });

    expect(res.ok).toBe(true);
    expect(res.data?.reply).toBe("Berhasil");
    expect(res.attempts).toBe(3);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("retries on timeout/abort up to 3 attempts and returns failure cleanly", async () => {
    const abortErr = Object.assign(new Error("The operation was aborted due to timeout"), { name: "TimeoutError" });
    const fetchMock = vi.fn().mockRejectedValue(abortErr);
    vi.stubGlobal("fetch", fetchMock);

    const res = await callGeminiJson<{ reply: string }>({
      prompt: "test",
      retryDelayMs: 1,
      timeoutMs: 50,
    });

    expect(res.ok).toBe(false);
    expect(res.attempts).toBe(3);
    expect(res.statusCode).toBe(504);
    expect(res.error).toContain("3 percobaan");
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("does not retry on 400 Bad Request", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify({ error: { message: "bad prompt" } }), { status: 400 }));
    vi.stubGlobal("fetch", fetchMock);

    const res = await callGeminiJson<{ reply: string }>({
      prompt: "test",
      retryDelayMs: 1,
    });

    expect(res.ok).toBe(false);
    expect(res.attempts).toBe(1);
    expect(res.statusCode).toBe(400);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
