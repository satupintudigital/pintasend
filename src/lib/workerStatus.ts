// Audit kesiapan worker Cloudflare untuk halaman /platform/workers.
//
// Tiga lapis bukti:
//   1. Probe HTTP ke endpoint worker — 401/405 berarti worker hidup (menolak
//      tanpa token), 404 berarti belum ter-deploy, 5xx berarti hidup tapi rusak.
//   2. Cloudflare API (opsional, butuh secret CLOUDFLARE_API_TOKEN) — daftar
//      script, nama secret, dan cron yang benar-benar terpasang di akun.
//   3. Inventaris statis (src/lib/workerRegistry.ts) — secret/binding/cron yang
//      SEHARUSNYA ada menurut wrangler.jsonc dan kode worker.
//
// Tanpa token, bagian secret ditandai "belum terverifikasi" — bukan dianggap
// hilang, supaya halaman tidak memberi alarm palsu.

export type { WorkerSpec } from "./workerRegistry";
import type { WorkerSpec } from "./workerRegistry";

export interface WorkerProbe {
  /** Worker merespons (bukan 404 / gagal jaringan). */
  reachable: boolean;
  status: number | null;
  error: string | null;
}

export interface CloudflareSnapshot {
  scripts: string[];
  /** Nama secret per script; key tidak ada = gagal diambil (tidak diketahui). */
  secrets: Record<string, string[]>;
  /** Cron per script; key tidak ada = gagal diambil (tidak diketahui). */
  schedules: Record<string, string[]>;
}

export interface WorkerSignals {
  probes: Record<string, WorkerProbe>;
  cloudflare: CloudflareSnapshot | null;
  cloudflareError: string | null;
}

export type WorkerState = "ok" | "warn" | "error";

export interface WorkerStatus {
  spec: WorkerSpec;
  deployed: boolean;
  reachable: boolean;
  httpStatus: number | null;
  /** null = tidak terverifikasi (token Cloudflare tidak tersedia/gagal). */
  secretNames: string[] | null;
  missingSecrets: string[];
  schedules: string[] | null;
  cronOk: boolean | null;
  issues: string[];
  state: WorkerState;
}

export interface WorkerStatusReport {
  workers: WorkerStatus[];
  summary: {
    total: number;
    ready: number;
    attention: number;
    notDeployed: number;
    secretsUnverified: number;
  };
  cloudflareConfigured: boolean;
  cloudflareError: string | null;
}

const CLOUDFLARE_API = "https://api.cloudflare.com/client/v4";
const PROBE_TIMEOUT_MS = 5_000;
const API_TIMEOUT_MS = 8_000;

/** Probe endpoint worker: hidup bila menjawab selain 404. */
export async function probeWorker(
  endpoint: string,
  fetchImpl: typeof fetch = fetch,
  timeoutMs = PROBE_TIMEOUT_MS,
): Promise<WorkerProbe> {
  try {
    const res = await fetchImpl(endpoint, {
      method: "GET",
      redirect: "manual",
      signal: AbortSignal.timeout(timeoutMs),
    });
    const reachable = res.status !== 404;
    return {
      reachable,
      status: res.status,
      error: reachable ? null : "HTTP 404 — worker belum ter-deploy",
    };
  } catch (e) {
    return {
      reachable: false,
      status: null,
      error: e instanceof Error ? e.message : String(e),
    };
  }
}

interface CloudflareEnvelope<T> {
  success?: boolean;
  result?: T;
  errors?: Array<{ message?: string }>;
}

async function cloudflareGet<T>(
  path: string,
  accountId: string,
  token: string,
  fetchImpl: typeof fetch,
): Promise<T> {
  const res = await fetchImpl(`${CLOUDFLARE_API}/accounts/${accountId}/workers${path}`, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(API_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`Cloudflare API ${path} → HTTP ${res.status}`);
  const body = (await res.json()) as CloudflareEnvelope<T>;
  if (!body.success) {
    const detail = body.errors?.map((e) => e.message).filter(Boolean).join("; ");
    throw new Error(`Cloudflare API ${path} gagal${detail ? `: ${detail}` : ""}`);
  }
  return body.result as T;
}

/**
 * Ambil daftar script + secret + cron dari akun Cloudflare. Detail yang gagal
 * diambil untuk satu script dibiarkan tidak ada (dianggap tidak diketahui),
 * tetapi kegagalan daftar script dilempar agar halaman bisa memberi peringatan.
 */
export async function fetchCloudflareSnapshot(input: {
  accountId: string;
  token: string;
  scriptNames: string[];
  fetchImpl?: typeof fetch;
}): Promise<CloudflareSnapshot> {
  const fetchImpl = input.fetchImpl ?? fetch;
  const scriptsRaw = await cloudflareGet<Array<{ id?: string }>>(
    "/scripts",
    input.accountId,
    input.token,
    fetchImpl,
  );
  const scripts = (Array.isArray(scriptsRaw) ? scriptsRaw : [])
    .map((s) => String(s?.id ?? ""))
    .filter(Boolean);

  const snapshot: CloudflareSnapshot = { scripts, secrets: {}, schedules: {} };
  const targets = input.scriptNames.filter((name) => scripts.includes(name));

  await Promise.all(
    targets.map(async (name) => {
      const base = `/scripts/${encodeURIComponent(name)}`;
      await Promise.all([
        cloudflareGet<Array<{ name?: string }>>(`${base}/secrets`, input.accountId, input.token, fetchImpl)
          .then((rows) => {
            snapshot.secrets[name] = (rows ?? []).map((r) => String(r?.name ?? "")).filter(Boolean);
          })
          .catch(() => {
            /* tidak diketahui */
          }),
        cloudflareGet<{ schedules?: Array<{ cron?: string }> }>(
          `${base}/schedules`,
          input.accountId,
          input.token,
          fetchImpl,
        )
          .then((result) => {
            snapshot.schedules[name] = (result?.schedules ?? [])
              .map((s) => String(s?.cron ?? ""))
              .filter(Boolean);
          })
          .catch(() => {
            /* tidak diketahui */
          }),
      ]);
    }),
  );

  return snapshot;
}

/** Gabungkan inventaris + hasil probe + snapshot Cloudflare menjadi status. */
export function buildWorkerStatuses(specs: WorkerSpec[], signals: WorkerSignals): WorkerStatusReport {
  const workers = specs.map((spec): WorkerStatus => {
    const probe: WorkerProbe = signals.probes[spec.id] ?? {
      reachable: false,
      status: null,
      error: "tidak diprobe",
    };
    const cf = signals.cloudflare;
    const deployed = cf ? cf.scripts.includes(spec.name) : probe.reachable;

    const secretNames = cf?.secrets[spec.name] ?? null;
    const missingSecrets = secretNames
      ? spec.requiredSecrets.filter((s) => !secretNames.includes(s))
      : [];

    const schedules = cf?.schedules[spec.name] ?? null;
    const cronOk =
      schedules === null
        ? null
        : spec.cron === null
          ? schedules.length === 0
          : schedules.includes(spec.cron);

    const issues: string[] = [];
    if (!deployed) {
      issues.push(cf ? "belum ter-deploy di akun Cloudflare" : "tidak merespons — kemungkinan belum ter-deploy");
    }
    if (!probe.reachable && probe.error) issues.push(probe.error);
    if (probe.status !== null && probe.status >= 500) {
      issues.push(`endpoint mengembalikan HTTP ${probe.status}`);
    }
    if (missingSecrets.length > 0) {
      issues.push(`secret belum diisi: ${missingSecrets.join(", ")}`);
    }
    if (cronOk === false) {
      issues.push(
        spec.cron
          ? `cron ${spec.cron} tidak terpasang`
          : `cron tak terduga aktif: ${(schedules ?? []).join(", ") || "—"}`,
      );
    }

    const broken = !deployed || !probe.reachable || (probe.status !== null && probe.status >= 500);
    const state: WorkerState = broken ? "error" : missingSecrets.length > 0 || cronOk === false ? "warn" : "ok";

    return {
      spec,
      deployed,
      reachable: probe.reachable,
      httpStatus: probe.status,
      secretNames,
      missingSecrets,
      schedules,
      cronOk,
      issues,
      state,
    };
  });

  return {
    workers,
    summary: {
      total: workers.length,
      ready: workers.filter((w) => w.state === "ok").length,
      attention: workers.filter((w) => w.state !== "ok").length,
      notDeployed: workers.filter((w) => !w.deployed).length,
      secretsUnverified: workers.filter((w) => w.secretNames === null).length,
    },
    cloudflareConfigured: signals.cloudflare !== null,
    cloudflareError: signals.cloudflareError,
  };
}
