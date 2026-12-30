import { z } from "zod";
import { auth } from "@/lib/auth";
import { forbidden, isPlatformAdmin, parsePrincipal, unauthorized } from "@/lib/abac";
import { applyDemoPersonaTemplate } from "@/lib/ai/demoPersonaSwitch";
import { getAiBotConfig } from "@/lib/ai/knowledgeStore";
import { listPersonaTemplates } from "@/lib/ai/personaTemplates";

const switchSchema = z.object({
  templateKey: z.string().min(1),
  seedSampleKb: z.boolean().optional(),
  enableNalaniaga: z.boolean().optional(),
  nalaniagaConfig: z.record(z.string(), z.unknown()).optional(),
});

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(_req: Request, context: RouteContext) {
  const session = await auth();
  const p = parsePrincipal(session);
  if (!p) return unauthorized();
  if (!isPlatformAdmin(p)) return forbidden("Forbidden — khusus platform admin");

  const { id } = await context.params;
  if (!id) {
    return Response.json({ ok: false, error: "Tenant ID wajib diisi" }, { status: 400 });
  }

  const cfg = await getAiBotConfig(id);
  return Response.json({
    ok: true,
    canSwitch: true,
    activeTemplateKey: cfg?.templateKey ?? null,
    enabledIntegrations: cfg?.enabledIntegrations ?? [],
    templates: listPersonaTemplates(),
  });
}

export async function POST(req: Request, context: RouteContext) {
  const session = await auth();
  const p = parsePrincipal(session);
  if (!p) return unauthorized();
  if (!isPlatformAdmin(p)) return forbidden("Forbidden — khusus platform admin");

  const { id } = await context.params;
  if (!id) {
    return Response.json({ ok: false, error: "Tenant ID wajib diisi" }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json({ ok: false, error: "JSON body tidak valid" }, { status: 400 });
  }

  const parsed = switchSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json(
      { ok: false, error: "Payload tidak valid", issues: parsed.error.issues },
      { status: 400 },
    );
  }

  try {
    const result = await applyDemoPersonaTemplate({
      tenantId: id,
      templateKey: parsed.data.templateKey,
      seedSampleKb: parsed.data.seedSampleKb,
      enableNalaniaga: parsed.data.enableNalaniaga,
      nalaniagaConfig: parsed.data.nalaniagaConfig,
    });
    return Response.json({ ok: true, ...result });
  } catch (err) {
    if (err instanceof Error && err.message === "TEMPLATE_NOT_FOUND") {
      return Response.json({ ok: false, error: "Template persona tidak ditemukan" }, { status: 400 });
    }
    console.error("platform/tenants/[id]/demo-persona POST:", err);
    return Response.json({ ok: false, error: "Gagal menerapkan persona demo" }, { status: 500 });
  }
}
