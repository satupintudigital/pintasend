import { auth } from "@/lib/auth";
import { forbidden, hasPermission, parsePrincipal, unauthorized } from "@/lib/abac";
import { sanitizeFallbackButtons } from "@/lib/ai/buttonFallback";
import { getAiBotConfig, upsertAiBotConfig } from "@/lib/ai/knowledgeStore";
import { listLlmModelMappings } from "@/lib/ai/modelAliases";
import { isPlatformDemoTenant } from "@/lib/ai/demoPersonaAccess";
import { DEMO_UNLIMITED_PLAN_ID } from "@/lib/demoTrial";
import { queryOne } from "@/lib/db";
import { getTenantConfig } from "@/lib/tenantConfig";
import { getTenantActivation } from "@/lib/tenantGate";

export async function GET() {
  const principal = parsePrincipal(await auth());
  if (!principal || !principal.tenantId) return unauthorized();
  if (!hasPermission(principal, "bot:manage")) {
    return forbidden("Hanya Supervisor, Admin Tenant, atau Owner yang dapat melihat pengaturan bot.");
  }

  try {
    const [config, tenant, tenantCfg, activation] = await Promise.all([
      getAiBotConfig(principal.tenantId),
      queryOne<{ name: string }>('SELECT name FROM "Tenant" WHERE id = $1 LIMIT 1', [
        principal.tenantId,
      ]).catch(() => null),
      getTenantConfig(principal.tenantId).catch(() => null),
      getTenantActivation(principal.tenantId, { includePlanId: true }).catch(() => null),
    ]);
    const hasMediaAddon =
      Boolean(tenantCfg?.addons?.aiMediaReply) ||
      isPlatformDemoTenant(principal.tenantId) ||
      activation?.planId === DEMO_UNLIMITED_PLAN_ID;
    return Response.json({
      ok: true,
      canManage: hasPermission(principal, "bot:manage"),
      tenantName: tenant?.name ?? null,
      hasMediaAddon,
      data: config,
    });
  } catch (err) {
    console.error("api/bot/ai-config GET:", err);
    return Response.json({ error: "Gagal memuat konfigurasi AI" }, { status: 500 });
  }
}

export async function PUT(req: Request) {
  const principal = parsePrincipal(await auth());
  if (!principal || !principal.tenantId) return unauthorized();
  if (!hasPermission(principal, "bot:manage")) {
    return forbidden("Hanya Supervisor, Admin Tenant, atau Owner yang dapat mengubah pengaturan AI.");
  }

  const raw = (await req.json().catch(() => null)) as {
    isActive?: unknown;
    personaName?: unknown;
    systemPrompt?: unknown;
    escalationMessage?: unknown;
    escalationKeywords?: unknown;
    channels?: unknown;
    fallbackMenuEnabled?: unknown;
    fallbackMenuGreeting?: unknown;
    fallbackMenuMediaUrl?: unknown;
    fallbackMenuMediaType?: unknown;
    fallbackButtons?: unknown;
    fallbackWhatsappMode?: unknown;
    primaryModelId?: unknown;
    fallbackModelId?: unknown;
    mediaReplyEnabled?: unknown;
    maxMediaPerReply?: unknown;
  } | null;

  if (!raw || typeof raw !== "object") {
    return Response.json({ error: "Body harus berupa JSON" }, { status: 400 });
  }

  try {
    const hasPrimary =
      "primaryModelId" in raw && (raw.primaryModelId === null || typeof raw.primaryModelId === "string");
    const hasFallback =
      "fallbackModelId" in raw && (raw.fallbackModelId === null || typeof raw.fallbackModelId === "string");
    const nextPrimaryInput = hasPrimary
      ? typeof raw.primaryModelId === "string" && raw.primaryModelId.trim()
        ? raw.primaryModelId.trim()
        : null
      : undefined;
    const nextFallbackInput = hasFallback
      ? typeof raw.fallbackModelId === "string" && raw.fallbackModelId.trim()
        ? raw.fallbackModelId.trim()
        : null
      : undefined;

    if (nextPrimaryInput !== undefined || nextFallbackInput !== undefined) {
      const mappings = await listLlmModelMappings();
      const activeIds = new Set(mappings.filter((m) => m.isActive).map((m) => m.id));
      if (nextPrimaryInput && !activeIds.has(nextPrimaryInput)) {
        return Response.json({ error: "Model utama tidak ditemukan atau tidak aktif." }, { status: 400 });
      }
      if (nextFallbackInput && !activeIds.has(nextFallbackInput)) {
        return Response.json({ error: "Model fallback tidak ditemukan atau tidak aktif." }, { status: 400 });
      }
      const current = await getAiBotConfig(principal.tenantId);
      const effectivePrimary =
        nextPrimaryInput !== undefined ? nextPrimaryInput : current.primaryModelId;
      const effectiveFallback =
        nextFallbackInput !== undefined ? nextFallbackInput : current.fallbackModelId;
      if (effectivePrimary && effectiveFallback && effectivePrimary === effectiveFallback) {
        return Response.json(
          { error: "Model fallback tidak boleh sama dengan model utama." },
          { status: 400 },
        );
      }
    }

    const updated = await upsertAiBotConfig(principal.tenantId, {
      ...(typeof raw.isActive === "boolean" ? { isActive: raw.isActive } : {}),
      ...(typeof raw.personaName === "string" ? { personaName: raw.personaName } : {}),
      ...(typeof raw.systemPrompt === "string" ? { systemPrompt: raw.systemPrompt } : {}),
      ...(typeof raw.escalationMessage === "string" ? { escalationMessage: raw.escalationMessage } : {}),
      ...(Array.isArray(raw.escalationKeywords)
        ? { escalationKeywords: raw.escalationKeywords.filter((x): x is string => typeof x === "string") }
        : {}),
      ...(Array.isArray(raw.channels)
        ? { channels: raw.channels.filter((x): x is string => typeof x === "string") }
        : {}),
      ...(typeof raw.fallbackMenuEnabled === "boolean"
        ? { fallbackMenuEnabled: raw.fallbackMenuEnabled }
        : {}),
      ...(typeof raw.fallbackMenuGreeting === "string"
        ? { fallbackMenuGreeting: raw.fallbackMenuGreeting }
        : {}),
      ...(raw.fallbackMenuMediaUrl === null || typeof raw.fallbackMenuMediaUrl === "string"
        ? { fallbackMenuMediaUrl: raw.fallbackMenuMediaUrl }
        : {}),
      ...(typeof raw.fallbackMenuMediaType === "string"
        ? {
            fallbackMenuMediaType:
              raw.fallbackMenuMediaType === "video" || raw.fallbackMenuMediaType === "document"
                ? raw.fallbackMenuMediaType
                : "image",
          }
        : {}),
      ...(Array.isArray(raw.fallbackButtons)
        ? { fallbackButtons: sanitizeFallbackButtons(raw.fallbackButtons) }
        : {}),
      ...(raw.fallbackWhatsappMode === "poll" || raw.fallbackWhatsappMode === "text_menu"
        ? { fallbackWhatsappMode: raw.fallbackWhatsappMode }
        : {}),
      ...(nextPrimaryInput !== undefined ? { primaryModelId: nextPrimaryInput } : {}),
      ...(nextFallbackInput !== undefined ? { fallbackModelId: nextFallbackInput } : {}),
      ...(typeof raw.mediaReplyEnabled === "boolean"
        ? { mediaReplyEnabled: raw.mediaReplyEnabled }
        : {}),
      ...(typeof raw.maxMediaPerReply === "number" && Number.isFinite(raw.maxMediaPerReply)
        ? { maxMediaPerReply: Math.max(0, Math.min(2, Math.trunc(raw.maxMediaPerReply))) }
        : {}),
    });
    return Response.json({ ok: true, data: updated });
  } catch (err) {
    console.error("api/bot/ai-config PUT:", err);
    return Response.json({ error: "Gagal menyimpan konfigurasi AI" }, { status: 500 });
  }
}
