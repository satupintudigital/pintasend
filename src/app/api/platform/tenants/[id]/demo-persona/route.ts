import { z } from "zod";
import { auth } from "@/lib/auth";
import { forbidden, isPlatformAdmin, parsePrincipal, unauthorized } from "@/lib/abac";
import {
  canTenantUsePersonaTemplate,
  getApprovedPersonaTemplates,
  setApprovedPersonaTemplates,
} from "@/lib/ai/demoPersonaAccess";
import { applyDemoPersonaTemplate } from "@/lib/ai/demoPersonaSwitch";
import { getAiBotConfig } from "@/lib/ai/knowledgeStore";
import { getPersonaTemplateByKey, listPersonaTemplates } from "@/lib/ai/personaTemplates";

const switchSchema = z.object({
  templateKey: z.string().min(1),
  seedSampleKb: z.boolean().optional(),
  enableNalaniaga: z.boolean().optional(),
  nalaniagaConfig: z.record(z.string(), z.unknown()).optional(),
});

const approvalSchema = z.object({
  templateKey: z.string().min(1),
  approved: z.boolean(),
});

type RouteContext = { params: Promise<{ id: string }> };

function enrichTemplatesForTenant(tenantId: string, approvedKeys: readonly string[]) {
  const approvedSet = new Set(approvedKeys.map((k) => k.trim().toLowerCase()));
  return listPersonaTemplates().map((t) => ({
    ...t,
    isExclusive: Boolean(t.exclusive),
    isApprovedForTenant: approvedSet.has(t.key.toLowerCase()),
    canUseForTenant: canTenantUsePersonaTemplate(t, tenantId, approvedKeys),
  }));
}

export async function GET(_req: Request, context: RouteContext) {
  const session = await auth();
  const p = parsePrincipal(session);
  if (!p) return unauthorized();
  if (!isPlatformAdmin(p)) return forbidden("Forbidden — khusus platform admin");

  const { id } = await context.params;
  if (!id) {
    return Response.json({ ok: false, error: "Tenant ID wajib diisi" }, { status: 400 });
  }

  const [cfg, approvedKeys] = await Promise.all([
    getAiBotConfig(id),
    getApprovedPersonaTemplates(id),
  ]);
  return Response.json({
    ok: true,
    canSwitch: true,
    activeTemplateKey: cfg?.templateKey ?? null,
    enabledIntegrations: cfg?.enabledIntegrations ?? [],
    approvedTemplateKeys: approvedKeys,
    templates: enrichTemplatesForTenant(id, approvedKeys),
  });
}

export async function PUT(req: Request, context: RouteContext) {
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

  const parsed = approvalSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json(
      { ok: false, error: "Payload tidak valid", issues: parsed.error.issues },
      { status: 400 },
    );
  }

  const template = getPersonaTemplateByKey(parsed.data.templateKey);
  if (!template) {
    return Response.json({ ok: false, error: "Template persona tidak ditemukan" }, { status: 400 });
  }

  try {
    const currentKeys = await getApprovedPersonaTemplates(id);
    const nextSet = new Set(currentKeys.map((k) => k.trim().toLowerCase()));
    if (parsed.data.approved) {
      nextSet.add(template.key.toLowerCase());
    } else {
      nextSet.delete(template.key.toLowerCase());
    }
    const saved = await setApprovedPersonaTemplates(id, Array.from(nextSet));
    return Response.json({
      ok: true,
      approvedTemplateKeys: saved,
      templates: enrichTemplatesForTenant(id, saved),
    });
  } catch (err) {
    if (err instanceof Error && err.message === "TEMPLATE_NOT_FOUND") {
      return Response.json({ ok: false, error: "Template persona tidak ditemukan" }, { status: 400 });
    }
    if (err instanceof Error && err.message === "TENANT_NOT_FOUND") {
      return Response.json({ ok: false, error: "Tenant tidak ditemukan" }, { status: 404 });
    }
    console.error("platform/tenants/[id]/demo-persona PUT:", err);
    return Response.json(
      { ok: false, error: "Gagal memperbarui akses template persona" },
      { status: 500 },
    );
  }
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
    if (err instanceof Error && err.message === "TEMPLATE_NOT_APPROVED") {
      return Response.json(
        { ok: false, error: "Approve akses template eksklusif ini terlebih dahulu untuk tenant ini." },
        { status: 403 },
      );
    }
    console.error("platform/tenants/[id]/demo-persona POST:", err);
    return Response.json({ ok: false, error: "Gagal menerapkan persona demo" }, { status: 500 });
  }
}
