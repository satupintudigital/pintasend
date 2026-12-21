import { auth } from "@/lib/auth";
import { forbidden, hasPermission, parsePrincipal, unauthorized } from "@/lib/abac";
import { sanitizeFallbackButtons } from "@/lib/ai/buttonFallback";
import { getAiBotConfig, upsertAiBotConfig } from "@/lib/ai/knowledgeStore";
import { queryOne } from "@/lib/db";

export async function GET() {
  const principal = parsePrincipal(await auth());
  if (!principal || !principal.tenantId) return unauthorized();
  if (!hasPermission(principal, "bot:manage")) {
    return forbidden("Hanya Supervisor, Admin Tenant, atau Owner yang dapat melihat pengaturan bot.");
  }

  try {
    const [config, tenant] = await Promise.all([
      getAiBotConfig(principal.tenantId),
      queryOne<{ name: string }>('SELECT name FROM "Tenant" WHERE id = $1 LIMIT 1', [
        principal.tenantId,
      ]).catch(() => null),
    ]);
    return Response.json({
      ok: true,
      canManage: hasPermission(principal, "bot:manage"),
      tenantName: tenant?.name ?? null,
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
  } | null;

  if (!raw || typeof raw !== "object") {
    return Response.json({ error: "Body harus berupa JSON" }, { status: 400 });
  }

  try {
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
    });
    return Response.json({ ok: true, data: updated });
  } catch (err) {
    console.error("api/bot/ai-config PUT:", err);
    return Response.json({ error: "Gagal menyimpan konfigurasi AI" }, { status: 500 });
  }
}
