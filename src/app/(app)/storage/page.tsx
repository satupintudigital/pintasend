import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { parsePrincipal } from "@/lib/abac";
import { StoragePanel } from "@/components/dashboard/StoragePanel";

export const metadata = {
  title: "Storage — PintaSend",
  description: "Kelola kuota dan file media tenant.",
};

export default async function StoragePage() {
  const session = await auth();
  const principal = parsePrincipal(session);
  if (!principal) redirect("/login");

  return (
    <div className="space-y-6">
      <div>
        <p className="font-mono text-xs uppercase tracking-[0.2em] text-accent-bright">Akun</p>
        <h1 className="mt-3 font-display text-3xl font-semibold leading-tight tracking-tight md:text-4xl">
          Storage Media
        </h1>
        <p className="mt-2 max-w-[56ch] text-sm text-fg-muted">
          Pantau pemakaian penyimpanan media (R2), hapus file lama, dan atur pembersihan
          otomatis media berusia lebih dari 90 hari.
        </p>
      </div>
      <StoragePanel />
    </div>
  );
}
