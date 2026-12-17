import { auth } from "@/lib/auth";
import { forbidden, hasPermission, parsePrincipal } from "@/lib/abac";
import { query } from "@/lib/db";
import { queryD1 } from "@/lib/d1";
import { gateway, GatewayError, publicGatewayError } from "@/lib/gateway";
import { ensureDeviceWebhookEvents, getDeviceForTenant } from "@/lib/devices";
import { checkRateLimit, clientIp, rateLimitResponse } from "@/lib/rate-limit";
import { deleteCachedDeviceList } from "@/lib/deviceCache";
import { assertTenantCanOperate } from "@/lib/tenantGate";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth();
  const tenantId = session?.user?.tenantId;
  if (!tenantId) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const principal = parsePrincipal(session);
  if (!principal || !hasPermission(principal, "devices:manage")) {
    return forbidden("Hanya Admin Tenant atau Owner yang dapat menjalankan device");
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

  // Rekonsiliasi webhook (device lama → ack delivery aktif) — best-effort.
  const reconcile = await ensureDeviceWebhookEvents(device);
  if (reconcile.error) console.error("devices start: webhook reconcile gagal:", reconcile.error);

  try {
    // Cek live status dari Gateway dulu — session mungkin sudah start (initializing/ready)
    // jadi tidak perlu panggil startSession lagi (akan error 400 "already started").
    const live = await gateway.getSession(device.sessionId);
    let status = live.status;
    // `failed` = QR kedaluwarsa / link ditolak / engine berhenti. Tanpanya,
    // tombol "Mulai / Hubungkan" hanya mengembalikan status failed tanpa
    // memulai ulang sesi (QR baru tidak pernah terbit).
    if (status === "created" || status === "disconnected" || status === "failed") {
      // Session benar-benar belum start / berhenti → panggil startSession
      const started = await gateway.startSession(device.sessionId);
      status = started.status;
    }
    // Kalau sudah initializing/ready → pakai status live langsung

    await query('UPDATE "Device" SET status = $1, "updatedAt" = now() WHERE id = $2', [
      status,
      id,
    ]);
    await queryD1('UPDATE "Device" SET status = ?, "updatedAt" = datetime(\'now\') WHERE id = ?', [
      status,
      id,
    ]);
    await deleteCachedDeviceList(tenantId);
    return Response.json({ status });
  } catch (e) {
    if (e instanceof GatewayError) {
      console.error("[devices start] GatewayError:", e.status, e.message);
      // 400 dari Gateway (validasi, sudah start, dll) → bukan gateway error
      if (e.status === 400) {
        return Response.json({ error: e.message }, { status: 400 });
      }
      // 404 = session tidak ditemukan di Gateway
      if (e.status === 404) {
        return Response.json({ error: "Sesi WhatsApp tidak ditemukan" }, { status: 404 });
      }
      // 5xx / timeout → gateway error
      return Response.json({ error: publicGatewayError(e, "devices start") }, { status: 502 });
    }
    console.error("[devices start] unexpected error:", e);
    return Response.json({ error: "Gagal memulai device" }, { status: 500 });
  }
}