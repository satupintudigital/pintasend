import { getAiBotConfig } from "./knowledgeStore";
import { getTenantConfig } from "@/lib/tenantConfig";
import { executeByokLlmJson, getTenantByokRecord } from "./byok";
import {
  listAiFeatureModelRoutes,
  listAiPricingRules,
  listLlmModelMappings,
  modelSupportsFeature,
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
import type { LlmThinkingLevel } from "./providers/types";

export interface ResolveLlmTargetInput {
  tenantId?: string | null;
  feature?: AiFeatureKey | string | null;
  modelId?: string | null;
  ignoreBotPrimary?: boolean;
  includeInactiveModelId?: boolean;
  fallbackModelId?: string | null;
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
  thinkingLevel?: LlmThinkingLevel;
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

  const byId = new Map<string, LlmModelMapping>();
  for (const m of activeMappings) {
    byId.set(m.id, m);
  }

  let primaryModel: LlmModelMapping | undefined;
  let botConfig: { primaryModelId?: string | null; fallbackModelId?: string | null } | null = null;
  let tenantRule: { defaultModelId?: string | null; fallbackModelId?: string | null } | undefined;
  let route: { modelId: string; fallbackModelId: string | null } | undefined;

  // 1. Explicit modelId (active, or inactive if includeInactiveModelId === true)
  if (input.modelId) {
    primaryModel = byId.get(input.modelId);
    if (!primaryModel && input.includeInactiveModelId === true) {
      primaryModel = mappings.find((m) => m.id === input.modelId);
    }
  }

  if (activeMappings.length === 0 && !primaryModel) return null;

  // 2. Tenant AiBotConfig (from /bot), skipped when ignoreBotPrimary === true
  if (input.tenantId && !input.ignoreBotPrimary) {
    botConfig = await getAiBotConfig(input.tenantId).catch(() => null);
    if (!primaryModel && botConfig?.primaryModelId) {
      primaryModel = byId.get(botConfig.primaryModelId);
    }
  }

  // 3. Superadmin AiPricingRule for tenant
  if (input.tenantId) {
    const needTenantRule =
      !primaryModel ||
      !botConfig?.fallbackModelId ||
      botConfig.fallbackModelId === primaryModel?.id ||
      !byId.has(botConfig.fallbackModelId);
    if (needTenantRule) {
      const { tenantRules } = await listAiPricingRules();
      tenantRule = tenantRules.find((r) => r.tenantId === input.tenantId);
      if (!primaryModel && tenantRule?.defaultModelId) {
        primaryModel = byId.get(tenantRule.defaultModelId);
      }
    }
  }

  // 4. Feature route
  if (input.feature) {
    const routes = await listAiFeatureModelRoutes();
    route = routes.find((r) => r.feature === input.feature);
    if (!primaryModel && route?.modelId) {
      const routed = byId.get(route.modelId);
      if (routed && modelSupportsFeature(routed, input.feature)) {
        primaryModel = routed;
      }
    }
  }

  const featureCompatible = input.feature
    ? activeMappings.filter((m) => modelSupportsFeature(m, input.feature!))
    : activeMappings;
  const fallbackPool = featureCompatible.length > 0 ? featureCompatible : activeMappings;

  // 5. Global isDefault && isActive (within feature-compatible pool first)
  if (!primaryModel) {
    primaryModel = fallbackPool.find((m) => m.isDefault);
  }

  // 6. First active model (already ordered by createdAt ASC, feature-compatible first)
  if (!primaryModel) {
    primaryModel = fallbackPool[0] ?? activeMappings[0];
  }

  if (!primaryModel) return null;

  const pickFallback = (
    id: string | null | undefined,
    requireFeatureMatch = false,
  ): LlmModelMapping | undefined => {
    if (!id) return undefined;
    const candidate = byId.get(id);
    if (!candidate || candidate.id === primaryModel.id) return undefined;
    if (requireFeatureMatch && input.feature && !modelSupportsFeature(candidate, input.feature)) {
      return undefined;
    }
    return candidate;
  };

  const fallbackModel =
    pickFallback(input.fallbackModelId) ??
    pickFallback(botConfig?.fallbackModelId, true) ??
    pickFallback(tenantRule?.fallbackModelId, true) ??
    pickFallback(route?.fallbackModelId, true);

  return {
    primary: toTarget(primaryModel),
    fallback: fallbackModel ? toTarget(fallbackModel) : null,
  };
}

export async function callLlmJson<T>(input: CallLlmJsonInput): Promise<LlmCallResult<T>> {
  const req = {
    prompt: input.prompt,
    temperature: input.temperature,
    timeoutMs: input.timeoutMs,
    maxAttempts: input.maxAttempts,
    retryDelayMs: input.retryDelayMs,
    thinkingLevel: input.thinkingLevel,
  };

  // BYOK override: jika tenant memiliki add-on BYOK & config aktif, wajib pakai key tenant
  // dan JANGAN pernah fallback ke API key platform PT saat gagal.
  if (input.tenantId) {
    const tenantCfg = await getTenantConfig(input.tenantId).catch(() => null);
    if (tenantCfg?.addons?.byok) {
      const byok = await getTenantByokRecord(input.tenantId).catch(() => null);
      if (byok && byok.isActive) {
        return executeByokLlmJson<T>(byok, { ...req, thinkingLevel: undefined });
      }
    }
  }

  const resolved = await resolveLlmTarget({
    tenantId: input.tenantId,
    feature: input.feature,
    modelId: input.modelId,
    ignoreBotPrimary: input.ignoreBotPrimary,
    includeInactiveModelId: input.includeInactiveModelId,
    fallbackModelId: input.fallbackModelId,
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

  const primaryRes = await executeLlmTarget<T>(resolved.primary, req);
  if (primaryRes.ok) {
    return primaryRes;
  }

  if (
    resolved.fallback &&
    primaryRes.statusCode !== undefined &&
    RETRYABLE_HTTP_STATUSES.has(primaryRes.statusCode)
  ) {
    const fallbackRes = await executeLlmTarget<T>(resolved.fallback, {
      ...req,
      thinkingLevel: undefined,
    });
    return {
      ...fallbackRes,
      attempts: (primaryRes.attempts ?? 1) + (fallbackRes.attempts ?? 1),
    };
  }

  return primaryRes;
}
