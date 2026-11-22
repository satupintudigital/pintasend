import { verifyApiKey } from "@/lib/authStore";
import { listDevicesForTenant, reconcileDeviceStatus } from "@/lib/devices";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET(req: Request) {
  const authHeader = req.headers.get("authorization") || "";
  const raw = authHeader.replace(/^Bearer\s+/i, "").trim();
  if (!raw) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const verified = await verifyApiKey(raw);
  if (!verified) return Response.json({ error: "API key tidak valid" }, { status: 401 });

  const devices = await listDevicesForTenant(verified.tenantId);
  if (!devices.length) {
    return Response.json({ connected: false, status: "disconnected", phone: null, deviceId: null });
  }

  // Cari device terbaru dan rekonsiliasi live status dengan Gateway
  const latest = devices[0];
  const fresh = await reconcileDeviceStatus(latest);
  const isConnected = fresh.status === "ready";

  return Response.json({
    connected: isConnected,
    status: fresh.status,
    phone: fresh.phone,
    deviceId: latest.id,
    label: latest.label,
  });
}
