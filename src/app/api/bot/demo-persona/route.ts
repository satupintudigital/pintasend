import { auth } from "@/lib/auth";
import { parsePrincipal, unauthorized } from "@/lib/abac";
import {
  canSwitchDemoPersona,
  getApprovedPersonaTemplates,
  listPersonaTemplatesForTenant,
} from "@/lib/ai/demoPersonaAccess";
import { getAiBotConfig } from "@/lib/ai/knowledgeStore";

export async function GET() {
  const session = await auth();
  const p = parsePrincipal(session);
  if (!p) return unauthorized();

  const canSwitch = canSwitchDemoPersona(p, p.tenantId);
  const [cfg, approvedKeys] =
    canSwitch && p.tenantId
      ? await Promise.all([getAiBotConfig(p.tenantId), getApprovedPersonaTemplates(p.tenantId)])
      : [null, [] as string[]];

  return Response.json({
    ok: true,
    canSwitch,
    activeTemplateKey: cfg?.templateKey ?? null,
    enabledIntegrations: cfg?.enabledIntegrations ?? [],
    templates: canSwitch ? listPersonaTemplatesForTenant(p.tenantId, approvedKeys) : [],
  });
}
