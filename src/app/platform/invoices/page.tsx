import { Suspense } from "react";
import { InvoicesTable } from "@/components/platform/InvoicesTable";
import { TableSkeleton } from "@/components/ui/Skeleton";
import { query } from "@/lib/db";
import { listPlans } from "@/lib/platform";

export const dynamic = "force-dynamic";

export default async function PlatformInvoices() {
  const [tenants, plans] = await Promise.all([
    query<{ id: string; name: string }>(
      'SELECT id, name FROM "Tenant" ORDER BY name ASC LIMIT 500',
    ),
    listPlans(),
  ]);

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="font-mono text-xs uppercase tracking-[0.2em] text-emerald-700">
            Platform
          </p>
          <h1 className="mt-3 font-display text-3xl font-semibold leading-tight tracking-tight md:text-4xl">
            Invoice
          </h1>
          <p className="mt-2 max-w-[60ch] text-[15px] leading-relaxed text-fg/80">
            Registri tagihan bulanan per tenant. Buat invoice manual, generate tagihan
            bulanan idempoten, tandai lunas, atau void tagihan yang belum dibayar.
          </p>
        </div>
      </div>

      <div className="mt-8">
        <Suspense fallback={<TableSkeleton />}>
          <InvoicesTable
            tenants={tenants}
            plans={plans.map((p) => ({
              id: p.id,
              name: p.name,
              priceMonthly: p.priceMonthly,
            }))}
          />
        </Suspense>
      </div>
    </div>
  );
}
