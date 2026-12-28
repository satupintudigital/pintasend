import { auth } from "@/lib/auth";
import { decryptSecret } from "@/lib/integrations/commerce/crypto";
import {
  createGenericRestClient,
  validateCommerceBaseUrl,
} from "@/lib/integrations/commerce/genericRestClient";
import type {
  CommerceConnectorConfig,
  CommerceConnectorProvider,
} from "@/lib/integrations/commerce/types";
import {
  DEFAULT_DEMO_NALANIAGA_CONFIG,
  getCommerceConnector,
  validateNalaniagaConfig,
} from "@/lib/integrations/nalaniaga/connectorStore";
import { createNalaniagaClient } from "@/lib/integrations/nalaniaga/nalaniagaClient";

export async function POST(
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
    apiKey?: unknown;
    config?: unknown;
  } | null;

  const provider: CommerceConnectorProvider =
    body?.provider === "generic_rest" ? "generic_rest" : "nalaniaga";

  try {
    const existing = await getCommerceConnector(id, provider);

    let config: CommerceConnectorConfig;
    if (body?.config) {
      if (provider === "generic_rest") {
        const raw = body.config as Record<string, unknown>;
        const apiBaseUrl = typeof raw.apiBaseUrl === "string" ? raw.apiBaseUrl.trim() : "";
        if (!apiBaseUrl || !validateCommerceBaseUrl(apiBaseUrl, "generic_rest")) {
          return Response.json(
            { ok: false, categoryCount: 0, error: "apiBaseUrl harus berupa URL HTTPS yang valid" },
            { status: 400 },
          );
        }
        config = {
          storeId: typeof raw.storeId === "string" ? raw.storeId.trim() : "",
          storeSlug: typeof raw.storeSlug === "string" ? raw.storeSlug.trim() : "",
          storefrontBaseUrl:
            typeof raw.storefrontBaseUrl === "string" ? raw.storefrontBaseUrl.trim() : "",
          apiBaseUrl,
          attachToPersonaKeys: Array.isArray(raw.attachToPersonaKeys)
            ? (raw.attachToPersonaKeys as string[])
            : ["toko_online"],
        };
      } else {
        const validated = validateNalaniagaConfig(body.config);
        if (!validated.ok) {
          return Response.json(
            { ok: false, categoryCount: 0, error: validated.error },
            { status: 400 },
          );
        }
        config = validated.data;
      }
    } else {
      config = existing?.config ?? DEFAULT_DEMO_NALANIAGA_CONFIG;
    }

    let apiKey = typeof body?.apiKey === "string" ? body.apiKey.trim() : "";
    if (!apiKey && existing?.config.apiKeyCipher) {
      apiKey = await decryptSecret(existing.config.apiKeyCipher).catch(() => "");
    }

    const client =
      provider === "generic_rest"
        ? createGenericRestClient({
            provider: "generic_rest",
            apiBaseUrl: config.apiBaseUrl,
            apiKey,
            cacheScope: config.storeId || config.storeSlug,
          })
        : createNalaniagaClient(
            {
              storeId: config.storeId ?? "",
              storeSlug: config.storeSlug ?? "",
              storefrontBaseUrl: config.storefrontBaseUrl ?? "",
              apiBaseUrl: config.apiBaseUrl,
              attachToPersonaKeys: config.attachToPersonaKeys ?? ["toko_online"],
            },
            { apiKey },
          );

    const result = await client.listCategories<{ categories?: unknown[] }>();
    if (!result.ok) {
      return Response.json(
        {
          ok: false,
          categoryCount: 0,
          error: result.error,
        },
        { status: 502 },
      );
    }

    const categories = Array.isArray(result.data?.categories) ? result.data.categories : [];
    return Response.json({
      ok: true,
      categoryCount: categories.length,
    });
  } catch (e) {
    console.error("platform/tenants/[id]/integrations/nalaniaga/test POST:", e);
    return Response.json(
      { ok: false, categoryCount: 0, error: "Gagal menguji koneksi integrasi" },
      { status: 500 },
    );
  }
}
