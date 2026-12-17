import { auth } from "@/lib/auth";
import { forbidden, hasPermission, parsePrincipal } from "@/lib/abac";
import { query } from "@/lib/db";
import { queryD1 } from "@/lib/d1";
import { describeSessionFailure, gateway, GatewayError, publicGatewayError } from "@/lib/gateway";
import {
  cloneDeviceToD1,
  deleteDeviceFromD1,
  ensureDeviceWebhookEvents,
  getDeviceForTenant,
  gatewayRestrictionToJson,
} from "@/lib/devices";
import { checkRateLimit, clientIp, rateLimitResponse } from "@/lib/rate-limit";
import {
  getCachedDevice,
  setCachedDevice,
  deleteCachedDevice,
  deleteCachedDeviceList,
  shouldReconcileWebhook,
} from "@/lib/deviceCache";
import { recordAuditFromSession } from "@/lib/audit";
import { assertTenantCanOperate } from "@/lib/tenantGate";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  const tenantId = session?.user?.tenantId;
  if (!tenantId) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await params;

  // 1. Cache hit → 0 koneksi Neon (polling 2,5 dtk kebanyakan di sini).
  // Cache menyimpan device LENGKAP sehingga shape respons sama dengan cache miss.
  const cached = await getCachedDevice(tenantId, id);
  if (cached) {
    return Response.json({ device: cached });
  }

  // 2. Cache miss → query Neon + Gateway, lalu refresh cache.
  const device = await getDeviceForTenant(id, tenantId);
  if (!device) return Response.json({ error: "Device tidak ditemukan" }, { status: 404 });

  // 2b. Rekonsiliasi webhook Gateway (device lama → ack delivery aktif), dibatasi
  //     cooldown 5 menit & best-effort — tidak boleh menggagalkan polling status.
  try {
    if (await shouldReconcileWebhook(device.id)) {
      const r = await ensureDeviceWebhookEvents(device);
      if (r.error) console.error("devices: webhook reconcile gagal:", r.error);
    }
  } catch (e) {
    console.error("devices: webhook reconcile guard gagal:", e);
  }

  try {
    const owa = await gateway.getSession(device.sessionId);
    const newStatus = owa.status;
    const newPhone = owa.phone ?? device.phone;
    const newRestriction = gatewayRestrictionToJson(owa.restriction);
    await query(
      'UPDATE "Device" SET status = $1, phone = $2, restriction = $3, "updatedAt" = now() WHERE id = $4',
      [newStatus, newPhone, newRestriction, id],
    );
    // Alasan penolakan (mis. QR dipindai nomor berbeda) ikut dikembalikan agar
    // modal pairing bisa menjelaskan sebabnya, bukan hanya "Gagal".
    const lastError = describeSessionFailure(owa.lastError);
    const refreshed = { ...device, status: newStatus, phone: newPhone, restriction: newRestriction, lastError };
    await setCachedDevice(refreshed);
    await cloneDeviceToD1(refreshed).catch((e) =>
      console.error("devices: clone D1 gagal:", e),
    );
    if (newStatus !== device.status) await deleteCachedDeviceList(tenantId);
    return Response.json({ device: refreshed });
  } catch (e) {
    if (e instanceof GatewayError && e.status === 404) {
      // Session sudah dihapus di Gateway → tandai terputus.
      await query('UPDATE "Device" SET status = $1, "updatedAt" = now() WHERE id = $2', [
        "disconnected",
        id,
      ]);
      await queryD1('UPDATE "Device" SET status = ?, "updatedAt" = datetime(\'now\') WHERE id = ?', [
        "disconnected",
        id,
      ]);
      await setCachedDevice({ ...device, status: "disconnected", phone: null });
      await deleteCachedDeviceList(tenantId);
      return Response.json({ device: { ...device, status: "disconnected", phone: null } });
    }
    if (e instanceof GatewayError) {
      return Response.json({ error: publicGatewayError(e, "devices status") }, { status: 502 });
    }
    return Response.json({ error: "Gagal mengambil status device" }, { status: 500 });
  }
}

export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  const tenantId = session?.user?.tenantId;
  if (!tenantId) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const principal = parsePrincipal(session);
  if (!principal || !hasPermission(principal, "devices:manage")) {
    return forbidden("Hanya Admin Tenant atau Owner yang dapat menghapus device");
  }

  // Tenant yang suspended / pending tidak boleh menghapus device.
  const gate = await assertTenantCanOperate(tenantId);
  if (!gate.ok) {
    return Response.json({ error: gate.error }, { status: 403 });
  }

  const rl = await checkRateLimit(`device-mutate:${tenantId}:${clientIp(req)}`, 20, 60_000);
  if (!rl.allowed) return rateLimitResponse(rl.retryAfterSec);

  const { id } = await params;

  const device = await getDeviceForTenant(id, tenantId);
  if (!device) return Response.json({ error: "Device tidak ditemukan" }, { status: 404 });

  // Unregister webhook Gateway dulu (best-effort — baris DB tetap dihapus).
  if (device.webhookId) {
    await gateway.deleteWebhook(device.sessionId, device.webhookId).catch(() => {});
  }
  try {
    await gateway.deleteSession(device.sessionId);
  } catch {
    // Best effort — baris DB tetap dihapus.
  }
  await query('DELETE FROM "Device" WHERE id = $1', [id]);
  await deleteDeviceFromD1(id).catch((e) => console.error("devices: delete D1 gagal:", e));
  await deleteCachedDevice(tenantId, id);
  await deleteCachedDeviceList(tenantId);
  await recordAuditFromSession(session, {
    tenantId,
    action: "device.delete",
    targetType: "device",
    targetId: id,
    meta: { label: device.label },
  });
  return Response.json({ ok: true });
}
