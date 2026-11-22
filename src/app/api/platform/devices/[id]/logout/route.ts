import { auth } from "@/lib/auth";
import { queryOne } from "@/lib/db";
import { queryD1 } from "@/lib/d1";
import { gateway, GatewayError, publicGatewayError } from "@/lib/gateway";
import { recordAuditFromSession } from "@/lib/audit";
import { isPlatformAdmin, parsePrincipal, unauthorized, forbidden, type SessionLike } from "@/lib/abac";
import { deleteCachedDeviceList } from "@/lib/deviceCache";

function requirePlatformAdmin(session: SessionLike | null): Response | null {
  const p = parsePrincipal(session);
  if (!p) return unauthorized();
  if (!isPlatformAdmin(p)) return forbidden("Forbidden — khusus platform admin");
  return null;
}

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  const denied = requirePlatformAdmin(session);
  if (denied) return denied;

  const { id } = await params;
  const device = await queryOne<{
    id: string;
    label: string;
    tenantId: string;
    sessionId: string;
  }>(
    'SELECT id, label, "tenantId", "sessionId" FROM "Device" WHERE id = $1',
    [id],
  );
  if (!device) return Response.json({ error: "Device tidak ditemukan" }, { status: 404 });

  try {
    await gateway.logoutSession(device.sessionId);
  } catch (e) {
    if (e instanceof GatewayError && e.status === 404) {
      // Session sudah tidak ada di Gateway — logout idempoten, lanjutkan.
    } else if (e instanceof GatewayError) {
      return Response.json({ error: publicGatewayError(e, "platform devices logout") }, { status: 502 });
    } else {
      return Response.json({ error: "Gagal logout device" }, { status: 500 });
    }
  }

  await queryOne(
    'UPDATE "Device" SET status = $1, "updatedAt" = now() WHERE id = $2 RETURNING id',
    ["disconnected", id],
  );
  await queryD1('UPDATE "Device" SET status = ?, "updatedAt" = datetime(\'now\') WHERE id = ?', [
    "disconnected",
    id,
  ]);

  await deleteCachedDeviceList(device.tenantId);

  await recordAuditFromSession(session, {
    tenantId: device.tenantId,
    action: "device.admin_force_logout",
    targetType: "device",
    targetId: id,
    meta: { deviceLabel: device.label },
  });

  return Response.json({ ok: true });
}