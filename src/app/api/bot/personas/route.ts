import { auth } from "@/lib/auth";
import { forbidden, hasPermission, parsePrincipal, unauthorized } from "@/lib/abac";
import { listKnowledgeEntries } from "@/lib/ai/knowledgeStore";
import { createPersona, listPersonas } from "@/lib/ai/personaStore";
import { parsePersonaPayload } from "@/lib/ai/personaInput";
import { MAX_PERSONAS_PER_TENANT } from "@/lib/ai/personaRouting";
import { DEMO_PLAN_ID } from "@/lib/demoTrial";
import { getTenantActivation } from "@/lib/tenantGate";

const DEMO_PERSONA_DISABLED_MSG =
  "Fitur Persona sedang dalam tahap R&D dan belum tersedia pada paket Demo 14 Hari.";

async function isDemoTrialPlan(tenantId: string): Promise<boolean> {
  const act = await getTenantActivation(tenantId, { includePlanId: true }).catch(() => null);
  return act?.planId === DEMO_PLAN_ID;
}

async function loadKbContext(tenantId: string) {
  const entries = await listKnowledgeEntries(tenantId, false);
  return {
    entries,
    validCategories: new Set(entries.map((e) => e.category).filter(Boolean)),
    validEntryIds: new Set(entries.map((e) => e.id)),
  };
}

export async function GET() {
  const principal = parsePrincipal(await auth());
  if (!principal || !principal.tenantId) return unauthorized();
  if (!hasPermission(principal, "bot:manage")) {
    return forbidden("Hanya Supervisor, Admin Tenant, atau Owner yang dapat melihat persona AI.");
  }
  try {
    if (await isDemoTrialPlan(principal.tenantId)) {
      return Response.json({
        ok: true,
        data: [],
        disabled: true,
        reason: DEMO_PERSONA_DISABLED_MSG,
        maxPersonas: 0,
        kb: { categories: [], entries: [] },
      });
    }
    const [personas, kb] = await Promise.all([
      listPersonas(principal.tenantId),
      loadKbContext(principal.tenantId),
    ]);
    return Response.json({
      ok: true,
      data: personas,
      maxPersonas: MAX_PERSONAS_PER_TENANT,
      kb: {
        categories: Array.from(kb.validCategories),
        entries: kb.entries.map((e) => ({
          id: e.id,
          title: e.title,
          category: e.category,
          isActive: e.isActive,
        })),
      },
    });
  } catch (err) {
    console.error("GET /api/bot/personas:", err);
    return Response.json({ error: "Gagal memuat persona AI" }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const principal = parsePrincipal(await auth());
  if (!principal || !principal.tenantId) return unauthorized();
  if (!hasPermission(principal, "bot:manage")) {
    return forbidden("Hanya Supervisor, Admin Tenant, atau Owner yang dapat membuat persona AI.");
  }
  const raw = await req.json().catch(() => null);
  try {
    if (await isDemoTrialPlan(principal.tenantId)) {
      return forbidden(DEMO_PERSONA_DISABLED_MSG);
    }
    const kb = await loadKbContext(principal.tenantId);
    const parsed = parsePersonaPayload(raw, {
      requireCore: true,
      validCategories: kb.validCategories,
      validEntryIds: kb.validEntryIds,
    });
    if (!parsed.ok) return Response.json({ error: parsed.error }, { status: 400 });

    const existing = await listPersonas(principal.tenantId);
    if (existing.length >= MAX_PERSONAS_PER_TENANT) {
      return Response.json({ error: `Maksimal ${MAX_PERSONAS_PER_TENANT} persona per tenant` }, { status: 400 });
    }
    const created = await createPersona(principal.tenantId, parsed.data);
    return Response.json({ ok: true, data: created }, { status: 201 });
  } catch (err) {
    if (err instanceof Error && err.message === "PERSONA_LIMIT") {
      return Response.json({ error: `Maksimal ${MAX_PERSONAS_PER_TENANT} persona per tenant` }, { status: 400 });
    }
    console.error("POST /api/bot/personas:", err);
    return Response.json({ error: "Gagal membuat persona AI" }, { status: 500 });
  }
}
