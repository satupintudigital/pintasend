import { auth } from "@/lib/auth";
import { parsePrincipal, unauthorized } from "@/lib/abac";
import { canSwitchDemoPersona } from "@/lib/ai/demoPersonaAccess";
import { getAiBotConfig } from "@/lib/ai/knowledgeStore";
import { listPersonaTemplates } from "@/lib/ai/personaTemplates";

export async function GET() {
  const session = await auth();
  const p = parsePrincipal(session);
  if (!p) return unauthorized();

  const canSwitch = canSwitchDemoPersona(p, p.tenantId);
  const cfg = canSwitch && p.tenantId ? await getAiBotConfig(p.tenantId) : null;

  return Response.json({
    ok: true,
    canSwitch,
    activeTemplateKey: cfg?.templateKey ?? null,
    enabledIntegrations: cfg?.enabledIntegrations ?? [],
    templates: canSwitch ? listPersonaTemplates() : [],
  });
}
