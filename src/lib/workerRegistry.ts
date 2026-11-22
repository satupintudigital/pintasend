// Inventaris worker Cloudflare yang di-deploy terpisah dari app.
// Sumber: workers/*/wrangler.jsonc + kebutuhan env di workers/*/worker.js.
// Dipakai halaman /platform/workers untuk audit kesiapan (deploy, secret,
// binding, cron), bukan sebagai konfigurasi runtime.

export interface WorkerSpec {
  /** Nama direktori di workers/ (kunci probe). */
  id: string;
  /** Nama script Cloudflare (wrangler.jsonc → name). */
  name: string;
  purpose: string;
  /** URL worker (endpoint bertoken; tanpa token harus menolak 401/405). */
  endpoint: string;
  /** Jadwal cron yang diharapkan; null = tidak boleh punya cron. */
  cron: string | null;
  /** Binding non-secret yang diharapkan (dari wrangler.jsonc). */
  bindings: string[];
  /** Nama secret yang wajib ada agar worker bisa bekerja (otomasi/cron atau call site). */
  requiredSecrets: string[];
  /** Secret untuk trigger manual/testing — tidak memengaruhi status kesiapan. */
  optionalSecrets?: string[];
}

/** Subdomain workers.dev akun (profil satupintudigital). */
const WORKERS_DEV = "satupintudigital.workers.dev";

function endpoint(name: string): string {
  return `https://${name}.${WORKERS_DEV}`;
}

export const WORKER_SPECS: WorkerSpec[] = [
  {
    id: "campaign-dispatch",
    name: "campaign-dispatch-pintasend",
    purpose: "Dispatch campaign WA bertahap (cron tiap menit dengan guard sinyal KV).",
    endpoint: endpoint("campaign-dispatch-pintasend"),
    cron: "* * * * *",
    bindings: ["KV PINTSEND_CACHE"],
    requiredSecrets: ["DATABASE_URL", "GATEWAY_BASE_URL", "GATEWAY_ADMIN_KEY"],
    optionalSecrets: ["DISPATCH_TOKEN", "PINTSEND_WATERMARK_FOOTNOTE"],
  },
  {
    id: "webhook-delivery",
    name: "webhook-delivery-pintasend",
    purpose: "Retry outbox webhook (30 dtk → 5 menit → dead-letter, guard sinyal KV).",
    endpoint: endpoint("webhook-delivery-pintasend"),
    cron: "* * * * *",
    bindings: ["KV PINTSEND_CACHE"],
    requiredSecrets: ["DATABASE_URL"],
    optionalSecrets: ["DELIVERY_TOKEN"],
  },
  {
    id: "message-retention",
    name: "message-retention-pintasend",
    purpose: "Purge MessageLog & WebhookDelivery sesuai retensi tenant (bulanan).",
    endpoint: endpoint("message-retention-pintasend"),
    cron: "0 20 1 * *",
    bindings: [],
    requiredSecrets: ["DATABASE_URL"],
    optionalSecrets: ["RETENTION_TOKEN"],
  },
  {
    id: "template-sync",
    name: "template-sync-pintasend",
    purpose: "Sinkron template NalaNiaga → gateway WhatsApp per device (HTTP on-demand).",
    endpoint: endpoint("template-sync-pintasend"),
    cron: null,
    bindings: ["vars GATEWAY_BASE_URL"],
    requiredSecrets: ["DATABASE_URL", "GATEWAY_ADMIN_KEY", "TEMPLATE_SYNC_TOKEN"],
  },
  {
    id: "platform-broadcast",
    name: "platform-broadcast-pintasend",
    purpose: "Broadcast pengumuman platform ke device tenant (HTTP on-demand).",
    endpoint: endpoint("platform-broadcast-pintasend"),
    cron: null,
    bindings: [],
    requiredSecrets: [
      "DATABASE_URL",
      "GATEWAY_BASE_URL",
      "GATEWAY_ADMIN_KEY",
      "BROADCAST_DISPATCH_TOKEN",
    ],
  },
  {
    id: "d1-resync",
    name: "d1-resync-pintasend",
    purpose: "Resync Device dari Neon ke D1 (cron tiap 4 jam).",
    endpoint: endpoint("d1-resync-pintasend"),
    cron: "0 */4 * * *",
    bindings: ["D1 PINTSEND_AUTH_DB"],
    requiredSecrets: ["DATABASE_URL"],
    optionalSecrets: ["RESYNC_TOKEN"],
  },
  {
    id: "turnstile-siteverify",
    name: "turnstile-siteverify-pintasend",
    purpose: "Verifikasi token Turnstile server-side (dipanggil app).",
    endpoint: endpoint("turnstile-siteverify-pintasend"),
    cron: null,
    bindings: [],
    requiredSecrets: ["TURNSTILE_SECRET_KEY"],
  },
];

/** Account ID Cloudflare (bisa dioverride env CLOUDFLARE_ACCOUNT_ID). */
export const DEFAULT_CLOUDFLARE_ACCOUNT_ID = "27dcf7fd21465b182eb50ef0e0474a12";
