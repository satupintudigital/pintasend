export type LlmProviderName =
  | "google"
  | "openai"
  | "anthropic"
  | "deepseek"
  | "groq"
  | "custom";

export interface LlmTarget {
  id?: string;
  provider: LlmProviderName;
  model: string;
  baseUrl?: string | null;
  apiKeyEnv?: string | null;
}

export type LlmThinkingLevel = "minimal" | "low" | "medium" | "high";

export interface LlmJsonRequest {
  prompt: string;
  temperature?: number;
  timeoutMs?: number;
  maxAttempts?: number;
  retryDelayMs?: number;
  thinkingLevel?: LlmThinkingLevel;
}

export interface LlmUsage {
  promptTokens: number;
  candidatesTokens: number;
  totalTokens: number;
}

export interface LlmCallResult<T> {
  ok: boolean;
  data?: T;
  provider: LlmProviderName;
  model: string;
  usage: LlmUsage;
  latencyMs: number;
  statusCode?: number;
  error?: string;
  attempts?: number;
}

export interface ProviderEnvStatus {
  provider: LlmProviderName;
  envName: string;
  configured: boolean;
}

export const RETRYABLE_HTTP_STATUSES = new Set([408, 429, 500, 502, 503, 504]);
export const DEFAULT_TIMEOUT_MS = 12000;
export const DEFAULT_MAX_ATTEMPTS = 3;

export const EMPTY_USAGE: LlmUsage = {
  promptTokens: 0,
  candidatesTokens: 0,
  totalTokens: 0,
};

export function stripJsonFences(raw: string): string {
  return raw
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
}

export function isTimeoutError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  return err.name === "TimeoutError" || err.name === "AbortError";
}

export function parseRetryAfterMs(headerVal: string | null): number | null {
  if (!headerVal) return null;
  const seconds = Number(headerVal.trim());
  if (Number.isFinite(seconds) && seconds > 0) {
    return Math.min(seconds * 1000, 5000);
  }
  return null;
}

export function computeRetryDelayMs(
  attempt: number,
  baseDelayMs?: number,
  retryAfterHeader?: string | null
): number {
  const retryAfter = parseRetryAfterMs(retryAfterHeader ?? null);
  if (retryAfter !== null) {
    return baseDelayMs !== undefined ? Math.min(retryAfter, baseDelayMs) : retryAfter;
  }
  if (baseDelayMs !== undefined) return baseDelayMs * attempt;
  const exponential = 800 * Math.pow(2, attempt - 1);
  const jitter = Math.floor(Math.random() * 250);
  return exponential + jitter;
}

export function sleep(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}
