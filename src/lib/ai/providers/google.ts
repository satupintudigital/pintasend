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

const DEFAULT_GOOGLE_BASE_URL = "https://generativelanguage.googleapis.com/v1beta";

export async function callGoogleJson<T>(
  target: LlmTarget,
  request: LlmJsonRequest,
  apiKey: string
): Promise<LlmCallResult<T>> {
  const startedAt = Date.now();
  const maxAttempts = Math.min(5, Math.max(1, request.maxAttempts ?? DEFAULT_MAX_ATTEMPTS));
  const timeoutMs = Math.max(50, request.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  const baseUrl = (target.baseUrl?.trim() || DEFAULT_GOOGLE_BASE_URL).replace(/\/+$/, "");
  const endpoint = `${baseUrl}/models/${encodeURIComponent(target.model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const payload = JSON.stringify({
    contents: [{ role: "user", parts: [{ text: request.prompt }] }],
    generationConfig: {
      temperature: request.temperature ?? 0.4,
      responseMimeType: "application/json",
      ...(request.thinkingLevel
        ? { thinkingConfig: { thinkingLevel: request.thinkingLevel } }
        : {}),
    },
  });

  let lastStatusCode = 500;
  let lastError = "Google Gemini request failed";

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
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        usageMetadata?: {
          promptTokenCount?: number;
          candidatesTokenCount?: number;
          thoughtsTokenCount?: number;
          totalTokenCount?: number;
        };
      };

      const promptTokens = Number(json.usageMetadata?.promptTokenCount ?? 0);
      const rawCandidatesTokens = Number(json.usageMetadata?.candidatesTokenCount ?? 0);
      const thoughtsTokens = Number(json.usageMetadata?.thoughtsTokenCount ?? 0);
      const candidatesTokens = rawCandidatesTokens + thoughtsTokens;
      const totalTokens = Number(
        json.usageMetadata?.totalTokenCount ?? promptTokens + candidatesTokens
      );
      const usage: LlmUsage = { promptTokens, candidatesTokens, totalTokens };

      const rawText = json.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
      const cleaned = stripJsonFences(rawText);

      if (!cleaned) {
        lastStatusCode = 502;
        lastError = "Gemini mengembalikan respons kosong.";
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
      lastError = err instanceof Error ? err.message : "Gemini request error";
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
