import { auth } from "@/lib/auth";
import { recordAuditFromSession } from "@/lib/audit";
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

function toPublicConfig(config: CommerceConnectorConfig) {
  return {
    storeId: config.storeId ?? "",
    storeSlug: config.storeSlug ?? "",
    storefrontBaseUrl: config.storefrontBaseUrl ?? "",
    apiBaseUrl: config.apiBaseUrl,
    attachToPersonaKeys: config.attachToPersonaKeys ?? ["toko_online"],
  };
}

export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const session = await auth();
  if (!session?.user) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (session.user.role !== "platform_admin") {
    return Response.json({ error: "Forbidden — khusus platform admin" }, { status: 403 });
  }

  const { id } = await params;
  const url = new URL(req.url);
  const providerParam = url.searchParams.get("provider");
  const provider: CommerceConnectorProvider =
    providerParam === "generic_rest" ? "generic_rest" : "nalaniaga";

  try {
    const connector = await getCommerceConnector(id, provider);
    const config = connector?.config ?? DEFAULT_DEMO_NALANIAGA_CONFIG;

    return Response.json({
      ok: true,
      provider,
      isEnabled: connector?.isEnabled ?? false,
      config: toPublicConfig(config),
      hasApiKey: Boolean(connector?.config.apiKeyCipher),
      apiKeyPrefix: connector?.config.apiKeyPrefix ?? null,
    });
  } catch (e) {
    console.error("platform/tenants/[id]/integrations/nalaniaga GET:", e);
    return Response.json({ error: "Gagal memuat konfigurasi integrasi" }, { status: 500 });
  }
}

export async function PUT(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const session = await auth();
  if (!session?.user) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (session.user.role !== "platform_admin") {
    return Response.json({ error: "Forbidden — khusus platform admin" }, { status: 403 });
  }

  const { id } = await params;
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

  try {
    const saved = await upsertCommerceConnector(id, provider, {
      isEnabled,
      config: validatedConfig,
      ...(apiKey ? { apiKey } : {}),
    });

    await recordAuditFromSession(session, {
      tenantId: id,
      action: "integration.nalaniaga.update",
      targetType: "integration",
      targetId: provider,
      meta: {
        provider,
        isEnabled,
        storeId: validatedConfig.storeId ?? "",
        storeSlug: validatedConfig.storeSlug ?? "",
        hasNewApiKey: Boolean(apiKey),
        by: "platform",
      },
    });

    return Response.json({
      ok: true,
      provider: saved.provider,
      isEnabled: saved.isEnabled,
      config: toPublicConfig(saved.config),
      hasApiKey: Boolean(saved.config.apiKeyCipher),
      apiKeyPrefix: saved.config.apiKeyPrefix ?? null,
    });
  } catch (e) {
    console.error("platform/tenants/[id]/integrations/nalaniaga PUT:", e);
    return Response.json({ error: "Gagal menyimpan konfigurasi integrasi" }, { status: 500 });
  }
}
