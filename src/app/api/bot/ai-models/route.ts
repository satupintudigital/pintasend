import { auth } from "@/lib/auth";
import { forbidden, hasPermission, parsePrincipal, unauthorized } from "@/lib/abac";
import { listLlmModelMappings } from "@/lib/ai/modelAliases";

export async function GET() {
  const principal = parsePrincipal(await auth());
  if (!principal || !principal.tenantId) return unauthorized();
  if (!hasPermission(principal, "bot:manage")) {
    return forbidden("Hanya Supervisor, Admin Tenant, atau Owner yang dapat melihat daftar model AI.");
  }

  try {
    const mappings = await listLlmModelMappings();
    // Strictly whitelabel: never expose provider, realModel, costs, baseUrl, or apiKeyEnv.
    const models = mappings
      .filter((m) => m.isActive)
      .map((m) => ({
        id: m.id,
        displayName: m.displayName,
        isDefault: Boolean(m.isDefault),
      }));
    return Response.json({ ok: true, models });
  } catch (err) {
    console.error("api/bot/ai-models GET:", err);
    return Response.json({ error: "Gagal memuat daftar model AI" }, { status: 500 });
  }
}
