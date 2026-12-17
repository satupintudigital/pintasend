import { auth } from "@/lib/auth";
import { forbidden, hasPermission, parsePrincipal } from "@/lib/abac";
import { query } from "@/lib/db";
import { queryD1 } from "@/lib/d1";
import { gateway, GatewayError, publicGatewayError } from "@/lib/gateway";
import { getDeviceForTenant } from "@/lib/devices";
import { checkRateLimit, clientIp, rateLimitResponse } from "@/lib/rate-limit";
import { deleteCachedDeviceList } from "@/lib/deviceCache";
import { assertTenantCanOperate } from "@/lib/tenantGate";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  const tenantId = session?.user?.tenantId;
  if (!tenantId) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const principal = parsePrincipal(session);
  if (!principal || !hasPermission(principal, "devices:manage")) {
    return forbidden("Hanya Admin Tenant atau Owner yang dapat logout device");
  }

  const rl = await checkRateLimit(`device-mutate:${tenantId}:${clientIp(req)}`, 20, 60_000);
  if (!rl.allowed) return rateLimitResponse(rl.retryAfterSec);

  const { id } = await params;

  const gate = await assertTenantCanOperate(tenantId);
  if (!gate.ok) {
    return Response.json({ error: gate.error }, { status: 403 });
  }

  const device = await getDeviceForTenant(id, tenantId);
  if (!device) return Response.json({ error: "Device tidak ditemukan" }, { status: 404 });

  try {
    await gateway.logoutSession(device.sessionId);
  } catch (e) {
    if (e instanceof GatewayError && e.status === 404) {
      // Session sudah tidak ada di Gateway — logout idempoten, lanjutkan.
    } else if (e instanceof GatewayError) {
      return Response.json({ error: publicGatewayError(e, "devices logout") }, { status: 502 });
    } else {
      return Response.json({ error: "Gagal logout device" }, { status: 500 });
    }
  }

  await query('UPDATE "Device" SET status = $1, "updatedAt" = now() WHERE id = $2', [
    "disconnected",
    id,
  ]);
  await queryD1('UPDATE "Device" SET status = ?, "updatedAt" = datetime(\'now\') WHERE id = ?', [
    "disconnected",
    id,
  ]);
  await deleteCachedDeviceList(tenantId);
  return Response.json({ ok: true });
}