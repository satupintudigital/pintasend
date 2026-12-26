import {
  DEFAULT_MAX_ATTEMPTS,
  DEFAULT_TIMEOUT_MS,
  EMPTY_USAGE,
  RETRYABLE_HTTP_STATUSES,
  computeRetryDelayMs,
  isTimeoutError,
  sleep,
  stripJsonFences,
  type LlmCallResult,
  type LlmJsonRequest,
  type LlmTarget,
  type LlmUsage,
} from "./types";

const DEFAULT_ANTHROPIC_BASE_URL = "https://api.anthropic.com/v1";
const ANTHROPIC_VERSION = "2023-06-01";
const DEFAULT_MAX_TOKENS = 4096;

export async function callAnthropicJson<T>(
  target: LlmTarget,
  request: LlmJsonRequest,
  apiKey: string
): Promise<LlmCallResult<T>> {
  const startedAt = Date.now();
  const maxAttempts = Math.min(5, Math.max(1, request.maxAttempts ?? DEFAULT_MAX_ATTEMPTS));
  const timeoutMs = Math.max(50, request.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  const baseUrl = (target.baseUrl?.trim() || DEFAULT_ANTHROPIC_BASE_URL).replace(/\/+$/, "");
  const endpoint = `${baseUrl}/messages`;

  const payload = JSON.stringify({
    model: target.model,
    max_tokens: DEFAULT_MAX_TOKENS,
    temperature: request.temperature ?? 0.4,
    messages: [{ role: "user", content: request.prompt }],
  });

  let lastStatusCode = 500;
  let lastError = "Anthropic request failed";

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(
      () => controller.abort(new Error("Anthropic request timeout")),
      timeoutMs
    );

    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": apiKey,
          "anthropic-version": ANTHROPIC_VERSION,
        },
        body: payload,
        signal: controller.signal,
      });

      if (!res.ok) {
        const errText = await res.text().catch(() => "");
        lastStatusCode = res.status;
        lastError = `Anthropic API error (${res.status}): ${errText.slice(0, 200)}`;
        const retryable = RETRYABLE_HTTP_STATUSES.has(res.status);
        if (!retryable || attempt === maxAttempts) {
          return {
            ok: false,
            provider: target.provider,
            model: target.model,
            usage: { ...EMPTY_USAGE },
            latencyMs: Date.now() - startedAt,
            statusCode: lastStatusCode,
            error: attempt > 1 ? `${lastError} (setelah ${attempt} percobaan)` : lastError,
            attempts: attempt,
          };
        }
        await sleep(computeRetryDelayMs(attempt, request.retryDelayMs, res.headers.get("retry-after")));
        continue;
      }

      const json = (await res.json()) as {
        content?: Array<{ type?: string; text?: string }>;
        usage?: {
          input_tokens?: number;
          output_tokens?: number;
        };
      };

      const promptTokens = Number(json.usage?.input_tokens ?? 0);
      const candidatesTokens = Number(json.usage?.output_tokens ?? 0);
      const usage: LlmUsage = {
        promptTokens,
        candidatesTokens,
        totalTokens: promptTokens + candidatesTokens,
      };

      const rawText = (json.content ?? [])
        .filter((block) => block.type === "text" && typeof block.text === "string")
        .map((block) => block.text as string)
        .join("\n");
      const cleaned = stripJsonFences(rawText);

      if (!cleaned) {
        lastStatusCode = 502;
        lastError = "Anthropic mengembalikan respons kosong.";
        if (attempt === maxAttempts) {
          return {
            ok: false,
            provider: target.provider,
            model: target.model,
            usage,
            latencyMs: Date.now() - startedAt,
            statusCode: lastStatusCode,
            error: attempt > 1 ? `${lastError} (setelah ${attempt} percobaan)` : lastError,
            attempts: attempt,
          };
        }
        await sleep(computeRetryDelayMs(attempt, request.retryDelayMs));
        continue;
      }

      const parsed = JSON.parse(cleaned) as T;
      return {
        ok: true,
        data: parsed,
        provider: target.provider,
        model: target.model,
        usage,
        latencyMs: Date.now() - startedAt,
        statusCode: res.status,
        attempts: attempt,
      };
    } catch (err) {
      lastStatusCode = isTimeoutError(err) ? 504 : 500;
      lastError = err instanceof Error ? err.message : "Anthropic request error";
      const isRetryable = isTimeoutError(err) || err instanceof TypeError;
      if (!isRetryable || attempt === maxAttempts) {
        return {
          ok: false,
          provider: target.provider,
          model: target.model,
          usage: { ...EMPTY_USAGE },
          latencyMs: Date.now() - startedAt,
          statusCode: lastStatusCode,
          error: attempt > 1 ? `${lastError} (setelah ${attempt} percobaan)` : lastError,
          attempts: attempt,
        };
      }
      await sleep(computeRetryDelayMs(attempt, request.retryDelayMs));
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    ok: false,
    provider: target.provider,
    model: target.model,
    usage: { ...EMPTY_USAGE },
    latencyMs: Date.now() - startedAt,
    statusCode: lastStatusCode,
    error: lastError,
    attempts: maxAttempts,
  };
}
