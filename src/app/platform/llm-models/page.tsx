import { listLlmModelMappings } from "@/lib/ai/modelAliases";
import { LlmModelsTable } from "@/components/platform/LlmModelsTable";

export const dynamic = "force-dynamic";

export default async function PlatformLlmModelsPage() {
  const models = await listLlmModelMappings();
  return (
    <div>
      <p className="font-mono text-xs uppercase tracking-[0.2em] text-accent-bright">Platform</p>
      <h1 className="mt-3 font-display text-3xl font-semibold leading-tight tracking-tight md:text-4xl">
        Mapping Model LLM
      </h1>
      <p className="mt-2 max-w-[65ch] text-sm text-fg-muted">
        Kelola pemetaan provider &amp; nama model LLM asli ke nama alias yang tampil di dashboard
        tenant agar rahasia dapur AI tetap terjaga sekaligus mengatur tarif estimasi billing.
      </p>
      <div className="mt-8">
        <LlmModelsTable initial={models} />
      </div>
    </div>
  );
}
