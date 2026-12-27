import { Suspense } from "react";
import { AuditTable } from "@/components/platform/AuditTable";
import { TableSkeleton } from "@/components/ui/Skeleton";

export default function PlatformAudit() {
  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="font-mono text-xs uppercase tracking-[0.2em] text-emerald-700">
            Platform
          </p>
          <h1 className="mt-3 font-display text-3xl font-semibold leading-tight tracking-tight md:text-4xl">
            Audit Log
          </h1>
          <p className="mt-2 text-[15px] leading-relaxed text-fg/80">
            Jejak aksi platform & tenant: provisioning, suspend, plan, addon,
            user, API key, webhook, dan device.
          </p>
        </div>
      </div>

      <div className="mt-8">
        <Suspense fallback={<TableSkeleton />}>
          <AuditTable />
        </Suspense>
      </div>
    </div>
  );
}
