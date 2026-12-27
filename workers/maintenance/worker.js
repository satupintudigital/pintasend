// Maintenance worker (standalone, deploy terpisah).
//
// Trigger:
//   - Cron tiap menit: poll dispatch, flush antrean Neon Device, flush credit.
//     Hanya membaca sinyal KV (`work:poll-dispatch`, `work:device-sync`,
//     `work:credit-sync`) lebih dulu; idle / belum jatuh tempo → keluar tanpa
//     request ke app (Neon tetap scale-to-zero). Saat due, POST ke endpoint
//     internal app dengan header x-cron-secret. Job poll dikelola app sendiri;
//     job device/credit menandai idle saat `hasMore` false dan retry +60 dtk
//     bila gagal.
//   - Cron harian `30 20 * * *` (03:30 WIB): auto-cleanup media > 90 hari,
//     POST ke app `/api/internal/storage/cleanup` dengan header x-cron-secret.
//   - HTTP POST manual ?token=<CRON_SECRET> untuk operasi/testing.
//
// Secret: CRON_SECRET (sama dengan app), APP_BASE_URL (var).
import {
  WORK_KEYS,
  isWorkSignalDue,
  markWorkIdle,
  markWorkSignal,
  readWorkSignalState,
} from "../shared/work.js";

const RETRY_DELAY_MS = 60_000;

async function postInternal(env, path) {
  const baseUrl = String(env.APP_BASE_URL ?? "").trim().replace(/\/+$/, "");
  const secret = String(env.CRON_SECRET ?? "").trim();
  if (!baseUrl || !secret) {
    throw new Error("APP_BASE_URL atau CRON_SECRET belum diset");
  }
  const res = await fetch(`${baseUrl}${path}`, {
    method: "POST",
    headers: { "x-cron-secret": secret },
  });
  let body = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  return { ok: res.ok, status: res.status, body };
}

async function runPostJob(env, path, label) {
  try {
    const result = await postInternal(env, path);
    if (!result.ok) {
      console.error(`maintenance: ${label} gagal`, result.status, result.body);
    }
    return result;
  } catch (err) {
    console.error(`maintenance: ${label} error`, err);
    return { ok: false, status: 0, body: null, error: String(err?.message ?? err) };
  }
}

async function runPollDispatch(env) {
  return runPostJob(env, "/api/internal/polls/process", "polls/process");
}

async function runDeviceNeonFlush(env) {
  return runPostJob(env, "/api/internal/device-neon-flush", "device-neon-flush");
}

async function runCreditFlush(env) {
  return runPostJob(env, "/api/internal/credit/flush", "credit/flush");
}

async function runAiSpendSync(env) {
  return runPostJob(env, "/api/internal/ai-spend/sync", "ai-spend/sync");
}

async function runAiRetry(env) {
  return runPostJob(env, "/api/internal/ai-retry/process", "ai-retry/process");
}

async function runStorageCleanup(env) {
  return runPostJob(env, "/api/internal/storage/cleanup", "storage/cleanup");
}

/**
 * Jalankan satu job ber-signal KV. Sukses dengan `hasMore` false → idle;
 * gagal → retry +60 dtk. Job yang sukses tanpa field `hasMore` (poll)
 * mempercayakan pembaruan sinyal ke app.
 */
async function runSignaledJob(env, kv, key, run, jobName) {
  const state = await readWorkSignalState(kv, key);
  if (state === null) return { job: jobName, skipped: "idle" };
  if (!isWorkSignalDue(state.at)) return { job: jobName, skipped: "not-due", at: state.at };

  const result = await run(env);
  if (!result.ok) {
    await markWorkSignal(kv, key, Date.now() + RETRY_DELAY_MS);
  } else if (result.body?.hasMore === false) {
    await markWorkIdle(kv, key);
  }
  return { job: jobName, ...result };
}

const worker = {
  // Trigger manual sengaja on-demand (mirror workers/message-retention).
  async fetch(request, env) {
    try {
      if (request.method !== "POST") {
        return Response.json({ ok: false, error: "Method not allowed" }, { status: 405 });
      }
      const url = new URL(request.url);
      const token = url.searchParams.get("token") ?? "";
      if (!env.CRON_SECRET || token !== env.CRON_SECRET) {
        return Response.json({ ok: false, error: "Unauthorized" }, { status: 401 });
      }
      const poll = await runPollDispatch(env);
      const cleanup = await runStorageCleanup(env);
      const deviceSync = await runDeviceNeonFlush(env);
      const creditSync = await runCreditFlush(env);
      const aiSpendSync = await runAiSpendSync(env);
      const aiRetry = await runAiRetry(env);
      return Response.json({
        ok: poll.ok && cleanup.ok && deviceSync.ok && creditSync.ok && aiSpendSync.ok && aiRetry.ok,
        poll,
        cleanup,
        deviceSync,
        creditSync,
        aiSpendSync,
        aiRetry,
      });
    } catch (e) {
      console.error("maintenance: unexpected", e);
      return Response.json({ ok: false, error: e?.message ?? String(e) }, { status: 500 });
    }
  },

  async scheduled(controller, env) {
    const cron = String(controller?.cron ?? "");

    if (cron === "30 20 * * *") {
      const result = await runStorageCleanup(env);
      return { job: "storage-cleanup", ...result };
    }

    // Cron tiap menit: baca sinyal KV dulu; idle / belum due tidak menyentuh app.
    const kv = env.PINTSEND_CACHE ?? null;
    const poll = await runSignaledJob(
      env,
      kv,
      WORK_KEYS.pollDispatch,
      runPollDispatch,
      "poll-dispatch",
    );
    const device = await runSignaledJob(
      env,
      kv,
      WORK_KEYS.deviceSync,
      runDeviceNeonFlush,
      "device-neon-flush",
    );
    const credit = await runSignaledJob(
      env,
      kv,
      WORK_KEYS.creditSync,
      runCreditFlush,
      "credit-flush",
    );
    const aiSpend = await runSignaledJob(
      env,
      kv,
      WORK_KEYS.aiSpendSync,
      runAiSpendSync,
      "ai-spend-sync",
    );
    const aiRetry = await runSignaledJob(
      env,
      kv,
      WORK_KEYS.aiRetry,
      runAiRetry,
      "ai-retry",
    );
    return { poll, device, credit, aiSpend, aiRetry };
  },
};

export default worker;
