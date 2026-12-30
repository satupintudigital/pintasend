import { auth } from "@/lib/auth";
import { forbidden, hasPermission, isPlatformAdmin, parsePrincipal, unauthorized } from "@/lib/abac";
import {
  DEFAULT_DEMO_NALANIAGA_CONFIG,
  getCommerceConnector,
  upsertCommerceConnector,
  validateNalaniagaConfig,
} from "@/lib/integrations/nalaniaga/connectorStore";
import { validateCommerceBaseUrl } from "@/lib/integrations/commerce/genericRestClient";
import type {
  CommerceConnectorConfig,
  CommerceConnectorProvider,
} from "@/lib/integrations/commerce/types";

function canManageConnector(principal: NonNullable<ReturnType<typeof parsePrincipal>>): boolean {
  return hasPermission(principal, "bot:manage") || isPlatformAdmin(principal);
}

function toPublicConfig(config: CommerceConnectorConfig) {
  return {
    storeId: config.storeId ?? "",
    storeSlug: config.storeSlug ?? "",
    storefrontBaseUrl: config.storefrontBaseUrl ?? "",
    apiBaseUrl: config.apiBaseUrl,
    attachToPersonaKeys: config.attachToPersonaKeys ?? ["toko_online"],
  };
}

export async function GET(req?: Request) {
  const session = await auth();
  const principal = parsePrincipal(session);
  if (!principal) return unauthorized();
  if (!canManageConnector(principal)) return forbidden();
  if (!principal.tenantId) {
    return Response.json({ error: "Tenant ID tidak ditemukan" }, { status: 400 });
  }

  const url = req ? new URL(req.url) : null;
  const providerParam = url?.searchParams.get("provider");
  const provider: CommerceConnectorProvider =
    providerParam === "generic_rest" ? "generic_rest" : "nalaniaga";

  const connector = await getCommerceConnector(principal.tenantId, provider);
  const config = connector?.config ?? DEFAULT_DEMO_NALANIAGA_CONFIG;

  return Response.json({
    ok: true,
    provider,
    isEnabled: connector?.isEnabled ?? false,
    config: toPublicConfig(config),
    hasApiKey: Boolean(connector?.config.apiKeyCipher),
    apiKeyPrefix: connector?.config.apiKeyPrefix ?? null,
  });
}

export async function PUT(req: Request) {
  const session = await auth();
  const principal = parsePrincipal(session);
  if (!principal) return unauthorized();
  if (!canManageConnector(principal)) return forbidden();
  if (!principal.tenantId) {
    return Response.json({ error: "Tenant ID tidak ditemukan" }, { status: 400 });
  }

  const body = (await req.json().catch(() => null)) as {
    provider?: unknown;
    isEnabled?: unknown;
    apiKey?: unknown;
    config?: unknown;
  } | null;

  if (!body || typeof body !== "object") {
    return Response.json({ error: "Body request tidak valid" }, { status: 400 });
  }

  const provider: CommerceConnectorProvider =
    body.provider === "generic_rest" ? "generic_rest" : "nalaniaga";
  const isEnabled = Boolean(body.isEnabled);
  const apiKey = typeof body.apiKey === "string" ? body.apiKey.trim() : undefined;
  const rawConfig = (body.config ?? body) as Record<string, unknown>;

  let validatedConfig: CommerceConnectorConfig;
  if (provider === "generic_rest") {
    const apiBaseUrl = typeof rawConfig.apiBaseUrl === "string" ? rawConfig.apiBaseUrl.trim() : "";
    if (!apiBaseUrl || !validateCommerceBaseUrl(apiBaseUrl, "generic_rest")) {
      return Response.json(
        { error: "apiBaseUrl harus berupa URL HTTPS yang valid" },
        { status: 400 },
      );
    }
    validatedConfig = {
      storeId: typeof rawConfig.storeId === "string" ? rawConfig.storeId.trim() : "",
      storeSlug: typeof rawConfig.storeSlug === "string" ? rawConfig.storeSlug.trim() : "",
      storefrontBaseUrl:
        typeof rawConfig.storefrontBaseUrl === "string"
          ? rawConfig.storefrontBaseUrl.trim()
          : "",
      apiBaseUrl,
      attachToPersonaKeys: Array.isArray(rawConfig.attachToPersonaKeys)
        ? (rawConfig.attachToPersonaKeys as string[])
        : ["toko_online"],
    };
  } else {
    const validated = validateNalaniagaConfig(rawConfig);
    if (!validated.ok) {
      return Response.json({ error: validated.error }, { status: 400 });
    }
    validatedConfig = validated.data;
  }

  const saved = await upsertCommerceConnector(principal.tenantId, provider, {
    isEnabled,
    config: validatedConfig,
    ...(apiKey ? { apiKey } : {}),
  });

  return Response.json({
    ok: true,
    provider: saved.provider,
    isEnabled: saved.isEnabled,
    config: toPublicConfig(saved.config),
    hasApiKey: Boolean(saved.config.apiKeyCipher),
    apiKeyPrefix: saved.config.apiKeyPrefix ?? null,
  });
}
