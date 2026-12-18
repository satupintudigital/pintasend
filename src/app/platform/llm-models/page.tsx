import { listAiPricingRules, listLlmModelMappings } from "@/lib/ai/modelAliases";
import { query } from "@/lib/db";
import { LlmModelsTable } from "@/components/platform/LlmModelsTable";

export const dynamic = "force-dynamic";

export default async function PlatformLlmModelsPage() {
  const [models, pricing, tenants] = await Promise.all([
    listLlmModelMappings(),
    listAiPricingRules(),
    query<{ id: string; name: string }>(
      'SELECT id, name FROM "Tenant" ORDER BY name ASC LIMIT 200',
    ).catch(() => []),
  ]);

  return (
    <div>
      <p className="font-mono text-xs uppercase tracking-[0.2em] text-emerald-700">Platform</p>
      <h1 className="mt-3 font-display text-3xl font-semibold leading-tight tracking-tight md:text-4xl">
        Mapping Model &amp; Harga LLM
      </h1>
      <p className="mt-2 max-w-[65ch] text-[15px] leading-relaxed text-fg/80">
        Kelola pemetaan provider &amp; nama model LLM asli ke alias yang tampil di tenant, serta
        atur harga global/default dan override harga khusus per tenant untuk billing AI.
      </p>
      <div className="mt-8">
        <LlmModelsTable
          initial={models}
          initialGlobalPricing={pricing.globalRule}
          initialTenantPricing={pricing.tenantRules}
          tenants={tenants}
        />
      </div>
    </div>
  );
}
