import { z } from "zod";
import { kvDelete, kvGetRaw, kvPutRaw } from "@/lib/cache/kv";
import { queryOne } from "@/lib/db";
import { uuidv7 } from "@/lib/uuidv7";
import { buildApiKeyPrefix, encryptSecret } from "../commerce/crypto";
import { validateCommerceBaseUrl } from "../commerce/genericRestClient";
import type {
  CommerceConnectorConfig,
  CommerceConnectorProvider,
  CommerceConnectorPublicSummary,
  CommerceConnectorRecord,
} from "../commerce/types";

export interface NalaniagaConnectorConfig {
  storeId: string;
  storeSlug: string;
  storefrontBaseUrl: string;
  apiBaseUrl: string;
  apiKeyCipher?: string;
  apiKeyPrefix?: string;
  attachToPersonaKeys: string[];
}

export interface NalaniagaConnectorRecord {
  isEnabled: boolean;
  config: NalaniagaConnectorConfig;
}

export const DEFAULT_DEMO_NALANIAGA_CONFIG: NalaniagaConnectorConfig = {
  storeId: "01a00243-57f4-7267-a05c-6d38ec43cad1",
  storeSlug: "babykita",
  storefrontBaseUrl: "https://babykita.nalaniaga.id",
  apiBaseUrl: "https://api.nalaniaga.id",
  attachToPersonaKeys: ["toko_online"],
};

const CONNECTOR_PROVIDER: CommerceConnectorProvider = "nalaniaga";
const CONNECTOR_CACHE_TTL_S = 300;
const connectorCacheKey = (
  tenantId: string,
  provider: CommerceConnectorProvider = CONNECTOR_PROVIDER,
) => `tenant:cfg:${tenantId}:connector:${provider}`;

export function validateNalaniagaBaseUrl(url: string): boolean {
  return validateCommerceBaseUrl(url, "nalaniaga");
}

const nalaniagaConfigSchema = z.object({
  storeId: z.string().trim().min(1, "storeId is required"),
  storeSlug: z.string().trim().min(1, "storeSlug is required"),
  storefrontBaseUrl: z
    .string()
    .trim()
    .refine(
      validateNalaniagaBaseUrl,
      "storefrontBaseUrl must be an allowlisted HTTPS URL",
    ),
  apiBaseUrl: z
    .string()
    .trim()
    .refine(
      validateNalaniagaBaseUrl,
      "apiBaseUrl must be an allowlisted HTTPS URL",
    ),
  apiKeyCipher: z.string().optional(),
  apiKeyPrefix: z.string().optional(),
  attachToPersonaKeys: z
    .array(z.string().trim().min(1))
    .default(["toko_online"]),
});

export function validateNalaniagaConfig(
  raw: unknown,
): { ok: true; data: NalaniagaConnectorConfig } | { ok: false; error: string } {
  const result = nalaniagaConfigSchema.safeParse(raw);
  if (!result.success) {
    const firstIssue = result.error.issues[0];
    return {
      ok: false,
      error: firstIssue
        ? `${firstIssue.path.join(".") || "config"}: ${firstIssue.message}`
        : "Invalid NalaNiaga connector config",
    };
  }
  return { ok: true, data: result.data };
}

interface ConnectorRow {
  isEnabled: boolean;
  configJson: string | CommerceConnectorConfig | null;
}

function parseGenericConfigJson(
  raw: string | CommerceConnectorConfig | null,
): CommerceConnectorConfig | null {
  if (!raw) return null;
  let obj: unknown = raw;
  if (typeof raw === "string") {
    try {
      obj = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!obj || typeof obj !== "object") return null;
  const candidate = obj as Partial<CommerceConnectorConfig>;
  if (!candidate.apiBaseUrl || typeof candidate.apiBaseUrl !== "string") {
    return null;
  }
  return {
    storeId: candidate.storeId,
    storeSlug: candidate.storeSlug,
    storefrontBaseUrl: candidate.storefrontBaseUrl,
    apiBaseUrl: candidate.apiBaseUrl,
    apiKeyCipher: candidate.apiKeyCipher,
    apiKeyPrefix: candidate.apiKeyPrefix,
    attachToPersonaKeys: Array.isArray(candidate.attachToPersonaKeys)
      ? candidate.attachToPersonaKeys
      : ["toko_online"],
  };
}

export async function getCommerceConnector(
  tenantId: string,
  provider: CommerceConnectorProvider,
): Promise<CommerceConnectorRecord | null> {
  if (!tenantId) return null;

  const key = connectorCacheKey(tenantId, provider);
  const cached = await kvGetRaw(key);
  if (cached) {
    try {
      const parsed = JSON.parse(cached) as CommerceConnectorRecord | null;
      if (parsed && typeof parsed.isEnabled === "boolean" && parsed.config) {
        return {
          provider,
          isEnabled: parsed.isEnabled,
          config: parsed.config,
        };
      }
    } catch {
      // ignore corrupted cache
    }
  }

  try {
    const row = await queryOne<ConnectorRow>(
      'SELECT "isEnabled", "configJson" FROM "TenantIntegrationConnector" ' +
        'WHERE "tenantId" = $1 AND provider = $2 LIMIT 1',
      [tenantId, provider],
    );
    if (!row) return null;

    const config = parseGenericConfigJson(row.configJson);
    if (!config) return null;

    const record: CommerceConnectorRecord = {
      provider,
      isEnabled: Boolean(row.isEnabled),
      config,
    };
    await kvPutRaw(key, JSON.stringify(record), CONNECTOR_CACHE_TTL_S);
    return record;
  } catch {
    return null;
  }
}

export interface UpsertCommerceConnectorInput {
  isEnabled: boolean;
  config: CommerceConnectorConfig;
  apiKey?: string;
}

export async function upsertCommerceConnector(
  tenantId: string,
  provider: CommerceConnectorProvider,
  input: UpsertCommerceConnectorInput,
): Promise<CommerceConnectorRecord> {
  const existing = await getCommerceConnector(tenantId, provider);
  const nextConfig: CommerceConnectorConfig = { ...input.config };

  const trimmedKey = input.apiKey?.trim();
  if (trimmedKey) {
    nextConfig.apiKeyCipher = await encryptSecret(trimmedKey);
    nextConfig.apiKeyPrefix = buildApiKeyPrefix(trimmedKey);
  } else {
    // Preserve existing encrypted API key when omitted on update
    if (!nextConfig.apiKeyCipher && existing?.config.apiKeyCipher) {
      nextConfig.apiKeyCipher = existing.config.apiKeyCipher;
    }
    if (!nextConfig.apiKeyPrefix && existing?.config.apiKeyPrefix) {
      nextConfig.apiKeyPrefix = existing.config.apiKeyPrefix;
    }
  }

  const id = uuidv7();
  const configJson = JSON.stringify(nextConfig);

  await queryOne(
    'INSERT INTO "TenantIntegrationConnector" ' +
      '(id, "tenantId", provider, "isEnabled", "configJson", "createdAt", "updatedAt") ' +
      "VALUES ($1, $2, $3, $4, $5, NOW(), NOW()) " +
      'ON CONFLICT ("tenantId", provider) DO UPDATE SET ' +
      '"isEnabled" = EXCLUDED."isEnabled", ' +
      '"configJson" = EXCLUDED."configJson", ' +
      '"updatedAt" = NOW()',
    [id, tenantId, provider, Boolean(input.isEnabled), configJson],
  );

  await kvDelete(connectorCacheKey(tenantId, provider)).catch(() => {});

  return {
    provider,
    isEnabled: Boolean(input.isEnabled),
    config: nextConfig,
  };
}

/**
 * Public-safe summary of a connector record. Never exposes raw API key or apiKeyCipher.
 */
export function toCommerceConnectorPublicSummary(
  record: CommerceConnectorRecord,
): CommerceConnectorPublicSummary {
  return {
    provider: record.provider,
    isEnabled: record.isEnabled,
    storeId: record.config.storeId,
    storeSlug: record.config.storeSlug,
    storefrontBaseUrl: record.config.storefrontBaseUrl,
    apiBaseUrl: record.config.apiBaseUrl,
    apiKeyPrefix: record.config.apiKeyPrefix,
    hasApiKey: Boolean(record.config.apiKeyCipher),
    attachToPersonaKeys: record.config.attachToPersonaKeys ?? ["toko_online"],
  };
}

/**
 * Resolves the active commerce connector for a persona's enabled integrations.
 */
export async function resolveCommerceConnectorForPersona(
  tenantId: string,
  enabledIntegrations?: string[] | null,
): Promise<{
  enabled: boolean;
  provider: CommerceConnectorProvider | null;
  config: CommerceConnectorConfig | null;
}> {
  if (!Array.isArray(enabledIntegrations) || enabledIntegrations.length === 0) {
    return { enabled: false, provider: null, config: null };
  }

  const candidates: CommerceConnectorProvider[] = ["nalaniaga", "generic_rest"];
  for (const provider of candidates) {
    if (!enabledIntegrations.includes(provider)) continue;
    const connector = await getCommerceConnector(tenantId, provider);
    if (!connector || !connector.isEnabled || !connector.config.apiBaseUrl) {
      continue;
    }
    if (provider === "nalaniaga" && !connector.config.storeId) {
      continue;
    }
    return { enabled: true, provider, config: connector.config };
  }

  return { enabled: false, provider: null, config: null };
}

// ── Backward-compatible NalaNiaga exports ──────────────────────────────────

export async function getNalaniagaConnector(
  tenantId: string,
): Promise<NalaniagaConnectorRecord | null> {
  const record = await getCommerceConnector(tenantId, CONNECTOR_PROVIDER);
  if (!record) return null;
  const validated = validateNalaniagaConfig(record.config);
  if (!validated.ok) return null;
  return {
    isEnabled: record.isEnabled,
    config: validated.data,
  };
}

export async function upsertNalaniagaConnector(
  tenantId: string,
  input: NalaniagaConnectorRecord & { apiKey?: string },
): Promise<NalaniagaConnectorRecord> {
  const saved = await upsertCommerceConnector(tenantId, CONNECTOR_PROVIDER, {
    isEnabled: input.isEnabled,
    config: input.config,
    apiKey: input.apiKey,
  });
  return {
    isEnabled: saved.isEnabled,
    config: {
      storeId: saved.config.storeId ?? "",
      storeSlug: saved.config.storeSlug ?? "",
      storefrontBaseUrl: saved.config.storefrontBaseUrl ?? "",
      apiBaseUrl: saved.config.apiBaseUrl,
      apiKeyCipher: saved.config.apiKeyCipher,
      apiKeyPrefix: saved.config.apiKeyPrefix,
      attachToPersonaKeys: saved.config.attachToPersonaKeys ?? ["toko_online"],
    },
  };
}

export async function isNalaniagaEnabledForEffectiveConfig(
  tenantId: string,
  enabledIntegrations?: string[] | null,
): Promise<{ enabled: boolean; config: NalaniagaConnectorConfig | null }> {
  if (
    !Array.isArray(enabledIntegrations) ||
    !enabledIntegrations.includes(CONNECTOR_PROVIDER)
  ) {
    return { enabled: false, config: null };
  }

  const connector = await getNalaniagaConnector(tenantId);
  if (!connector || !connector.isEnabled || !connector.config.storeId) {
    return { enabled: false, config: null };
  }

  return { enabled: true, config: connector.config };
}
