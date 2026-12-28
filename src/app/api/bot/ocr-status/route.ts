import { auth } from "@/lib/auth";
import { getOcrTenantConfig } from "@/lib/ocr/config";
import { checkOcrAccess } from "@/lib/ocr/gate";

export async function GET() {
  const session = await auth();
  if (!session?.user) {
    return Response.json(
      { error: "Unauthorized" },
      { status: 401, headers: { "Cache-Control": "no-store" } },
    );
  }
  const tenantId = session.user.tenantId;
  if (!tenantId) {
    return Response.json(
      { error: "Tenant tidak ditemukan pada session" },
      { status: 403, headers: { "Cache-Control": "no-store" } },
    );
  }

  const [status, cfg] = await Promise.all([
    checkOcrAccess(tenantId),
    getOcrTenantConfig(tenantId),
  ]);
  const wizardCompleted = Boolean(cfg.wizardCompletedAt);

  return Response.json(
    {
      ...status,
      pipelineReady: true,
      configured: wizardCompleted,
      isActive: cfg.isActive,
      wizardCompleted,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
