import { StorageManagementClient } from "@/components/platform/storage/StorageManagementClient";

export default function PlatformStoragePage() {
  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="font-mono text-xs uppercase tracking-[0.2em] text-emerald-700">
            Platform
          </p>
          <h1 className="mt-3 font-display text-3xl font-semibold leading-tight tracking-tight md:text-4xl">
            Storage & Migrasi
          </h1>
          <p className="mt-2 text-[15px] leading-relaxed text-fg/80">
            Kelola provider penyimpanan Cloudflare R2 dan S3-compatible serta
            jalankan migrasi aset media antar storage secara bertahap.
          </p>
        </div>
      </div>

      <div className="mt-8">
        <StorageManagementClient />
      </div>
    </div>
  );
}
