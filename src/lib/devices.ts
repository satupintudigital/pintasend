import { query, queryOne } from "@/lib/db";
import { queryD1, queryD1One } from "@/lib/d1";
import { cacheKeys, readCached } from "./cache";
import { uuidv7 } from "@/lib/uuidv7";
import { gateway, gatewayWebhookSecret, GATEWAY_WEBHOOK_EVENTS } from "@/lib/gateway";
import { getGatewayService } from "@/lib/gateway/router";
import type { GatewayService } from "@/lib/gateway/contract";
import { seedTemplatesForSession } from "@/lib/templates";
import { createTemplateSyncDb, enqueueActiveTemplateSyncForDevice } from "@/lib/templateSync";
import { deleteCachedDevice, deleteCachedDeviceList } from "@/lib/deviceCache";

export interface DeviceRow {
  id: string;
  tenantId: string;
  label: string;
  sessionId: string;
  webhookId: string | null;
  phone: string | null;
  restriction: string | null;
  status: string;
  backend?: string;
  createdAt: string;
  updatedAt: string;
}

const DEVICE_COLUMNS = `id, "tenantId", label, "sessionId", "webhookId", phone, restriction, status, backend, "createdAt", "updatedAt"`;

// Cached (logical 5s, KV safety 60s) — /v1/devices/status heavy path.
export async function listDevicesForTenant(tenantId: string): Promise<DeviceRow[]> {
  return readCached<DeviceRow[]>({
    key: cacheKeys.deviceList(tenantId),
    ttlSeconds: 5,
    fromD1: async () => {
      try {
        const rows = await queryD1<DeviceRow>(
          `SELECT ${DEVICE_COLUMNS} FROM Device WHERE tenantId = ? ORDER BY createdAt DESC`,
          [tenantId],
        );
        // "[]" dari replica D1 BUKAN bukti tenant tidak punya device (clone bisa
        // gagal / tertinggal) → treat sebagai miss supaya Neon (SSOT) yang
        // memutuskan. Kalau [] diteruskan, readCached menganggap D1 final dan
        // fallback Neon mati → daftar device kosong padahal ada di Neon.
        return rows.length ? rows : undefined;
      } catch {
        return undefined;
      }
    },
    fromNeon: async () => {
      const rows = await query<DeviceRow>(
        `SELECT ${DEVICE_COLUMNS} FROM "Device" WHERE "tenantId" = $1 ORDER BY "createdAt" DESC`,
        [tenantId],
      ).catch(() => null);
      // null = query gagal → miss (jangan di-cache); [] = memang kosong → cacheable.
      return rows ?? undefined;
    },
  }).then((v) => (v ?? []));
}

export async function getDeviceForTenant(
  deviceId: string,
  tenantId: string,
): Promise<DeviceRow | undefined> {
  return queryOne<DeviceRow>(
    `SELECT ${DEVICE_COLUMNS} FROM "Device" WHERE id = $1 AND "tenantId" = $2`,
    [deviceId, tenantId],
  );
}

export interface ReadyDeviceRow {
  id: string;
  label: string;
  sessionId: string;
  status: string;
  backend?: string;
}

/**
 * Resolve ready device untuk tenant — baca D1 (edge path),
 * jika D1 miss / stale → fallback ke Neon (source of truth) lalu auto-repair D1.
 * Jika device ditemukan tapi status bukan "ready", coba rekonsiliasi live dengan Gateway
 * untuk menangani kasus DB tertinggal (webhook belum sampai / replikasi D1 tertunda).
 */
export async function resolveReadyDeviceForTenant(
  tenantId: string,
  deviceId?: string,
): Promise<ReadyDeviceRow | undefined> {
  let row: ReadyDeviceRow | undefined;

  // 1. Cari device dengan status "ready" di D1
  try {
    if (deviceId) {
      row = await queryD1One<ReadyDeviceRow>(
        "SELECT id, label, sessionId, status FROM Device WHERE id = ? AND tenantId = ? AND status = 'ready'",
        [deviceId, tenantId],
      );
    } else {
      row = await queryD1One<ReadyDeviceRow>(
        "SELECT id, label, sessionId, status FROM Device WHERE tenantId = ? AND status = 'ready' ORDER BY updatedAt DESC LIMIT 1",
        [tenantId],
      );
    }
  } catch {
    row = undefined;
  }

  // 2. Fallback ke Neon jika D1 miss/stale
  if (!row) {
    let neonDevice: DeviceRow | undefined;
    try {
      neonDevice = deviceId
        ? await queryOne<DeviceRow>(
            `SELECT ${DEVICE_COLUMNS} FROM "Device" WHERE id = $1 AND "tenantId" = $2 AND status = 'ready'`,
            [deviceId, tenantId],
          )
        : await queryOne<DeviceRow>(
            `SELECT ${DEVICE_COLUMNS} FROM "Device" WHERE "tenantId" = $1 AND status = 'ready' ORDER BY "updatedAt" DESC LIMIT 1`,
            [tenantId],
          );
    } catch {
      neonDevice = undefined;
    }
    if (neonDevice) {
      row = {
        id: neonDevice.id,
        label: neonDevice.label,
        sessionId: neonDevice.sessionId,
        status: neonDevice.status,
      };

      // Auto-repair D1 replika
      cloneDeviceToD1(neonDevice).catch((e) =>
        console.error("resolveReadyDeviceForTenant: auto-repair D1 gagal:", e),
      );
    }
  }

  // 3. Jika masih tidak ada device "ready", coba cari device tanpa filter status
  //    lalu rekonsiliasi live dengan Gateway (handle DB tertinggal).
  if (!row) {
    let fallbackDevice: DeviceRow | undefined;
    try {
      fallbackDevice = deviceId
        ? await queryOne<DeviceRow>(
            `SELECT ${DEVICE_COLUMNS} FROM "Device" WHERE id = $1 AND "tenantId" = $2`,
            [deviceId, tenantId],
          )
        : await queryOne<DeviceRow>(
            `SELECT ${DEVICE_COLUMNS} FROM "Device" WHERE "tenantId" = $1 ORDER BY "updatedAt" DESC LIMIT 1`,
            [tenantId],
          );
    } catch {
      fallbackDevice = undefined;
    }

    if (fallbackDevice) {
      // Rekonsiliasi live status dengan Gateway
      const { status: liveStatus, phone } = await reconcileDeviceStatus(fallbackDevice);
      if (liveStatus === "ready") {
        row = {
          id: fallbackDevice.id,
          label: fallbackDevice.label,
          sessionId: fallbackDevice.sessionId,
          status: liveStatus,
        };
        // cloneDeviceToD1 sudah dipanggil di dalam reconcileDeviceStatus
      }
    }
  }

  return row;
}

// URL ingest webhook PintaSend — didaftarkan ke Gateway per session.
function gatewayWebhookUrl(): string {
  const base = process.env.PINTSEND_PUBLIC_BASE_URL ?? "https://pintasend.satupintudigital.co.id";
  return `${base}/api/webhooks/gateway`;
}

/**
 * Buat device: create session Gateway → daftar webhook (message.received,
 * session.status) → INSERT Device (Neon) → clone D1 → invalidasi cache.
 * Gagal di tengah → bersihkan session/webhook Gateway (hindari orphan).
 * Dipakai route /api/devices (dashboard) & /api/connect/device (wizard SSO).
 */
export async function createDeviceAndStart(
  label: string,
  tenantId: string,
  backend: "openwa" | "gowa" = "openwa",
): Promise<{ id: string; sessionId: string; status: string }> {
  const deviceId = uuidv7();
  const sessionName = `pintasend-${deviceId.replace(/-/g, "").slice(0, 12)}`;
  const svc: GatewayService = getGatewayService(backend);

  const created = await svc.createSession(sessionName);
  const sessionId = created.id;

  // Start engine session — createSession SAJA tidak me-load engine (sejak Gateway
  // v0.23), sehingga QR pairing tidak pernah tersedia. Pola sama dengan dashboard
  // (POST /api/devices/:id/start). Gagal start → bersihkan session, lempar error.
  let startedStatus: string;
  try {
    const started = await svc.startSession(sessionId);
    startedStatus = started.status;
  } catch (startErr) {
    await svc.deleteSession(sessionId).catch(() => {});
    throw startErr;
  }

  // Bersihkan session Gateway & device lama milik tenant ini yang tidak aktif / bukan ready
  try {
    const existing = await listDevicesForTenant(tenantId);
    for (const oldDev of existing) {
      if (oldDev.status !== "ready") {
        if (oldDev.webhookId) {
          await svc.deleteWebhook(oldDev.sessionId, oldDev.webhookId).catch(() => {});
        }
        await svc.deleteSession(oldDev.sessionId).catch(() => {});
        await query('DELETE FROM "Device" WHERE id = $1', [oldDev.id]).catch(() => {});
        await queryD1("DELETE FROM Device WHERE id = ?", [oldDev.id]).catch(() => {});
      }
    }
    await deleteCachedDeviceList(tenantId).catch(() => {});
  } catch (cleanErr) {
    console.error("devices: cleanup old sessions gagal:", cleanErr);
  }

  // Seed template standar NalaNiaga (OpenWA only; GOWA dirender di lapis PintaSend).
  if (backend === "openwa") {
    await seedTemplatesForSession(sessionId).catch((e) =>
      console.error(`devices: seed template session ${sessionId} gagal:`, String(e)),
    );
  }

  let webhookId: string | null = null;
  if (backend === "openwa") {
    try {
      const wh = await svc.registerWebhook(sessionId, {
        url: gatewayWebhookUrl(),
        events: [...GATEWAY_WEBHOOK_EVENTS],
        secret: await gatewayWebhookSecret(sessionId),
        retryCount: 3,
      });
      webhookId = wh.id;
    } catch (whErr) {
      console.error("devices: register webhook OpenWA gagal (akan direkonsiliasi otomatis):", whErr);
    }
  } else {
    // GOWA: webhook di-set per device saat create/PATCH, tidak ada endpoint register terpisah.
    // Webhook URL sudah dikonfigurasi di GOWA via env WHATSAPP_WEBHOOK saat container start.
    webhookId = sessionId; // pakai sessionId sebagai identificator webhook di GOWA
  }

  const now = new Date().toISOString();
  try {
    await query(
      'INSERT INTO "Device" (id, "tenantId", label, "sessionId", "webhookId", status, backend, "createdAt", "updatedAt") ' +
        "VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $8)",
      [deviceId, tenantId, label, sessionId, webhookId, startedStatus, backend, now],
    );
  } catch (dbErr) {
    if (webhookId) await svc.deleteWebhook(sessionId, webhookId).catch(() => {});
    await svc.deleteSession(sessionId).catch(() => {});
    throw dbErr;
  }

  // Canonical templates are owned by NalaNiaga and may already exist for this
  // tenant. Queue them after the device row exists; a transient DB failure is
  // deliberately best-effort because the on-demand worker can retry later.
  await enqueueActiveTemplateSyncForDevice(createTemplateSyncDb(), { tenantId, deviceId }).catch((e) =>
    console.error("devices: enqueue canonical templates gagal:", e),
  );

  await cloneDeviceToD1({
    id: deviceId,
    tenantId,
    label,
    sessionId,
    webhookId,
    phone: null,
    restriction: null,
    status: startedStatus,
    backend,
    createdAt: now,
    updatedAt: now,
  }).catch((e) => console.error("devices: clone D1 gagal:", e));
  await deleteCachedDeviceList(tenantId);
  return { id: deviceId, sessionId, status: startedStatus };
}

/** Lookup device by Gateway session id (Neon) — fallback ingest saat D1 miss. */
// Cached (4s) — webhook ingest fallback; fromNeon seeds D1.
export async function getDeviceBySessionId(
  sessionId: string,
): Promise<DeviceRow | undefined> {
  const res = await readCached<DeviceRow | { found: false }>({
    key: cacheKeys.deviceBySession(sessionId),
    ttlSeconds: 4,
    fromD1: async () => {
      try {
        const r = await queryD1One<DeviceRow>(
          `SELECT ${DEVICE_COLUMNS} FROM Device WHERE sessionId = ?`,
          [sessionId],
        );
        // D1 miss = replica tertinggal, bukan bukti absensi → undefined supaya
        // readCached jatuh ke Neon. Sentinel {found:false} HANYA boleh datang dari
        // Neon (absensi final); kalau D1 yang melemparnya, fallback Neon mati dan
        // device yang belum ter-clone salah dilabeli "unknown session" sehingga
        // event webhook-nya dibuang.
        return r ?? undefined;
      } catch {
        return undefined;
      }
    },
    fromNeon: async () => {
      const r = await queryOne<DeviceRow>(
        `SELECT ${DEVICE_COLUMNS} FROM "Device" WHERE "sessionId" = $1`,
        [sessionId],
      ).catch(() => undefined);
      return r ? r : { found: false };
    },
  });
  if (!res || (res as { found: false }).found === false) return undefined;
  return res as DeviceRow;
}

// ── Rekonsiliasi status live Gateway → Neon ─────────────────────────────────
// Webhook `session.status` hanya menulis D1, dan polling dashboard hanya jalan
// saat halaman terbuka — wizard SSO tidak melakukan keduanya. Akibatnya DB Neon
// bisa tertinggal di `initializing` padahal session sudah `ready`, atau sebaliknya:
// DB Neon masih tertinggal `ready` padahal user sudah logout WhatsApp di ponsel.
// Fungsi ini baca live → tulis Neon (+D1 bila beda) → kembalikan nilai segar;
// Gateway offline / 404 → status "disconnected".
export async function reconcileDeviceStatus(
  device: DeviceRow,
): Promise<{ status: string; phone: string | null; lastError: string | null }> {
  let status = device.status;
  let phone = device.phone;
  let lastError: string | null = null;
  try {
    const live = await gateway.getSession(device.sessionId);
    status = live.status;
    phone = live.phone ?? phone;
    lastError = live.lastError ?? null;
  } catch {
    status = "disconnected";
    phone = null;
  }

  // Jika live Gateway melaporkan status selain "ready" (mis. initializing, created, disconnected),
  // pastikan status tidak dianggap ready.
  if (status !== "ready" && device.status === "ready") {
    status = "disconnected";
  }

  if (status === device.status && phone === device.phone) return { status, phone, lastError };

  const now = new Date().toISOString();
  try {
    await query(
      'UPDATE "Device" SET status = $1, phone = $2, "updatedAt" = $3 WHERE id = $4',
      [status, phone, now, device.id],
    );
    await queryD1("UPDATE Device SET status = ?, phone = ?, updatedAt = ? WHERE id = ?", [
      status,
      phone,
      now,
      device.id,
    ]).catch((e) => console.error("devices: clone D1 status gagal:", e));
    await deleteCachedDevice(device.tenantId, device.id).catch(() => {});
    await deleteCachedDeviceList(device.tenantId).catch(() => {});
  } catch (e) {
    console.error("devices: rekonsiliasi status Neon gagal:", e);
  }
  return { status, phone, lastError };
}

// ── Rekonsiliasi webhook Gateway (device lama → ack delivery aktif) ───────────
// Device yang dibuat SEBELUM event message.ack/message.failed/message.edited
// ditambahkan didaftarkan ke Gateway hanya dengan { message.received,
// session.status }, sehingga Gateway belum mengirim ack → pelacakan status kirim
// (sent → delivered → read) tidak jalan. Fungsi ini memastikan webhook PintaSend
// memuat SELURUH GATEWAY_WEBHOOK_EVENTS. Idempoten & best-effort (error ditangkap
// internal → tidak pernah melempar ke pemanggil polling/start):
//   - list webhook session → cari milik PintaSend (by webhookId, fallback URL).
//   - events sudah superset & URL cocok → no-op.
//   - events kurang / URL berubah → PUT update (url + events + secret + retry).
//   - tidak ditemukan → POST register baru & simpan webhookId.

export interface WebhookReconcileResult {
  changed: boolean;
  error?: string;
}

export async function ensureDeviceWebhookEvents(
  device: Pick<DeviceRow, "id" | "sessionId" | "webhookId">,
): Promise<WebhookReconcileResult> {
  const desired = [...GATEWAY_WEBHOOK_EVENTS];
  const url = gatewayWebhookUrl();
  try {
    const secret = await gatewayWebhookSecret(device.sessionId);
    const existing = await gateway.listWebhooks(device.sessionId);

    // Cari webhook milik PintaSend: id tersimpan dulu, fallback cocokkan URL.
    let wh = existing.find((w) => w.id === device.webhookId);
    if (!wh) wh = existing.find((w) => w.url === url);

    if (wh) {
      const current = Array.isArray(wh.events) ? wh.events : [];
      const missing = desired.filter((e) => !current.includes(e));
      const urlDrift = wh.url !== url;
      if (missing.length === 0 && !urlDrift) return { changed: false };

      await gateway.updateWebhook(device.sessionId, wh.id, {
        url,
        events: desired,
        secret,
        retryCount: 3,
      });
      // Bila id tersimpan basi (cocok via URL) → perbaiki pointer DB.
      if (wh.id !== device.webhookId) {
        await query('UPDATE "Device" SET "webhookId" = $1, "updatedAt" = now() WHERE id = $2', [
          wh.id,
          device.id,
        ]);
      }
      return { changed: true };
    }

    // Tidak ada webhook PintaSend → register baru & simpan id.
    const created = await gateway.registerWebhook(device.sessionId, {
      url,
      events: desired,
      secret,
      retryCount: 3,
    });
    await query('UPDATE "Device" SET "webhookId" = $1, "updatedAt" = now() WHERE id = $2', [
      created.id,
      device.id,
    ]);
    return { changed: true };
  } catch (e) {
    return { changed: false, error: e instanceof Error ? e.message : String(e) };
  }
}

// ── Replika D1 (write-through, sama pola authStore) ──────────────────────────
// D1 dipakai jalur baca cepat: ingest webhook (sessionId → device) dan
// dashboard. Gagal clone → log; konsistensi dikembalikan oleh d1-resync job.

export async function cloneDeviceToD1(d: DeviceRow): Promise<void> {
  await queryD1(
    "INSERT OR REPLACE INTO Device (id, tenantId, label, sessionId, webhookId, phone, restriction, status, backend, createdAt, updatedAt) " +
      "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    [
      d.id,
      d.tenantId,
      d.label,
      d.sessionId,
      d.webhookId,
      d.phone,
      d.restriction,
      d.status,
      d.backend,
      d.createdAt,
      d.updatedAt,
    ],
  );
}

// ── Pembatasan akun (session.restriction) ────────────────────────────────────
// Gateway mengirim `session.restriction` (dan menyertakan `restriction` di respons
// GET /api/sessions/:id) dengan bentuk { kind, code, expiresAt } — kind:
// reachout_timelock | tos_block | proxy_block. Disimpan sebagai JSON string
// (null = tidak ada). Helper menormalisasi berbagai bentuk payload.

export interface DeviceRestriction {
  kind: string;
  code: string;
  expiresAt: string | null;
}

/** Normalisasi payload Gateway → JSON string (null = tidak ada restriction). */
export function gatewayRestrictionToJson(raw: unknown): string | null {
  let obj = raw;
  if (obj && typeof obj === "object" && !Array.isArray(obj)) {
    const inner = (obj as Record<string, unknown>).restriction;
    if (inner && typeof inner === "object" && !Array.isArray(inner)) obj = inner;
  }
  if (obj && typeof obj === "object" && !Array.isArray(obj)) {
    const o = obj as Record<string, unknown>;
    const kind = typeof o.kind === "string" ? o.kind : "";
    if (kind) {
      return JSON.stringify({
        kind,
        code: typeof o.code === "string" ? o.code : "",
        expiresAt: typeof o.expiresAt === "string" ? o.expiresAt : null,
      });
    }
  }
  return null;
}

/** Parse JSON string restriction → objek (null = tidak ada / korup). */
export function restrictionFromJson(raw: string | null): DeviceRestriction | null {
  if (!raw) return null;
  try {
    const obj: unknown = JSON.parse(raw);
    if (obj && typeof obj === "object" && !Array.isArray(obj)) {
      const o = obj as Record<string, unknown>;
      if (typeof o.kind === "string") {
        return {
          kind: o.kind,
          code: typeof o.code === "string" ? o.code : "",
          expiresAt: typeof o.expiresAt === "string" ? o.expiresAt : null,
        };
      }
    }
  } catch {
    /* korup → null */
  }
  return null;
}

export async function deleteDeviceFromD1(id: string): Promise<void> {
  await queryD1("DELETE FROM Device WHERE id = ?", [id]);
}
