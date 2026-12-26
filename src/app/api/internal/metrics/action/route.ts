import { setTenantSuspended } from "@/lib/tenantStore";
import { queryOne } from "@/lib/db";
import { queryD1 } from "@/lib/d1";
import { gateway } from "@/lib/gateway";
import { deleteCachedDeviceList } from "@/lib/deviceCache";

function safeEqual(a: string, b: string): boolean {
  const maxLen = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;
  for (let i = 0; i < maxLen; i += 1) {
    diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  }
  return diff === 0;
}

function authorize(req: Request): Response | null {
  const expected = process.env.PINTASEND_INTERNAL_SECRET || process.env.PORTAL_SERVICE_SECRET;
  if (!expected) return Response.json({ error: "Not found" }, { status: 404 });
  const presented = req.headers.get("X-Portal-Service-Secret") || "";
  if (!presented || !safeEqual(presented, expected)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  return null;
}

export async function POST(req: Request) {
  const denied = authorize(req);
  if (denied) return denied;

  const body = (await req.json().catch(() => null)) as {
    action?: string;
    tenant_id?: string;
    target_id?: string;
  } | null;
  const action = body?.action;

  if (action === "suspend_tenant" || action === "unsuspend_tenant") {
    if (!body?.tenant_id) {
      return Response.json({ error: "tenant_id wajib diisi" }, { status: 400 });
    }
    const suspendedAt = action === "suspend_tenant" ? new Date().toISOString() : null;
    const result = await setTenantSuspended(body.tenant_id, suspendedAt);
    if (!result.updated) {
      return Response.json({ error: "Tenant tidak ditemukan" }, { status: 404 });
    }
    return Response.json({ ok: true, action, tenant_id: body.tenant_id, d1Ok: result.d1Ok });
  }

  if (action === "restart_device" || action === "logout_device") {
    const deviceId = body?.target_id;
    if (!deviceId) {
      return Response.json({ error: "target_id (device id) wajib diisi" }, { status: 400 });
    }
    const device = await queryOne<{ id: string; tenantId: string; sessionId: string }>(
      'SELECT id, "tenantId", "sessionId" FROM "Device" WHERE id = $1',
      [deviceId],
    );
    if (!device) return Response.json({ error: "Device tidak ditemukan" }, { status: 404 });

    let status = "disconnected";
    if (action === "logout_device") {
      await gateway.logoutSession(device.sessionId).catch(() => {});
    } else {
      await gateway.logoutSession(device.sessionId).catch(() => {});
      const owa = await gateway.startSession(device.sessionId);
      status = owa.status ?? "ready";
    }

    const nowIso = new Date().toISOString();
    await queryOne('UPDATE "Device" SET status = $1, "updatedAt" = $2 WHERE id = $3 RETURNING id', [
      status,
      nowIso,
      deviceId,
    ]);
    await queryD1('UPDATE "Device" SET status = ?, "updatedAt" = ? WHERE id = ?', [
      status,
      nowIso,
      deviceId,
    ]);
    await deleteCachedDeviceList(device.tenantId);

    return Response.json({ ok: true, action, device_id: deviceId, status });
  }

  return Response.json({ error: `Action '${action}' tidak didukung` }, { status: 400 });
}
