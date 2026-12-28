import { Suspense } from "react";
import { listPlatformOrdersPaginated } from "@/lib/platform";
import { OrdersTable } from "@/components/platform/OrdersTable";
import { TableSkeleton } from "@/components/ui/Skeleton";

export const dynamic = "force-dynamic";

export default async function PlatformOrders() {
  const { orders, total } = await listPlatformOrdersPaginated({
    page: 1,
    pageSize: 25,
    sortBy: "createdAt",
    sortDir: "desc",
  });

  return (
    <div>
      <p className="font-mono text-xs uppercase tracking-[0.2em] text-emerald-700">
        Platform
      </p>
      <h1 className="mt-3 font-display text-3xl font-semibold leading-tight tracking-tight md:text-4xl">
        Orders
      </h1>
      <p className="mt-2 max-w-[60ch] text-[15px] leading-relaxed text-fg/80">
        Semua order pembayaran (paket pertama, perpanjangan, add-on, top-up). Gunakan{" "}
        <b>Resync Tripay</b> bila status belum ter-update dari callback,{" "}
        <b>Tandai Lunas</b> untuk rekonsiliasi manual, atau <b>Batalkan</b> untuk order
        yang masih pending.
      </p>
      <div className="mt-8">
        <Suspense fallback={<TableSkeleton />}>
          <OrdersTable initial={orders} initialTotal={total} />
        </Suspense>
      </div>
    </div>
  );
}
