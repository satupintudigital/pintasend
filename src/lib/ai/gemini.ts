import { getOptionalBinding } from "@/lib/cf";
import { query } from "@/lib/db";
import { uuidv7 } from "@/lib/uuidv7";

export const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";

export type AiFeature = "auto_reply" | "template_generate" | "playground";

export interface GeminiUsage {
  promptTokens: number;
  candidatesTokens: number;
  totalTokens: number;
}

export interface GeminiCallResult<T> {
  ok: boolean;
  data?: T;
  model: string;
  usage: GeminiUsage;
  latencyMs: number;
  statusCode?: number;
  error?: string;
}

export async function resolveGeminiConfig(): Promise<{ apiKey: string | null; model: string }> {
  const apiKey =
    process.env.GEMINI_API_KEY ??
    process.env.GOOGLE_API_KEY ??
    (await getOptionalBinding<string>("GEMINI_API_KEY")) ??
    (await getOptionalBinding<string>("GOOGLE_API_KEY")) ??
    null;

  const model =
    process.env.GEMINI_MODEL ??
    (await getOptionalBinding<string>("GEMINI_MODEL")) ??
    DEFAULT_GEMINI_MODEL;

  return { apiKey, model };
}

export async function callGeminiJson<T>(input: {
  prompt: string;
  temperature?: number;
}): Promise<GeminiCallResult<T>> {
  const startedAt = Date.now();
  const { apiKey, model } = await resolveGeminiConfig();
  const emptyUsage: GeminiUsage = { promptTokens: 0, candidatesTokens: 0, totalTokens: 0 };

  if (!apiKey) {
    return {
      ok: false,
      model,
      usage: emptyUsage,
      latencyMs: Date.now() - startedAt,
      statusCode: 503,
      error: "GEMINI_API_KEY belum dikonfigurasi pada server.",
    };
  }

  try {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: input.prompt }] }],
        generationConfig: {
          temperature: input.temperature ?? 0.4,
          responseMimeType: "application/json",
        },
      }),
    });

    const latencyMs = Date.now() - startedAt;
    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      return {
        ok: false,
        model,
        usage: emptyUsage,
        latencyMs,
        statusCode: res.status,
        error: `Gemini API error (${res.status}): ${errText.slice(0, 200)}`,
      };
    }

    const json = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      usageMetadata?: {
        promptTokenCount?: number;
        candidatesTokenCount?: number;
        totalTokenCount?: number;
      };
    };

    const usage: GeminiUsage = {
      promptTokens: Number(json.usageMetadata?.promptTokenCount ?? 0),
      candidatesTokens: Number(json.usageMetadata?.candidatesTokenCount ?? 0),
      totalTokens: Number(json.usageMetadata?.totalTokenCount ?? 0),
    };

    const rawText = json.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
    const cleaned = rawText
      .trim()
      .replace(/^```json\s*/i, "")
      .replace(/```$/i, "")
      .trim();

    const parsed = JSON.parse(cleaned) as T;
    return { ok: true, data: parsed, model, usage, latencyMs };
  } catch (err) {
    return {
      ok: false,
      model,
      usage: emptyUsage,
      latencyMs: Date.now() - startedAt,
      statusCode: 500,
      error: err instanceof Error ? err.message : "Gemini request failed",
    };
  }
}

export async function recordAiUsage(input: {
  tenantId: string;
  userId?: string | null;
  conversationId?: string | null;
  feature: AiFeature;
  model: string;
  usage: GeminiUsage;
  latencyMs: number;
  status: "success" | "error";
  errorMessage?: string | null;
  inputPreview?: string | null;
  outputPreview?: string | null;
}): Promise<void> {
  try {
    await query(
      'INSERT INTO "AiUsageLog" (id, "tenantId", "userId", "conversationId", feature, model, "promptTokens", "candidatesTokens", "totalTokens", "latencyMs", status, "errorMessage", "inputPreview", "outputPreview") ' +
        "VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)",
      [
        uuidv7(),
        input.tenantId,
        input.userId ?? null,
        input.conversationId ?? null,
        input.feature,
        input.model,
        input.usage.promptTokens,
        input.usage.candidatesTokens,
        input.usage.totalTokens,
        input.latencyMs,
        input.status,
        input.errorMessage ? input.errorMessage.slice(0, 400) : null,
        input.inputPreview ? input.inputPreview.trim().slice(0, 500) : null,
        input.outputPreview ? input.outputPreview.trim().slice(0, 500) : null,
      ],
    );
  } catch (err) {
    console.error("[aiUsage] failed to record usage:", err);
  }
}
