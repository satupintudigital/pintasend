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
  type LlmProviderName,
  type LlmTarget,
  type LlmUsage,
} from "./types";

export const DEFAULT_OPENAI_COMPAT_BASE_URLS: Partial<Record<LlmProviderName, string>> = {
  openai: "https://api.openai.com/v1",
  deepseek: "https://api.deepseek.com",
  groq: "https://api.groq.com/openai/v1",
};

export async function callOpenAiCompatJson<T>(
  target: LlmTarget,
  request: LlmJsonRequest,
  apiKey: string
): Promise<LlmCallResult<T>> {
  const startedAt = Date.now();
  const baseUrlRaw = target.baseUrl?.trim() || DEFAULT_OPENAI_COMPAT_BASE_URLS[target.provider] || "";

  if (!baseUrlRaw) {
    return {
      ok: false,
      provider: target.provider,
      model: target.model,
      usage: { ...EMPTY_USAGE },
      latencyMs: Date.now() - startedAt,
      statusCode: 400,
      error: `baseUrl wajib diisi untuk provider "${target.provider}".`,
      attempts: 0,
    };
  }

  const baseUrl = baseUrlRaw.replace(/\/+$/, "");
  const endpoint = `${baseUrl}/chat/completions`;
  const maxAttempts = Math.min(5, Math.max(1, request.maxAttempts ?? DEFAULT_MAX_ATTEMPTS));
  const timeoutMs = Math.max(50, request.timeoutMs ?? DEFAULT_TIMEOUT_MS);

  const payload = JSON.stringify({
    model: target.model,
    messages: [{ role: "user", content: request.prompt }],
    temperature: request.temperature ?? 0.4,
    response_format: { type: "json_object" },
  });

  let lastStatusCode = 500;
  let lastError = `${target.provider} request failed`;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(
      () => controller.abort(new Error(`${target.provider} request timeout`)),
      timeoutMs
    );

    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: payload,
        signal: controller.signal,
      });

      if (!res.ok) {
        const errText = await res.text().catch(() => "");
        lastStatusCode = res.status;
        lastError = `${target.provider} API error (${res.status}): ${errText.slice(0, 200)}`;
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
        choices?: Array<{ message?: { content?: string | null } }>;
        usage?: {
          prompt_tokens?: number;
          completion_tokens?: number;
          total_tokens?: number;
        };
      };

      const promptTokens = Number(json.usage?.prompt_tokens ?? 0);
      const candidatesTokens = Number(json.usage?.completion_tokens ?? 0);
      const totalTokens = Number(json.usage?.total_tokens ?? promptTokens + candidatesTokens);
      const usage: LlmUsage = { promptTokens, candidatesTokens, totalTokens };

      const rawText = json.choices?.[0]?.message?.content ?? "";
      const cleaned = stripJsonFences(rawText);

      if (!cleaned) {
        lastStatusCode = 502;
        lastError = `${target.provider} mengembalikan respons kosong.`;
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
      lastError = err instanceof Error ? err.message : `${target.provider} request error`;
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
