// Penegakan akhir masa demo: putuskan koneksi WhatsApp tenant yang trial-nya
// sudah habis dan sediakan cek murah untuk jalur ingest webhook.
import { query, queryOne } from "@/lib/db";
import { queryD1, queryD1One } from "@/lib/d1";
import { gateway, GatewayError } from "@/lib/gateway";
import { deleteCachedDevice, deleteCachedDeviceList } from "@/lib/deviceCache";

/** true bila tenant punya trialEndsAt yang sudah lewat. */
export async function isTenantTrialExpired(tenantId: string): Promise<boolean> {
  let trialEndsAt: string | null | undefined;
  try {
    const row = await queryD1One<{ trialEndsAt: string | null }>(
      "SELECT trialEndsAt FROM Tenant WHERE id = ?",
      [tenantId],
    );
    if (row) trialEndsAt = row.trialEndsAt ?? null;
  } catch {
    // D1 gagal → coba Neon di bawah.
  }
  if (trialEndsAt === undefined) {
    const row = await queryOne<{ trialEndsAt: string | null }>(
      'SELECT "trialEndsAt" FROM "Tenant" WHERE id = $1',
      [tenantId],
    ).catch(() => undefined);
    trialEndsAt = row?.trialEndsAt ?? null;
  }
  if (!trialEndsAt) return false;
  const end = new Date(trialEndsAt).getTime();
  return Number.isFinite(end) && end <= Date.now();
}

/**
 * Putuskan semua device WhatsApp tenant (logout sesi Gateway) lalu tandai
 * device `disconnected`. Idempotent: device yang sudah `disconnected` dilewati.
 */
export async function stopTenantDevicesForExpiredTrial(tenantId: string): Promise<number> {
  type DevRow = { id: string; sessionId: string; status: string };
  let devices: DevRow[] = [];
  try {
    devices = await queryD1<DevRow>(
      "SELECT id, sessionId, status FROM Device WHERE tenantId = ? AND status != 'disconnected'",
      [tenantId],
    );
  } catch {
    try {
      devices = await query<DevRow>(
        `SELECT id, "sessionId", status FROM "Device" WHERE "tenantId" = $1 AND status != 'disconnected'`,
        [tenantId],
      );
    } catch {
      devices = [];
    }
  }
  if (devices.length === 0) return 0;

  const now = new Date().toISOString();
  for (const d of devices) {
    try {
      await gateway.logoutSession(d.sessionId);
    } catch (e) {
      if (!(e instanceof GatewayError && (e.status === 404 || e.status === 400))) {
        console.error("trialEnforcement: logout session gagal:", d.sessionId, e);
      }
    }
    await query(
      'UPDATE "Device" SET status = $1, "updatedAt" = now() WHERE id = $2',
      ["disconnected", d.id],
    ).catch(() => {});
    await queryD1("UPDATE Device SET status = ?, updatedAt = ? WHERE id = ?", [
      "disconnected",
      now,
      d.id,
    ]).catch(() => {});
    await deleteCachedDevice(tenantId, d.id).catch(() => {});
  }
  await deleteCachedDeviceList(tenantId).catch(() => {});
  return devices.length;
}
