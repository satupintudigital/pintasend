"use client";

import { useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";

type Step = "verify" | "device" | "success" | "error";

// Batas tunggu QR (mirip PAIR_TIMEOUT_MS dashboard) — QR Gateway biasanya
// tersedia beberapa detik setelah session start.
const QR_TIMEOUT_MS = 180_000;

function ConnectWizard() {
  const params = useSearchParams();
  const token = params.get("token") ?? "";
  const paramReturnUrl = params.get("returnUrl") ?? "";
  // Tanpa token → langsung state error (hindari setState sinkron di effect).
  const [step, setStep] = useState<Step>(token ? "verify" : "error");
  const [storeName, setStoreName] = useState("");
  const [returnUrl, setReturnUrl] = useState(paramReturnUrl);
  const [deviceId, setDeviceId] = useState<string | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const qrRef = useRef<string | null>(null);
  const [status, setStatus] = useState("");
  const [error, setError] = useState(
    token ? "" : "Tautan tidak valid. Mulai ulang dari NalaNiaga.",
  );
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const call = useCallback(
    async (path: string, init?: RequestInit) => {
      return fetch(path, {
        ...init,
        headers: {
          "content-type": "application/json",
          "x-connect-token": token,
          ...(init?.headers ?? {}),
        },
      });
    },
    [token],
  );

  const createDevice = useCallback(async () => {
    const res = await call("/api/connect/device", { method: "POST", body: JSON.stringify({ token }) });
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      setStep("error");
      setError(data?.error || "Gagal membuat device.");
      return;
    }
    setDeviceId(data.deviceId);
    setStatus(data.status);
  }, [call, token]);

  useEffect(() => {
    if (!token) return;
    (async () => {
      const res = await call("/api/connect/verify", { method: "POST", body: JSON.stringify({ token }) });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setStep("error");
        setError(data?.error || "Token tidak valid atau kedaluwarsa. Mulai ulang dari NalaNiaga.");
        return;
      }
      setStoreName(data.storeName);
      if (data.returnUrl) setReturnUrl(data.returnUrl);
      if (data.deviceReady) {
        setDeviceId(data.deviceReady.id);
        // Device sudah ready (pernah terhubung / hasil rekonsiliasi) → tetap
        // selesaikan provisioning (key + callback NalaNiaga); bersifat idempoten
        // per jti. Tanpa ini wizard lompat ke sukses tanpa kredensial terbit.
        const done = await call("/api/connect/complete", {
          method: "POST",
          body: JSON.stringify({ token, deviceId: data.deviceReady.id }),
        });
        if (done.ok) {
          setStep("success");
          return;
        }
        const d = await done.json().catch(() => ({}));
        setStep("error");
        setError(d.error ?? "Gagal menyelesaikan koneksi. Silakan coba lagi dari NalaNiaga.");
        return;
      }
      setStep("device");
      await createDevice();
    })();
  }, [token, call, createDevice]);

  useEffect(() => {
    if (step !== "device" || !deviceId) return;
    const startedAt = Date.now();
    const applyQr = (code: string | null) => {
      qrRef.current = code;
      setQr(code);
    };
    const loadQr = async () => {
      const res = await call(`/api/connect/device/${deviceId}/qr`);
      if (!res.ok) return;
      const data = await res.json();
      if (typeof data.qrCode === "string" && data.qrCode) applyQr(data.qrCode);
    };
    loadQr();
    pollRef.current = setInterval(async () => {
      // QR baru tersedia beberapa detik setelah session start → terus coba
      // sampai tampil (sebelumnya hanya diambil sekali → "Memuat QR…" selamanya).
      if (!qrRef.current) {
        if (Date.now() - startedAt >= QR_TIMEOUT_MS) {
          if (pollRef.current) clearInterval(pollRef.current);
          setStep("error");
          setError("QR tidak tersedia. Mulai ulang dari NalaNiaga.");
          return;
        }
        await loadQr();
      }
      const res = await call(`/api/connect/device/${deviceId}/status`);
      if (res.ok) {
        const data = await res.json();
        setStatus(data.status);
        // Sesi yang ditolak (mis. QR dipindai nomor berbeda) berhenti di sini
        // dengan alasan dari engine — jangan biarkan wizard memutar sampai timeout.
        if (data.status === "failed" || data.status === "action_required") {
          if (pollRef.current) clearInterval(pollRef.current);
          setStep("error");
          setError(
            typeof data.lastError === "string" && data.lastError
              ? data.lastError
              : "Device gagal terhubung. Mulai ulang dari NalaNiaga.",
          );
          return;
        }
        if (data.status === "ready") {
          if (pollRef.current) clearInterval(pollRef.current);
          const done = await call("/api/connect/complete", {
            method: "POST",
            body: JSON.stringify({ token, deviceId }),
          });
          if (done.ok) setStep("success");
          else {
            const d = await done.json().catch(() => ({}));
            setStep("error");
            setError(d.error ?? "Gagal menyelesaikan koneksi. Silakan coba lagi dari NalaNiaga.");
          }
        }
      }
    }, 2500);
    return () => {
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, [step, deviceId, token, call]);

  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-ink-2 px-4 text-fg">
      <div className="w-full max-w-md rounded-2xl border border-line bg-surface p-8 text-center shadow-[0_30px_80px_-40px_rgba(15,23,42,0.15)]">
        <p className="font-mono text-xs uppercase tracking-[0.2em] text-accent-bright">PintaSend × NalaNiaga</p>
        <h1 className="mt-3 text-2xl font-bold">Hubungkan WhatsApp</h1>
        {storeName && (
          <p className="mt-1 text-sm text-fg-muted">
            Toko: <b>{storeName}</b>
          </p>
        )}

        {step === "verify" && <p className="mt-6 text-sm text-fg-muted">Memverifikasi…</p>}

        {step === "device" && (
          <div className="mt-6">
            {!deviceId && (
              <div className="flex flex-col items-center justify-center py-8">
                <span className="text-sm text-fg-muted animate-pulse">Menyiapkan kode QR WhatsApp…</span>
              </div>
            )}
            {deviceId && (
              <>
                <p className="mt-4 text-sm text-fg-muted">
                  Buka WhatsApp di ponsel → <b>Perangkat Tertaut</b> → <b>Tautkan Perangkat</b> → scan.
                </p>
                <div className="mt-5 flex aspect-square items-center justify-center rounded-2xl border border-line bg-white p-4">
                  {qr ? (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img src={qr} alt="QR" className="h-full w-full" />
                  ) : (
                    <span className="text-sm text-fg-faint">Memuat QR…</span>
                  )}
                </div>
                <p className="mt-4 text-sm text-fg-muted">Status: {status || "menunggu"}</p>
              </>
            )}
          </div>
        )}

        {step === "success" && (
          <div className="mt-6">
            <p className="text-sm text-accent-bright">WhatsApp berhasil dihubungkan!</p>
            <p className="mt-2 text-sm text-fg-muted">Notifikasi toko akan aktif otomatis.</p>
            <button
              type="button"
              onClick={async () => {
                setDeviceId(null);
                setQr(null);
                setStep("device");
                await createDevice();
              }}
              className="mt-3 text-xs text-fg-muted hover:text-accent-bright underline block mx-auto transition-colors"
            >
              Hubungkan ulang / ganti nomor WhatsApp
            </button>
          </div>
        )}

        {step === "error" && (
          <div className="mt-6">
            <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-600">{error}</p>
          </div>
        )}

        {step !== "verify" && (
          <a
            href={returnUrl || "/"}
            className="mt-6 inline-block text-sm text-accent-bright hover:underline"
          >
            ← Kembali ke {storeName ? `Toko ${storeName}` : "Website Toko"}
          </a>
        )}
      </div>
    </main>
  );
}

export default function ConnectPage() {
  return (
    <Suspense
      fallback={
        <main className="flex min-h-screen items-center justify-center bg-ink-2 text-fg">
          Memuat…
        </main>
      }
    >
      <ConnectWizard />
    </Suspense>
  );
}
