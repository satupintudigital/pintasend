// Maintenance worker (standalone, deploy terpisah).
//
// Trigger:
//   - Cron tiap menit: poll dispatch. Hanya membaca sinyal KV
//     `work:poll-dispatch` dulu; idle / belum jatuh tempo → keluar tanpa
//     request ke app (Neon tetap scale-to-zero). Saat due, POST ke app
//     `/api/internal/polls/process` dengan header x-cron-secret. App sendiri
//     yang memperbarui sinyal setelah sukses; worker hanya menulis retry
//     +60 dtk bila request gagal.
//   - Cron harian `30 20 * * *` (03:30 WIB): auto-cleanup media > 90 hari,
//     POST ke app `/api/internal/storage/cleanup` dengan header x-cron-secret.
//   - HTTP POST manual ?token=<CRON_SECRET> untuk operasi/testing.
//
// Secret: CRON_SECRET (sama dengan app), APP_BASE_URL (var).
import {
  WORK_KEYS,
  isWorkSignalDue,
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

async function runPollDispatch(env) {
  try {
    const result = await postInternal(env, "/api/internal/polls/process");
    if (!result.ok) {
      console.error("maintenance: polls/process gagal", result.status, result.body);
    }
    return result;
  } catch (err) {
    console.error("maintenance: polls/process error", err);
    return { ok: false, status: 0, body: null, error: String(err?.message ?? err) };
  }
}

async function runStorageCleanup(env) {
  try {
    const result = await postInternal(env, "/api/internal/storage/cleanup");
    if (!result.ok) {
      console.error("maintenance: storage/cleanup gagal", result.status, result.body);
    }
    return result;
  } catch (err) {
    console.error("maintenance: storage/cleanup error", err);
    return { ok: false, status: 0, body: null, error: String(err?.message ?? err) };
  }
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
      return Response.json({ ok: poll.ok && cleanup.ok, poll, cleanup });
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
    const key = WORK_KEYS.pollDispatch;
    const state = await readWorkSignalState(kv, key);
    if (state === null) return { skipped: "idle" };
    if (!isWorkSignalDue(state.at)) return { skipped: "not-due", at: state.at };

    const result = await runPollDispatch(env);
    // Sukses: app memperbarui sinyal sendiri — jangan ditimpa.
    if (!result.ok) await markWorkSignal(kv, key, Date.now() + RETRY_DELAY_MS);
    return { job: "poll-dispatch", ...result };
  },
};

export default worker;
