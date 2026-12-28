"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  ClockCountdown,
  LockSimple,
  Scan,
  SlidersHorizontal,
  SpinnerGap,
  WarningCircle,
} from "@phosphor-icons/react";
import { Badge } from "@/components/ui/Badge";
import { OcrRecordsTable } from "@/components/ocr/OcrRecordsTable";
import { OcrSetupWizard, type OcrClientConfig } from "@/components/ocr/OcrSetupWizard";
import type { OcrTier } from "@/lib/addonKeys";
import type { OcrPresetDefinition } from "@/lib/ocr/presets";

interface OcrStatusResponse {
  allowed: boolean;
  tier: OcrTier | null;
  source: "addon" | "demo_trial" | null;
  used: number;
  max: number;
  baseQuota: number;
  overflowUsed: number;
  overflowAiUnits: number;
  periodKey: string | null;
  reason: string;
  pipelineReady?: boolean;
  configured?: boolean;
  isActive?: boolean;
  wizardCompleted?: boolean;
}

interface OcrConfigResponse {
  ok: boolean;
  canManage: boolean;
  config: OcrClientConfig;
  presets: OcrPresetDefinition[];
}

function tierDisplayName(tier: OcrTier | null): string {
  if (tier === "smart") return "OCR Smart";
  if (tier === "standard") return "OCR Standard";
  if (tier === "basic") return "OCR Basic";
  return "Belum Ada Add-on OCR";
}

function deniedReasonCopy(reason: string): { title: string; description: string } {
  switch (reason) {
    case "quota_exceeded":
      return {
        title: "Kuota OCR Periode Ini Habis",
        description:
          "Gambar baru sementara tidak diproses otomatis sampai kuota direset atau paket di-upgrade. Anda tetap dapat melihat riwayat dan menyesuaikan konfigurasi.",
      };
    case "trial_expired":
      return {
        title: "Masa Demo 14 Hari Berakhir",
        description:
          "Aktifkan paket dan add-on OCR untuk melanjutkan analisa gambar otomatis pada WhatsApp dan Livechat.",
      };
    case "tenant_suspended":
    case "tenant_inactive":
      return {
        title: "Akun Belum Aktif",
        description:
          "Fitur OCR hanya tersedia saat status akun aktif. Selesaikan pembayaran langganan atau hubungi admin.",
      };
    default:
      return {
        title: "OCR Belum Tersedia",
        description: "Terjadi kendala saat memeriksa hak akses OCR akun Anda.",
      };
  }
}

export default function OcrPage() {
  const [status, setStatus] = useState<OcrStatusResponse | null>(null);
  const [configData, setConfigData] = useState<OcrConfigResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");
  const [tab, setTab] = useState<"setup" | "records">("setup");

  const loadAll = useCallback(async () => {
    setLoading(true);
    setErr("");
    try {
      const [statusRes, configRes] = await Promise.all([
        fetch("/api/bot/ocr-status", { cache: "no-store" }),
        fetch("/api/ocr/config", { cache: "no-store" }),
      ]);
      const statusJson = (await statusRes.json().catch(() => ({}))) as OcrStatusResponse & {
        error?: string;
      };
      if (!statusRes.ok) {
        throw new Error(statusJson.error ?? "Gagal memuat status OCR.");
      }
      setStatus(statusJson);

      if (configRes.ok) {
        const configJson = (await configRes.json().catch(() => ({}))) as OcrConfigResponse;
        setConfigData(configJson);
      }

      setTab(statusJson.wizardCompleted ? "records" : "setup");
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : "Gagal memuat halaman OCR.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [statusRes, configRes] = await Promise.all([
          fetch("/api/bot/ocr-status", { cache: "no-store" }),
          fetch("/api/ocr/config", { cache: "no-store" }),
        ]);
        const statusJson = (await statusRes.json().catch(() => ({}))) as OcrStatusResponse & {
          error?: string;
        };
        if (!statusRes.ok) {
          throw new Error(statusJson.error ?? "Gagal memuat status OCR.");
        }
        const configJson = configRes.ok
          ? ((await configRes.json().catch(() => null)) as OcrConfigResponse | null)
          : null;
        if (!active) return;
        setStatus(statusJson);
        if (configJson) setConfigData(configJson);
        setTab(statusJson.wizardCompleted ? "records" : "setup");
      } catch (e: unknown) {
        if (!active) return;
        setErr(e instanceof Error ? e.message : "Gagal memuat halaman OCR.");
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const handleActivated = useCallback((updated: OcrClientConfig) => {
    setConfigData((prev) => (prev ? { ...prev, config: updated } : prev));
    setStatus((prev) =>
      prev
        ? {
            ...prev,
            configured: true,
            isActive: updated.isActive,
            wizardCompleted: true,
          }
        : prev,
    );
  }, []);

  if (loading) {
    return (
      <div className="flex min-h-[280px] items-center justify-center gap-2 text-sm text-fg-muted">
        <SpinnerGap size={20} className="animate-spin" />
        Memuat konfigurasi OCR...
      </div>
    );
  }

  if (err || !status) {
    return (
      <div className="mx-auto max-w-2xl space-y-4 py-8">
        <div className="flex items-start gap-2 rounded-2xl border border-rose-200 bg-rose-50 p-5 text-sm text-rose-800">
          <WarningCircle size={20} className="mt-0.5 shrink-0" />
          <div>
            <p className="font-semibold">Gagal memuat halaman OCR</p>
            <p className="mt-1 text-rose-700">{err || "Status OCR tidak tersedia."}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void loadAll()}
          className="rounded-xl border border-line bg-surface px-4 py-2 text-sm font-medium text-fg hover:border-accent"
        >
          Coba Lagi
        </button>
      </div>
    );
  }

  const isLockedAddon = !status.allowed && status.reason === "addon_required";
  const canUseWorkspace = status.allowed || status.reason === "quota_exceeded";
  const usagePct = status.max > 0 ? Math.min(100, Math.round((status.used / status.max) * 100)) : 0;
  const overflowAvailable =
    status.source === "demo_trial" ? Math.max(0, status.max - status.baseQuota) : 0;
  const overflowAiEquivalent = overflowAvailable * 2;

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-accent/15 text-accent-bright">
              <Scan size={20} />
            </span>
            <h1 className="text-xl font-semibold text-fg">OCR Gambar</h1>
          </div>
          <p className="mt-1.5 text-sm text-fg-muted">
            Ekstraksi dan verifikasi otomatis bukti transfer, kuitansi, atau dokumen dari WhatsApp
            dan Livechat.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={status.isActive ? "success" : "neutral"}>
            {status.isActive ? "OCR Aktif" : "Belum Aktif"}
          </Badge>
          {status.source === "demo_trial" && <Badge tone="info">Demo 14 Hari</Badge>}
        </div>
      </div>

      {/* Quota Banner */}
      {!isLockedAddon && (
        <div className="rounded-2xl border border-line bg-surface p-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-sm font-semibold text-fg">{tierDisplayName(status.tier)}</p>
                {status.periodKey && (
                  <span className="font-mono text-xs text-fg-faint">
                    Periode: {status.periodKey}
                  </span>
                )}
              </div>
              <p className="text-xs text-fg-muted">
                Kuota terpakai:{" "}
                <span className="font-mono font-semibold text-fg">
                  {status.used} / {status.max}
                </span>{" "}
                gambar
                {status.source === "demo_trial"
                  ? overflowAvailable > 0
                    ? ` (${status.baseQuota} kuota dasar + ${overflowAvailable} konversi sisa limit chat AI)`
                    : " (kuota dasar harian Demo 14 Hari)"
                  : ""}
              </p>
            </div>

            <Link
              href="/langganan"
              className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-ink-2 px-3.5 py-2 text-xs font-medium text-fg hover:border-accent"
            >
              Kelola Paket <ArrowRight size={13} />
            </Link>
          </div>

          {status.max > 0 && (
            <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-surface-2">
              <div
                className={`h-full rounded-full transition-all ${
                  usagePct >= 90 ? "bg-amber-500" : "bg-accent"
                }`}
                style={{ width: `${usagePct}%` }}
              />
            </div>
          )}

          {status.source === "demo_trial" && (
            <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-sky-200 bg-sky-50 px-3.5 py-2.5 text-xs text-sky-800">
              <ClockCountdown size={16} className="shrink-0" />
              <span>
                <strong>Demo 14 Hari:</strong> Kuota dasar harian{" "}
                <span className="font-mono font-semibold">{status.baseQuota}</span> gambar
                {overflowAvailable > 0 && (
                  <>
                    {" "}
                    + <span className="font-mono font-semibold">{overflowAvailable}</span> tambahan
                    dari konversi sisa limit balasan AI (
                    <span className="font-mono">{overflowAiEquivalent}</span> unit AI ÷ 2) = total{" "}
                    <span className="font-mono font-semibold">{status.max}</span> gambar hari ini.
                  </>
                )}
                {overflowAvailable === 0 && "."} Pemakaian di atas kuota dasar memakai sisa kuota
                balasan AI harian dengan bobot <strong>2×</strong> per gambar (reset 00:00 WIB).
                {status.overflowUsed > 0 && (
                  <>
                    {" "}
                    Saat ini: <span className="font-mono">{status.overflowUsed}</span> gambar
                    overflow (<span className="font-mono">{status.overflowAiUnits}</span> unit AI).
                  </>
                )}
              </span>
            </div>
          )}
        </div>
      )}

      {/* Locked / Upgrade Card when addon_required */}
      {isLockedAddon ? (
        <div className="rounded-2xl border border-line bg-surface p-8 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-accent/15 text-accent-bright">
            <LockSimple size={24} />
          </div>
          <h2 className="mt-4 text-lg font-semibold text-fg">
            Aktifkan Add-on OCR Gambar untuk Menggunakan Fitur Ini
          </h2>
          <p className="mx-auto mt-2 max-w-xl text-sm text-fg-muted">
            Otomatiskan verifikasi bukti transfer, kuitansi, dan dokumen pelanggan langsung di
            WhatsApp &amp; Livechat dengan deteksi duplikat, aturan eskalasi, dan riwayat 90 hari.
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <Link
              href="/langganan"
              className="inline-flex items-center gap-2 rounded-xl bg-accent px-5 py-2.5 text-sm font-semibold text-white hover:opacity-90"
            >
              Lihat Paket &amp; Add-on <ArrowRight size={15} />
            </Link>
          </div>
        </div>
      ) : !canUseWorkspace ? (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-6">
          <h2 className="text-base font-semibold text-amber-800">
            {deniedReasonCopy(status.reason).title}
          </h2>
          <p className="mt-1.5 text-sm text-amber-800/90">
            {deniedReasonCopy(status.reason).description}
          </p>
          <Link
            href="/langganan"
            className="mt-4 inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-100 px-4 py-2 text-xs font-semibold text-amber-900 hover:bg-amber-200"
          >
            Buka Halaman Langganan <ArrowRight size={13} />
          </Link>
        </div>
      ) : (
        <>
          {status.reason === "quota_exceeded" && (
            <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
              <WarningCircle size={18} className="mt-0.5 shrink-0" />
              <span>
                <strong>{deniedReasonCopy("quota_exceeded").title}:</strong>{" "}
                {deniedReasonCopy("quota_exceeded").description}
              </span>
            </div>
          )}

          {/* Tabs */}
          <div className="flex items-center gap-1 border-b border-line">
            <button
              type="button"
              onClick={() => setTab("setup")}
              className={`inline-flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-medium transition-colors ${
                tab === "setup"
                  ? "border-accent text-fg"
                  : "border-transparent text-fg-muted hover:text-fg"
              }`}
            >
              <SlidersHorizontal size={16} />
              Setup / Konfigurasi
            </button>
            <button
              type="button"
              onClick={() => setTab("records")}
              className={`inline-flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-medium transition-colors ${
                tab === "records"
                  ? "border-accent text-fg"
                  : "border-transparent text-fg-muted hover:text-fg"
              }`}
            >
              <Scan size={16} />
              Riwayat OCR
            </button>
          </div>

          {tab === "setup" ? (
            configData ? (
              <OcrSetupWizard
                initialConfig={configData.config}
                presets={configData.presets}
                tier={status.tier}
                canManage={configData.canManage}
                onActivated={handleActivated}
              />
            ) : (
              <div className="rounded-2xl border border-rose-200 bg-rose-50 p-5 text-sm text-rose-800">
                Gagal memuat konfigurasi OCR. Silakan muat ulang halaman.
              </div>
            )
          ) : (
            <OcrRecordsTable />
          )}
        </>
      )}
    </div>
  );
}
