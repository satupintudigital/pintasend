import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { getOptionalBinding } from "@/lib/cf";
import { isPlatformAdmin, parsePrincipal, type SessionLike } from "@/lib/abac";
import { DEFAULT_CLOUDFLARE_ACCOUNT_ID, WORKER_SPECS } from "@/lib/workerRegistry";
import {
  buildWorkerStatuses,
  fetchCloudflareSnapshot,
  probeWorker,
  type CloudflareSnapshot,
  type WorkerProbe,
  type WorkerStatus,
} from "@/lib/workerStatus";

export const dynamic = "force-dynamic";

const STATE_STYLE: Record<WorkerStatus["state"], { label: string; className: string }> = {
  ok: { label: "Siap", className: "border-emerald-500/30 bg-emerald-500/10 text-emerald-700" },
  warn: { label: "Perlu perhatian", className: "border-amber-500/30 bg-amber-500/10 text-amber-700" },
  error: { label: "Gangguan", className: "border-red-500/30 bg-red-500/10 text-red-700" },
};

function Badge({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-1 text-[10px] font-semibold uppercase tracking-widest ${className ?? "border-line bg-surface-2 text-fg-muted"}`}
    >
      {children}
    </span>
  );
}

export default async function PlatformWorkersPage() {
  const session = await auth();
  const principal = parsePrincipal(session as SessionLike | null);
  if (!principal || !isPlatformAdmin(principal)) redirect("/home");

  const [token, configuredAccountId] = await Promise.all([
    getOptionalBinding<string>("CLOUDFLARE_API_TOKEN"),
    getOptionalBinding<string>("CLOUDFLARE_ACCOUNT_ID"),
  ]);
  const accountId = configuredAccountId ?? DEFAULT_CLOUDFLARE_ACCOUNT_ID;

  const [probeEntries, cloudflare] = await Promise.all([
    Promise.all(
      WORKER_SPECS.map(async (spec) => [spec.id, await probeWorker(spec.endpoint)] as const),
    ),
    token
      ? fetchCloudflareSnapshot({
          accountId,
          token,
          scriptNames: WORKER_SPECS.map((spec) => spec.name),
        })
          .then((snapshot): { snapshot: CloudflareSnapshot | null; error: string | null } => ({
            snapshot,
            error: null,
          }))
          .catch((e): { snapshot: CloudflareSnapshot | null; error: string | null } => ({
            snapshot: null,
            error: e instanceof Error ? e.message : String(e),
          }))
      : Promise.resolve({ snapshot: null as CloudflareSnapshot | null, error: null as string | null }),
  ]);

  const probes: Record<string, WorkerProbe> = Object.fromEntries(probeEntries);
  const report = buildWorkerStatuses(WORKER_SPECS, {
    probes,
    cloudflare: cloudflare.snapshot,
    cloudflareError: cloudflare.error,
  });

  const summaryCards = [
    { label: "Total worker", value: report.summary.total },
    { label: "Siap", value: report.summary.ready },
    { label: "Perlu perhatian", value: report.summary.attention },
    { label: "Secret belum terverifikasi", value: report.summary.secretsUnverified },
  ];

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="font-mono text-xs uppercase tracking-[0.2em] text-emerald-700">Platform</p>
          <h1 className="mt-2 font-display text-3xl font-semibold tracking-tight">Status Worker</h1>
          <p className="mt-2 max-w-2xl text-[15px] leading-relaxed text-fg/80">
            Audit kesiapan worker Cloudflare: ter-deploy, endpoint merespons, secret wajib, binding,
            dan jadwal cron. Probe endpoint dijalankan saat halaman dibuka.
          </p>
        </div>
        <a
          href="/platform/workers"
          className="inline-flex w-fit items-center gap-2 rounded-lg border border-line bg-surface px-3 py-2 text-xs font-semibold text-fg-muted transition-colors hover:border-accent/30 hover:text-fg"
        >
          Muat ulang
        </a>
      </div>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {summaryCards.map((card) => (
          <div key={card.label} className="rounded-2xl border border-line/60 bg-surface p-5">
            <p className="text-xs font-medium uppercase tracking-widest text-fg-muted">{card.label}</p>
            <p className="bk-tabular mt-2 font-display text-3xl font-bold tracking-tight text-fg">
              {card.value}
            </p>
          </div>
        ))}
      </div>

      {!report.cloudflareConfigured && (
        <div className="rounded-2xl border border-amber-500/30 bg-amber-500/5 p-5 text-sm text-amber-900">
          <p className="font-semibold">Verifikasi secret &amp; cron belum aktif</p>
          <p className="mt-1 text-amber-800">
            Probe endpoint tetap berjalan, tetapi nama secret dan cron hanya bisa dibaca lewat
            Cloudflare API. Set secret worker <code className="font-mono text-xs">CLOUDFLARE_API_TOKEN</code>{" "}
            (izin <em>Workers Scripts:Read</em>) dan opsional{" "}
            <code className="font-mono text-xs">CLOUDFLARE_ACCOUNT_ID</code> (default akun
            satupintudigital), lalu buka ulang halaman ini.
          </p>
        </div>
      )}

      {report.cloudflareError && (
        <div className="rounded-2xl border border-red-500/30 bg-red-500/5 p-5 text-sm text-red-800">
          <p className="font-semibold">Cloudflare API gagal dipanggil</p>
          <p className="mt-1 font-mono text-xs text-red-700">{report.cloudflareError}</p>
          <p className="mt-1 text-red-700">
            Periksa masa berlaku token dan izin <em>Workers Scripts:Read</em> untuk akun {accountId}.
          </p>
        </div>
      )}

      <div className="grid gap-4 xl:grid-cols-2">
        {report.workers.map((worker) => {
          const style = STATE_STYLE[worker.state];
          return (
            <section
              key={worker.spec.id}
              className="flex flex-col gap-4 rounded-2xl border border-line/60 bg-surface p-5 shadow-sm shadow-ink/5"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="font-mono text-sm font-semibold text-fg">{worker.spec.name}</h2>
                  <p className="mt-1 text-[15px] leading-relaxed text-fg/80">{worker.spec.purpose}</p>
                </div>
                <Badge className={style.className}>{style.label}</Badge>
              </div>

              <dl className="grid grid-cols-1 gap-2 text-xs sm:grid-cols-2">
                <div className="flex items-center justify-between gap-2 rounded-lg bg-ink-2/60 px-3 py-2">
                  <dt className="text-fg-muted">Ter-deploy</dt>
                  <dd className={worker.deployed ? "text-emerald-700" : "text-red-700"}>
                    {worker.deployed ? "Ya" : "Tidak"}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-2 rounded-lg bg-ink-2/60 px-3 py-2">
                  <dt className="text-fg-muted">Endpoint</dt>
                  <dd className={worker.reachable ? "text-fg" : "text-red-700"}>
                    {worker.httpStatus === null ? "tidak merespons" : `HTTP ${worker.httpStatus}`}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-2 rounded-lg bg-ink-2/60 px-3 py-2">
                  <dt className="text-fg-muted">Cron</dt>
                  <dd className="text-right font-mono text-[11px] text-fg">
                    {worker.spec.cron ?? "—"}
                    <span
                      className={
                        worker.cronOk === null
                          ? "ml-2 text-fg-muted"
                          : worker.cronOk
                            ? "ml-2 text-emerald-700"
                            : "ml-2 text-amber-700"
                      }
                    >
                      {worker.cronOk === null ? "?" : worker.cronOk ? "aktif" : "tidak cocok"}
                    </span>
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-2 rounded-lg bg-ink-2/60 px-3 py-2">
                  <dt className="text-fg-muted">Binding</dt>
                  <dd className="text-right font-mono text-[11px] text-fg">
                    {worker.spec.bindings.length ? worker.spec.bindings.join(", ") : "—"}
                  </dd>
                </div>
              </dl>

              <div>
                <p className="text-xs font-medium uppercase tracking-widest text-fg-muted">Secret wajib</p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {worker.spec.requiredSecrets.map((secret) => {
                    const missing = worker.missingSecrets.includes(secret);
                    return (
                      <span
                        key={secret}
                        className={`rounded-md border px-2 py-1 font-mono text-[11px] ${
                          worker.secretNames === null
                            ? "border-line bg-surface-2 text-fg-muted"
                            : missing
                              ? "border-red-500/30 bg-red-500/10 text-red-700"
                              : "border-emerald-500/30 bg-emerald-500/10 text-emerald-700"
                        }`}
                      >
                        {secret}
                        {worker.secretNames === null ? " ?" : missing ? " ✗" : " ✓"}
                      </span>
                    );
                  })}
                </div>
              </div>

              {(worker.spec.optionalSecrets?.length ?? 0) > 0 && (
                <div>
                  <p className="text-xs font-medium uppercase tracking-widest text-fg-muted">
                    Manual / testing
                  </p>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {worker.spec.optionalSecrets?.map((secret) => (
                      <span
                        key={secret}
                        className="rounded-md border border-line bg-surface-2 px-2 py-1 font-mono text-[11px] text-fg-muted"
                      >
                        {secret}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {worker.issues.length > 0 && (
                <ul className="space-y-1 rounded-lg border border-line/60 bg-ink-2/40 p-3 text-xs text-fg-muted">
                  {worker.issues.map((issue) => (
                    <li key={issue} className="flex gap-2">
                      <span className="text-amber-700">•</span>
                      <span>{issue}</span>
                    </li>
                  ))}
                </ul>
              )}

              <a
                href={worker.spec.endpoint}
                target="_blank"
                rel="noreferrer"
                className="mt-auto truncate font-mono text-[11px] text-fg-muted underline-offset-4 hover:text-emerald-700 hover:underline"
              >
                {worker.spec.endpoint}
              </a>
            </section>
          );
        })}
      </div>
    </div>
  );
}
