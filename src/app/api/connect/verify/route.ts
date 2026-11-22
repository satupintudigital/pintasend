import { authenticateConnect } from "@/lib/nalaniagaSso";
import { findOrCreateTenantByNalaniaga } from "@/lib/tenantStore";
import { listDevicesForTenant, reconcileDeviceStatus } from "@/lib/devices";
import { checkRateLimit, clientIp } from "@/lib/rate-limit";
import { getRequestId, logEvent } from "@/lib/requestLogger";

// Langkah 1 wizard SSO NalaNiaga → PintaSend. Token JWT di body; endpoint publik
// tapi token-gated + rate limit per IP (bukan session dashboard).
export async function POST(req: Request) {
  const requestId = getRequestId(req);
  const rl = await checkRateLimit(`connect-verify:${clientIp(req)}`, 10, 60_000);
  if (!rl.allowed) {
    return Response.json(
      { error: "Terlalu banyak permintaan" },
      { status: 429, headers: { "retry-after": String(rl.retryAfterSec) } },
    );
  }

  const auth = await authenticateConnect(req);
  if (auth instanceof Response) return auth;

  const tenant = await findOrCreateTenantByNalaniaga(auth.claims.storeId, auth.claims.storeName);
  const devices = await listDevicesForTenant(tenant.id);
  // Segarkan status dari Gateway utk device belum ready — user yang sudah pernah
  // scan (session ready di Gateway) langsung dianggap tersambung tanpa buat
  // device baru / scan ulang. Baca-only utk yang sudah ready.
  let deviceReady: { id: string; label: string; phone: string | null; status: string } | null = null;
  for (const d of devices) {
    if (deviceReady) break;
    const { status, phone } =
      await reconcileDeviceStatus(d);
    if (status === "ready") deviceReady = { id: d.id, label: d.label, phone, status };
  }

  logEvent("info", "connect_verify", requestId, { storeId: auth.claims.storeId, tenantId: tenant.id });
  return Response.json({
    ok: true,
    storeName: auth.claims.storeName,
    tenantId: tenant.id,
    returnUrl: auth.claims.returnUrl || null,
    deviceReady: deviceReady
      ? { id: deviceReady.id, label: deviceReady.label, phone: deviceReady.phone, status: deviceReady.status }
      : null,
  });
}
