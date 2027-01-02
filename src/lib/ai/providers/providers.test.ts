import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/cf", () => ({
  getOptionalBinding: vi.fn(async () => null),
}));

import {
  executeLlmTarget,
  getDefaultApiKeyEnv,
  getProviderKeyStatus,
  isValidBaseUrl,
  isValidEnvName,
  stripJsonFences,
} from "./index";

describe("LLM providers", () => {
  const originalEnv = { ...process.env };
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockReset();
    process.env = { ...originalEnv };
    delete process.env.GEMINI_API_KEY;
    delete process.env.GOOGLE_API_KEY;
    delete process.env.OPENAI_API_KEY;
    delete process.env.ANTHROPIC_API_KEY;
    delete process.env.DEEPSEEK_API_KEY;
    delete process.env.GROQ_API_KEY;
    delete process.env.MY_CUSTOM_KEY;
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    process.env = { ...originalEnv };
  });

  describe("validators & helpers", () => {
    it("validates env names strictly", () => {
      expect(isValidEnvName("OPENAI_API_KEY")).toBe(true);
      expect(isValidEnvName("MY_KEY_2")).toBe(true);
      expect(isValidEnvName("lowercase_key")).toBe(false);
      expect(isValidEnvName("1START_NUM")).toBe(false);
      expect(isValidEnvName("BAD-NAME")).toBe(false);
      expect(isValidEnvName("A")).toBe(false);
      expect(isValidEnvName("HAS SPACE")).toBe(false);
    });

    it("validates base URLs as https only", () => {
      expect(isValidBaseUrl("https://api.openai.com/v1")).toBe(true);
      expect(isValidBaseUrl("https://example.com/llm/v1")).toBe(true);
      expect(isValidBaseUrl("http://api.openai.com/v1")).toBe(false);
      expect(isValidBaseUrl("javascript:alert(1)")).toBe(false);
      expect(isValidBaseUrl("not-a-url")).toBe(false);
    });

    it("strips markdown json fences", () => {
      expect(stripJsonFences("```json\n{\"ok\":true}\n```")).toBe('{"ok":true}');
      expect(stripJsonFences("```\n{\"a\":1}\n```")).toBe('{"a":1}');
      expect(stripJsonFences('  {"b":2}  ')).toBe('{"b":2}');
    });

    it("returns default API key env names", () => {
      expect(getDefaultApiKeyEnv("google")).toBe("GEMINI_API_KEY");
      expect(getDefaultApiKeyEnv("openai")).toBe("OPENAI_API_KEY");
      expect(getDefaultApiKeyEnv("anthropic")).toBe("ANTHROPIC_API_KEY");
      expect(getDefaultApiKeyEnv("deepseek")).toBe("DEEPSEEK_API_KEY");
      expect(getDefaultApiKeyEnv("groq")).toBe("GROQ_API_KEY");
      expect(getDefaultApiKeyEnv("custom", "MY_CUSTOM_KEY")).toBe("MY_CUSTOM_KEY");
    });

    it("reports provider key status without leaking secret value", async () => {
      process.env.OPENAI_API_KEY = "sk-super-secret";
      const status = await getProviderKeyStatus({ provider: "openai" });
      expect(status).toEqual({
        provider: "openai",
        envName: "OPENAI_API_KEY",
        configured: true,
      });
      expect(JSON.stringify(status)).not.toContain("sk-super-secret");
    });
  });

  describe("missing API key", () => {
    it("returns 503 with attempts=0 without calling fetch", async () => {
      const result = await executeLlmTarget(
        { provider: "openai", model: "gpt-4o-mini" },
        { prompt: "hi" }
      );
      expect(result.ok).toBe(false);
      expect(result.statusCode).toBe(503);
      expect(result.attempts).toBe(0);
      expect(result.error).toContain("OPENAI_API_KEY");
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });

  describe("google adapter", () => {
    it("formats endpoint, parses usageMetadata, and strips markdown fences", async () => {
      process.env.GEMINI_API_KEY = "g-test-key";
      fetchMock.mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [{ text: '```json\n{"reply":"halo"}\n```' }],
                },
              },
            ],
            usageMetadata: {
              promptTokenCount: 12,
              candidatesTokenCount: 8,
              totalTokenCount: 20,
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      );

      const res = await executeLlmTarget<{ reply: string }>(
        { provider: "google", model: "gemini-2.5-flash" },
        { prompt: "say halo", temperature: 0.2 }
      );

      expect(res.ok).toBe(true);
      expect(res.provider).toBe("google");
      expect(res.data).toEqual({ reply: "halo" });
      expect(res.usage).toEqual({ promptTokens: 12, candidatesTokens: 8, totalTokens: 20 });
      expect(res.attempts).toBe(1);

      const [url, init] = fetchMock.mock.calls[0];
      expect(url).toBe(
        "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=g-test-key"
      );
      const body = JSON.parse(init.body as string);
      expect(body.generationConfig.responseMimeType).toBe("application/json");
      expect(body.generationConfig).not.toHaveProperty("thinkingConfig");
    });

    it("sends thinkingConfig when thinkingLevel is provided", async () => {
      process.env.GEMINI_API_KEY = "g-test-key";
      fetchMock.mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            candidates: [{ content: { parts: [{ text: '{"ok":true}' }] } }],
            usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5, totalTokenCount: 15 },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      );

      const res = await executeLlmTarget<{ ok: boolean }>(
        { provider: "google", model: "gemini-4-helium" },
        { prompt: "analyze", thinkingLevel: "minimal" }
      );

      expect(res.ok).toBe(true);
      const [, init] = fetchMock.mock.calls[0];
      const body = JSON.parse(init.body as string);
      expect(body.generationConfig.thinkingConfig).toEqual({ thinkingLevel: "minimal" });
    });

    it("retries on 503 and succeeds", async () => {
      process.env.GOOGLE_API_KEY = "g-fallback-key";
      fetchMock
        .mockResolvedValueOnce(new Response("overloaded", { status: 503 }))
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              candidates: [{ content: { parts: [{ text: '{"ok":true}' }] } }],
              usageMetadata: { promptTokenCount: 5, candidatesTokenCount: 5, totalTokenCount: 10 },
            }),
            { status: 200 }
          )
        );

      const res = await executeLlmTarget<{ ok: boolean }>(
        { provider: "google", model: "gemini-2.5-flash" },
        { prompt: "test", maxAttempts: 3, retryDelayMs: 0 }
      );

      expect(res.ok).toBe(true);
      expect(res.attempts).toBe(2);
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it("includes thoughtsTokenCount in candidatesTokens so thinking tokens are billed", async () => {
      process.env.GEMINI_API_KEY = "g-test-key";
      fetchMock.mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            candidates: [{ content: { parts: [{ text: '{"ok":true}' }] } }],
            usageMetadata: {
              promptTokenCount: 100,
              candidatesTokenCount: 50,
              thoughtsTokenCount: 200,
              totalTokenCount: 350,
            },
          }),
          { status: 200 }
        )
      );

      const res = await executeLlmTarget<{ ok: boolean }>(
        { provider: "google", model: "gemini-4-helium" },
        { prompt: "analyze" }
      );

      expect(res.ok).toBe(true);
      expect(res.usage).toEqual({
        promptTokens: 100,
        candidatesTokens: 250,
        totalTokens: 350,
      });
    });

    it("does not retry on 400", async () => {
      process.env.GEMINI_API_KEY = "g-test-key";
      fetchMock.mockResolvedValueOnce(new Response("bad request", { status: 400 }));

      const res = await executeLlmTarget(
        { provider: "google", model: "gemini-2.5-flash" },
        { prompt: "test", maxAttempts: 3, retryDelayMs: 0 }
      );

      expect(res.ok).toBe(false);
      expect(res.statusCode).toBe(400);
      expect(res.attempts).toBe(1);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });
  });

  describe("openai-compatible adapter", () => {
    it("supports openai, deepseek, and groq default base URLs", async () => {
      process.env.OPENAI_API_KEY = "sk-openai";
      process.env.DEEPSEEK_API_KEY = "sk-deepseek";
      process.env.GROQ_API_KEY = "sk-groq";

      for (const [provider, expectedUrl] of [
        ["openai", "https://api.openai.com/v1/chat/completions"],
        ["deepseek", "https://api.deepseek.com/chat/completions"],
        ["groq", "https://api.groq.com/openai/v1/chat/completions"],
      ] as const) {
        fetchMock.mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              choices: [{ message: { content: '{"providerOk":true}' } }],
              usage: { prompt_tokens: 10, completion_tokens: 4, total_tokens: 14 },
            }),
            { status: 200 }
          )
        );

        const res = await executeLlmTarget<{ providerOk: boolean }>(
          { provider, model: "test-model" },
          { prompt: "hello" }
        );

        expect(res.ok).toBe(true);
        expect(res.provider).toBe(provider);
        expect(res.data).toEqual({ providerOk: true });
        expect(res.usage).toEqual({ promptTokens: 10, candidatesTokens: 4, totalTokens: 14 });
        const [url, init] = fetchMock.mock.calls.at(-1)!;
        expect(url).toBe(expectedUrl);
        expect((init.headers as Record<string, string>).Authorization).toBe(`Bearer sk-${provider}`);
        expect(JSON.parse(init.body as string).response_format).toEqual({ type: "json_object" });
      }
    });

    it("supports custom provider with baseUrl and apiKeyEnv", async () => {
      process.env.MY_CUSTOM_KEY = "sk-custom";
      fetchMock.mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            choices: [{ message: { content: '```json\n{"custom":true}\n```' } }],
            usage: { prompt_tokens: 3, completion_tokens: 2 },
          }),
          { status: 200 }
        )
      );

      const res = await executeLlmTarget<{ custom: boolean }>(
        {
          provider: "custom",
          model: "my-local-llm",
          baseUrl: "https://llm.example.com/v1/",
          apiKeyEnv: "MY_CUSTOM_KEY",
        },
        { prompt: "ping" }
      );

      expect(res.ok).toBe(true);
      expect(res.data).toEqual({ custom: true });
      expect(res.usage).toEqual({ promptTokens: 3, candidatesTokens: 2, totalTokens: 5 });
      expect(fetchMock.mock.calls[0][0]).toBe("https://llm.example.com/v1/chat/completions");
    });

    it("returns 400 when custom provider has no baseUrl", async () => {
      process.env.MY_CUSTOM_KEY = "sk-custom";
      const res = await executeLlmTarget(
        { provider: "custom", model: "my-llm", apiKeyEnv: "MY_CUSTOM_KEY" },
        { prompt: "ping" }
      );
      expect(res.ok).toBe(false);
      expect(res.statusCode).toBe(400);
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });

  describe("anthropic adapter", () => {
    it("sends x-api-key and anthropic-version headers and parses usage", async () => {
      process.env.ANTHROPIC_API_KEY = "sk-ant-test";
      fetchMock.mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            content: [{ type: "text", text: '```json\n{"claude":"ok"}\n```' }],
            usage: { input_tokens: 25, output_tokens: 15 },
          }),
          { status: 200 }
        )
      );

      const res = await executeLlmTarget<{ claude: string }>(
        { provider: "anthropic", model: "claude-sonnet-4-20250514" },
        { prompt: "say ok" }
      );

      expect(res.ok).toBe(true);
      expect(res.provider).toBe("anthropic");
      expect(res.data).toEqual({ claude: "ok" });
      expect(res.usage).toEqual({ promptTokens: 25, candidatesTokens: 15, totalTokens: 40 });

      const [url, init] = fetchMock.mock.calls[0];
      expect(url).toBe("https://api.anthropic.com/v1/messages");
      const headers = init.headers as Record<string, string>;
      expect(headers["x-api-key"]).toBe("sk-ant-test");
      expect(headers["anthropic-version"]).toBe("2023-06-01");
    });
  });
});
