import { StorageManagementClient } from "@/components/platform/storage/StorageManagementClient";

export const dynamic = "force-dynamic";

export default function PlatformStoragePage() {
  return (
    <div>
      <p className="font-mono text-xs uppercase tracking-[0.2em] text-emerald-700">
        Platform
      </p>
      <h1 className="mt-3 font-display text-3xl font-semibold leading-tight tracking-tight md:text-4xl">
        Storage &amp; Migrasi
      </h1>
      <p className="mt-2 max-w-[65ch] text-[15px] leading-relaxed text-fg/80">
        Kelola provider penyimpanan Cloudflare R2 dan S3-compatible (CRUD, tes koneksi,
        switch default aktif) serta jalankan migrasi aset media antar storage secara bertahap.
      </p>
      <div className="mt-8">
        <StorageManagementClient />
      </div>
    </div>
  );
}
