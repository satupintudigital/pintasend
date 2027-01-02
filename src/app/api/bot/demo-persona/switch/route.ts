import { z } from "zod";
import { auth } from "@/lib/auth";
import { forbidden, parsePrincipal, unauthorized } from "@/lib/abac";
import { canSwitchDemoPersona } from "@/lib/ai/demoPersonaAccess";
import { applyDemoPersonaTemplate } from "@/lib/ai/demoPersonaSwitch";

const switchSchema = z.object({
  templateKey: z.string().min(1),
  seedSampleKb: z.boolean().optional(),
  enableNalaniaga: z.boolean().optional(),
  nalaniagaConfig: z.record(z.string(), z.unknown()).optional(),
});

export async function POST(req: Request) {
  const session = await auth();
  const p = parsePrincipal(session);
  if (!p) return unauthorized();

  if (!p.tenantId || !canSwitchDemoPersona(p, p.tenantId)) {
    return forbidden("Forbidden — khusus akun demo platform atau platform admin");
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
      tenantId: p.tenantId,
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
        { ok: false, error: "Template persona ini memerlukan persetujuan superadmin." },
        { status: 403 },
      );
    }
    console.error("bot/demo-persona/switch POST:", err);
    return Response.json({ ok: false, error: "Gagal menerapkan persona demo" }, { status: 500 });
  }
}
