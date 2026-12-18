// Outbox pattern untuk delivery webhook ke client (pola sama dengan outbox
// akuntansi NalaNiaga — lihat NalaNiaga/docs/INTEGRASI.md §3).
//
// Masalah yang dipecahkan: ingest webhook Gateway sebelumnya meneruskan event ke
// URL client SECARA SINKRON, sekali coba, timeout 5 dtk. Client lambat/down →
// event hilang (hanya log). Dengan outbox:
//   1. Ingest menulis baris `WebhookDelivery` (status pending) ke D1
//      (`pintasend-auth`) — fallback Neon bila binding D1 tidak tersedia — cepat,
//      tidak bergantung pada ketersediaan endpoint client.
//   2. Ingest mencoba deliver SEKALI (sinkron, timeout 5 dtk) — latency tetap
//      rendah untuk kasus normal.
//   3. Jika gagal → baris tetap pending dengan `nextAttemptAt` = backoff.
//   4. Worker HTTP on-demand (`workers/webhook-delivery`) mengambil batch pending yang
//      sudah waktunya, deliver ulang, update status. Setelah DELIVERY_MAX_ATTEMPTS
//      gagal → status `failed` (dead-letter, sengaja dipertahankan utk debugging).
//
// Backoff (konsisten akuntansi): attempt 1 immediate → +30s → +5min → dead-letter.

import { query } from "@/lib/db";
import { changesD1, queryD1, queryD1One } from "@/lib/d1";
import { uuidv7 } from "@/lib/uuidv7";
import { isSafeWebhookUrl } from "@/lib/ssrf";

export const DELIVERY_MAX_ATTEMPTS = 3;
export const DELIVERY_TIMEOUT_MS = 5_000;

// Delay sebelum attempt berikutnya, berdasar jumlah attempt yang SUDAH dilakukan.
//   0 (belum pernah) → immediate
//   1 (gagal 1×)     → +30 dtk
//   2 (gagal 2×)     → +5 menit
//   >= 3             → null (habis → dead-letter)
export function nextRetryDelayMs(afterAttempts: number): number | null {
  if (afterAttempts >= DELIVERY_MAX_ATTEMPTS) return null;
  if (afterAttempts === 0) return 0;
  if (afterAttempts === 1) return 30_000;
  return 300_000;
}

export type WebhookDeliveryStatus = "pending" | "delivered" | "failed";

export interface WebhookDeliveryInput {
  tenantId: string;
  webhookId: string;
  event: string;
  /** Snapshot URL client — tidak berubah walau config webhook diubah nanti. */
  url: string;
  /** Envelope JSON yang akan dikirim (body mentah). */
  payload: string;
  /** x-pintasend-signature yang sudah dihitung atas payload. */
  signature: string;
}

export interface WebhookDeliveryRow {
  id: string;
  tenantId: string;
  webhookId: string;
  event: string;
  url: string;
  payload: string;
  signature: string;
  status: WebhookDeliveryStatus;
  attempts: number;
  nextAttemptAt: string | null;
  lastError: string | null;
  lastAttemptAt: string | null;
  createdAt: string;
  updatedAt: string;
}

const DELIVERY_COLUMNS = `id, "tenantId", "webhookId", event, url, payload, signature, status, attempts, "nextAttemptAt", "lastError", "lastAttemptAt", "createdAt", "updatedAt"`;

/** Enqueue delivery baru (status pending, nextAttemptAt = now → siap dicoba). */
export async function enqueueWebhookDelivery(input: WebhookDeliveryInput): Promise<string> {
  const id = uuidv7();
  const now = new Date().toISOString();
  try {
    await queryD1(
      `INSERT INTO "WebhookDelivery" (id, "tenantId", "webhookId", event, url, payload, signature, status, attempts, "nextAttemptAt", "createdAt", "updatedAt") ` +
        "VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', 0, ?, ?, ?)",
      [id, input.tenantId, input.webhookId, input.event, input.url, input.payload, input.signature, now, now, now],
    );
    return id;
  } catch {
    // D1 tidak tersedia (dev lokal / binding belum ada) → jalur Neon lama.
  }
  await query(
    `INSERT INTO "WebhookDelivery" (id, "tenantId", "webhookId", event, url, payload, signature, status, attempts, "nextAttemptAt", "createdAt", "updatedAt") ` +
      "VALUES ($1, $2, $3, $4, $5, $6, $7, 'pending', 0, now(), $8, $8)",
    [id, input.tenantId, input.webhookId, input.event, input.url, input.payload, input.signature, now],
  );
  return id;
}

export interface DeliveryAttempt {
  ok: boolean;
  status: number | null;
  error: string | null;
}

/** Deliver satu payload ke URL client — sinkron, timeout 5 dtk. */
export async function deliverWebhookOnce(
  url: string,
  body: string,
  signature: string,
  event: string,
  fetchImpl: typeof fetch = fetch,
): Promise<DeliveryAttempt> {
  // SSRF guard: tidak boleh mengirim webhook ke alamat internal/link-local/loopback.
  if (!isSafeWebhookUrl(url)) {
    return { ok: false, status: null, error: "URL webhook tidak aman (SSRF guard)" };
  }
  try {
    const res = await fetchImpl(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "User-Agent": "PintaSend-Webhook/1.0",
        "x-pintasend-signature": signature,
        "x-pintasend-event": event,
        "x-pintasend-delivery-at": new Date().toISOString(),
      },
      body,
      signal: AbortSignal.timeout(DELIVERY_TIMEOUT_MS),
    });
    return { ok: res.ok, status: res.status, error: res.ok ? null : `HTTP ${res.status}` };
  } catch (e) {
    return { ok: false, status: null, error: e instanceof Error ? e.message : String(e) };
  }
}

export interface MarkDeliveryInput {
  status: WebhookDeliveryStatus;
  attempts: number;
  nextAttemptAt?: Date | null;
  lastError?: string | null;
}

/** Update status baris delivery (dipakai setelah setiap attempt). */
export async function markWebhookDelivery(id: string, input: MarkDeliveryInput): Promise<void> {
  const nextAttemptAt = input.nextAttemptAt ? input.nextAttemptAt.toISOString() : null;
  const lastError = input.lastError ?? null;
  const now = new Date().toISOString();
  try {
    await changesD1(
      `UPDATE "WebhookDelivery" SET status = ?, attempts = ?, "nextAttemptAt" = ?, "lastError" = ?, "lastAttemptAt" = ?, "updatedAt" = ? WHERE id = ?`,
      [input.status, input.attempts, nextAttemptAt, lastError, now, now, id],
    );
    return;
  } catch {
    // D1 tidak tersedia → jalur Neon lama.
  }
  await query(
    `UPDATE "WebhookDelivery" SET status = $2, attempts = $3, "nextAttemptAt" = $4, "lastError" = $5, "lastAttemptAt" = now(), "updatedAt" = now() WHERE id = $1`,
    [id, input.status, input.attempts, nextAttemptAt, lastError],
  );
}

/** Ambil batch pending yang sudah waktunya — dipakai worker HTTP on-demand. */
export async function claimPendingDeliveries(limit = 10): Promise<WebhookDeliveryRow[]> {
  const now = new Date().toISOString();
  try {
    return await queryD1<WebhookDeliveryRow>(
      `SELECT ${DELIVERY_COLUMNS} FROM "WebhookDelivery" ` +
        "WHERE status = 'pending' AND (\"nextAttemptAt\" IS NULL OR \"nextAttemptAt\" <= ?) " +
        "ORDER BY \"nextAttemptAt\" ASC LIMIT ?",
      [now, limit],
    );
  } catch {
    // D1 tidak tersedia → jalur Neon lama.
  }
  return query<WebhookDeliveryRow>(
    `SELECT ${DELIVERY_COLUMNS} FROM "WebhookDelivery" ` +
      "WHERE status = 'pending' AND (\"nextAttemptAt\" IS NULL OR \"nextAttemptAt\" <= now()) " +
      "ORDER BY \"nextAttemptAt\" ASC NULLS FIRST LIMIT $1",
    [limit],
  );
}

/** Saat webhook tenant dihapus → batalkan delivery pending (jangan kirim ke URL lama). */
export async function cancelPendingDeliveriesForTenant(tenantId: string): Promise<number> {
  try {
    const rows = await queryD1<{ id: string }>(
      'UPDATE "WebhookDelivery" SET status = \'failed\', "lastError" = \'webhook config dihapus\', "updatedAt" = ? ' +
        'WHERE "tenantId" = ? AND status = \'pending\' RETURNING id',
      [new Date().toISOString(), tenantId],
    );
    return rows.length;
  } catch {
    // D1 tidak tersedia → jalur Neon lama.
  }
  const rows = await query<{ id: string }>(
    'UPDATE "WebhookDelivery" SET status = \'failed\', "lastError" = \'webhook config dihapus\', "updatedAt" = now() ' +
      'WHERE "tenantId" = $1 AND status = \'pending\' RETURNING id',
    [tenantId],
  );
  return rows.length;
}

/** Waktu jatuh tempo terdekat baris pending di D1; `undefined` bila D1 tidak tersedia. */
export async function nextPendingDeliveryDueAt(): Promise<string | null | undefined> {
  try {
    const row = await queryD1One<{ next: string | null }>(
      'SELECT MIN("nextAttemptAt") AS next FROM "WebhookDelivery" WHERE status = \'pending\'',
    );
    return row?.next ?? null;
  } catch {
    return undefined;
  }
}
