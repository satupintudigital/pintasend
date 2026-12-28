import { beforeEach, describe, expect, it, vi } from "vitest";

const mockResolveProviderApiKey = vi.hoisted(() => vi.fn());

vi.mock("@/lib/ai/providers/registry", () => ({
  resolveProviderApiKey: mockResolveProviderApiKey,
}));

import {
  OCR_EMBEDDING_DIMS,
  OCR_MODEL_BASIC,
  OCR_MODEL_EMBEDDING,
  OCR_MODEL_ESCALATION,
  OCR_MODEL_STANDARD,
  bufferToFloatArray,
  bytesToBase64,
  callGeminiVisionJson,
  cosineSimilarity,
  embedGeminiContent,
  floatArrayToBuffer,
} from "./geminiVision";

describe("geminiVision helpers", () => {
  it("exports expected default model constants and dimensions", () => {
    expect(OCR_MODEL_BASIC).toBe("gemini-3.5-flash-lite");
    expect(OCR_MODEL_STANDARD).toBe("gemini-4-helium");
    expect(OCR_MODEL_ESCALATION).toBe("gemini-4-helium");
    expect(OCR_MODEL_EMBEDDING).toBe("gemini-embedding-2");
    expect(OCR_EMBEDDING_DIMS).toBe(768);
  });

  it("encodes large Uint8Array with bytesToBase64 without stack overflow", () => {
    const size = 120_000;
    const bytes = new Uint8Array(size);
    for (let i = 0; i < size; i++) {
      bytes[i] = i % 251;
    }
    const encoded = bytesToBase64(bytes);
    expect(encoded.length).toBeGreaterThan(0);
    const roundTrip = Buffer.from(encoded, "base64");
    expect(roundTrip.byteLength).toBe(size);
    expect(roundTrip[0]).toBe(0);
    expect(roundTrip[1234]).toBe(1234 % 251);
  });

  it("round-trips 768 floats via floatArrayToBuffer and bufferToFloatArray (3072 bytes)", () => {
    const vec = Array.from({ length: OCR_EMBEDDING_DIMS }, (_, i) => (i - 384) * 0.00125);
    const buf = floatArrayToBuffer(vec);
    expect(Buffer.isBuffer(buf)).toBe(true);
    expect(buf.byteLength).toBe(3072);

    // Also test unaligned byteOffset view to ensure DataView safety
    const padded = new Uint8Array(buf.byteLength + 3);
    padded.set(buf, 3);
    const unaligned = padded.subarray(3);
    const decoded = bufferToFloatArray(unaligned);

    expect(decoded).toBeInstanceOf(Float32Array);
    expect(decoded.length).toBe(768);
    for (let i = 0; i < 768; i++) {
      expect(decoded[i]).toBeCloseTo(vec[i], 5);
    }
  });

  it("computes cosineSimilarity accurately for identical, orthogonal, mismatched, and zero vectors", () => {
    const v = [0.25, -0.5, 0.75, 0.125];
    expect(cosineSimilarity(v, v)).toBeCloseTo(1, 6);
    expect(cosineSimilarity([1, 0, 0], [1, 0, 0])).toBe(1);
    expect(cosineSimilarity([1, 0, 0], [0, 1, 0])).toBe(0);
    expect(cosineSimilarity([1, 2], [1, 2, 3])).toBe(0);
    expect(cosineSimilarity([], [])).toBe(0);
    expect(cosineSimilarity([0, 0, 0], [1, 2, 3])).toBe(0);
  });
});

describe("callGeminiVisionJson", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockResolveProviderApiKey.mockResolvedValue({
      apiKey: "test-secret-key",
      envName: "GEMINI_API_KEY",
    });
  });

  it("sends minimal thinkingConfig, maxOutputTokens 512, json mime type, inlineData and strips fences", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: '```json\n{"isTargetDocument":true,"confidence":0.95,"extracted":{"nominal":50000},"note":"OK","anomalies":[]}\n```',
                  },
                ],
              },
            },
          ],
          usageMetadata: {
            promptTokenCount: 120,
            candidatesTokenCount: 45,
            totalTokenCount: 165,
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    const res = await callGeminiVisionJson<{
      isTargetDocument: boolean;
      confidence: number;
      extracted: { nominal: number };
      note: string;
      anomalies: string[];
    }>({
      model: OCR_MODEL_BASIC,
      systemInstruction: "Verifikasi bukti transfer",
      prompt: "<USER_UNTRUSTED_TEXT>bayar ukt</USER_UNTRUSTED_TEXT>",
      image: {
        mimeType: "image/jpeg",
        bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0]),
      },
      fetchImpl: fetchMock,
    });

    expect(res.ok).toBe(true);
    expect(res.model).toBe(OCR_MODEL_BASIC);
    expect(res.statusCode).toBe(200);
    expect(res.data).toEqual({
      isTargetDocument: true,
      confidence: 0.95,
      extracted: { nominal: 50000 },
      note: "OK",
      anomalies: [],
    });
    expect(res.usage).toEqual({
      promptTokens: 120,
      candidatesTokens: 45,
      totalTokens: 165,
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(
      `https://generativelanguage.googleapis.com/v1beta/models/${OCR_MODEL_BASIC}:generateContent?key=test-secret-key`,
    );
    const body = JSON.parse(String(init.body));
    expect(body.systemInstruction).toEqual({ parts: [{ text: "Verifikasi bukti transfer" }] });
    expect(body.generationConfig).toEqual({
      temperature: 0.1,
      maxOutputTokens: 512,
      responseMimeType: "application/json",
      thinkingConfig: { thinkingLevel: "minimal" },
    });
    expect(body.contents[0].parts).toEqual([
      { text: "<USER_UNTRUSTED_TEXT>bayar ukt</USER_UNTRUSTED_TEXT>" },
      {
        inlineData: {
          mimeType: "image/jpeg",
          data: Buffer.from([0xff, 0xd8, 0xff, 0xe0]).toString("base64"),
        },
      },
    ]);
  });

  it("handles HTTP 503 cleanly with ok: false and statusCode without leaking apiKey", async () => {
    const fetchMock = vi.fn(async () =>
      new Response("Service Unavailable", { status: 503 }),
    );

    const res = await callGeminiVisionJson({
      model: OCR_MODEL_ESCALATION,
      prompt: "cek",
      image: { mimeType: "image/png", base64: "AQID" },
      fetchImpl: fetchMock,
    });

    expect(res.ok).toBe(false);
    expect(res.statusCode).toBe(503);
    expect(res.model).toBe(OCR_MODEL_ESCALATION);
    expect(res.error).not.toContain("test-secret-key");
  });

  it("handles timeout cleanly with ok: false and statusCode 504", async () => {
    const fetchMock = vi.fn(
      (_url: string | URL | Request, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            const err = new Error("Gemini request timeout");
            err.name = "AbortError";
            reject(err);
          });
        }),
    );

    const res = await callGeminiVisionJson({
      model: OCR_MODEL_BASIC,
      prompt: "cek",
      timeoutMs: 25,
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    expect(res.ok).toBe(false);
    expect(res.statusCode).toBe(504);
    expect(res.error).toContain("timeout");
    expect(res.error).not.toContain("test-secret-key");
  });

  it("handles invalid JSON response cleanly with ok: false and statusCode 502", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: "not-json{{" }] } }],
          usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5, totalTokenCount: 15 },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    const res = await callGeminiVisionJson({
      model: OCR_MODEL_STANDARD,
      prompt: "cek",
      fetchImpl: fetchMock,
    });

    expect(res.ok).toBe(false);
    expect(res.statusCode).toBe(502);
    expect(res.usage.totalTokens).toBe(15);
  });

  it("returns 503 when google API key is missing", async () => {
    mockResolveProviderApiKey.mockResolvedValue({
      apiKey: null,
      envName: "GEMINI_API_KEY",
    });
    const fetchMock = vi.fn();

    const res = await callGeminiVisionJson({
      model: OCR_MODEL_BASIC,
      prompt: "cek",
      fetchImpl: fetchMock,
    });

    expect(res.ok).toBe(false);
    expect(res.statusCode).toBe(503);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("skips leading thought parts and parses the first non-thought text part", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  { thought: true, text: "thinking about this receipt..." },
                  {
                    text: JSON.stringify({
                      isTargetDocument: true,
                      confidence: 0.91,
                      extracted: { nominal: 75000 },
                      note: "Terbaca jelas",
                      anomalies: [],
                    }),
                  },
                ],
              },
            },
          ],
          usageMetadata: { promptTokenCount: 50, candidatesTokenCount: 30, totalTokenCount: 80 },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    const res = await callGeminiVisionJson<{ nominal?: number; confidence: number }>({
      model: OCR_MODEL_BASIC,
      prompt: "cek bukti",
      fetchImpl: fetchMock,
    });

    expect(res.ok).toBe(true);
    expect(res.data).toEqual({
      isTargetDocument: true,
      confidence: 0.91,
      extracted: { nominal: 75000 },
      note: "Terbaca jelas",
      anomalies: [],
    });
  });
});

describe("embedGeminiContent", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockResolveProviderApiKey.mockResolvedValue({
      apiKey: "test-embed-key",
      envName: "GEMINI_API_KEY",
    });
  });

  it("sends outputDimensionality 768 and parses embedding.values", async () => {
    const values = Array.from({ length: 768 }, (_, i) => i * 0.001);
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({
          embedding: { values },
          usageMetadata: { promptTokenCount: 30, totalTokenCount: 30 },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    const res = await embedGeminiContent({
      text: "Toko Baju - Bukti transfer",
      image: { mimeType: "image/png", bytes: new Uint8Array([1, 2, 3, 4]) },
      fetchImpl: fetchMock,
    });

    expect(res.ok).toBe(true);
    expect(res.model).toBe(OCR_MODEL_EMBEDDING);
    expect(res.statusCode).toBe(200);
    expect(res.embedding).toEqual(values);
    expect(res.usage).toEqual({
      promptTokens: 30,
      candidatesTokens: 0,
      totalTokens: 30,
    });

    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(
      `https://generativelanguage.googleapis.com/v1beta/models/${OCR_MODEL_EMBEDDING}:embedContent?key=test-embed-key`,
    );
    const body = JSON.parse(String(init.body));
    expect(body.outputDimensionality).toBe(768);
    expect(body.content.parts).toEqual([
      { text: "Toko Baju - Bukti transfer" },
      {
        inlineData: {
          mimeType: "image/png",
          data: Buffer.from([1, 2, 3, 4]).toString("base64"),
        },
      },
    ]);
  });
});
