"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";

interface ConnectSuccessData {
  ok: true;
  tenantId: string;
  storeSlug: string;
  keyPrefix: string | null;
  returnUrl: string | null;
}

function CommerceConnectContent() {
  const searchParams = useSearchParams();
  const token = searchParams.get("token") ?? "";
  const hasCalledRef = useRef(false);

  const [status, setStatus] = useState<"loading" | "success" | "error">("loading");
  const [data, setData] = useState<ConnectSuccessData | null>(null);
  const [error, setError] = useState<string>("");

  useEffect(() => {
    if (hasCalledRef.current) return;
    hasCalledRef.current = true;

    if (!token) {
      setStatus("error");
      setError("Token tidak ditemukan di URL. Silakan mulai ulang dari NalaNiaga.");
      return;
    }

    let cancelled = false;
    fetch("/api/connect/commerce", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token }),
    })
      .then(async (res) => {
        const json = (await res.json().catch(() => null)) as
          | ConnectSuccessData
          | { error?: string }
          | null;
        if (cancelled) return;
        if (!res.ok || !json || !("ok" in json) || !json.ok) {
          setStatus("error");
          setError(
            (json && "error" in json && json.error) ||
              "Gagal menghubungkan toko NalaNiaga.",
          );
          return;
        }
        setData(json);
        setStatus("success");
      })
      .catch(() => {
        if (cancelled) return;
        setStatus("error");
        setError("Terjadi kesalahan jaringan saat menghubungkan toko.");
      });

    return () => {
      cancelled = true;
    };
  }, [token]);

  return (
    <main className="min-h-screen flex items-center justify-center bg-slate-50 p-6">
      <div className="w-full max-w-md rounded-2xl bg-white p-8 shadow-sm border border-slate-200 text-center">
        {status === "loading" && (
          <div className="space-y-3">
            <div className="mx-auto h-10 w-10 animate-spin rounded-full border-4 border-slate-200 border-t-slate-900" />
            <h1 className="text-lg font-semibold text-slate-900">
              Menghubungkan NalaNiaga...
            </h1>
            <p className="text-sm text-slate-600">
              Mohon tunggu sebentar selagi kami menyiapkan koneksi toko Anda.
            </p>
          </div>
        )}

        {status === "error" && (
          <div className="space-y-4">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-red-50 text-red-600 text-xl font-bold">
              !
            </div>
            <h1 className="text-lg font-semibold text-slate-900">Koneksi Gagal</h1>
            <p className="text-sm text-slate-600">{error}</p>
          </div>
        )}

        {status === "success" && data && (
          <div className="space-y-5">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-50 text-emerald-600 text-xl font-bold">
              ✓
            </div>
            <div className="space-y-1">
              <h1 className="text-lg font-semibold text-slate-900">
                Toko Berhasil Terhubung
              </h1>
              <p className="text-sm text-slate-600">
                Konektor commerce NalaNiaga telah aktif dan terenkripsi.
              </p>
            </div>
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 text-left text-sm space-y-2">
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">Store Slug</span>
                <span className="font-mono font-medium text-slate-900">
                  {data.storeSlug}
                </span>
              </div>
              {data.keyPrefix && (
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">API Key Prefix</span>
                  <span className="font-mono font-medium text-slate-900">
                    {data.keyPrefix}
                  </span>
                </div>
              )}
            </div>
            {data.returnUrl && (
              <a
                href={data.returnUrl}
                className="inline-flex w-full items-center justify-center rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-slate-800 transition-colors"
              >
                Kembali ke NalaNiaga
              </a>
            )}
          </div>
        )}
      </div>
    </main>
  );
}

export default function CommerceConnectPage() {
  return (
    <Suspense
      fallback={
        <main className="min-h-screen flex items-center justify-center bg-slate-50 p-6">
          <div className="text-sm text-slate-600">Memuat...</div>
        </main>
      }
    >
      <CommerceConnectContent />
    </Suspense>
  );
}
