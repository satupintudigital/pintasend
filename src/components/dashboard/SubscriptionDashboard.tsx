"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  ArrowUpRight,
  Bank,
  Buildings,
  Check,
  CheckCircle,
  Coins,
  CreditCard,
  Receipt,
  Table,
  Warning,
  WhatsappLogo,
  X,
} from "@phosphor-icons/react";
import type { PublicCatalog, PublicPlan } from "@/lib/catalog";
import { whatsappContactUrl } from "@/lib/contact";
import { PricingComparison } from "@/components/landing/PricingComparison";
import { StatusBadge } from "@/components/ui/Badge";
import { ErrorBanner } from "@/components/ui/ErrorBanner";
import { RefreshButton } from "@/components/ui/RefreshButton";
import { formatDate, formatDateTime, formatNumber, formatRupiah } from "@/lib/format";
import { notify } from "@/lib/notify";

const DEMO_PLAN_ID = "00000000-0000-7000-8000-000000000104";
const DEMO_TOTAL_DAYS = 14;
const DAY_MS = 24 * 60 * 60 * 1000;

interface MyPlan {
  planId: string | null;
  planName: string | null;
  planKind: string | null;
  priceMonthly: number | null;
  priceDisplay: string | null;
  maxMessagesPerMonth: number | null;
  maxAiRepliesPerDay?: number | null;
  maxDevices: number | null;
  maxUsers: number | null;
  activatedAt: string | null;
  suspendedAt: string | null;
  planAssignedAt: string | null;
  planPeriodEnd: string | null;
  waiveActivationFee?: boolean | null;
}

interface OrderRow {
  id: string;
  kind: string;
  status: string;
  amount: number;
  payCode: string | null;
  checkoutUrl: string | null;
  payMethod: string | null;
  expiresAt: string | null;
  paidAt: string | null;
  createdAt: string;
}

interface OcrAccessSummary {
  allowed: boolean;
  tier: "basic" | "standard" | "smart" | null;
  source: "addon" | "demo_trial" | null;
  used: number;
  max: number;
  baseQuota: number;
  overflowUsed: number;
  overflowAiUnits: number;
  periodKey: string | null;
  reason: string;
}

const OCR_TIER_LABEL: Record<string, string> = {
  basic: "Basic",
  standard: "Standard",
  smart: "Smart",
};

interface MyResponse {
  catalogScope?: "umkm" | "campus";
  catalog: PublicCatalog;
  plan: MyPlan | null;
  balance: number;
  aiWalletBalance?: number;
  orders: OrderRow[];
  pending: boolean;
  isDemo?: boolean;
  trialEndsAt?: string | null;
  trialExpired?: boolean;
  deviceCount: number;
  renewalTriggered: boolean;
  ocr?: OcrAccessSummary | null;
}

const KIND_LABEL: Record<string, string> = {
  first_subscription: "Paket pertama",
  renewal_subscription: "Perpanjangan paket",
  addon: "Add-on",
  topup: "Top-up pulsa",
  ai_wallet_topup: "Top-up AI Wallet",
};

function getTrialProgress(trialEndsAt: string | null | undefined) {
  if (!trialEndsAt) return { daysLeft: 0, elapsedPercent: 100 };
  const endMs = new Date(trialEndsAt).getTime();
  if (!Number.isFinite(endMs)) return { daysLeft: 0, elapsedPercent: 100 };
  const daysLeft = Math.max(0, Math.ceil((endMs - Date.now()) / DAY_MS));
  const used = Math.min(DEMO_TOTAL_DAYS, Math.max(0, DEMO_TOTAL_DAYS - daysLeft));
  return {
    daysLeft,
    elapsedPercent: Math.round((used / DEMO_TOTAL_DAYS) * 100),
  };
}

function planCheckoutHref(plan: PublicPlan, isCampus = false): string {
  if (plan.kind === "prepaid") {
    return `/checkout?topup=1&plan=${encodeURIComponent(plan.id)}`;
  }
  const base = `/checkout?plan=${encodeURIComponent(plan.id)}`;
  return isCampus || plan.waiveActivationFee ? `${base}&term=3` : base;
}

function isRecommendedPlan(plans: PublicPlan[], plan: PublicPlan, isCampus = false): boolean {
  const subs = plans.filter((p) => p.kind === "subscription");
  if (subs.length === 0) return false;
  if (isCampus) {
    const preferred =
      subs.find((p) => {
        const n = p.name.toLowerCase();
        return n.includes("kampus pro") || n.includes("mocha plus");
      }) ??
      subs[1] ??
      subs[0];
    return preferred.id === plan.id;
  }
  const preferred = subs.find((p) => p.name.toLowerCase() === "latte") ?? subs[0];
  return preferred.id === plan.id;
}

function displayPlanTagline(plan: PublicPlan): string {
  if (
    plan.tagline?.trim().toLowerCase() === "unlimited" &&
    plan.maxMessagesPerMonth != null
  ) {
    return "Kapasitas tinggi bulanan";
  }
  return plan.tagline;
}

function EnterpriseContactBand({
  compact = false,
  isCampus = false,
}: {
  compact?: boolean;
  isCampus?: boolean;
}) {
  const href = whatsappContactUrl(
    isCampus
      ? "Halo SatuPintuDigital, saya ingin konsultasi paket Kampus Enterprise PintaSend untuk kebutuhan universitas kami."
      : "Halo SatuPintuDigital, saya ingin konsultasi paket Enterprise PintaSend untuk kebutuhan bisnis kami.",
  );
  return (
    <article
      className={`flex flex-col gap-5 rounded-2xl border border-slate-200 bg-gradient-to-br from-slate-50 via-surface to-emerald-50/40 ${
        compact ? "p-5 sm:flex-row sm:items-center sm:justify-between" : "p-6 lg:flex-row lg:items-center lg:justify-between"
      }`}
    >
      <div className="min-w-0 space-y-2">
        <div className="flex flex-wrap items-center gap-2.5">
          <Buildings size={20} weight="duotone" className="shrink-0 text-slate-900" />
          <h3 className="font-display text-lg font-semibold tracking-tight text-fg">
            {isCampus ? "Kampus Enterprise" : "Enterprise"}
          </h3>
          <span className="rounded-full border border-slate-200 bg-surface px-2.5 py-0.5 text-[11px] font-semibold text-fg-muted">
            {isCampus ? "Mulai Rp 2.499.000/bln" : "Kustom"}
          </span>
        </div>
        <p className="max-w-[62ch] text-sm text-fg-muted">
          {isCampus
            ? "Untuk 1 kampus penuh atau multi-fakultas (PMB, Humas, Kemahasiswaan, Akademik/BAAK, Keuangan) dengan onboarding, pelatihan admin, dan dukungan prioritas."
            : "Untuk organisasi dengan volume pesan tinggi, banyak perangkat/divisi, integrasi sistem internal, atau kebutuhan SLA khusus."}
        </p>
        {!compact && (
          <ul className="grid gap-x-6 gap-y-1.5 pt-1 text-xs text-fg-muted sm:grid-cols-2">
            {isCampus ? (
              <>
                <li className="flex items-center gap-2">
                  <Check size={14} weight="bold" className="shrink-0 text-emerald-600" />
                  10+ user &amp; 4+ perangkat WhatsApp (kustom)
                </li>
                <li className="flex items-center gap-2">
                  <Check size={14} weight="bold" className="shrink-0 text-emerald-600" />
                  Kuota pesan, Kredit AI &amp; storage skala kampus
                </li>
                <li className="flex items-center gap-2">
                  <Check size={14} weight="bold" className="shrink-0 text-emerald-600" />
                  Remove Watermark &amp; Random Delay termasuk
                </li>
                <li className="flex items-center gap-2">
                  <Check size={14} weight="bold" className="shrink-0 text-emerald-600" />
                  Onboarding, pelatihan admin &amp; dukungan prioritas
                </li>
              </>
            ) : (
              <>
                <li className="flex items-center gap-2">
                  <Check size={14} weight="bold" className="shrink-0 text-emerald-600" />
                  Perangkat WhatsApp &amp; user kustom
                </li>
                <li className="flex items-center gap-2">
                  <Check size={14} weight="bold" className="shrink-0 text-emerald-600" />
                  Kuota pesan &amp; balasan AI sesuai skala
                </li>
                <li className="flex items-center gap-2">
                  <Check size={14} weight="bold" className="shrink-0 text-emerald-600" />
                  Bantuan integrasi API, webhook &amp; SSO
                </li>
                <li className="flex items-center gap-2">
                  <Check size={14} weight="bold" className="shrink-0 text-emerald-600" />
                  Dukungan teknis prioritas SatuPintuDigital
                </li>
              </>
            )}
          </ul>
        )}
      </div>

      <div className="flex shrink-0 flex-col items-start gap-2 sm:items-end">
        {!compact && (
          <p className="text-xs font-medium text-fg-faint">
            {isCampus ? "Skema kontrak 3 / 6 / 12 bulan" : "Penawaran menyesuaikan kebutuhan"}
          </p>
        )}
        <a
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white transition-all hover:bg-slate-800 active:scale-[0.98] sm:w-auto"
        >
          <WhatsappLogo size={17} weight="fill" className="text-emerald-400" />
          Hubungi Kami
          <ArrowUpRight size={14} weight="bold" />
        </a>
      </div>
    </article>
  );
}

export function SubscriptionDashboard() {
  const router = useRouter();
  const [data, setData] = useState<MyResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [topupOpen, setTopupOpen] = useState(false);
  const [compareOpen, setCompareOpen] = useState(false);
  const [topupMessages, setTopupMessages] = useState(100);

  const fetchMy = useCallback(async () => {
    const r = await fetch("/api/billing/my");
    if (r.ok) return r.json() as Promise<MyResponse>;
    const body = (await r.json().catch(() => null)) as { error?: string } | null;
    throw new Error(body?.error || `Gagal memuat data langganan (HTTP ${r.status}).`);
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const d = await fetchMy();
      setData(d);
      setError("");
      notify.success("Data langganan diperbarui");
    } catch (err: unknown) {
      const msg =
        err instanceof Error && err.message ? err.message : "Gagal memuat data langganan.";
      setError(msg);
      notify.error("Gagal memuat data langganan", msg);
    } finally {
      setLoading(false);
    }
  }, [fetchMy]);

  useEffect(() => {
    let mounted = true;
    fetchMy()
      .then((d: MyResponse) => {
        if (mounted) {
          setData(d);
          setError("");
        }
      })
      .catch((err: unknown) => {
        const msg =
          err instanceof Error && err.message ? err.message : "Gagal memuat data langganan.";
        if (mounted) {
          setError(msg);
          notify.error("Gagal memuat data langganan", msg);
        }
      });
    return () => {
      mounted = false;
    };
  }, [fetchMy]);

  useEffect(() => {
    if (!topupOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setTopupOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [topupOpen]);

  const minMessages = data
    ? Math.ceil(data.catalog.settings.creditMinTopupRp / data.catalog.settings.creditPerMessageRp)
    : 50;
  const rate = data?.catalog.settings.creditPerMessageRp ?? 400;

  const purchasableAddons = useMemo(
    () => (data?.catalog.addons ?? []).filter((a) => a.priceMonthly != null),
    [data],
  );

  const upgradePlans = useMemo(
    () =>
      (data?.catalog.plans ?? [])
        .filter(
          (p) =>
            p.id !== DEMO_PLAN_ID &&
            (p.kind === "prepaid" || (p.priceMonthly != null && p.priceMonthly > 0)),
        )
        .sort((a, b) => {
          if (a.kind !== b.kind) return a.kind === "subscription" ? -1 : 1;
          return (a.priceMonthly ?? 0) - (b.priceMonthly ?? 0);
        }),
    [data],
  );

  const firstSubscriptionPlan = useMemo(
    () => upgradePlans.find((p) => p.kind === "subscription") ?? null,
    [upgradePlans],
  );

  if (error) {
    return (
      <ErrorBanner
        message={
          <div>
            <p className="font-semibold">Tidak dapat memuat langganan</p>
            <p className="mt-0.5 text-rose-800">{error}</p>
          </div>
        }
        onRetry={load}
      />
    );
  }

  if (!data) {
    return (
      <div className="space-y-6" aria-busy="true" aria-label="Memuat data langganan">
        <div className="h-12 w-56 animate-pulse rounded-xl bg-surface-2" />
        <div className="h-44 animate-pulse rounded-2xl bg-slate-900/10" />
        <div className="grid gap-4 md:grid-cols-3">
          <div className="h-64 animate-pulse rounded-2xl border border-line bg-surface" />
          <div className="h-64 animate-pulse rounded-2xl border border-line bg-surface" />
          <div className="h-64 animate-pulse rounded-2xl border border-line bg-surface" />
        </div>
      </div>
    );
  }

  const { plan, pending, trialEndsAt, trialExpired } = data;
  const isCampus =
    data.catalogScope === "campus" ||
    data.catalog.scope === "campus" ||
    Boolean(plan?.waiveActivationFee);
  const isDemo = Boolean(data.isDemo ?? (plan?.planId === DEMO_PLAN_ID || trialEndsAt));
  const { daysLeft, elapsedPercent } = getTrialProgress(trialEndsAt);
  const trialDateLabel = trialEndsAt ? formatDate(trialEndsAt) : null;
  const canPayRenewal =
    plan && !pending && !isDemo && plan.planId && plan.planKind === "subscription" && plan.planPeriodEnd
      ? new Date(plan.planPeriodEnd) <= new Date()
      : false;

  const checkoutHref = firstSubscriptionPlan
    ? planCheckoutHref(firstSubscriptionPlan, isCampus)
    : "/checkout";

  const devicePct =
    plan?.maxDevices && plan.maxDevices > 0
      ? Math.min(100, Math.round((data.deviceCount / plan.maxDevices) * 100))
      : 0;

  return (
    <div className="space-y-8">
      {/* Header tunggal & ringkas */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-fg sm:text-[1.75rem]">
            Langganan
          </h1>
          <p className="mt-1 text-sm text-fg-muted">
            {isDemo
              ? isCampus
                ? "Kelola status evaluasi, kapasitas aktif, dan transisi ke paket khusus universitas."
                : "Kelola status evaluasi, kapasitas aktif, dan transisi ke paket produksi."
              : "Kelola paket aktif, saldo pulsa pesan, add-on, dan riwayat tagihan."}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          {!isDemo && !pending && upgradePlans.length > 0 && (
            <button
              type="button"
              onClick={() => setCompareOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-3.5 py-1.5 text-xs font-semibold text-fg transition-colors hover:border-slate-900 hover:bg-slate-900 hover:text-white"
            >
              <Table size={14} weight="bold" /> Bandingkan fitur
            </button>
          )}
          <RefreshButton size="sm" loading={loading} onRefresh={load} />
          {!isDemo && !pending && (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-800">
              <CheckCircle size={14} weight="fill" /> Tenant aktif
            </span>
          )}
        </div>
      </div>

      {/* Pending activation banner (non-demo saja) */}
      {pending && !isDemo && (
        <div className="flex flex-col gap-4 rounded-2xl border border-amber-300 bg-amber-50 p-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <Warning size={20} weight="fill" className="mt-0.5 shrink-0 text-amber-900" />
            <div>
              <p className="font-display text-base font-semibold text-amber-900">Akun belum aktif</p>
              <p className="mt-0.5 text-sm text-amber-900/90">
                Pilih paket bulanan atau isi pulsa Espresso untuk mengaktifkan layanan.
              </p>
            </div>
          </div>
          <Link
            href={checkoutHref}
            className="inline-flex shrink-0 items-center justify-center gap-2 rounded-full bg-accent px-5 py-2.5 text-sm font-semibold text-accent-ink transition-colors hover:bg-accent-bright active:scale-[0.98]"
          >
            Aktivasi sekarang <ArrowRight size={15} weight="bold" />
          </Link>
        </div>
      )}

      {isDemo ? (
        <>
          {/* Enterprise Trial Status Panel — SATU sumber kebenaran, nol pengulangan */}
          <section
            aria-label="Status evaluasi dan kuota aktif"
            className="overflow-hidden rounded-2xl bg-slate-950 text-white shadow-[0_12px_32px_-12px_rgba(15,23,42,0.35)]"
          >
            <div className="grid gap-6 p-6 lg:grid-cols-12 lg:items-center lg:gap-8 lg:p-7">
              {/* Kolom kiri: sisa waktu & progress bar */}
              <div className="lg:col-span-5">
                <div className="flex flex-wrap items-center gap-2.5">
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                      trialExpired
                        ? "bg-rose-500/20 text-rose-200"
                        : "bg-emerald-500/20 text-emerald-300"
                    }`}
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        trialExpired ? "bg-rose-400" : "bg-emerald-400"
                      }`}
                    />
                    {trialExpired ? "Evaluasi berakhir" : "Masa evaluasi"}
                  </span>
                  {trialDateLabel && (
                    <span className="bk-tabular text-xs text-slate-400">
                      {trialExpired ? `Berakhir ${trialDateLabel}` : `Hingga ${trialDateLabel}`}
                    </span>
                  )}
                </div>

                <div className="mt-3 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <p className="bk-tabular font-display text-3xl font-semibold tracking-tight text-white sm:text-4xl">
                    {trialExpired ? "0 hari" : `${daysLeft} hari`}
                  </p>
                  <span className="text-sm text-slate-300">
                    {trialExpired ? "perlu aktivasi paket" : "tersisa"}
                  </span>
                </div>

                {/* Progress bar masa evaluasi */}
                <div className="mt-4">
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                    <div
                      className={`h-full rounded-full transition-all duration-500 ease-[var(--ease-out)] ${
                        trialExpired ? "bg-rose-500" : "bg-emerald-400"
                      }`}
                      style={{ width: `${Math.max(4, elapsedPercent)}%` }}
                    />
                  </div>
                  <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-400">
                    <span>Terpakai {elapsedPercent}%</span>
                    <span>Tanpa tagihan &amp; tanpa biaya tambahan</span>
                  </div>
                </div>
              </div>

              {/* Kolom kanan: 5 metrik kuota terukur dengan hairline divider */}
              <dl className="grid grid-cols-2 gap-x-5 gap-y-5 border-t border-white/10 pt-5 sm:grid-cols-3 lg:col-span-7 lg:grid-cols-5 lg:border-l lg:border-t-0 lg:pl-8 lg:pt-0">
                <div>
                  <dt className="text-xs text-slate-400">Device WA</dt>
                  <dd className="bk-tabular mt-1 font-display text-2xl font-semibold text-white">
                    {data.deviceCount}
                    <span className="text-sm font-normal text-slate-400">
                      /{plan?.maxDevices ?? 2}
                    </span>
                  </dd>
                  <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-white/10">
                    <div
                      className="h-full rounded-full bg-emerald-400"
                      style={{ width: `${devicePct}%` }}
                    />
                  </div>
                </div>
                <div>
                  <dt className="text-xs text-slate-400">Tim / User</dt>
                  <dd className="bk-tabular mt-1 font-display text-2xl font-semibold text-white">
                    {plan?.maxUsers ?? 1}
                  </dd>
                  <p className="mt-1.5 text-[11px] text-slate-400">Akses owner</p>
                </div>
                <div>
                  <dt className="text-xs text-slate-400">Balasan AI/hari</dt>
                  <dd className="bk-tabular mt-1 font-display text-2xl font-semibold text-white">
                    {formatNumber(plan?.maxAiRepliesPerDay ?? 50)}
                  </dd>
                  <p className="mt-1.5 text-[11px] text-slate-400">Reset 00:00 WIB</p>
                </div>
                <div>
                  <dt className="text-xs text-slate-400">OCR/hari</dt>
                  <dd className="bk-tabular mt-1 font-display text-2xl font-semibold text-white">
                    {data.ocr ? (
                      <>
                        {formatNumber(data.ocr.used)}
                        <span className="text-sm font-normal text-slate-400">
                          /{formatNumber(data.ocr.max)}
                        </span>
                      </>
                    ) : (
                      "10"
                    )}
                  </dd>
                  <p
                    className={`mt-1.5 text-[11px] ${
                      data.ocr?.reason === "quota_exceeded" ? "text-amber-300" : "text-slate-400"
                    }`}
                  >
                    <Link href="/ocr" className="hover:text-emerald-300 hover:underline">
                      {data.ocr && data.ocr.overflowUsed > 0
                        ? `+${formatNumber(data.ocr.overflowUsed)} overflow (${formatNumber(data.ocr.overflowAiUnits)} AI)`
                        : "10 dasar · 2× sisa AI"}
                    </Link>
                  </p>
                </div>
                <div>
                  <dt className="text-xs text-slate-400">Chat/bulan</dt>
                  <dd className="mt-1 font-display text-2xl font-semibold text-white">∞</dd>
                  <p className="mt-1.5 text-[11px] text-slate-400">Tanpa batas</p>
                </div>
              </dl>
            </div>

            {/* Footer catatan kebijakan — satu baris ringkas */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/10 bg-white/[0.03] px-6 py-3 text-xs text-slate-300 lg:px-7">
              <span>
                Saat kuota AI harian penuh, balasan otomatis beralih ke bot keyword &amp; menu. Add-on dan top-up pulsa aktif setelah upgrade.
              </span>
              <a
                href="#pilih-paket"
                className="inline-flex shrink-0 items-center gap-1 font-semibold text-emerald-300 transition-colors hover:text-emerald-200"
              >
                Bandingkan paket <ArrowRight size={13} weight="bold" />
              </a>
            </div>
          </section>

          {/* Dynamic 3-column Pricing Tier Grid */}
          <section id="pilih-paket" className="scroll-mt-24 space-y-4">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <h2 className="font-display text-xl font-semibold tracking-tight text-fg">
                  {isCampus ? "Paket PintaSend for Campus" : "Pilih paket untuk produksi"}
                </h2>
                <p className="mt-1 text-sm text-fg-muted">
                  {isCampus
                    ? "Katalog khusus universitas / perguruan tinggi. Data percakapan, perangkat, dan konfigurasi AI langsung terbawa."
                    : "Data percakapan, perangkat, dan konfigurasi AI Anda langsung terbawa tanpa setup ulang."}
                </p>
              </div>
              {upgradePlans.length > 0 && (
                <button
                  type="button"
                  onClick={() => setCompareOpen(true)}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-line bg-surface px-4 py-2 text-xs font-semibold text-fg transition-colors hover:border-slate-900 hover:bg-slate-900 hover:text-white"
                >
                  <Table size={15} weight="bold" />
                  Bandingkan fitur lengkap
                </button>
              )}
            </div>

            {isCampus && (
              <p className="rounded-xl border border-emerald-200/80 bg-emerald-50/70 px-4 py-2.5 text-xs text-emerald-900">
                Termin langganan kampus minimal <strong>3 bulan</strong> · Pilihan <strong>6 bulan</strong> (bayar 5, gratis 1) atau <strong>12 bulan</strong> (bayar 10, gratis 2 — hemat 17%) · <strong>Bebas biaya aktivasi</strong>.
              </p>
            )}

            {upgradePlans.length === 0 ? (
              <div className="rounded-2xl border border-line bg-surface p-6">
                <Link
                  href="/checkout"
                  className="inline-flex items-center gap-2 rounded-full bg-accent px-5 py-2.5 text-sm font-semibold text-accent-ink transition-colors hover:bg-accent-bright"
                >
                  Lihat pilihan paket <ArrowRight size={15} weight="bold" />
                </Link>
              </div>
            ) : (
              <div
                className={`grid gap-5 md:grid-cols-2 ${
                  upgradePlans.length === 2 ? "" : "lg:grid-cols-3"
                }`}
              >
                {upgradePlans.map((p) => {
                  const isPrepaid = p.kind === "prepaid";
                  const recommended = isRecommendedPlan(upgradePlans, p, isCampus);
                  const features = isCampus ? (p.features ?? []) : (p.features ?? []).slice(0, 5);
                  return (
                    <article
                      key={p.id}
                      className={`group relative flex flex-col rounded-2xl border p-6 transition-all duration-200 ${
                        recommended
                          ? "border-emerald-500/60 bg-surface shadow-[0_10px_28px_-14px_rgba(16,185,129,0.32)]"
                          : "border-line bg-surface shadow-[0_1px_2px_rgba(15,23,42,0.04)] hover:border-slate-300 hover:shadow-[0_8px_24px_-14px_rgba(15,23,42,0.14)]"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <h3 className="font-display text-lg font-semibold tracking-tight text-fg">
                            {p.name}
                          </h3>
                          <p className="mt-0.5 text-xs text-fg-muted">{displayPlanTagline(p)}</p>
                        </div>
                        {recommended && (
                          <span className="shrink-0 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800">
                            {isCampus ? "Rekomendasi" : "Populer"}
                          </span>
                        )}
                      </div>

                      <div className="mt-5 flex items-baseline gap-1.5 border-b border-line-soft pb-5">
                        {isPrepaid ? (
                          <>
                            <span className="bk-tabular font-display text-3xl font-semibold tracking-tight text-fg">
                              {p.pricePerMessage != null ? formatRupiah(p.pricePerMessage) : "Prepaid"}
                            </span>
                            {p.pricePerMessage != null && (
                              <span className="text-xs text-fg-faint">/ pesan</span>
                            )}
                          </>
                        ) : (
                          <>
                            <span className="bk-tabular font-display text-3xl font-semibold tracking-tight text-fg">
                              {p.priceMonthly != null ? formatRupiah(p.priceMonthly) : "Custom"}
                            </span>
                            {p.priceMonthly != null && (
                              <span className="text-xs text-fg-faint">/ bulan</span>
                            )}
                          </>
                        )}
                      </div>

                      <ul className="mt-5 space-y-2.5 text-sm text-fg-muted">
                        {features.map((feat, idx) => (
                          <li key={idx} className="flex items-start gap-2.5">
                            <Check
                              size={15}
                              weight="bold"
                              className={`mt-1 shrink-0 ${
                                recommended ? "text-emerald-600" : "text-fg-faint"
                              }`}
                            />
                            <span className="leading-snug">{feat}</span>
                          </li>
                        ))}
                      </ul>

                      <div className="mt-auto pt-6">
                        <Link
                          href={planCheckoutHref(p, isCampus)}
                          className={`inline-flex w-full items-center justify-center gap-2 rounded-full px-5 py-2.5 text-sm font-semibold transition-all active:scale-[0.98] ${
                            recommended
                              ? "bg-accent text-accent-ink hover:bg-accent-bright"
                              : "border border-line bg-surface text-fg hover:border-slate-900 hover:bg-slate-900 hover:text-white"
                          }`}
                        >
                          {isPrepaid ? `Isi pulsa ${p.name}` : `Pilih ${p.name}`}
                          <ArrowRight size={14} weight="bold" />
                        </Link>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}

            <EnterpriseContactBand isCampus={isCampus} />
          </section>
        </>
      ) : (
        <>
          {/* Non-demo: Enterprise active plan band + Prepaid balance card */}
          <div className="grid gap-6 lg:grid-cols-12">
            <section className="overflow-hidden rounded-2xl bg-slate-950 p-6 text-white shadow-[0_12px_32px_-12px_rgba(15,23,42,0.32)] lg:col-span-7 lg:p-7">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="font-display text-2xl font-semibold tracking-tight text-white">
                    {plan?.planId ? plan.planName : "Belum ada paket"}
                  </h2>
                  <p className="bk-tabular mt-1 text-sm text-slate-300">
                    {plan?.planId
                      ? plan.planKind === "prepaid"
                        ? "Prepaid · Bayar sesuai pemakaian"
                        : plan.priceDisplay ??
                          (plan.priceMonthly != null ? `${formatRupiah(plan.priceMonthly)}/bulan` : "")
                      : "Pilih paket berbayar untuk mengaktifkan seluruh kapasitas workspace."}
                  </p>
                </div>
                <CreditCard size={22} className="shrink-0 text-emerald-400" />
              </div>

              {plan?.planId ? (
                <>
                  <dl className="mt-6 grid grid-cols-2 gap-5 border-t border-white/10 pt-5 sm:grid-cols-4">
                    <div>
                      <dt className="text-xs text-slate-400">Device WA</dt>
                      <dd className="bk-tabular mt-1 font-display text-2xl font-semibold text-white">
                        {data.deviceCount}
                        <span className="text-sm font-normal text-slate-400">
                          /{plan.maxDevices ?? "∞"}
                        </span>
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-slate-400">User</dt>
                      <dd className="bk-tabular mt-1 font-display text-2xl font-semibold text-white">
                        {plan.maxUsers ?? "∞"}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-slate-400">Pesan/bln</dt>
                      <dd className="bk-tabular mt-1 font-display text-2xl font-semibold text-white">
                        {plan.planKind === "prepaid"
                          ? "—"
                          : plan.maxMessagesPerMonth != null
                            ? formatNumber(plan.maxMessagesPerMonth)
                            : "∞"}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-slate-400">OCR/bln</dt>
                      <dd className="bk-tabular mt-1 font-display text-2xl font-semibold text-white">
                        {data.ocr?.tier ? (
                          <>
                            {formatNumber(data.ocr.used)}
                            <span className="text-sm font-normal text-slate-400">
                              /{formatNumber(data.ocr.max)}
                            </span>
                          </>
                        ) : (
                          "—"
                        )}
                      </dd>
                      <p
                        className={`mt-1 text-[11px] ${
                          data.ocr?.reason === "quota_exceeded"
                            ? "text-amber-300"
                            : "text-slate-400"
                        }`}
                      >
                        {data.ocr?.tier ? (
                          <Link href="/ocr" className="hover:text-emerald-300 hover:underline">
                            {data.ocr.reason === "quota_exceeded"
                              ? `Kuota habis · ${OCR_TIER_LABEL[data.ocr.tier] ?? data.ocr.tier}`
                              : `Tier ${OCR_TIER_LABEL[data.ocr.tier] ?? data.ocr.tier}`}
                          </Link>
                        ) : (
                          "Add-on"
                        )}
                      </p>
                    </div>
                  </dl>
                  {plan.planPeriodEnd && (
                    <p className="mt-5 text-xs text-slate-400">
                      Periode berakhir:{" "}
                      <span className="bk-tabular font-medium text-slate-200">
                        {formatDateTime(plan.planPeriodEnd)}
                      </span>
                      {canPayRenewal && (
                        <Link
                          href="/checkout?kind=renewal"
                          className="ml-2.5 font-semibold text-emerald-300 hover:text-emerald-200 hover:underline"
                        >
                          Perpanjang sekarang →
                        </Link>
                      )}
                    </p>
                  )}
                </>
              ) : (
                <div className="mt-6">
                  <Link
                    href={checkoutHref}
                    className="inline-flex items-center gap-2 rounded-full bg-accent px-5 py-2.5 text-sm font-semibold text-accent-ink transition-colors hover:bg-accent-bright"
                  >
                    Pilih paket <ArrowRight size={15} weight="bold" />
                  </Link>
                </div>
              )}
            </section>

            {/* Saldo pulsa pesan */}
            <section className="flex flex-col justify-between rounded-2xl border border-line bg-surface p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04)] lg:col-span-5 lg:p-7">
              <div>
                <div className="flex items-start justify-between gap-3">
                  <h2 className="font-display text-lg font-semibold text-fg">Pulsa pesan</h2>
                  <Coins size={20} className="shrink-0 text-accent-bright" />
                </div>
                <p className="bk-tabular mt-4 font-display text-4xl font-semibold tracking-tight text-fg">
                  {formatNumber(data.balance)}
                  <span className="ml-1.5 text-base font-normal text-fg-faint">pesan</span>
                </p>
                <p className="bk-tabular mt-1.5 text-xs text-fg-faint">
                  {rate > 0
                    ? `Top-up mulai ${formatRupiah(data.catalog.settings.creditMinTopupRp)} (${formatNumber(minMessages)} pesan @ ${formatRupiah(rate)})`
                    : "Top-up saat saldo menipis."}
                </p>
              </div>
                <button
                  type="button"
                  onClick={() => {
                    setTopupMessages(minMessages);
                    setTopupOpen(true);
                  }}
                  className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-full bg-accent px-5 py-2.5 text-sm font-semibold text-accent-ink transition-colors hover:bg-accent-bright active:scale-[0.98]"
                >
                  <Bank size={15} weight="bold" /> Top-up pulsa
                </button>
                <div className="mt-4 flex items-center justify-between gap-3 rounded-xl border border-line bg-surface-2 px-4 py-3">
                  <div className="min-w-0">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-fg-faint">
                      AI Wallet (Bonus Saldo · Hemat 35%)
                    </p>
                    <p className="bk-tabular mt-0.5 text-sm font-semibold text-fg">
                      {formatRupiah(data.aiWalletBalance ?? 0)}
                    </p>
                  </div>
                  <Link
                    href="/checkout?ai_wallet=1"
                    className="shrink-0 rounded-full border border-line bg-surface px-3.5 py-1.5 text-xs font-semibold text-fg transition-colors hover:border-slate-900 hover:bg-slate-900 hover:text-white"
                  >
                    Top-up
                  </Link>
                </div>
            </section>
          </div>

          {/* Add-on berbayar — hanya tampil untuk tenant non-demo */}
          {purchasableAddons.length > 0 && (
            <section className="rounded-2xl border border-line bg-surface shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
              <div className="border-b border-line px-6 py-4">
                <h2 className="font-display text-lg font-semibold text-fg">Add-on kapasitas</h2>
                <p className="mt-0.5 text-xs text-fg-muted">
                  Tingkatkan kuota AI, Knowledge Base, penyimpanan, atau fitur lanjutan sesuai pertumbuhan tim.
                </p>
              </div>
              <ul className="grid divide-y divide-line-soft sm:grid-cols-2 sm:divide-y-0">
                {purchasableAddons.map((a, idx) => (
                  <li
                    key={a.key}
                    className={`flex items-center justify-between gap-4 px-6 py-4 ${
                      idx >= 2 ? "sm:border-t sm:border-line-soft" : ""
                    } ${idx % 2 === 1 ? "sm:border-l sm:border-line-soft" : ""}`}
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-fg">{a.name}</p>
                      <p className="bk-tabular mt-0.5 text-xs text-fg-faint">
                        {formatRupiah(a.priceMonthly!)}/bulan
                      </p>
                    </div>
                    <Link
                      href={`/checkout?addon=${encodeURIComponent(a.key)}`}
                      className="shrink-0 rounded-full border border-line bg-surface px-4 py-1.5 text-xs font-semibold text-fg transition-colors hover:border-slate-900 hover:bg-slate-900 hover:text-white"
                    >
                      Beli
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <EnterpriseContactBand compact isCampus={isCampus} />
        </>
      )}

      {/* Riwayat tagihan — compact 1-line bar bila kosong pada mode evaluasi */}
      {isDemo && data.orders.length === 0 ? (
        <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-surface px-6 py-4">
          <div className="flex items-center gap-2.5 text-sm font-medium text-fg">
            <Receipt size={18} className="shrink-0 text-fg-faint" />
            <span>Riwayat tagihan</span>
          </div>
          <p className="text-sm text-fg-faint">Belum ada transaksi tercatat.</p>
        </section>
      ) : (
        <section className="rounded-2xl border border-line bg-surface shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <div className="border-b border-line px-6 py-4">
            <h2 className="font-display text-lg font-semibold text-fg">Riwayat tagihan</h2>
          </div>
          {data.orders.length === 0 ? (
            <p className="px-6 py-8 text-center text-sm text-fg-faint">Belum ada transaksi.</p>
          ) : (
            <ul className="divide-y divide-line-soft">
              {data.orders.map((o) => {
                const expiredLocal =
                  o.status === "pending" && o.expiresAt && new Date(o.expiresAt) <= new Date();
                return (
                  <li key={o.id} className="flex flex-wrap items-center gap-3 px-6 py-4">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-fg">
                        {KIND_LABEL[o.kind] ?? o.kind}
                      </p>
                      <p className="bk-tabular mt-0.5 text-xs text-fg-faint">
                        {formatDateTime(o.createdAt)} · {formatRupiah(o.amount)}
                      </p>
                    </div>
                    {o.payMethod ? <StatusBadge domain="payMethod" value={o.payMethod} /> : null}
                    {expiredLocal ? (
                      <StatusBadge domain="order" value="expired" />
                    ) : (
                      <StatusBadge domain="order" value={o.status} />
                    )}
                    {o.status === "pending" && !expiredLocal && (
                      <Link
                        href={`/checkout?orderId=${encodeURIComponent(o.id)}`}
                        className="shrink-0 rounded-full bg-accent px-4 py-1.5 text-xs font-semibold text-accent-ink transition-colors hover:bg-accent-bright"
                      >
                        Bayar Sekarang
                      </Link>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}

      {/* Modal top-up (hanya non-demo) */}
      {!isDemo && topupOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-fg/40 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="topup-modal-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setTopupOpen(false);
          }}
        >
          <div className="w-full max-w-md rounded-2xl border border-line bg-surface p-6 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 id="topup-modal-title" className="font-display text-lg font-semibold text-fg">
                Top-up pulsa pesan
              </h3>
              <button
                type="button"
                aria-label="Tutup modal top-up"
                onClick={() => setTopupOpen(false)}
                className="rounded-lg p-1.5 text-fg-faint transition-colors hover:bg-surface-2 hover:text-fg"
              >
                <X size={18} />
              </button>
            </div>
            <label htmlFor="topup-messages" className="mt-5 mb-1.5 block text-sm font-medium text-fg">
              Jumlah pesan (min {minMessages})
            </label>
            <input
              id="topup-messages"
              type="number"
              min={minMessages}
              value={topupMessages}
              onChange={(e) => setTopupMessages(Math.max(1, Number.parseInt(e.target.value, 10) || 1))}
              className="bk-tabular min-h-12 w-full rounded-xl border border-line bg-ink-2 px-4 py-3 text-base text-fg focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/30"
            />
            <p className="mt-2 text-xs text-fg-faint">
              Total:{" "}
              <span className="bk-tabular font-semibold text-fg">
                {formatRupiah(Math.max(minMessages, topupMessages) * rate)}
              </span>
            </p>
            <button
              type="button"
              onClick={() => {
                setTopupOpen(false);
                router.push(`/checkout?topup=1&creditMessages=${Math.max(minMessages, topupMessages)}`);
              }}
              className="mt-5 flex w-full items-center justify-center gap-2 rounded-full bg-accent px-5 py-3 text-sm font-semibold text-accent-ink transition-colors hover:bg-accent-bright active:scale-[0.98]"
            >
              Lanjut ke pembayaran <ArrowRight size={15} weight="bold" />
            </button>
          </div>
        </div>
      )}
      {/* Modal perbandingan fitur lengkap — sama dengan landing page */}
      <PricingComparison
        open={compareOpen}
        onClose={() => setCompareOpen(false)}
        plans={upgradePlans}
      />
    </div>
  );
}
