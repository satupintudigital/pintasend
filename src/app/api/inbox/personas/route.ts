import { listPersonas } from "@/lib/ai/personaStore";
import { DEMO_PLAN_ID } from "@/lib/demoTrial";
import { getTenantActivation } from "@/lib/tenantGate";
import { requireInboxPrincipal } from "../_access";

export async function GET() {
  const authResult = await requireInboxPrincipal();
  if (!authResult.ok) return authResult.response;
  try {
    const act = await getTenantActivation(authResult.principal.tenantId, {
      includePlanId: true,
    }).catch(() => null);
    if (act?.planId === DEMO_PLAN_ID) {
      return Response.json({ ok: true, data: [], disabled: true });
    }
    const personas = await listPersonas(authResult.principal.tenantId);
    return Response.json({
      ok: true,
      data: personas.map((p) => ({ id: p.id, name: p.name, isActive: p.isActive })),
    });
  } catch (err) {
    console.error("GET /api/inbox/personas:", err);
    return Response.json({ error: "Gagal memuat persona" }, { status: 500 });
  }
}
