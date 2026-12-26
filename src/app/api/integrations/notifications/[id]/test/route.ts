import { executeNotificationTemplate } from "@/lib/notifications/execute";
import { getNotificationTemplateById } from "@/lib/notifications/store";
import { getRequestId } from "@/lib/requestLogger";
import { requireOwnerSession } from "../../_auth";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const guard = await requireOwnerSession();
  if (!guard.ok) return guard.response;

  const requestId = getRequestId(req);
  const { id } = await context.params;

  const template = await getNotificationTemplateById(guard.tenantId, id);
  if (!template) {
    return Response.json(
      { error: "Template notifikasi tidak ditemukan" },
      { status: 404, headers: { "x-request-id": requestId } },
    );
  }

  const rawText = await req.text();
  let parsed: unknown = {};
  if (rawText.trim().length > 0) {
    try {
      parsed = JSON.parse(rawText);
    } catch {
      return Response.json(
        { error: "Body JSON tidak valid" },
        { status: 400, headers: { "x-request-id": requestId } },
      );
    }
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return Response.json(
      { error: "Body harus berupa objek JSON" },
      { status: 400, headers: { "x-request-id": requestId } },
    );
  }

  const body = parsed as Record<string, unknown>;
  const sampleMap: Record<string, string> = {};
  for (const v of template.variables) {
    if (v.sample) sampleMap[v.key] = v.sample;
  }

  const bodyVars =
    body.vars && typeof body.vars === "object" && !Array.isArray(body.vars)
      ? (body.vars as Record<string, unknown>)
      : {};
  const vars = { ...sampleMap, ...bodyVars };

  const result = await executeNotificationTemplate(
    template,
    {
      vars,
      to: typeof body.to === "string" ? body.to : undefined,
      deviceId: typeof body.deviceId === "string" ? body.deviceId : undefined,
      allowTargetOverride: true,
    },
    {
      tenantId: guard.tenantId,
      keyId: `dashboard:${guard.userId}`,
      requestId,
    },
  );

  if (!result.ok) {
    return Response.json(
      {
        error: result.error,
        ...(result.missingVars ? { missingVars: result.missingVars } : {}),
      },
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
