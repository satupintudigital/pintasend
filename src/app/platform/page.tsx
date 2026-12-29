import Link from "next/link";
import { ArrowRight, ChartLineUp, Stack, UsersThree } from "@phosphor-icons/react/ssr";
import { getPlatformMetrics, getTenantStatusCounts } from "@/lib/platform";
import { formatNumber, formatRupiah } from "@/lib/format";
import { Spotlight } from "@/components/Spotlight";
import { RefreshButton } from "@/components/ui/RefreshButton";
import { AnimatedCounter } from "@/components/ui/AnimatedCounter";
import { StatusPulseDot } from "@/components/ui/StatusPulseDot";
export const dynamic = 'force-dynamic';

export default async function PlatformHome() {
  const [metrics, tenantCounts] = await Promise.all([
    getPlatformMetrics(),
    getTenantStatusCounts(),
  ]);
  const totalDevices = metrics.deviceStatus.reduce((s, d) => s + d.count, 0);
  const totalMessages = metrics.messagesPerDay.reduce((s, d) => s + d.count, 0);
  const { total, active, suspended, archived } = tenantCounts;

  const stats: { label: string; value: number; hint?: { text: string; href: string } }[] = [
    {
      label: "Total tenant",
      value: total,
      hint:
        archived > 0
          ? { text: `${formatNumber(archived)} diarsipkan`, href: "/platform/tenants?status=archived" }
          : undefined,
    },
    { label: "Tenant aktif", value: active },
    { label: "Suspended", value: suspended },
    { label: "Total device", value: totalDevices },
    { label: "Total pesan (30 hari)", value: totalMessages },
  ];

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="font-mono text-xs uppercase tracking-[0.2em] text-emerald-700">Platform</p>
          <h1 className="mt-3 font-display text-3xl font-semibold leading-tight tracking-tight md:text-4xl">
            Ringkasan Platform
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <RefreshButton size="sm" />
        </div>
      </div>

      <div className="mt-10 grid grid-cols-2 lg:grid-cols-4 gap-4">
        {stats.map((s) => (
          <div key={s.label} className="group relative overflow-hidden rounded-2xl border border-line/60 bg-surface p-5 shadow-sm shadow-ink/5 transition-all hover:border-accent/30 hover:shadow-lg hover:shadow-accent/10">
            <div className="absolute inset-0 bg-gradient-to-br from-accent/5 via-transparent to-transparent opacity-0 transition-opacity group-hover:opacity-100" />
            <div className="relative">
              <p className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-widest text-fg-muted">
                {s.label === "Tenant aktif" && (
                  <StatusPulseDot tone="success" size="sm" active={s.value > 0} />
                )}
                {s.label === "Suspended" && s.value > 0 && (
                  <StatusPulseDot tone="warning" size="sm" />
                )}
                <span>{s.label}</span>
              </p>
              <p className="bk-tabular mt-2 font-display text-3xl sm:text-4xl font-bold tracking-tight text-fg">
                <AnimatedCounter value={s.value} format={formatNumber} />
              </p>
              <div className="mt-2 h-1 w-8 rounded-full bg-accent transition-all duration-300 group-hover:w-12" />
              {s.hint && (
                <Link
                  href={s.hint.href}
                  className="mt-2 inline-block text-xs font-medium text-fg-muted underline-offset-4 hover:text-emerald-700 hover:underline"
                >
                  {s.hint.text}
                </Link>
              )}
            </div>
          </div>
        ))}
        {[
          { label: "MRR", value: metrics.financial.mrr, isCurrency: true },
          { label: "Total Revenue MTD", value: metrics.financial.totalRevenueMtd, isCurrency: true },
          { label: "Total Paid Orders", value: metrics.financial.totalOrdersPaid, isCurrency: false },
        ].map((f) => (
          <div key={f.label} className="group relative overflow-hidden rounded-2xl border border-accent/40 bg-accent/5 p-5 shadow-sm shadow-ink/5 transition-all hover:border-accent/60 hover:shadow-lg hover:shadow-accent/10">
            <div className="absolute inset-0 bg-gradient-to-br from-accent/10 via-transparent to-transparent opacity-0 transition-opacity group-hover:opacity-100" />
            <div className="relative">
              <p className="text-xs font-medium uppercase tracking-widest text-emerald-700">{f.label}</p>
              <p className="bk-tabular mt-2 font-display text-2xl sm:text-3xl font-bold tracking-tight text-fg">
                <AnimatedCounter
                  value={f.value}
                  format={f.isCurrency ? formatRupiah : formatNumber}
                />
              </p>
              <div className="mt-2 h-1 w-8 rounded-full bg-accent transition-all duration-300 group-hover:w-12" />
            </div>
          </div>
        ))}
      </div>

      <div className="mt-8 grid gap-4 md:grid-cols-3">
        {[
          { href: "/platform/metrics", label: "Metrik lintas tenant", icon: ChartLineUp },
          { href: "/platform/tenants", label: "Kelola tenant", icon: UsersThree },
          { href: "/platform/plans", label: "Plan & kuota", icon: Stack },
        ].map((l) => (
          <Spotlight
            key={l.href}
            className="bk-lift rounded-2xl border border-line bg-surface p-6 shadow-sm shadow-ink/5 hover:border-accent/30 hover:shadow-xl hover:shadow-accent/10"
          >
            <Link href={l.href} className="group flex h-full flex-col">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-accent/15 bg-accent/10 text-emerald-700 transition-transform group-hover:scale-105">
                <l.icon size={22} weight="duotone" />
              </div>
              <div className="flex-1">
                <p className="mt-4 text-sm font-semibold text-fg">{l.label}</p>
                <p className="mt-1 text-xs text-fg-muted">Kelola dari dashboard</p>
              </div>
              <ArrowRight
                size={16}
                className="mt-auto -mb-2 text-fg-muted transition-all group-hover:translate-x-0.5 group-hover:text-emerald-700"
              />
            </Link>
          </Spotlight>
        ))}
      </div>
    </div>
  );
}
