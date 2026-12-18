// Webhook delivery worker (pola workers/d1-resync: standalone, deploy terpisah).
//
// Tujuan: menuntaskan retry delivery webhook ke client setelah attempt pertama
// di ingest (src/app/api/webhooks/gateway/route.ts) gagal. Backoff & status
// konsisten dengan src/lib/webhookDelivery.ts:
//   attempt 1 (immediate, di ingest) → +30s → +5min → failed (dead-letter).
//
// Alur per tick:
//   1. Claim batch pending (status='pending' AND nextAttemptAt <= now) LIMIT 10
//      dari D1 `PINTSEND_AUTH_DB` bila binding tersedia, else Neon.
//   2. Deliver tiap baris (POST, timeout 5 dtk, header x-pintasend-signature).
//   3. Sukses → status='delivered'. Gagal → attempts+1; jika attempts >= 3 →
//      status='failed' (dead-letter, baris dipertahankan utk debugging);
//      else nextAttemptAt = now + backoff(attempts baru).
//   4. Satu baris error tidak menghentikan batch (per-baris try/catch).
//
// Trigger:
//   - Cron tiap menit: hanya membaca sinyal KV `work:webhook-delivery` dulu;
//     tanpa sinyal / belum waktunya, worker keluar TANPA connect D1/Neon.
//     Sinyal ditulis app saat retry dijadwalkan dan oleh campaign worker saat
//     event `campaign.completed` masuk outbox.
//   - HTTP POST manual: ?token=<DELIVERY_TOKEN> (on-demand / testing).
//
// Binding: PINTSEND_AUTH_DB (D1, jalur utama) atau DATABASE_URL (Neon, fallback),
// DELIVERY_TOKEN (proteksi trigger manual).
import { Client } from "@neondatabase/serverless";
import {
  WORK_KEYS,
  applyWorkSignal,
  isWorkSignalDue,
  markWorkIdle,
  readWorkSignalState,
} from "../shared/work.js";

const MAX_ATTEMPTS = 3;
const BATCH_LIMIT = 10;
const TIMEOUT_MS = 5_000;
const BACKOFF_AFTER_ATTEMPT_MS = [30_000, 300_000]; // setelah attempt 1 → 30s; attempt 2 → 5m

function backoffMs(afterAttempts) {
  if (afterAttempts >= MAX_ATTEMPTS) return null; // habis → dead-letter
  if (afterAttempts <= 0) return 0;
  return BACKOFF_AFTER_ATTEMPT_MS[Math.min(afterAttempts, BACKOFF_AFTER_ATTEMPT_MS.length) - 1] ?? 300_000;
}

// SSRF guard untuk worker delivery — blokir URL internal/link-local/loopback.
function isSafeUrl(url) {
  try {
    const u = new URL(url);
    if (u.protocol !== "http:" && u.protocol !== "https:") return false;
    if (u.username || u.password) return false;
    const host = u.hostname.toLowerCase();
    const internal = ["localhost", ".localhost", ".local", ".internal", ".lan", ".home", ".localdomain", ".invalid", ".test", ".example"];
    if (internal.some((s) => host.endsWith(s))) return false;
    const h = host.replace(/^\[|\]$/g, "");
    if (h.includes(":")) {
      if (h === "::" || h === "::1") return false;
      if (h.startsWith("fc") || h.startsWith("fd")) return false;
      if (/^fe[89ab]/.test(h)) return false;
      return false;
    }
    const parts = h.split(".").map(Number);
    if (parts.length !== 4 || parts.some((p) => Number.isNaN(p) || p < 0 || p > 255)) return false;
    const [a, b] = parts;
    return !(
      a === 10 ||
      a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127) ||
      a >= 224
    );
  } catch {
    return false;
  }
}

async function deliverOnce(url, body, signature, event) {
  // SSRF guard: tidak boleh mengirim webhook ke alamat internal.
  if (!isSafeUrl(url)) {
    return { ok: false, status: null, error: "URL webhook tidak aman (SSRF guard)" };
  }
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "User-Agent": "PintaSend-Webhook/1.0",
        "x-pintasend-signature": signature,
        "x-pintasend-event": event,
        "x-pintasend-delivery-at": new Date().toISOString(),
      },
      body,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    return { ok: res.ok, status: res.status, error: res.ok ? null : `HTTP ${res.status}` };
  } catch (e) {
    return { ok: false, status: null, error: e?.message ?? String(e) };
  }
}

const worker = {
  // Delivery worker sengaja on-demand agar Neon dapat scale-to-zero.
  async fetch(request, env) {
    try {
      if (request.method !== "POST") {
        return Response.json({ ok: false, error: "Method not allowed" }, { status: 405 });
      }
      const url = new URL(request.url);
      const token = url.searchParams.get("token") ?? "";
      if (!env.DELIVERY_TOKEN || token !== env.DELIVERY_TOKEN) {
        return Response.json({ ok: false, error: "Unauthorized" }, { status: 401 });
      }
      const result = await runDelivery(env);
      await applyWakeSignal(env.PINTSEND_CACHE ?? null, result);
      return Response.json(result);
    } catch (e) {
      console.error("webhook-delivery: unexpected", e);
      return Response.json({ ok: false, error: e?.message ?? String(e) }, { status: 500 });
    }
  },

  // Cron tiap menit: cek sinyal KV sebelum menyentuh Neon.
  async scheduled(_controller, env) {
    const kv = env.PINTSEND_CACHE ?? null;
    const state = await readWorkSignalState(kv, WORK_KEYS.webhookDelivery);
    if (state === null) return { skipped: "idle" };
    // Belum waktunya → cukup baca, jangan tulis ulang TTL tiap menit.
    if (!isWorkSignalDue(state.at)) return { skipped: "not-due", at: state.at };
    const result = await runDelivery(env);
    await applyWakeSignal(kv, result, state);
    return result;
  },
};

/**
 * Sinyal cron berikutnya: bangun saat baris pending paling awal jatuh tempo,
 * atau tandai idle bila outbox kosong. Tidak pernah delete — kunci yang tidak
 * ada tetap ditagih sebagai operasi delete oleh KV.
 */
async function applyWakeSignal(kv, stats, seen = null) {
  if (!kv) return;
  if (stats.configError) {
    console.error("webhook-delivery: cron berhenti — secret worker belum lengkap", stats.errors?.[0] ?? "");
    await markWorkIdle(kv, WORK_KEYS.webhookDelivery);
    return;
  }
  const now = Date.now();
  const nextAt = stats.nextDueAt === null || stats.nextDueAt === undefined
    ? null
    : Math.max(now, stats.nextDueAt);
  await applyWorkSignal(kv, WORK_KEYS.webhookDelivery, nextAt, seen, now);
}

export default worker;

async function runDelivery(env) {
  const started = Date.now();
  const stats = { ok: true, durationMs: 0, finishedAt: null, claimed: 0, delivered: 0, failed: 0, deadLettered: 0, errors: [], nextDueAt: undefined, configError: false };

  // Jalur utama: D1 `pintasend-auth` (tanpa connect Neon).
  if (env.PINTSEND_AUTH_DB) {
    await runDeliveryD1(env.PINTSEND_AUTH_DB, stats);
    stats.durationMs = Date.now() - started;
    stats.finishedAt = new Date().toISOString();
    return stats;
  }

  // Fallback: Neon (wajib DATABASE_URL hanya di jalur ini).
  const connectionString = String(env.DATABASE_URL ?? "").trim();
  if (!connectionString) {
    stats.ok = false;
    stats.configError = true;
    stats.errors.push("DATABASE_URL secret tidak tersedia");
    return stats;
  }

  const client = new Client(connectionString);
  await client.connect();
  try {
    const { rows } = await client.query(
      `SELECT id, "tenantId", event, url, payload, signature, attempts
       FROM "WebhookDelivery"
       WHERE status = 'pending' AND ("nextAttemptAt" IS NULL OR "nextAttemptAt" <= now())
       ORDER BY "nextAttemptAt" ASC NULLS FIRST
       LIMIT $1`,
      [BATCH_LIMIT],
    );
    stats.claimed = rows.length;

    for (const row of rows) {
      try {
        const attempt = await deliverOnce(row.url, row.payload, row.signature, row.event);
        if (attempt.ok) {
          await client.query(
            `UPDATE "WebhookDelivery" SET status = 'delivered', attempts = attempts + 1,
               "lastAttemptAt" = now(), "lastError" = NULL, "updatedAt" = now() WHERE id = $1`,
            [row.id],
          );
          stats.delivered++;
          continue;
        }

        const nextAttempts = Number(row.attempts ?? 0) + 1;
        const delayMs = backoffMs(nextAttempts);
        if (delayMs === null) {
          // Dead-letter: attempt terakhir gagal — baris dipertahankan utk debugging.
          await client.query(
            `UPDATE "WebhookDelivery" SET status = 'failed', attempts = $2,
               "lastAttemptAt" = now(), "lastError" = $3, "updatedAt" = now() WHERE id = $1`,
            [row.id, nextAttempts, attempt.error],
          );
          stats.deadLettered++;
          console.error(`webhook-delivery: dead-letter ${row.id} (${row.event}): ${attempt.error}`);
        } else {
          await client.query(
            `UPDATE "WebhookDelivery" SET status = 'pending', attempts = $2,
               "nextAttemptAt" = now() + ($3 * interval '1 millisecond'),
               "lastAttemptAt" = now(), "lastError" = $4, "updatedAt" = now() WHERE id = $1`,
            [row.id, nextAttempts, delayMs, attempt.error],
          );
          stats.failed++;
        }
      } catch (e) {
        stats.ok = false;
        stats.errors.push(`deliver ${row.id}: ${e?.message ?? String(e)}`);
      }
    }
  } finally {
    // Kapan outbox perlu disentuh lagi? Satu query murah saat Neon sudah bangun
    // (bukan saat idle — cron hanya sampai sini bila sinyal jatuh tempo).
    if (stats.nextDueAt === undefined) {
      try {
        const next = await client.query(
          `SELECT MIN("nextAttemptAt") AS next FROM "WebhookDelivery" WHERE status = 'pending'`,
        );
        const value = next.rows[0]?.next;
        stats.nextDueAt = value ? new Date(value).getTime() : null;
      } catch {
        stats.nextDueAt = null;
      }
    }
    await client.end();
  }

  stats.durationMs = Date.now() - started;
  stats.finishedAt = new Date().toISOString();
  return stats;
}

async function runDeliveryD1(db, stats) {
  try {
    const nowIso = new Date().toISOString();
    const { results } = await db
      .prepare(
        `SELECT id, "tenantId", event, url, payload, signature, attempts
         FROM "WebhookDelivery"
         WHERE status = 'pending' AND ("nextAttemptAt" IS NULL OR "nextAttemptAt" <= ?)
         ORDER BY "nextAttemptAt" ASC
         LIMIT ?`,
      )
      .bind(nowIso, BATCH_LIMIT)
      .all();
    const rows = results ?? [];
    stats.claimed = rows.length;

    for (const row of rows) {
      try {
        const attempt = await deliverOnce(row.url, row.payload, row.signature, row.event);
        const at = new Date();
        const atIso = at.toISOString();
        if (attempt.ok) {
          await db
            .prepare(
              `UPDATE "WebhookDelivery" SET status = 'delivered', attempts = attempts + 1,
                 "lastAttemptAt" = ?, "lastError" = NULL, "updatedAt" = ? WHERE id = ?`,
            )
            .bind(atIso, atIso, row.id)
            .all();
          stats.delivered++;
          continue;
        }

        const nextAttempts = Number(row.attempts ?? 0) + 1;
        const delayMs = backoffMs(nextAttempts);
        if (delayMs === null) {
          // Dead-letter: attempt terakhir gagal — baris dipertahankan utk debugging.
          await db
            .prepare(
              `UPDATE "WebhookDelivery" SET status = 'failed', attempts = ?,
                 "lastAttemptAt" = ?, "lastError" = ?, "updatedAt" = ? WHERE id = ?`,
            )
            .bind(nextAttempts, atIso, attempt.error, atIso, row.id)
            .all();
          stats.deadLettered++;
          console.error(`webhook-delivery: dead-letter ${row.id} (${row.event}): ${attempt.error}`);
        } else {
          const nextAtIso = new Date(at.getTime() + delayMs).toISOString();
          await db
            .prepare(
              `UPDATE "WebhookDelivery" SET status = 'pending', attempts = ?,
                 "nextAttemptAt" = ?, "lastAttemptAt" = ?, "lastError" = ?, "updatedAt" = ? WHERE id = ?`,
            )
            .bind(nextAttempts, nextAtIso, atIso, attempt.error, atIso, row.id)
            .all();
          stats.failed++;
        }
      } catch (e) {
        stats.ok = false;
        stats.errors.push(`deliver ${row.id}: ${e?.message ?? String(e)}`);
      }
    }
  } catch (e) {
    stats.ok = false;
    stats.errors.push(`query: ${e?.message ?? String(e)}`);
  }

  try {
    const { results } = await db
      .prepare(`SELECT MIN("nextAttemptAt") AS next FROM "WebhookDelivery" WHERE status = 'pending'`)
      .all();
    const value = results?.[0]?.next;
    stats.nextDueAt = value ? new Date(value).getTime() : null;
  } catch {
    stats.nextDueAt = null;
  }
}
