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
    // Cek live status dari Gateway dulu
    const live = await gateway.getSession(device.sessionId);
    let status = live.status;
    if (status === "created" || status === "disconnected") {
      // Session belum start → panggil startSession
      const owa = await gateway.startSession(device.sessionId);
      status = owa.status ?? "ready";
    }
    // Kalau sudah initializing/ready → restart berarti logout dulu lalu start
    else {
      await gateway.logoutSession(device.sessionId).catch(() => {});
      const owa = await gateway.startSession(device.sessionId);
      status = owa.status ?? "ready";
    }

     await queryOne(
       'UPDATE "Device" SET status = $1, "updatedAt" = now() WHERE id = $2 RETURNING id',
       [status, id],
     );
     await queryD1('UPDATE "Device" SET status = ?, "updatedAt" = datetime(\'now\') WHERE id = ?', [
       status,
       id,
     ]);
 
     await deleteCachedDeviceList(device.tenantId);
 
     await recordAuditFromSession(session, {
       tenantId: device.tenantId,
       action: "device.admin_restart",
       targetType: "device",
       targetId: id,
       meta: { deviceLabel: device.label, status },
     });
 
     return Response.json({ ok: true, status });
   } catch (e) {
     if (e instanceof GatewayError) {
      // 400 dari Gateway (validasi, sudah start, dll) → bukan gateway error
      if (e.status === 400) {
        return Response.json({ error: e.message }, { status: 400 });
      }
      // 404 = session tidak ditemukan di Gateway
      if (e.status === 404) {
        return Response.json({ error: "Sesi WhatsApp tidak ditemukan" }, { status: 404 });
      }
      // 5xx / timeout → gateway error
      return Response.json({ error: publicGatewayError(e, "platform devices restart") }, { status: 502 });
     }
     return Response.json({ error: "Gagal merestart device" }, { status: 500 });
   }
 }
