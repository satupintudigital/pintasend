import { forbidden, hasPermission } from "@/lib/abac";
import {
  getBusinessHoursRaw,
  normalizeSchedule,
  saveBusinessHours,
} from "@/lib/inbox/businessHours";
import { requireInboxPrincipal } from "../_access";

export async function GET() {
  const authResult = await requireInboxPrincipal();
  if (!authResult.ok) return authResult.response;
  const { principal } = authResult;
  if (!hasPermission(principal, "inbox:manage")) return forbidden();
  try {
    const cfg = await getBusinessHoursRaw(principal.tenantId);
    return Response.json({ ok: true, data: cfg });
  } catch (err) {
    console.error("api/inbox/business-hours GET:", err);
    return Response.json({ error: "Gagal memuat jam kerja" }, { status: 500 });
  }
}

export async function PUT(req: Request) {
  const authResult = await requireInboxPrincipal();
  if (!authResult.ok) return authResult.response;
  const { principal } = authResult;
  if (!hasPermission(principal, "inbox:manage")) return forbidden();

  const body = (await req.json().catch(() => null)) as {
    timezone?: unknown;
    schedule?: unknown;
    greetingMessage?: unknown;
    offHoursMessage?: unknown;
    isEnabled?: unknown;
  } | null;
  if (!body) return Response.json({ error: "Body harus berupa JSON" }, { status: 400 });

  try {
    const cfg = await saveBusinessHours(principal.tenantId, {
      timezone: typeof body.timezone === "string" ? body.timezone : undefined,
      schedule: body.schedule !== undefined ? normalizeSchedule(body.schedule) : undefined,
      greetingMessage: typeof body.greetingMessage === "string" ? body.greetingMessage : undefined,
      offHoursMessage: typeof body.offHoursMessage === "string" ? body.offHoursMessage : undefined,
      isEnabled: typeof body.isEnabled === "boolean" ? body.isEnabled : undefined,
    });
    return Response.json({ ok: true, data: cfg });
  } catch (err) {
    console.error("api/inbox/business-hours PUT:", err);
    return Response.json({ error: "Gagal menyimpan jam kerja" }, { status: 500 });
  }
}
