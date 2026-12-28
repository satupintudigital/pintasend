import { auth } from "@/lib/auth";
import { checkOcrAccess } from "@/lib/ocr/gate";

export async function GET() {
  const session = await auth();
  if (!session?.user) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  const tenantId = session.user.tenantId;
  if (!tenantId) {
    return Response.json({ error: "Tenant tidak ditemukan pada session" }, { status: 403 });
  }

  const status = await checkOcrAccess(tenantId);
  return Response.json({
    ...status,
    pipelineReady: false,
  });
}
