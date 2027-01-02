"use client";

import { Dialog } from "@/components/ui/Dialog";
import Link from "next/link";
import { SignOutButton } from "@/components/dashboard/SignOutButton";

// Popup yang tampil di /upgrade saat masa demo tenant habis.
export function TrialExpiredPopup() {
  return (
    <Dialog
      open
      onOpenChange={() => {}}
      preventClose
      title="Masa Demo Berakhir"
      description="Silakan upgrade ke akun berbayar untuk melanjutkan pemakaian aplikasi."
      footer={
        <div className="flex flex-wrap items-center gap-2">
          <SignOutButton />
          <Link
            href="/langganan"
            className="inline-flex min-h-11 items-center justify-center rounded-full border border-line bg-surface-2 px-4 py-2 text-sm font-semibold text-fg transition hover:border-accent/50 hover:bg-line/60"
          >
            Pilih Paket Berbayar
          </Link>
        </div>
      }
    >
      <p className="text-sm text-fg-muted">
        Aplikasi dan koneksi WhatsApp untuk akun demo sudah dinonaktifkan.
      </p>
    </Dialog>
  );
}
