import { getOptionalBinding } from "@/lib/cf";
import { callAnthropicJson } from "./anthropic";
import { callGoogleJson } from "./google";
import { callOpenAiCompatJson } from "./openaiCompat";
import {
  EMPTY_USAGE,
  type LlmCallResult,
  type LlmJsonRequest,
  type LlmProviderName,
  type LlmTarget,
  type ProviderEnvStatus,
} from "./types";

const ENV_NAME_REGEX = /^[A-Z][A-Z0-9_]{1,63}$/;

const DEFAULT_API_KEY_ENV_MAP: Record<LlmProviderName, string> = {
  google: "GEMINI_API_KEY",
  openai: "OPENAI_API_KEY",
  anthropic: "ANTHROPIC_API_KEY",
  deepseek: "DEEPSEEK_API_KEY",
  groq: "GROQ_API_KEY",
  custom: "CUSTOM_LLM_API_KEY",
};

export function isValidEnvName(name: string): boolean {
  return ENV_NAME_REGEX.test(name.trim());
}

export function isValidBaseUrl(url: string): boolean {
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export function normalizeProviderName(provider: string): LlmProviderName {
  const lower = provider.trim().toLowerCase();
  if (
    lower === "google" ||
    lower === "openai" ||
    lower === "anthropic" ||
    lower === "deepseek" ||
    lower === "groq" ||
    lower === "custom"
  ) {
    return lower;
  }
  return "google";
}

export function getDefaultApiKeyEnv(
  provider: LlmProviderName,
  customEnv?: string | null
): string {
  const trimmed = customEnv?.trim();
  if (trimmed && isValidEnvName(trimmed)) return trimmed;
  return DEFAULT_API_KEY_ENV_MAP[provider];
}

async function readEnvSecret(envName: string): Promise<string | null> {
  if (!isValidEnvName(envName)) return null;
  const fromProcess = process.env[envName];
  if (fromProcess && fromProcess.trim()) return fromProcess.trim();
  const fromBinding = await getOptionalBinding<string>(envName);
  if (typeof fromBinding === "string" && fromBinding.trim()) return fromBinding.trim();
  return null;
}

export async function resolveProviderApiKey(
  provider: LlmProviderName,
  customEnv?: string | null
): Promise<{ apiKey: string | null; envName: string }> {
  const trimmedCustom = customEnv?.trim();
  if (trimmedCustom) {
    if (!isValidEnvName(trimmedCustom)) {
      return { apiKey: null, envName: getDefaultApiKeyEnv(provider) };
    }
    const apiKey = await readEnvSecret(trimmedCustom);
    return { apiKey, envName: trimmedCustom };
  }

  const primaryEnv = DEFAULT_API_KEY_ENV_MAP[provider];
  const primaryKey = await readEnvSecret(primaryEnv);
  if (primaryKey) return { apiKey: primaryKey, envName: primaryEnv };

  if (provider === "google") {
    const fallbackKey = await readEnvSecret("GOOGLE_API_KEY");
    if (fallbackKey) return { apiKey: fallbackKey, envName: "GOOGLE_API_KEY" };
  }

  return { apiKey: null, envName: primaryEnv };
}

export async function getProviderKeyStatus(target: {
  provider: string;
  apiKeyEnv?: string | null;
}): Promise<ProviderEnvStatus> {
  const provider = normalizeProviderName(target.provider);
  const { apiKey, envName } = await resolveProviderApiKey(provider, target.apiKeyEnv);
  return {
    provider,
    envName,
    configured: Boolean(apiKey),
  };
}

export async function executeLlmTarget<T>(
  target: LlmTarget,
  request: LlmJsonRequest
): Promise<LlmCallResult<T>> {
  const startedAt = Date.now();
  const { apiKey, envName } = await resolveProviderApiKey(target.provider, target.apiKeyEnv);

  if (!apiKey) {
    return {
      ok: false,
      provider: target.provider,
      model: target.model,
      usage: { ...EMPTY_USAGE },
      latencyMs: Date.now() - startedAt,
      statusCode: 503,
      error: `${envName} belum dikonfigurasi pada server.`,
      attempts: 0,
    };
  }

  if (target.provider === "google") {
    return callGoogleJson<T>(target, request, apiKey);
  }
  if (target.provider === "anthropic") {
    return callAnthropicJson<T>(target, request, apiKey);
  }
  return callOpenAiCompatJson<T>(target, request, apiKey);
}
