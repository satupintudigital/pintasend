import { verifyCommerceConnectToken } from "@/lib/nalaniagaSso";
import { findOrCreateTenantByNalaniaga } from "@/lib/tenantStore";
import { upsertCommerceConnector } from "@/lib/integrations/nalaniaga/connectorStore";
import { getAiBotConfig, upsertAiBotConfig } from "@/lib/ai/knowledgeStore";
import { getBinding } from "@/lib/cf";

const REPLAY_TTL_SECONDS = 600;

export async function POST(req: Request) {
  let token = req.headers.get("x-connect-token") ?? "";
  if (!token) {
    try {
      const body = (await req.clone().json().catch(() => null)) as { token?: unknown } | null;
      token = typeof body?.token === "string" ? body.token : "";
    } catch {
      token = "";
    }
  }

  const claims = token ? await verifyCommerceConnectToken(token.trim()) : null;
  if (!claims) {
    return Response.json(
      { error: "Token commerce connect tidak valid atau kedaluwarsa." },
      { status: 401 },
    );
  }

  const kv = await getBinding<{
    get(k: string): Promise<string | null>;
    put(k: string, v: string, opts?: { expirationTtl?: number }): Promise<void>;
  }>("PINTSEND_CACHE");

  const replayKey = `commerce-connect:${claims.jti}`;
  const seen = await kv.get(replayKey).catch(() => null);
  if (seen) {
    return Response.json(
      { error: "Token ini sudah pernah digunakan (replay)." },
      { status: 409 },
    );
  }
  await kv.put(replayKey, "1", { expirationTtl: REPLAY_TTL_SECONDS });

  const tenant = await findOrCreateTenantByNalaniaga(claims.storeId, claims.storeName);

  const saved = await upsertCommerceConnector(tenant.id, "nalaniaga", {
    isEnabled: true,
    config: {
      storeId: claims.storeId,
      storeSlug: claims.storeSlug,
      storefrontBaseUrl: claims.storefrontBaseUrl,
      apiBaseUrl: claims.apiBaseUrl,
      attachToPersonaKeys: ["toko_online"],
    },
    apiKey: claims.commerceApiKey,
  });

  const currentBot = await getAiBotConfig(tenant.id).catch(() => null);
  if (currentBot && currentBot.templateKey === "toko_online") {
    const existing = Array.isArray(currentBot.enabledIntegrations)
      ? currentBot.enabledIntegrations
      : [];
    if (!existing.includes("nalaniaga")) {
      await upsertAiBotConfig(tenant.id, {
        ...currentBot,
        enabledIntegrations: [...existing, "nalaniaga"],
      });
    }
  }

  return Response.json({
    ok: true,
    tenantId: tenant.id,
    storeSlug: claims.storeSlug,
    keyPrefix: saved.config.apiKeyPrefix ?? claims.keyPrefix ?? null,
    returnUrl: claims.returnUrl ?? null,
  });
}
