import { getOptionalBinding } from "@/lib/cf";
import { getChatD1, queryChatD1 } from "@/lib/d1Chat";
import { query } from "@/lib/db";
import { uuidv7 } from "@/lib/uuidv7";
import {
  listLlmModelMappings,
  resolveEffectiveAiPricing,
  resolveMaskedModel,
} from "./modelAliases";
import { estimateAiTokenCost } from "./knowledgeStore";
import { bumpMonthlyAiSpendCache } from "./spendCap";
import { markWorkSignal } from "@/lib/workSignal";

export const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";

export type AiFeature =
  | "auto_reply"
  | "template_generate"
  | "playground"
  | "chat_audit"
  | "system_prompt_generate";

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
  attempts?: number;
}

const DEFAULT_TIMEOUT_MS = 12000;
const DEFAULT_MAX_ATTEMPTS = 3;
const RETRYABLE_HTTP_STATUSES = new Set([408, 429, 500, 502, 503, 504]);

function isTimeoutError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  return err.name === "TimeoutError" || err.name === "AbortError";
}

function parseRetryAfterMs(headerVal: string | null): number | null {
  if (!headerVal) return null;
  const seconds = Number(headerVal.trim());
  if (Number.isFinite(seconds) && seconds > 0) {
    return Math.min(seconds * 1000, 5000);
  }
  return null;
}

function computeRetryDelayMs(attempt: number, baseDelayMs?: number, retryAfterHeader?: string | null): number {
  const retryAfter = parseRetryAfterMs(retryAfterHeader ?? null);
  if (retryAfter !== null) return baseDelayMs !== undefined ? Math.min(retryAfter, baseDelayMs) : retryAfter;
  if (baseDelayMs !== undefined) return baseDelayMs * attempt;
  const exponential = 800 * Math.pow(2, attempt - 1);
  const jitter = Math.floor(Math.random() * 250);
  return exponential + jitter;
}

function sleep(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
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
  timeoutMs?: number;
  maxAttempts?: number;
  retryDelayMs?: number;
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
      attempts: 0,
    };
  }

  const maxAttempts = Math.min(5, Math.max(1, input.maxAttempts ?? DEFAULT_MAX_ATTEMPTS));
  const timeoutMs = Math.max(50, input.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const payload = JSON.stringify({
    contents: [{ role: "user", parts: [{ text: input.prompt }] }],
    generationConfig: {
      temperature: input.temperature ?? 0.4,
      responseMimeType: "application/json",
    },
  });

  let lastStatusCode = 500;
  let lastError = "Gemini request failed";

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(new Error("Gemini request timeout")), timeoutMs);

    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: payload,
        signal: controller.signal,
      });

      if (!res.ok) {
        const errText = await res.text().catch(() => "");
        lastStatusCode = res.status;
        lastError = `Gemini API error (${res.status}): ${errText.slice(0, 200)}`;
        const retryable = RETRYABLE_HTTP_STATUSES.has(res.status);
        if (!retryable || attempt === maxAttempts) {
          return {
            ok: false,
            model,
            usage: emptyUsage,
            latencyMs: Date.now() - startedAt,
            statusCode: lastStatusCode,
            error: attempt > 1 ? `${lastError} (setelah ${attempt} percobaan)` : lastError,
            attempts: attempt,
          };
        }
        await sleep(computeRetryDelayMs(attempt, input.retryDelayMs, res.headers.get("retry-after")));
        continue;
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

      if (!cleaned) {
        lastStatusCode = 502;
        lastError = "Gemini mengembalikan respons kosong.";
        if (attempt === maxAttempts) {
          return {
            ok: false,
            model,
            usage,
            latencyMs: Date.now() - startedAt,
            statusCode: lastStatusCode,
            error: attempt > 1 ? `${lastError} (setelah ${attempt} percobaan)` : lastError,
            attempts: attempt,
          };
        }
        await sleep(computeRetryDelayMs(attempt, input.retryDelayMs));
        continue;
      }

      const parsed = JSON.parse(cleaned) as T;
      return {
        ok: true,
        data: parsed,
        model,
        usage,
        latencyMs: Date.now() - startedAt,
        attempts: attempt,
      };
    } catch (err) {
      const timedOut = isTimeoutError(err);
      lastStatusCode = timedOut ? 504 : 500;
      lastError = timedOut
        ? `Gemini request timeout (${timeoutMs}ms)`
        : err instanceof Error
          ? err.message
          : "Gemini request failed";

      if (attempt === maxAttempts) {
        return {
          ok: false,
          model,
          usage: emptyUsage,
          latencyMs: Date.now() - startedAt,
          statusCode: lastStatusCode,
          error: attempt > 1 ? `${lastError} (setelah ${attempt} percobaan)` : lastError,
          attempts: attempt,
        };
      }
      await sleep(computeRetryDelayMs(attempt, input.retryDelayMs));
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    ok: false,
    model,
    usage: emptyUsage,
    latencyMs: Date.now() - startedAt,
    statusCode: lastStatusCode,
    error: lastError,
    attempts: maxAttempts,
  };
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
    const id = uuidv7();
    let costUsd: number | null = null;
    let costIdr: number | null = null;
    let pricingSnapshotJson: string | null = null;
    try {
      const [mappings, pricing] = await Promise.all([
        listLlmModelMappings(),
        resolveEffectiveAiPricing(input.tenantId),
      ]);
      const masked = resolveMaskedModel(input.model, mappings);
      const cost = estimateAiTokenCost(
        input.model,
        input.usage.promptTokens,
        input.usage.candidatesTokens,
        { ...masked, ...pricing },
      );
      costUsd = cost.estimatedCostUsd;
      costIdr = cost.estimatedCostIdr;
      pricingSnapshotJson = JSON.stringify({
        source: pricing.source,
        modelDisplay: masked.displayName,
        inputPer1MUsd: pricing.overrideInputPer1MUsd ?? masked.inputCostPer1MUsd ?? 0.075,
        outputPer1MUsd: pricing.overrideOutputPer1MUsd ?? masked.outputCostPer1MUsd ?? 0.3,
        usdToIdrRate: pricing.usdToIdrRate,
        markupPercent: pricing.markupPercent,
      });
    } catch {
      // best-effort snapshot
    }

    const params = [
      id,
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
      costUsd,
      costIdr,
      pricingSnapshotJson,
    ];
    const d1 = await getChatD1();
    if (d1) {
      await queryChatD1(
        'INSERT INTO "AiUsageLog" (id, "tenantId", "userId", "conversationId", feature, model, "promptTokens", "candidatesTokens", "totalTokens", "latencyMs", status, "errorMessage", "inputPreview", "outputPreview", "costUsd", "costIdr", "pricingSnapshotJson", "createdAt") ' +
          "VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18)",
        [...params, new Date().toISOString()],
        d1,
      );
      if (costIdr && costIdr > 0) {
        await bumpMonthlyAiSpendCache(input.tenantId, costIdr).catch(() => {});
      }
      await markWorkSignal("ai-spend-sync").catch(() => {});
      return;
    }

    await query(
      'INSERT INTO "AiUsageLog" (id, "tenantId", "userId", "conversationId", feature, model, "promptTokens", "candidatesTokens", "totalTokens", "latencyMs", status, "errorMessage", "inputPreview", "outputPreview", "costUsd", "costIdr", "pricingSnapshotJson") ' +
        "VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)",
      params,
    );
    if (costIdr && costIdr > 0) {
      await bumpMonthlyAiSpendCache(input.tenantId, costIdr).catch(() => {});
    }
    await markWorkSignal("ai-spend-sync").catch(() => {});
  } catch (err) {
    console.error("[aiUsage] failed to record usage:", err);
  }
}
