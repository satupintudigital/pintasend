import { getPlatformMetrics, parsePlatformMetricRange } from "@/lib/platform";
import { MetricsView } from "@/components/platform/MetricsView";

export const dynamic = "force-dynamic";

export default async function PlatformMetrics({
  searchParams,
}: {
  searchParams: Promise<{ days?: string | string[] }>;
}) {
  const sp = await searchParams;
  const rawDays = Array.isArray(sp.days) ? sp.days[0] : sp.days;
  const days = parsePlatformMetricRange(rawDays);
  const metrics = await getPlatformMetrics({ days });

  return (
    <div>
      <p className="font-mono text-xs uppercase tracking-[0.2em] text-emerald-700">Platform</p>
      <h1 className="mt-3 font-display text-3xl font-semibold leading-tight tracking-tight md:text-4xl">
        Metrik Lintas Tenant
      </h1>
      <p className="mt-2 text-[15px] leading-relaxed text-fg/80">
        Pemakaian agregat seluruh tenant PintaSend dalam {metrics.rangeDays} hari terakhir (WIB) —
        pesan, pengiriman, device, AI, percakapan, dan langganan.
      </p>

      <div className="mt-8">
        <MetricsView initial={metrics} />
      </div>
    </div>
  );
}
