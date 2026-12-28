import { resolveProviderApiKey } from "@/lib/ai/providers/registry";
import {
  EMPTY_USAGE,
  isTimeoutError,
  stripJsonFences,
  type LlmUsage,
} from "@/lib/ai/providers/types";

export const OCR_MODEL_BASIC = process.env.OCR_MODEL_BASIC || "gemini-3.5-flash-lite";
export const OCR_MODEL_STANDARD = process.env.OCR_MODEL_STANDARD || "gemini-4-helium";
export const OCR_MODEL_ESCALATION = process.env.OCR_MODEL_ESCALATION || "gemini-4-helium";
export const OCR_MODEL_EMBEDDING = process.env.OCR_MODEL_EMBEDDING || "gemini-embedding-2";
export const OCR_EMBEDDING_DIMS = 768;

const GOOGLE_API_BASE = "https://generativelanguage.googleapis.com/v1beta";
const DEFAULT_FLASH_TIMEOUT_MS = 10_000;
const DEFAULT_HELIUM_TIMEOUT_MS = 12_000;
const DEFAULT_EMBED_TIMEOUT_MS = 5_000;

export interface GeminiInlineImage {
  mimeType: string;
  bytes?: Uint8Array;
  base64?: string;
}

export interface GeminiVisionRequest {
  model?: string;
  systemInstruction?: string;
  prompt: string;
  image?: GeminiInlineImage | null;
  temperature?: number;
  maxOutputTokens?: number;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

export interface GeminiVisionResult<T> {
  ok: boolean;
  data?: T;
  model: string;
  usage: LlmUsage;
  latencyMs: number;
  statusCode?: number;
  error?: string;
}

export interface GeminiEmbedRequest {
  model?: string;
  text?: string;
  image?: GeminiInlineImage | null;
  outputDimensionality?: number;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

export interface GeminiEmbedResult {
  ok: boolean;
  embedding?: number[];
  model: string;
  usage: LlmUsage;
  latencyMs: number;
  statusCode?: number;
  error?: string;
}

function sanitizeErrorText(raw: string): string {
  return raw.replace(/([?&]key=)[^&\s"']+/gi, "$1[REDACTED]");
}

function parseUsageMetadata(meta?: {
  promptTokenCount?: number;
  candidatesTokenCount?: number;
  totalTokenCount?: number;
}): LlmUsage {
  if (!meta) return { ...EMPTY_USAGE };
  const promptTokens = Number(meta.promptTokenCount ?? 0) || 0;
  const candidatesTokens = Number(meta.candidatesTokenCount ?? 0) || 0;
  const totalTokens = Number(meta.totalTokenCount ?? promptTokens + candidatesTokens) || 0;
  return { promptTokens, candidatesTokens, totalTokens };
}

function resolveInlineData(image: GeminiInlineImage): { mimeType: string; data: string } | null {
  const base64 =
    image.base64 && image.base64.length > 0
      ? image.base64
      : image.bytes
        ? bytesToBase64(image.bytes)
        : "";
  if (!base64) return null;
  return {
    mimeType: image.mimeType || "image/jpeg",
    data: base64,
  };
}

/**
 * Encode byte array ke base64 secara aman untuk Cloudflare Workers & Node
 * tanpa memicu stack overflow pada array besar.
 */
export function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== "undefined") {
    return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString("base64");
  }
  const chunkSize = 0x8000;
  let binary = "";
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

/** Serialize vektor float menjadi Buffer little-endian Float32 (768 * 4 = 3072 byte). */
export function floatArrayToBuffer(vec: ArrayLike<number>): Buffer {
  const out = Buffer.allocUnsafe(vec.length * 4);
  const view = new DataView(out.buffer, out.byteOffset, out.byteLength);
  for (let i = 0; i < vec.length; i++) {
    const val = Number(vec[i]);
    view.setFloat32(i * 4, Number.isFinite(val) ? val : 0, true);
  }
  return out;
}

/** Deserialize Buffer/Uint8Array little-endian Float32 menjadi Float32Array. */
export function bufferToFloatArray(buf: Buffer | Uint8Array): Float32Array {
  const count = Math.floor(buf.byteLength / 4);
  const out = new Float32Array(count);
  const view = new DataView(buf.buffer, buf.byteOffset, count * 4);
  for (let i = 0; i < count; i++) {
    out[i] = view.getFloat32(i * 4, true);
  }
  return out;
}

/** Hitung cosine similarity; kembalikan 0 jika panjang beda, kosong, atau norm 0. */
export function cosineSimilarity(a: ArrayLike<number>, b: ArrayLike<number>): number {
  if (a.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let normASq = 0;
  let normBSq = 0;
  for (let i = 0; i < a.length; i++) {
    const va = Number(a[i]);
    const vb = Number(b[i]);
    if (!Number.isFinite(va) || !Number.isFinite(vb)) return 0;
    dot += va * vb;
    normASq += va * va;
    normBSq += vb * vb;
  }
  if (normASq <= 0 || normBSq <= 0) return 0;
  const prod = normASq * normBSq;
  const denom = Number.isFinite(prod) && prod > 0
    ? Math.sqrt(prod)
    : Math.sqrt(normASq) * Math.sqrt(normBSq);
  if (!Number.isFinite(denom) || denom <= 0) return 0;
  const sim = dot / denom;
  if (sim > 1) return 1;
  if (sim < -1) return -1;
  return sim;
}

/** Panggil Gemini multimodal generateContent dengan output JSON terstruktur. */
export async function callGeminiVisionJson<T>(
  input: GeminiVisionRequest,
): Promise<GeminiVisionResult<T>> {
  const startedAt = Date.now();
  const model = input.model?.trim() || OCR_MODEL_BASIC;
  const defaultTimeout = model.includes("flash-lite")
    ? DEFAULT_FLASH_TIMEOUT_MS
    : DEFAULT_HELIUM_TIMEOUT_MS;
  const timeoutMs = Math.max(20, input.timeoutMs ?? defaultTimeout);

  const { apiKey, envName } = await resolveProviderApiKey("google");
  if (!apiKey) {
    return {
      ok: false,
      model,
      usage: { ...EMPTY_USAGE },
      latencyMs: Date.now() - startedAt,
      statusCode: 503,
      error: `${envName} belum dikonfigurasi pada server.`,
    };
  }

  const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [
    { text: input.prompt },
  ];
  if (input.image) {
    const inline = resolveInlineData(input.image);
    if (inline) {
      parts.push({ inlineData: inline });
    }
  }

  const body: Record<string, unknown> = {
    contents: [{ role: "user", parts }],
    generationConfig: {
      temperature: input.temperature ?? 0.1,
      maxOutputTokens: input.maxOutputTokens ?? 512,
      responseMimeType: "application/json",
      thinkingConfig: { thinkingLevel: "minimal" },
    },
  };
  if (input.systemInstruction?.trim()) {
    body.systemInstruction = { parts: [{ text: input.systemInstruction.trim() }] };
  }

  const endpoint = `${GOOGLE_API_BASE}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const fetchFn = input.fetchImpl ?? fetch;
  const controller = new AbortController();
  const timer = setTimeout(
    () => controller.abort(new Error("Gemini request timeout")),
    timeoutMs,
  );

  try {
    const res = await fetchFn(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: controller.signal,
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      return {
        ok: false,
        model,
        usage: { ...EMPTY_USAGE },
        latencyMs: Date.now() - startedAt,
        statusCode: res.status,
        error: `Gemini API error (${res.status}): ${sanitizeErrorText(errText).slice(0, 200)}`,
      };
    }

    const json = (await res.json()) as {
      candidates?: Array<{
        content?: { parts?: Array<{ text?: string; thought?: boolean }> };
      }>;
      usageMetadata?: {
        promptTokenCount?: number;
        candidatesTokenCount?: number;
        totalTokenCount?: number;
      };
    };

    const usage = parseUsageMetadata(json.usageMetadata);
    const rawText =
      json.candidates?.[0]?.content?.parts?.find(
        (p) => !p.thought && typeof p.text === "string",
      )?.text ?? "";
    const cleaned = stripJsonFences(rawText);
    if (!cleaned) {
      return {
        ok: false,
        model,
        usage,
        latencyMs: Date.now() - startedAt,
        statusCode: 502,
        error: "Gemini mengembalikan respons kosong.",
      };
    }

    let parsed: T;
    try {
      parsed = JSON.parse(cleaned) as T;
    } catch {
      return {
        ok: false,
        model,
        usage,
        latencyMs: Date.now() - startedAt,
        statusCode: 502,
        error: "Gemini mengembalikan JSON tidak valid.",
      };
    }

    return {
      ok: true,
      data: parsed,
      model,
      usage,
      latencyMs: Date.now() - startedAt,
      statusCode: res.status,
    };
  } catch (err) {
    const timedOut = isTimeoutError(err);
    const rawMsg = err instanceof Error ? err.message : "Gemini request error";
    return {
      ok: false,
      model,
      usage: { ...EMPTY_USAGE },
      latencyMs: Date.now() - startedAt,
      statusCode: timedOut ? 504 : 500,
      error: sanitizeErrorText(rawMsg),
    };
  } finally {
    clearTimeout(timer);
  }
}

/** Panggil Gemini embedContent untuk menghasilkan vektor embedding 768 dimensi. */
export async function embedGeminiContent(
  input: GeminiEmbedRequest,
): Promise<GeminiEmbedResult> {
  const startedAt = Date.now();
  const model = input.model?.trim() || OCR_MODEL_EMBEDDING;
  const outputDimensionality = input.outputDimensionality ?? OCR_EMBEDDING_DIMS;
  const timeoutMs = Math.max(20, input.timeoutMs ?? DEFAULT_EMBED_TIMEOUT_MS);

  const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];
  if (input.text && input.text.trim()) {
    parts.push({ text: input.text.trim() });
  }
  if (input.image) {
    const inline = resolveInlineData(input.image);
    if (inline) {
      parts.push({ inlineData: inline });
    }
  }
  if (parts.length === 0) {
    return {
      ok: false,
      model,
      usage: { ...EMPTY_USAGE },
      latencyMs: Date.now() - startedAt,
      statusCode: 400,
      error: "Konten embedding kosong.",
    };
  }

  const { apiKey, envName } = await resolveProviderApiKey("google");
  if (!apiKey) {
    return {
      ok: false,
      model,
      usage: { ...EMPTY_USAGE },
      latencyMs: Date.now() - startedAt,
      statusCode: 503,
      error: `${envName} belum dikonfigurasi pada server.`,
    };
  }

  const endpoint = `${GOOGLE_API_BASE}/models/${encodeURIComponent(model)}:embedContent?key=${encodeURIComponent(apiKey)}`;
  const fetchFn = input.fetchImpl ?? fetch;
  const controller = new AbortController();
  const timer = setTimeout(
    () => controller.abort(new Error("Gemini embedding timeout")),
    timeoutMs,
  );

  try {
    const res = await fetchFn(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        content: { parts },
        outputDimensionality,
      }),
      signal: controller.signal,
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      return {
        ok: false,
        model,
        usage: { ...EMPTY_USAGE },
        latencyMs: Date.now() - startedAt,
        statusCode: res.status,
        error: `Gemini embedding error (${res.status}): ${sanitizeErrorText(errText).slice(0, 200)}`,
      };
    }

    const json = (await res.json()) as {
      embedding?: { values?: unknown[] };
      usageMetadata?: {
        promptTokenCount?: number;
        candidatesTokenCount?: number;
        totalTokenCount?: number;
      };
    };

    const usage = parseUsageMetadata(json.usageMetadata);
    const rawValues = json.embedding?.values;
    if (!Array.isArray(rawValues) || rawValues.length === 0) {
      return {
        ok: false,
        model,
        usage,
        latencyMs: Date.now() - startedAt,
        statusCode: 502,
        error: "Gemini embedding mengembalikan vektor kosong.",
      };
    }

    const embedding = rawValues.map((v) => Number(v));
    if (embedding.some((v) => !Number.isFinite(v))) {
      return {
        ok: false,
        model,
        usage,
        latencyMs: Date.now() - startedAt,
        statusCode: 502,
        error: "Gemini embedding mengembalikan nilai non-finite.",
      };
    }

    return {
      ok: true,
      embedding,
      model,
      usage,
      latencyMs: Date.now() - startedAt,
      statusCode: res.status,
    };
  } catch (err) {
    const timedOut = isTimeoutError(err);
    const rawMsg = err instanceof Error ? err.message : "Gemini embedding error";
    return {
      ok: false,
      model,
      usage: { ...EMPTY_USAGE },
      latencyMs: Date.now() - startedAt,
      statusCode: timedOut ? 504 : 500,
      error: sanitizeErrorText(rawMsg),
    };
  } finally {
    clearTimeout(timer);
  }
}
