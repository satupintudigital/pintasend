import { auth } from "@/lib/auth";
import { forbidden, hasPermission, parsePrincipal, unauthorized } from "@/lib/abac";
import {
  isWithinFirstPaidPromo,
  listLlmModelMappings,
  modelSupportsFeature,
  normalizeAiWeight,
  resolveEffectiveAiWeight,
} from "@/lib/ai/modelAliases";
import { getTenantConfig } from "@/lib/tenantConfig";

export async function GET() {
  const principal = parsePrincipal(await auth());
  if (!principal || !principal.tenantId) return unauthorized();
  if (!hasPermission(principal, "bot:manage")) {
    return forbidden("Hanya Supervisor, Admin Tenant, atau Owner yang dapat melihat daftar model AI.");
  }

  try {
    const [mappings, tenantCfg] = await Promise.all([
      listLlmModelMappings(),
      getTenantConfig(principal.tenantId).catch(() => null),
    ]);
    const firstPaidAt = tenantCfg?.firstPaidAt ?? null;
    const promoActive = isWithinFirstPaidPromo(firstPaidAt);
    // Strictly whitelabel: never expose provider, realModel, costs, baseUrl, or apiKeyEnv.
    const models = mappings
      .filter((m) => m.isActive && modelSupportsFeature(m, "auto_reply"))
      .map((m) => {
        const aiWeight = normalizeAiWeight(m.aiWeight, 1);
        const effectiveAiWeight = resolveEffectiveAiWeight({
          baseWeight: aiWeight,
          displayName: m.displayName,
          firstPaidAt,
        });
        return {
          id: m.id,
          displayName: m.displayName,
          isDefault: Boolean(m.isDefault),
          aiWeight,
          effectiveAiWeight,
          promoApplied: effectiveAiWeight < aiWeight,
        };
      });
    return Response.json({ ok: true, models, promoActive });
  } catch (err) {
    console.error("api/bot/ai-models GET:", err);
    return Response.json({ error: "Gagal memuat daftar model AI" }, { status: 500 });
  }
}
