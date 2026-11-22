import { authenticateConnect } from "@/lib/nalaniagaSso";
import { getDeviceForTenant, reconcileDeviceStatus } from "@/lib/devices";
import { describeSessionFailure } from "@/lib/gateway";
import { getRequestId, logEvent } from "@/lib/requestLogger";

async function findTenantForClaims(storeId: string): Promise<{ id: string }> {
  const { findOrCreateTenantByNalaniaga } = await import("@/lib/tenantStore");
  return findOrCreateTenantByNalaniaga(storeId, "");
}

// Poll status device wizard — token-gated.
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const requestId = getRequestId(req);
  const auth = await authenticateConnect(req);
  if (auth instanceof Response) return auth;

  const { id } = await params;
  const tenant = await findTenantForClaims(auth.claims.storeId);
  const device = await getDeviceForTenant(id, tenant.id);
  if (!device) return Response.json({ error: "Device tidak ditemukan" }, { status: 404 });

  // Live dari Gateway + tulis balik ke Neon bila berubah (wizard tidak dipolling
  // dashboard, jadi tanpa ini DB bisa tertinggal di 'initializing').
  const { status, phone, lastError } = await reconcileDeviceStatus(device);
  logEvent("info", "connect_status", requestId, { deviceId: id, status });
  // Alasan penolakan (mis. nomor QR berbeda) diteruskan agar wizard bisa
  // menampilkan sebab kegagalan, bukan berputar sampai timeout.
  return Response.json({ status, phone, lastError: describeSessionFailure(lastError) });
}
