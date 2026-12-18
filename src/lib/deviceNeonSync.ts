// Antrean KV untuk menunda penulisan Neon Device dari webhook Gateway.
// Gateway menulis D1 lebih dulu (jalur cepat), lalu menaruh patch di KV.
// Cron maintenance memanggil flushDeviceNeonSync() untuk menerapkannya ke Neon
// sehingga request webhook tidak pernah menunggu Neon.

import { getBinding } from "@/lib/cf";
import { kvGetRaw, kvPutRaw } from "@/lib/cache/kv";
import { query } from "@/lib/db";
import { markWorkSignal } from "@/lib/workSignal";

const KEY_PREFIX = "neon:pending:device:";
const KEY_TTL_SECONDS = 3600;

interface PendingDeviceSync {
  status?: string | null;
  phone?: string | null;
  restriction?: string | null;
  hasRestriction?: boolean;
  updatedAt: string;
}

export interface DeviceNeonPatch {
  status?: string | null;
  phone?: string | null;
  restriction?: string | null;
  updatedAt?: string;
}

interface QueueKv {
  list(opts: {
    prefix: string;
  }): Promise<{
    keys: Array<{ name: string }>;
    list_complete?: boolean;
    cursor?: string;
  }>;
  delete(key: string): Promise<void>;
}

function queueKey(deviceId: string): string {
  return `${KEY_PREFIX}${deviceId}`;
}

/** Gabungkan patch ke antrean KV per device dan tandai sinyal worker. Best-effort. */
export async function enqueueDeviceNeonSync(
  deviceId: string,
  patch: DeviceNeonPatch,
): Promise<void> {
  try {
    const key = queueKey(deviceId);
    const raw = await kvGetRaw(key);
    let existing: Partial<PendingDeviceSync> = {};
    if (raw) {
      try {
        existing = JSON.parse(raw) as Partial<PendingDeviceSync>;
      } catch {
        existing = {};
      }
    }

    const restriction = patch.restriction !== undefined ? patch.restriction : existing.restriction;
    const merged: PendingDeviceSync = {
      status: patch.status !== undefined ? patch.status : existing.status,
      phone: patch.phone !== undefined ? patch.phone : existing.phone,
      restriction,
      hasRestriction:
        existing.hasRestriction === true ||
        existing.restriction !== undefined ||
        patch.restriction !== undefined,
      updatedAt: patch.updatedAt ?? existing.updatedAt ?? new Date().toISOString(),
    };

    await kvPutRaw(key, JSON.stringify(merged), KEY_TTL_SECONDS);
    await markWorkSignal("device-sync");
  } catch (err) {
    console.error("enqueueDeviceNeonSync failed:", err);
  }
}

/** Terapkan semua antrean pending ke Neon Device. Kunci gagal dibiarkan untuk retry. */
export async function flushDeviceNeonSync(): Promise<{ flushed: number; hasMore: boolean }> {
  const kv = await getBinding<QueueKv>("PINTSEND_CACHE");
  const listed = await kv.list({ prefix: KEY_PREFIX });
  const keys = listed?.keys ?? [];

  let flushed = 0;
  let failed = 0;

  for (const entry of keys) {
    const kvKey = entry.name;
    const deviceId = kvKey.slice(KEY_PREFIX.length);
    try {
      const raw = await kvGetRaw(kvKey);
      if (!raw) continue;
      const pending = JSON.parse(raw) as PendingDeviceSync;
      if (!pending || typeof pending.updatedAt !== "string") {
        throw new Error("payload antrean device tidak valid");
      }
      const hasRestriction = pending.hasRestriction === true;
      await query(
        'UPDATE "Device" SET status = COALESCE($2, status), phone = COALESCE($3, phone), restriction = CASE WHEN $4 THEN $5 ELSE restriction END, "updatedAt" = $6 WHERE id = $1',
        [
          deviceId,
          pending.status ?? null,
          pending.phone ?? null,
          hasRestriction,
          pending.restriction ?? null,
          pending.updatedAt,
        ],
      );
      await kv.delete(kvKey);
      flushed++;
    } catch (err) {
      failed++;
      console.error("flushDeviceNeonSync failed for", kvKey, err);
    }
  }

  const hasMore = failed > 0 || listed?.list_complete === false;
  return { flushed, hasMore };
}
