import {
  listAiFeatureModelRoutes,
  listAiPricingRules,
  listLlmModelMappings,
  type AiFeatureKey,
  type LlmModelMapping,
} from "./modelAliases";
import {
  EMPTY_USAGE,
  executeLlmTarget,
  RETRYABLE_HTTP_STATUSES,
  type LlmCallResult,
  type LlmTarget,
} from "./providers";

export interface ResolveLlmTargetInput {
  tenantId?: string | null;
  feature?: AiFeatureKey | string | null;
  modelId?: string | null;
}

export interface ResolvedLlmTargets {
  primary: LlmTarget;
  fallback: LlmTarget | null;
}

export interface CallLlmJsonInput extends ResolveLlmTargetInput {
  prompt: string;
  temperature?: number;
  timeoutMs?: number;
  maxAttempts?: number;
  retryDelayMs?: number;
}

function toTarget(m: LlmModelMapping): LlmTarget {
  return {
    id: m.id,
    provider: m.provider as LlmTarget["provider"],
    model: m.realModel,
    baseUrl: m.baseUrl ?? null,
    apiKeyEnv: m.apiKeyEnv ?? null,
  };
}

export async function resolveLlmTarget(
  input: ResolveLlmTargetInput = {},
): Promise<ResolvedLlmTargets | null> {
  const mappings = await listLlmModelMappings();
  const activeMappings = mappings.filter((m) => m.isActive);
  if (activeMappings.length === 0) return null;

  const byId = new Map<string, LlmModelMapping>();
  for (const m of activeMappings) {
    byId.set(m.id, m);
  }

  let primaryModel: LlmModelMapping | undefined;
  let fallbackModel: LlmModelMapping | undefined;

  // 1. Explicit modelId (if active)
  if (input.modelId) {
    primaryModel = byId.get(input.modelId);
  }

  // 2. Tenant AiPricingRule.defaultModelId (if active)
  if (!primaryModel && input.tenantId) {
    const { tenantRules } = await listAiPricingRules();
    const tenantRule = tenantRules.find((r) => r.tenantId === input.tenantId);
    if (tenantRule?.defaultModelId) {
      primaryModel = byId.get(tenantRule.defaultModelId);
    }
  }

  // 3. AiFeatureModelRoute for feature (if active)
  if (input.feature) {
    const routes = await listAiFeatureModelRoutes();
    const route = routes.find((r) => r.feature === input.feature);
    if (route) {
      if (!primaryModel && route.modelId) {
        primaryModel = byId.get(route.modelId);
      }
      if (route.fallbackModelId) {
        const candidateFallback = byId.get(route.fallbackModelId);
        if (candidateFallback) {
          fallbackModel = candidateFallback;
        }
      }
    }
  }

  // 4. Global isDefault && isActive
  if (!primaryModel) {
    primaryModel = activeMappings.find((m) => m.isDefault);
  }

  // 5. First active model (already ordered by createdAt ASC)
  if (!primaryModel) {
    primaryModel = activeMappings[0];
  }

  if (!primaryModel) return null;

  const fallback =
    fallbackModel && fallbackModel.id !== primaryModel.id ? toTarget(fallbackModel) : null;

  return {
    primary: toTarget(primaryModel),
    fallback,
  };
}

export async function callLlmJson<T>(input: CallLlmJsonInput): Promise<LlmCallResult<T>> {
  const resolved = await resolveLlmTarget({
    tenantId: input.tenantId,
    feature: input.feature,
    modelId: input.modelId,
  });

  if (!resolved) {
    return {
      ok: false,
      provider: "custom",
      model: "",
      usage: { ...EMPTY_USAGE },
      latencyMs: 0,
      statusCode: 503,
      error: "Belum ada model LLM aktif yang dikonfigurasi pada platform.",
      attempts: 0,
    };
  }

  const req = {
    prompt: input.prompt,
    temperature: input.temperature,
    timeoutMs: input.timeoutMs,
    maxAttempts: input.maxAttempts,
    retryDelayMs: input.retryDelayMs,
  };

  const primaryRes = await executeLlmTarget<T>(resolved.primary, req);
  if (primaryRes.ok) {
    return primaryRes;
  }

  if (
    resolved.fallback &&
    primaryRes.statusCode !== undefined &&
    RETRYABLE_HTTP_STATUSES.has(primaryRes.statusCode)
  ) {
    const fallbackRes = await executeLlmTarget<T>(resolved.fallback, req);
    return {
      ...fallbackRes,
      attempts: (primaryRes.attempts ?? 1) + (fallbackRes.attempts ?? 1),
    };
  }

  return primaryRes;
}
