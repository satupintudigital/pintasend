import { auth } from "@/lib/auth";
import { forbidden, hasPermission, parsePrincipal, unauthorized } from "@/lib/abac";
import { listKnowledgeEntries } from "@/lib/ai/knowledgeStore";
import { deletePersona, getPersona, updatePersona } from "@/lib/ai/personaStore";
import { parsePersonaPayload } from "@/lib/ai/personaInput";
import { DEMO_PLAN_ID } from "@/lib/demoTrial";
import { getTenantActivation } from "@/lib/tenantGate";

const DEMO_PERSONA_DISABLED_MSG =
  "Fitur Persona sedang dalam tahap R&D dan belum tersedia pada paket Demo 14 Hari.";

async function isDemoTrialPlan(tenantId: string): Promise<boolean> {
  const act = await getTenantActivation(tenantId, { includePlanId: true }).catch(() => null);
  return act?.planId === DEMO_PLAN_ID;
}

async function loadKbSets(tenantId: string) {
  const entries = await listKnowledgeEntries(tenantId, false);
  return {
    validCategories: new Set(entries.map((e) => e.category).filter(Boolean)),
    validEntryIds: new Set(entries.map((e) => e.id)),
  };
}

async function requireManager() {
  const principal = parsePrincipal(await auth());
  if (!principal || !principal.tenantId) return { error: unauthorized() } as const;
  if (!hasPermission(principal, "bot:manage")) {
    return { error: forbidden("Hanya Supervisor, Admin Tenant, atau Owner yang dapat mengubah persona AI.") } as const;
  }
  return { principal } as const;
}

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const authResult = await requireManager();
  if ("error" in authResult) return authResult.error;
  const { principal } = authResult;
  const { id } = await context.params;
  const raw = await req.json().catch(() => null);

  try {
    if (await isDemoTrialPlan(principal.tenantId)) {
      return forbidden(DEMO_PERSONA_DISABLED_MSG);
    }
    const existing = await getPersona(principal.tenantId, id);
    if (!existing) return Response.json({ error: "Persona tidak ditemukan" }, { status: 404 });
    const kb = await loadKbSets(principal.tenantId);
    const parsed = parsePersonaPayload(raw, {
      requireCore: false,
      validCategories: kb.validCategories,
      validEntryIds: kb.validEntryIds,
    });
    if (!parsed.ok) return Response.json({ error: parsed.error }, { status: 400 });
    const updated = await updatePersona(principal.tenantId, id, parsed.data);
    if (!updated) return Response.json({ error: "Persona tidak ditemukan" }, { status: 404 });
    return Response.json({ ok: true, data: updated });
  } catch (err) {
    console.error("PATCH /api/bot/personas/[id]:", err);
    return Response.json({ error: "Gagal menyimpan persona AI" }, { status: 500 });
  }
}

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const authResult = await requireManager();
  if ("error" in authResult) return authResult.error;
  const { principal } = authResult;
  const { id } = await context.params;
  try {
    if (await isDemoTrialPlan(principal.tenantId)) {
      return forbidden(DEMO_PERSONA_DISABLED_MSG);
    }
    const deleted = await deletePersona(principal.tenantId, id);
    if (!deleted) return Response.json({ error: "Persona tidak ditemukan" }, { status: 404 });
    return Response.json({ ok: true });
  } catch (err) {
    console.error("DELETE /api/bot/personas/[id]:", err);
    return Response.json({ error: "Gagal menghapus persona AI" }, { status: 500 });
  }
}
