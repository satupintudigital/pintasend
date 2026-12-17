import { forbidden, hasPermission } from "@/lib/abac";
import { defaultSlaPolicy } from "@/lib/inbox/slaMath";
import { getSlaPolicyRaw, saveSlaPolicy } from "@/lib/inbox/sla";
import { requireInboxPrincipal } from "../_access";

export async function GET() {
  const authResult = await requireInboxPrincipal();
  if (!authResult.ok) return authResult.response;
  const { principal } = authResult;
  try {
    const policy = await getSlaPolicyRaw(principal.tenantId);
    return Response.json({
      ok: true,
      data: policy
        ? {
            id: policy.id,
            name: policy.name,
            firstResponseTargetMin: policy.firstResponseTargetMin,
            resolutionTargetMin: policy.resolutionTargetMin,
            isActive: policy.isActive,
          }
        : { ...defaultSlaPolicy(), name: "Default SLA" },
    });
  } catch (err) {
    console.error("api/inbox/sla GET:", err);
    return Response.json({ error: "Gagal memuat SLA" }, { status: 500 });
  }
}

export async function PUT(req: Request) {
  const authResult = await requireInboxPrincipal();
  if (!authResult.ok) return authResult.response;
  const { principal } = authResult;
  if (!hasPermission(principal, "inbox:manage")) return forbidden();

  const body = (await req.json().catch(() => null)) as {
    name?: unknown;
    firstResponseTargetMin?: unknown;
    resolutionTargetMin?: unknown;
    isActive?: unknown;
  } | null;
  if (!body) return Response.json({ error: "Body harus berupa JSON" }, { status: 400 });

  try {
    const saved = await saveSlaPolicy(principal.tenantId, {
      name: typeof body.name === "string" ? body.name : undefined,
      firstResponseTargetMin:
        body.firstResponseTargetMin !== undefined ? Number(body.firstResponseTargetMin) : undefined,
      resolutionTargetMin:
        body.resolutionTargetMin !== undefined ? Number(body.resolutionTargetMin) : undefined,
      isActive: typeof body.isActive === "boolean" ? body.isActive : undefined,
    });
    return Response.json({ ok: true, data: saved });
  } catch (err) {
    console.error("api/inbox/sla PUT:", err);
    return Response.json({ error: "Gagal menyimpan SLA" }, { status: 500 });
  }
}
