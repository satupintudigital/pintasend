import { auth } from "@/lib/auth";
import { forbidden, hasPermission, parsePrincipal } from "@/lib/abac";
import { gateway, GatewayError, publicGatewayError } from "@/lib/gateway";
import { getDeviceForTenant } from "@/lib/devices";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  const tenantId = session?.user?.tenantId;
  if (!tenantId) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const principal = parsePrincipal(session);
  if (!principal || !hasPermission(principal, "devices:manage")) {
    return forbidden("Hanya Admin Tenant atau Owner yang dapat melihat QR device");
  }
  const { id } = await params;

  const device = await getDeviceForTenant(id, tenantId);
  if (!device) return Response.json({ error: "Device tidak ditemukan" }, { status: 404 });

  try {
    const qr = await gateway.getQr(device.sessionId);
    return Response.json(qr);
  } catch (e) {
    if (e instanceof GatewayError) {
      // 400 dari Gateway (QR not ready) → return 200 dengan null, bukan error
      if (e.status === 400) {
        return Response.json({ qrCode: null, status: "initializing" }, { status: 200 });
      }
      // 404 = session tidak ditemukan di Gateway
      if (e.status === 404) {
        return Response.json({ error: "Sesi WhatsApp tidak ditemukan" }, { status: 404 });
      }
      // 5xx / timeout → gateway error
      return Response.json({ error: publicGatewayError(e, "devices qr") }, { status: 502 });
    }
    return Response.json({ error: "Gagal mengambil QR" }, { status: 500 });
  }
}
