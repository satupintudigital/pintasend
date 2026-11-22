import { authenticateConnect } from "@/lib/nalaniagaSso";
import { query } from "@/lib/db";
import { queryD1 } from "@/lib/d1";
import { getDeviceForTenant } from "@/lib/devices";
import { gateway, GatewayError } from "@/lib/gateway";
import { getRequestId, logEvent } from "@/lib/requestLogger";

// Resolve tenant SSO dari storeId (sama dengan verify) — idempotent.
async function findTenantForClaims(storeId: string): Promise<{ id: string }> {
  const { findOrCreateTenantByNalaniaga } = await import("@/lib/tenantStore");
  return findOrCreateTenantByNalaniaga(storeId, "");
}

// QR pairing device wizard — token-gated (bukan session dashboard).
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const requestId = getRequestId(req);
  const auth = await authenticateConnect(req);
  if (auth instanceof Response) return auth;

  const { id } = await params;
  const tenant = await findTenantForClaims(auth.claims.storeId);
  const device = await getDeviceForTenant(id, tenant.id);
  if (!device) return Response.json({ error: "Device tidak ditemukan" }, { status: 404 });
  // Device lama (dibuat sebelum createDeviceAndStart memanggil startSession)
  // bisa berstatus 'created' tanpa engine pernah di-start → start sekali di sini.
  // Cek live status dari Gateway — session mungkin sudah start (initializing/ready)
  const live = await gateway.getSession(device.sessionId);
  let status = live.status;
  if (status === "created" || status === "disconnected" || status === "failed") {
    // Session belum start / berhenti (QR kedaluwarsa, link ditolak) → start ulang
    try {
      const started = await gateway.startSession(device.sessionId);
      status = started.status;
      await query('UPDATE "Device" SET status = $1, "updatedAt" = now() WHERE id = $2', [
        status,
        device.id,
      ]);
      await queryD1('UPDATE "Device" SET status = ?, "updatedAt" = datetime(\'now\') WHERE id = ?', [
        status,
        device.id,
      ]);
    } catch {
      // biarkan getQr di bawah yang menentukan respons
    }
  }

  try {
    const { qrCode, status } = await gateway.getQr(device.sessionId);
    logEvent("info", "connect_qr", requestId, { deviceId: id, status });
    return Response.json({ qrCode, status });
  } catch (e) {
    if (e instanceof GatewayError) {
      return Response.json({ qrCode: null, status: "initializing" }, { status: 200 });
    }
    return Response.json({ error: "Gagal mengambil QR" }, { status: 500 });
  }
}
