import { redirect } from "next/navigation";
import {
  ArrowSquareOut,
  Check,
  Info,
  Question,
  ShieldCheck,
  WarningCircle,
  X,
} from "@phosphor-icons/react/ssr";
import { auth } from "@/lib/auth";
import { getOptionalBinding } from "@/lib/cf";
import { isPlatformAdmin, parsePrincipal, type SessionLike } from "@/lib/abac";
import { DEFAULT_CLOUDFLARE_ACCOUNT_ID, WORKER_SPECS } from "@/lib/workerRegistry";
import { RefreshButton } from "@/components/ui/RefreshButton";
import { ErrorBanner } from "@/components/ui/ErrorBanner";
import {
  buildWorkerStatuses,
  fetchCloudflareSnapshot,
  probeWorker,
  type CloudflareSnapshot,
  type WorkerProbe,
  type WorkerStatus,
} from "@/lib/workerStatus";

export const dynamic = "force-dynamic";

type Tone = "ok" | "warn" | "error" | "muted";

const STATE_META: Record<
  WorkerStatus["state"],
  { label: string; pill: string; dot: string; card: string }
> = {
  ok: {
    label: "Siap",
    pill: "border-emerald-200 bg-emerald-50 text-emerald-800",
    dot: "bg-emerald-500",
    card: "border-line/60",
  },
  warn: {
    label: "Perlu perhatian",
    pill: "border-amber-300 bg-amber-50 text-amber-900",
    dot: "bg-amber-500",
    card: "border-amber-300/70",
  },
  error: {
    label: "Gangguan",
    pill: "border-rose-200 bg-rose-50 text-rose-800",
    dot: "bg-rose-500",
    card: "border-rose-300/70",
  },
};

const TONE_TEXT: Record<Tone, string> = {
  ok: "text-emerald-700",
  warn: "text-amber-700",
  error: "text-rose-700",
  muted: "text-fg-muted",
};

const TONE_PILL: Record<Tone, string> = {
  ok: "bg-emerald-500/10 text-emerald-700",
  warn: "bg-amber-500/10 text-amber-700",
  error: "bg-rose-500/10 text-rose-700",
  muted: "bg-surface-2 text-fg-muted",
};

const SUMMARY_TONE = {
  neutral: { value: "text-fg", bar: "bg-fg/20" },
  success: { value: "text-emerald-700", bar: "bg-emerald-500" },
  warning: { value: "text-amber-700", bar: "bg-amber-500" },
} as const;

function describeProbe(worker: WorkerStatus): {
  label: string;
  code: string | null;
  tone: Tone;
  hint?: string;
} {
  const status = worker.httpStatus;
  if (status === null) {
    return { label: "Tidak merespons", code: null, tone: "error", hint: worker.spec.endpoint };
  }
  if (status >= 500) {
    return {
      label: "Gangguan server",
      code: `HTTP ${status}`,
      tone: "error",
      hint: "Worker merespons tetapi mengembalikan error server.",
    };
  }
  if (status === 404) {
    return {
      label: "Tidak ditemukan",
      code: "HTTP 404",
      tone: "error",
      hint: "Endpoint tidak ditemukan — worker kemungkinan belum ter-deploy.",
    };
  }
  if (status === 405) {
    return {
      label: "Hidup",
      code: "HTTP 405",
      tone: "ok",
      hint: "Endpoint hanya menerima POST; probe GET ditolak — normal.",
    };
  }
  if (status === 401 || status === 403) {
    return {
      label: "Hidup",
      code: `HTTP ${status}`,
      tone: "ok",
      hint: "Endpoint menolak request tanpa token — normal.",
    };
  }
  return { label: "Hidup", code: `HTTP ${status}`, tone: "ok" };
}

function describeCron(worker: WorkerStatus): {
  primary: string;
  mono: boolean;
  status: string;
  tone: Tone;
  detail?: string;
} {
  const { spec, schedules, cronOk } = worker;
  if (spec.cron === null) {
    if (cronOk === null) {
      return { primary: "Tanpa cron", mono: false, status: "Belum diverifikasi", tone: "muted" };
    }
    if (cronOk) {
      return { primary: "Tanpa cron", mono: false, status: "Sesuai", tone: "ok" };
    }
    return {
      primary: "Tanpa cron",
      mono: false,
      status: "Tak terduga aktif",
      tone: "warn",
      detail: schedules?.join(", ") || undefined,
    };
  }
  if (cronOk === null) {
    return { primary: spec.cron, mono: true, status: "Belum diverifikasi", tone: "muted" };
  }
  if (cronOk) {
    return { primary: spec.cron, mono: true, status: "Aktif", tone: "ok" };
  }
  return {
    primary: spec.cron,
    mono: true,
    status: "Tidak cocok",
    tone: "warn",
    detail: schedules?.length ? `Terpasang: ${schedules.join(", ")}` : "Belum terpasang",
  };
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

  const summaryCards: Array<{
    label: string;
    value: number;
    hint: string;
    tone: keyof typeof SUMMARY_TONE;
  }> = [
    {
      label: "Total worker",
      value: report.summary.total,
      hint:
        report.summary.notDeployed > 0
          ? `${report.summary.notDeployed} belum ter-deploy`
          : report.cloudflareConfigured
            ? "Semua ter-deploy di Cloudflare"
            : "Semua merespons probe",
      tone: "neutral",
    },
    {
      label: "Siap",
      value: report.summary.ready,
      hint: `${report.summary.ready} dari ${report.summary.total} worker`,
      tone: report.summary.ready === report.summary.total ? "success" : "neutral",
    },
    {
      label: "Perlu perhatian",
      value: report.summary.attention,
      hint: report.summary.attention === 0 ? "Tidak ada masalah" : "Lihat detail di bawah",
      tone: report.summary.attention > 0 ? "warning" : "success",
    },
    {
      label: "Secret belum terverifikasi",
      value: report.summary.secretsUnverified,
      hint:
        report.summary.secretsUnverified === 0
          ? "Terverifikasi via Cloudflare API"
          : "Cloudflare API belum aktif",
      tone: report.summary.secretsUnverified > 0 ? "warning" : "success",
    },
  ];

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="font-mono text-xs uppercase tracking-[0.2em] text-emerald-700">Platform</p>
          <h1 className="mt-2 font-display text-3xl font-semibold tracking-tight">Status Worker</h1>
          <p className="mt-2 max-w-2xl text-[15px] leading-relaxed text-fg/80">
            Audit kesiapan worker Cloudflare: ter-deploy, endpoint merespons, secret wajib,
            binding, dan jadwal cron. Probe dijalankan setiap halaman dibuka.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 sm:justify-end">
          {report.cloudflareConfigured && !report.cloudflareError && (
            <span
              className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-800"
              title={`Terhubung ke Cloudflare API · akun ${accountId}`}
            >
              <ShieldCheck size={14} weight="fill" aria-hidden="true" />
              Cloudflare API aktif
            </span>
          )}
          <RefreshButton size="sm" />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
        {summaryCards.map((card) => {
          const tone = SUMMARY_TONE[card.tone];
          return (
            <div
              key={card.label}
              className="rounded-2xl border border-line/60 bg-surface p-4 shadow-sm shadow-ink/5 sm:p-5"
            >
              <p className="text-xs font-medium uppercase tracking-widest text-fg-muted">
                {card.label}
              </p>
              <p
                className={`bk-tabular mt-2 font-display text-3xl font-bold tracking-tight ${tone.value}`}
              >
                {card.value}
              </p>
              <div className={`mt-2 h-1 w-8 rounded-full ${tone.bar}`} />
              <p className="mt-2 text-[11px] leading-snug text-fg-muted">{card.hint}</p>
            </div>
          );
        })}
      </div>

      {!report.cloudflareConfigured && (
        <div className="flex items-start gap-3 rounded-2xl border border-amber-300/70 bg-amber-50/80 p-4 text-sm text-amber-950">
          <WarningCircle
            size={20}
            weight="fill"
            className="mt-0.5 shrink-0 text-amber-600"
            aria-hidden="true"
          />
          <div className="min-w-0 leading-relaxed">
            <p className="font-semibold">Verifikasi secret &amp; cron belum aktif</p>
            <p className="mt-1 text-[13px] text-amber-900">
              Probe endpoint tetap berjalan, tetapi nama secret dan cron hanya bisa dibaca lewat
              Cloudflare API. Set secret worker{" "}
              <code className="rounded bg-amber-500/15 px-1.5 py-0.5 font-mono text-[11px] font-medium">
                CLOUDFLARE_API_TOKEN
              </code>{" "}
              (izin <em>Workers Scripts:Read</em>) dan opsional{" "}
              <code className="rounded bg-amber-500/15 px-1.5 py-0.5 font-mono text-[11px] font-medium">
                CLOUDFLARE_ACCOUNT_ID
              </code>{" "}
              (default akun satupintudigital), lalu buka ulang halaman ini.
            </p>
          </div>
        </div>
      )}

      {report.cloudflareError && (
        <ErrorBanner
          message={
            <>
              <p className="font-semibold">Cloudflare API gagal dipanggil</p>
              <p className="mt-1 font-mono text-xs">{report.cloudflareError}</p>
              <p className="mt-1">
                Periksa masa berlaku token dan izin <em>Workers Scripts:Read</em> untuk akun{" "}
                {accountId}.
              </p>
            </>
          }
        />
      )}

      <div className="space-y-3">
        <div>
          <h2 className="font-display text-lg font-semibold tracking-tight">Daftar worker</h2>
          <p className="mt-0.5 text-xs text-fg-muted">
            {report.summary.total} worker terdaftar · diperbarui saat halaman dibuka
          </p>
        </div>
        <p className="flex items-start gap-2 rounded-xl border border-line/60 bg-surface px-3 py-2 text-xs leading-relaxed text-fg-muted">
          <Info size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
          <span>
            Probe memakai <span className="font-medium text-fg">GET</span>. Respons{" "}
            <span className="font-mono">401</span>/<span className="font-mono">405</span> berarti
            worker hidup (endpoint hanya menerima POST); <span className="font-mono">404</span>{" "}
            belum ter-deploy; <span className="font-mono">5xx</span> berarti gangguan.
          </span>
        </p>
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        {report.workers.map((worker) => {
          const state = STATE_META[worker.state];
          const probe = describeProbe(worker);
          const cron = describeCron(worker);
          const requiredCount = worker.spec.requiredSecrets.length;
          const installedCount = requiredCount - worker.missingSecrets.length;
          const optionalSecrets = worker.spec.optionalSecrets ?? [];

          return (
            <section
              key={worker.spec.id}
              className={`flex flex-col gap-4 rounded-2xl border bg-surface p-5 shadow-sm shadow-ink/5 transition-shadow hover:shadow-md hover:shadow-ink/5 ${state.card}`}
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="break-words font-mono text-sm font-semibold text-fg">
                    {worker.spec.name}
                  </h3>
                  <p className="mt-1 text-sm leading-relaxed text-fg-muted">
                    {worker.spec.purpose}
                  </p>
                </div>
                <span
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold ${state.pill}`}
                >
                  <span className={`h-1.5 w-1.5 rounded-full ${state.dot}`} aria-hidden="true" />
                  {state.label}
                </span>
              </div>

              <dl className="grid grid-cols-1 gap-2 text-xs sm:grid-cols-2">
                <div className="flex items-center justify-between gap-3 rounded-xl bg-ink-2/70 px-3 py-2">
                  <dt className="shrink-0 text-fg-muted">Ter-deploy</dt>
                  <dd
                    className={`text-right font-medium ${
                      worker.deployed ? TONE_TEXT.ok : TONE_TEXT.error
                    }`}
                    title={
                      report.cloudflareConfigured
                        ? "Sumber: Cloudflare API"
                        : "Sumber: probe endpoint"
                    }
                  >
                    {worker.deployed ? "Ya" : "Tidak"}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-3 rounded-xl bg-ink-2/70 px-3 py-2">
                  <dt className="shrink-0 text-fg-muted">Endpoint</dt>
                  <dd
                    className="flex flex-wrap items-center justify-end gap-1.5 text-right"
                    title={probe.hint}
                  >
                    <span className={`font-medium ${TONE_TEXT[probe.tone]}`}>{probe.label}</span>
                    {probe.code && (
                      <span
                        className={`font-mono text-[11px] ${
                          probe.tone === "ok" ? "text-fg-muted" : TONE_TEXT[probe.tone]
                        }`}
                      >
                        · {probe.code}
                      </span>
                    )}
                  </dd>
                </div>
                <div className="flex items-start justify-between gap-3 rounded-xl bg-ink-2/70 px-3 py-2">
                  <dt className="shrink-0 pt-0.5 text-fg-muted">Cron</dt>
                  <dd className="min-w-0 text-right">
                    <span className="inline-flex flex-wrap items-center justify-end gap-1.5">
                      <span
                        className={cron.mono ? "font-mono text-[11px] text-fg" : "font-medium text-fg"}
                      >
                        {cron.primary}
                      </span>
                      <span
                        className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${TONE_PILL[cron.tone]}`}
                      >
                        {cron.status}
                      </span>
                    </span>
                    {cron.detail && (
                      <span className="mt-1 block break-words font-mono text-[10px] text-fg-muted">
                        {cron.detail}
                      </span>
                    )}
                  </dd>
                </div>
                <div className="flex items-start justify-between gap-3 rounded-xl bg-ink-2/70 px-3 py-2">
                  <dt className="shrink-0 pt-0.5 text-fg-muted">Binding</dt>
                  <dd className="flex flex-wrap justify-end gap-1">
                    {worker.spec.bindings.length > 0 ? (
                      worker.spec.bindings.map((binding) => (
                        <span
                          key={binding}
                          className="rounded-md border border-line/60 bg-surface px-1.5 py-0.5 font-mono text-[10px] text-fg"
                        >
                          {binding}
                        </span>
                      ))
                    ) : (
                      <span className="text-fg-muted">Tanpa binding</span>
                    )}
                  </dd>
                </div>
              </dl>

              <div>
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-medium uppercase tracking-widest text-fg-muted">
                    Secret wajib
                  </p>
                  <p className="text-[11px] text-fg-muted">
                    {worker.secretNames === null
                      ? "Belum diverifikasi"
                      : `${installedCount}/${requiredCount} terpasang`}
                  </p>
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {worker.spec.requiredSecrets.map((secret) => {
                    const isMissing = worker.missingSecrets.includes(secret);
                    const unverified = worker.secretNames === null;
                    const chipClass = unverified
                      ? "border-line bg-surface-2 text-fg-muted"
                      : isMissing
                        ? "border-rose-200 bg-rose-50 text-rose-700"
                        : "border-emerald-200 bg-emerald-50 text-emerald-700";
                    return (
                      <span
                        key={secret}
                        className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 font-mono text-[11px] ${chipClass}`}
                        title={
                          unverified
                            ? "Belum bisa diverifikasi — token Cloudflare API belum aktif"
                            : isMissing
                              ? "Secret belum dipasang di worker"
                              : "Secret terpasang"
                        }
                      >
                        <span>{secret}</span>
                        {unverified ? (
                          <Question size={12} weight="bold" aria-hidden="true" />
                        ) : isMissing ? (
                          <X size={12} weight="bold" aria-hidden="true" />
                        ) : (
                          <Check size={12} weight="bold" aria-hidden="true" />
                        )}
                        <span className="sr-only">
                          {unverified ? "belum diverifikasi" : isMissing ? "belum terpasang" : "terpasang"}
                        </span>
                      </span>
                    );
                  })}
                </div>
              </div>

              {optionalSecrets.length > 0 && (
                <div>
                  <p className="text-xs font-medium uppercase tracking-widest text-fg-muted">
                    Manual / testing{" "}
                    <span className="font-normal normal-case tracking-normal">(opsional)</span>
                  </p>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {optionalSecrets.map((secret) => {
                      const verified = worker.secretNames !== null;
                      const present = worker.secretNames?.includes(secret) ?? false;
                      const chipClass = !verified
                        ? "border-line bg-surface-2 text-fg-muted"
                        : present
                          ? "border-emerald-200/70 bg-emerald-50/60 text-emerald-700"
                          : "border-line bg-surface text-fg-muted";
                      return (
                        <span
                          key={secret}
                          className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 font-mono text-[11px] ${chipClass}`}
                          title={
                            !verified
                              ? "Opsional — belum bisa diverifikasi"
                              : present
                                ? "Opsional — terpasang"
                                : "Opsional — belum dipasang"
                          }
                        >
                          {secret}
                          {present && <Check size={12} weight="bold" aria-hidden="true" />}
                        </span>
                      );
                    })}
                  </div>
                </div>
              )}

              {worker.issues.length > 0 && (
                <ul
                  className={`space-y-1.5 rounded-xl border px-3 py-2.5 text-xs leading-relaxed ${
                    worker.state === "error"
                      ? "border-rose-200 bg-rose-50 text-rose-900"
                      : "border-amber-200 bg-amber-50 text-amber-900"
                  }`}
                >
                  {worker.issues.map((issue) => (
                    <li key={issue} className="flex items-start gap-2">
                      <span
                        className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-current opacity-70"
                        aria-hidden="true"
                      />
                      <span>{issue}</span>
                    </li>
                  ))}
                </ul>
              )}

              <a
                href={worker.spec.endpoint}
                target="_blank"
                rel="noreferrer"
                title="Buka endpoint di tab baru"
                className="mt-auto flex items-center gap-1.5 border-t border-line/60 pt-3 font-mono text-[11px] text-fg-muted underline-offset-4 transition-colors hover:text-emerald-700 hover:underline"
              >
                <span className="truncate">{worker.spec.endpoint}</span>
                <ArrowSquareOut size={12} className="shrink-0" aria-hidden="true" />
              </a>
            </section>
          );
        })}
      </div>
    </div>
  );
}
