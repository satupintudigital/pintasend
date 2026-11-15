import { authenticateConnect } from "@/lib/nalaniagaSso";
import { query } from "@/lib/db";
import { getDeviceForTenant } from "@/lib/devices";
import { openwa, OpenwaError } from "@/lib/openwa";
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
  if (device.status === "created") {
    try {
      const live = await openwa.startSession(device.openwaSessionId);
      await query('UPDATE "Device" SET status = $1, "updatedAt" = now() WHERE id = $2', [
        live.status,
        device.id,
      ]);
    } catch {
      // biarkan getQr di bawah yang menentukan respons
    }
  }

  try {
    const { qrCode, status } = await openwa.getQr(device.openwaSessionId);
    logEvent("info", "connect_qr", requestId, { deviceId: id, status });
    return Response.json({ qrCode, status });
  } catch (e) {
    if (e instanceof OpenwaError) {
      return Response.json({ qrCode: null, status: "initializing" }, { status: 200 });
    }
    return Response.json({ error: "Gagal mengambil QR" }, { status: 500 });
  }
}
