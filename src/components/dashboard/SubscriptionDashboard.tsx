"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  Bank,
  CheckCircle,
  Clock,
  Coins,
  CreditCard,
  Info,
  Package,
  Warning,
  X,
} from "@phosphor-icons/react";
import type { PublicCatalog } from "@/lib/catalog";

const DEMO_PLAN_ID = "00000000-0000-7000-8000-000000000104";
const DAY_MS = 24 * 60 * 60 * 1000;
const rupiah = (n: number) => `Rp ${n.toLocaleString("id-ID")}`;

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

interface MyResponse {
  catalog: PublicCatalog;
  plan: MyPlan | null;
  balance: number;
  orders: OrderRow[];
  pending: boolean;
  isDemo?: boolean;
  trialEndsAt?: string | null;
  trialExpired?: boolean;
  deviceCount: number;
  renewalTriggered: boolean;
}

const KIND_LABEL: Record<string, string> = {
  first_subscription: "Paket pertama",
  renewal_subscription: "Perpanjangan bulanan",
  addon: "Add-on",
  topup: "Top-up pulsa",
};

function StatusBadge({ status }: { status: string }) {
  const map: Record<string, string> = {
    pending: "border-amber-200 bg-amber-50 text-amber-800",
    paid: "border-emerald-200 bg-emerald-50 text-emerald-800",
    expired: "border-rose-200 bg-rose-50 text-rose-800",
    cancelled: "border-line bg-surface-2 text-fg-muted",
  };
  const label: Record<string, string> = {
    pending: "Menunggu bayar",
    paid: "Lunas",
    expired: "Kedaluwarsa",
    cancelled: "Dibatalkan",
  };
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
        map[status] ?? "border-line bg-surface-2 text-fg-muted"
      }`}
    >
      {label[status] ?? status}
    </span>
  );
}

function getTrialDaysLeft(trialEndsAt: string | null | undefined): number | null {
  if (!trialEndsAt) return null;
  const endMs = new Date(trialEndsAt).getTime();
  if (!Number.isFinite(endMs)) return null;
  return Math.max(0, Math.ceil((endMs - Date.now()) / DAY_MS));
}

export function SubscriptionDashboard() {
  const router = useRouter();
  const [data, setData] = useState<MyResponse | null>(null);
  const [error, setError] = useState("");
  const [topupOpen, setTopupOpen] = useState(false);
  const [topupMessages, setTopupMessages] = useState(100);

  useEffect(() => {
    let mounted = true;
    fetch("/api/billing/my")
      .then(async (r) => {
        if (r.ok) return r.json() as Promise<MyResponse>;
        const body = (await r.json().catch(() => null)) as { error?: string } | null;
        throw new Error(body?.error || `Gagal memuat data langganan (HTTP ${r.status}).`);
      })
      .then((d: MyResponse) => {
        if (mounted) setData(d);
      })
      .catch((err: unknown) => {
        const msg =
          err instanceof Error && err.message ? err.message : "Gagal memuat data langganan.";
        if (mounted) setError(msg);
      });
    return () => {
      mounted = false;
    };
  }, []);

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
      (data?.catalog.plans ?? []).filter(
        (p) =>
          p.id !== DEMO_PLAN_ID &&
          (p.kind === "prepaid" || (p.priceMonthly != null && p.priceMonthly > 0)),
      ),
    [data],
  );

  const firstSubscriptionPlan = useMemo(
    () => upgradePlans.find((p) => p.kind === "subscription") ?? null,
    [upgradePlans],
  );

  if (error) {
    return (
      <div
        role="alert"
        className="flex items-start gap-3 rounded-2xl border border-rose-200 bg-rose-50 p-5 text-sm text-rose-900"
      >
        <Warning size={18} weight="fill" className="mt-0.5 shrink-0 text-rose-600" />
        <div>
          <p className="font-semibold">Tidak dapat memuat langganan</p>
          <p className="mt-0.5 text-rose-800">{error}</p>
        </div>
      </div>
    );
  }
  if (!data) {
    return (
      <div className="space-y-6" aria-busy="true" aria-label="Memuat data langganan">
        <div className="h-14 w-64 animate-pulse rounded-xl bg-surface-2" />
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="h-56 animate-pulse rounded-2xl border border-line bg-surface lg:col-span-7" />
          <div className="h-56 animate-pulse rounded-2xl border border-line bg-surface lg:col-span-5" />
        </div>
      </div>
    );
  }

  const { plan, pending, trialEndsAt, trialExpired } = data;
  const isDemo = Boolean(data.isDemo ?? (plan?.planId === DEMO_PLAN_ID || trialEndsAt));
  const trialDaysLeft = getTrialDaysLeft(trialEndsAt);
  const trialDateLabel = trialEndsAt
    ? new Intl.DateTimeFormat("id-ID", {
        day: "numeric",
        month: "long",
        year: "numeric",
        timeZone: "Asia/Jakarta",
      }).format(new Date(trialEndsAt))
    : null;
  const canPayRenewal =
    plan && !pending && !isDemo && plan.planId && plan.planKind === "subscription" && plan.planPeriodEnd
      ? new Date(plan.planPeriodEnd) <= new Date()
      : false;

  const checkoutHref = firstSubscriptionPlan
    ? `/checkout?plan=${firstSubscriptionPlan.id}`
    : "/checkout";

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-fg">Langganan</h1>
          <p className="mt-1 text-sm text-fg-muted">
            {isDemo
              ? "Ringkasan masa demo 14 hari dan pilihan paket untuk melanjutkan."
              : "Paket aktif, pulsa pesan, add-on, dan riwayat tagihan."}
          </p>
        </div>
        {isDemo ? (
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${
              trialExpired
                ? "border-rose-200 bg-rose-50 text-rose-800"
                : "border-emerald-200 bg-emerald-50 text-emerald-800"
            }`}
          >
            {trialExpired ? <Warning size={14} weight="fill" /> : <Clock size={14} weight="fill" />}
            {trialExpired ? "Demo berakhir" : "Demo 14 Hari"}
          </span>
        ) : (
          !pending && (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-800">
              <CheckCircle size={14} weight="fill" /> Tenant aktif
            </span>
          )
        )}
      </div>

      {/* Banner status demo / pending */}
      {trialExpired && (
        <div className="flex flex-col gap-4 rounded-2xl border border-rose-200 bg-rose-50 p-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <Warning size={20} weight="fill" className="mt-0.5 shrink-0 text-rose-600" />
            <div>
              <p className="font-display text-base font-semibold text-rose-950">
                Masa demo 14 hari sudah berakhir
              </p>
              <p className="mt-0.5 text-sm text-rose-900/85">
                Pilih paket berbayar untuk mengaktifkan kembali operasional WhatsApp &amp; AI.
              </p>
            </div>
          </div>
          <Link
            href={checkoutHref}
            className="inline-flex shrink-0 items-center justify-center gap-2 rounded-full bg-accent px-5 py-2.5 text-sm font-semibold text-accent-ink transition-colors hover:bg-accent-bright active:scale-[0.98]"
          >
            Pilih paket <ArrowRight size={15} weight="bold" />
          </Link>
        </div>
      )}

      {!trialExpired && isDemo && trialEndsAt && (
        <div className="flex flex-col gap-4 rounded-2xl border border-emerald-200 bg-emerald-50 p-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <Clock size={20} weight="fill" className="mt-0.5 shrink-0 text-emerald-700" />
            <div>
              <p className="font-display text-base font-semibold text-emerald-950">
                Demo gratis aktif sampai {trialDateLabel}
                {trialDaysLeft != null && (
                  <span className="bk-tabular ml-1.5 font-normal text-emerald-900/80">
                    (sisa {trialDaysLeft} hari)
                  </span>
                )}
              </p>
              <p className="mt-0.5 text-sm text-emerald-900/80">
                Semua fitur inti terbuka gratis. Add-on dan top-up pulsa baru tersedia setelah beralih ke paket berbayar.
              </p>
            </div>
          </div>
          <Link
            href={checkoutHref}
            className="inline-flex shrink-0 items-center justify-center gap-2 rounded-full bg-accent px-5 py-2.5 text-sm font-semibold text-accent-ink transition-colors hover:bg-accent-bright active:scale-[0.98]"
          >
            Upgrade paket <ArrowRight size={15} weight="bold" />
          </Link>
        </div>
      )}

      {pending && !isDemo && (
        <div className="flex flex-col gap-4 rounded-2xl border border-amber-200 bg-amber-50 p-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <Warning size={20} weight="fill" className="mt-0.5 shrink-0 text-amber-700" />
            <div>
              <p className="font-display text-base font-semibold text-amber-950">Akunmu belum aktif</p>
              <p className="mt-0.5 text-sm text-amber-900/85">
                Pilih paket bulanan atau isi pulsa Espresso untuk mulai menggunakan PintaSend.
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

      {/* Tampilan utama: Demo 14 Hari vs Berbayar/Prepaid */}
      {isDemo ? (
        <div className="grid gap-6 lg:grid-cols-12">
          {/* Ringkasan paket demo aktif */}
          <section className="rounded-2xl border border-line bg-surface p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04)] lg:col-span-7">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-xl font-semibold tracking-tight text-fg">
                  {plan?.planName ?? "Demo 14 Hari"}
                </h2>
                <p className="mt-1 text-sm text-fg-muted">
                  Akses evaluasi gratis tanpa tagihan bulanan maupun biaya tambahan.
                </p>
              </div>
              <CreditCard size={20} className="shrink-0 text-accent-bright" />
            </div>

            <dl className="mt-6 grid grid-cols-2 gap-x-6 gap-y-5 border-t border-line-soft pt-5 sm:grid-cols-4">
              <div>
                <dt className="text-xs text-fg-faint">Device</dt>
                <dd className="bk-tabular mt-1 font-display text-xl font-semibold text-fg">
                  {data.deviceCount}/{plan?.maxDevices ?? 2}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-fg-faint">User</dt>
                <dd className="bk-tabular mt-1 font-display text-xl font-semibold text-fg">
                  {plan?.maxUsers ?? 1}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-fg-faint">AI/hari</dt>
                <dd className="bk-tabular mt-1 font-display text-xl font-semibold text-fg">
                  {(plan?.maxAiRepliesPerDay ?? 50).toLocaleString("id-ID")}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-fg-faint">Chat/bulan</dt>
                <dd className="mt-1 font-display text-xl font-semibold text-fg">Tanpa batas</dd>
              </div>
            </dl>

            <div className="mt-6 flex items-start gap-2.5 border-t border-line-soft pt-4 text-xs leading-relaxed text-fg-muted">
              <Info size={16} className="mt-0.5 shrink-0 text-fg-faint" />
              <p>
                Saat kuota balasan AI harian tercapai (reset otomatis 00:00 WIB), sistem beralih ke{" "}
                <strong className="font-semibold text-fg">bot keyword &amp; menu non-AI</strong>.
                Top-up pulsa dan add-on berbayar tidak berlaku selama masa demo.
              </p>
            </div>
          </section>

          {/* Pilihan upgrade ke paket berbayar */}
          <section className="rounded-2xl border border-line bg-surface p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04)] lg:col-span-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-semibold text-fg">Pilih paket berbayar</h2>
                <p className="mt-0.5 text-xs text-fg-muted">
                  Lanjutkan operasional tanpa jeda setelah masa demo selesai.
                </p>
              </div>
              <Package size={20} className="shrink-0 text-accent-bright" />
            </div>

            {upgradePlans.length === 0 ? (
              <div className="mt-5">
                <Link
                  href="/checkout"
                  className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-accent px-5 py-2.5 text-sm font-semibold text-accent-ink transition-colors hover:bg-accent-bright"
                >
                  Lihat pilihan paket <ArrowRight size={15} weight="bold" />
                </Link>
              </div>
            ) : (
              <ul className="mt-4 divide-y divide-line-soft">
                {upgradePlans.map((p) => {
                  const isPrepaid = p.kind === "prepaid";
                  const href = isPrepaid
                    ? `/checkout?topup=1&plan=${encodeURIComponent(p.id)}`
                    : `/checkout?plan=${encodeURIComponent(p.id)}`;
                  return (
                    <li key={p.id} className="flex items-center justify-between gap-3 py-3 first:pt-1 last:pb-0">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-fg">{p.name}</p>
                        <p className="bk-tabular text-xs text-fg-muted">
                          {isPrepaid
                            ? p.pricePerMessage != null
                              ? `Prepaid · ${rupiah(p.pricePerMessage)}/pesan`
                              : "Prepaid (per pesan)"
                            : p.priceMonthly != null
                              ? `${rupiah(p.priceMonthly)}/bulan`
                              : p.tagline}
                        </p>
                      </div>
                      <Link
                        href={href}
                        className="shrink-0 rounded-full border border-line bg-surface px-4 py-1.5 text-xs font-semibold text-fg transition-colors hover:border-accent hover:text-accent-bright"
                      >
                        Pilih
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>
      ) : (
        <>
          <div className="grid gap-6 lg:grid-cols-2">
            {/* Paket aktif */}
            <section className="rounded-2xl border border-line bg-surface p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
              <div className="flex items-start justify-between gap-3">
                <h2 className="font-display text-lg font-semibold text-fg">Paket aktif</h2>
                <CreditCard size={20} className="shrink-0 text-accent-bright" />
              </div>
              {plan?.planId ? (
                <>
                  <div className="mt-3 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                    <p className="font-display text-2xl font-semibold tracking-tight text-fg">
                      {plan.planName}
                    </p>
                    <span className="bk-tabular text-sm text-fg-muted">
                      {plan.planKind === "prepaid"
                        ? "Prepaid (per pesan)"
                        : plan.priceDisplay ??
                          (plan.priceMonthly != null ? `${rupiah(plan.priceMonthly)}/bulan` : "")}
                    </span>
                  </div>
                  <dl className="mt-5 grid grid-cols-3 gap-4 border-t border-line-soft pt-4">
                    <div>
                      <dt className="text-xs text-fg-faint">Device</dt>
                      <dd className="bk-tabular mt-1 font-display text-lg font-semibold text-fg">
                        {data.deviceCount}/{plan.maxDevices ?? "∞"}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-fg-faint">User</dt>
                      <dd className="bk-tabular mt-1 font-display text-lg font-semibold text-fg">
                        {plan.maxUsers ?? "∞"}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-fg-faint">Pesan/bln</dt>
                      <dd className="bk-tabular mt-1 font-display text-lg font-semibold text-fg">
                        {plan.planKind === "prepaid"
                          ? "—"
                          : plan.maxMessagesPerMonth != null
                            ? plan.maxMessagesPerMonth.toLocaleString("id-ID")
                            : "∞"}
                      </dd>
                    </div>
                  </dl>
                  {plan.planPeriodEnd && (
                    <p className="mt-4 text-xs text-fg-faint">
                      Periode berakhir:{" "}
                      <span className="bk-tabular font-medium text-fg-muted">
                        {new Date(plan.planPeriodEnd).toLocaleString("id-ID")}
                      </span>
                      {canPayRenewal && (
                        <Link
                          href="/checkout?kind=renewal"
                          className="ml-2 font-semibold text-accent-bright hover:underline"
                        >
                          Perpanjang sekarang →
                        </Link>
                      )}
                    </p>
                  )}
                </>
              ) : (
                <p className="mt-4 text-sm text-fg-muted">
                  Belum ada paket.{" "}
                  <Link href={checkoutHref} className="font-semibold text-accent-bright hover:underline">
                    Pilih paket
                  </Link>
                  .
                </p>
              )}
            </section>

            {/* Saldo prepaid (Espresso) */}
            <section className="rounded-2xl border border-line bg-surface p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
              <div className="flex items-start justify-between gap-3">
                <h2 className="font-display text-lg font-semibold text-fg">Pulsa pesan</h2>
                <Coins size={20} className="shrink-0 text-accent-bright" />
              </div>
              <p className="bk-tabular mt-3 font-display text-3xl font-semibold tracking-tight text-fg">
                {data.balance.toLocaleString("id-ID")}
                <span className="ml-1.5 text-base font-normal text-fg-faint">pesan</span>
              </p>
              <p className="bk-tabular mt-1 text-xs text-fg-faint">
                {rate > 0
                  ? `Top-up dari ${rupiah(data.catalog.settings.creditMinTopupRp)} (${minMessages} pesan @ ${rupiah(rate)})`
                  : "Top-up saat saldo menipis."}
              </p>
              <button
                type="button"
                onClick={() => {
                  setTopupMessages(minMessages);
                  setTopupOpen(true);
                }}
                className="mt-5 inline-flex items-center gap-2 rounded-full bg-accent px-5 py-2.5 text-sm font-semibold text-accent-ink transition-colors hover:bg-accent-bright active:scale-[0.98]"
              >
                <Bank size={15} weight="bold" /> Top-up
              </button>
            </section>
          </div>

          {/* Add-on berbayar — hanya tampil untuk tenant non-demo */}
          {purchasableAddons.length > 0 && (
            <section className="rounded-2xl border border-line bg-surface shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
              <div className="border-b border-line px-6 py-4">
                <h2 className="font-display text-lg font-semibold text-fg">Add-on berbayar</h2>
                <p className="mt-0.5 text-xs text-fg-muted">
                  Tambah kapasitas kuota AI, Knowledge Base, penyimpanan, atau fitur sesuai kebutuhan.
                </p>
              </div>
              <ul className="divide-y divide-line-soft">
                {purchasableAddons.map((a) => (
                  <li key={a.key} className="flex flex-wrap items-center justify-between gap-3 px-6 py-3.5">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-fg">{a.name}</p>
                      <p className="bk-tabular text-xs text-fg-faint">
                        {rupiah(a.priceMonthly!)}/bulan
                      </p>
                    </div>
                    <Link
                      href={`/checkout?addon=${encodeURIComponent(a.key)}`}
                      className="shrink-0 rounded-full border border-line bg-surface px-4 py-1.5 text-xs font-semibold text-fg transition-colors hover:border-accent hover:text-accent-bright"
                    >
                      Beli
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}

      {/* Riwayat tagihan */}
      <section className="rounded-2xl border border-line bg-surface shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <div className="border-b border-line px-6 py-4">
          <h2 className="font-display text-lg font-semibold text-fg">Riwayat tagihan</h2>
        </div>
        {data.orders.length === 0 ? (
          <p className="px-6 py-8 text-center text-sm text-fg-faint">
            {isDemo
              ? "Belum ada tagihan selama masa demo 14 hari."
              : "Belum ada transaksi."}
          </p>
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
                      {new Date(o.createdAt).toLocaleString("id-ID")} · {rupiah(o.amount)}
                      {o.payMethod ? ` · ${o.payMethod}` : ""}
                    </p>
                  </div>
                  {expiredLocal ? <StatusBadge status="expired" /> : <StatusBadge status={o.status} />}
                  {o.status === "pending" && !expiredLocal && (
                    <Link
                      href="/checkout?kind=renewal"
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
                {rupiah(Math.max(minMessages, topupMessages) * rate)}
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
    </div>
  );
}
