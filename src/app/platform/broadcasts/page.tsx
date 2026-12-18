import { BroadcastTable } from "@/components/platform/BroadcastTable";

export default function PlatformBroadcasts() {
  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="font-mono text-xs uppercase tracking-[0.2em] text-emerald-700">
            Platform
          </p>
          <h1 className="mt-3 font-display text-3xl font-semibold leading-tight tracking-tight md:text-4xl">
            Broadcast
          </h1>
          <p className="mt-2 text-[15px] leading-relaxed text-fg/80">
            Pengumuman platform ke nomor pemilik perangkat yang siap (bukan
            kontak tenant) — diproses worker terpisah.
          </p>
        </div>
      </div>

      <div className="mt-8">
        <BroadcastTable />
      </div>
    </div>
  );
}
