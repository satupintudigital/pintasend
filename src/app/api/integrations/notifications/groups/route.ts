import { executeListGroups } from "@/lib/listGroups";
import { getRequestId } from "@/lib/requestLogger";
import { requireOwnerSession } from "../_auth";

export async function GET(req: Request) {
  const guard = await requireOwnerSession();
  if (!guard.ok) return guard.response;

  const requestId = getRequestId(req);
  const { searchParams } = new URL(req.url);
  const deviceId = (searchParams.get("deviceId") ?? "").trim() || undefined;

  const result = await executeListGroups(
    { deviceId, limit: 50 },
    {
      tenantId: guard.tenantId,
      keyId: `dashboard:${guard.userId}`,
      requestId,
    },
  );

  if (!result.ok) {
    return Response.json(
      { error: result.error },
      {
        status: result.status,
        headers: {
          "x-request-id": requestId,
          ...(result.retryAfterSec ? { "Retry-After": String(result.retryAfterSec) } : {}),
        },
      },
    );
  }

  return Response.json(result.body, {
    status: result.status,
    headers: { "x-request-id": requestId },
  });
}
