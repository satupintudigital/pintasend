"use client";

import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowRight, ArrowLeft, CheckCircle, Warning } from "@phosphor-icons/react";
import { Logo } from "@/components/Logo";
import { PayCodePanel, type PayableOrder } from "@/components/billing/PayCodePanel";
import type { PublicCatalog } from "@/lib/catalog";
import { AI_WALLET_MIN_TOPUP_IDR } from "@/lib/addonKeys";
import {
  allowedTermMonthsForPlan,
  BILLING_TERMS,
  computeTermAmount,
  computeTermPeriodEnd,
  isPaymentMethodAllowedForAmount,
  parseBillingTerm,
  type BillingTermMonths,
} from "@/lib/billingTerms";

const rupiah = (n: number) => `Rp ${n.toLocaleString("id-ID")}`;

// Channel Tripay default (tanpa route baru) — sandbox/prod memakai kode method
// yang sama; daftar lengkap bisa disinkron via listChannels nanti.
const CHANNELS: { code: string; name: string; group: string }[] = [
  { code: "QRIS2", name: "QRIS", group: "QR Code" },
  { code: "BRIVA", name: "BRI Virtual Account", group: "Virtual Account" },
  { code: "BCAVA", name: "BCA Virtual Account", group: "Virtual Account" },
  { code: "MANDIRIVA", name: "Mandiri Virtual Account", group: "Virtual Account" },
  { code: "ALFAMART", name: "Alfamart", group: "Retail" },
  { code: "DANA", name: "DANA", group: "E-Wallet" },
  { code: "OVO", name: "OVO", group: "E-Wallet" },
  { code: "SHOPEEPAY", name: "ShopeePay", group: "E-Wallet" },
];

interface MyBilling {
  pending: boolean;
  plan: {
    planId: string | null;
    planName: string | null;
    planKind: string | null;
    priceMonthly: number | null;
    activatedAt: string | null;
    planPeriodEnd: string | null;
    waiveActivationFee?: boolean | null;
  } | null;
  balance: number;
  aiWalletBalance?: number;
  renewalTriggered: boolean;
}

type Mode = "subscription" | "renewal" | "topup" | "addon" | "ai_wallet";

function CheckoutContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [catalog, setCatalog] = useState<PublicCatalog | null>(null);
  const [my, setMy] = useState<MyBilling | null>(null);
  const [authRequired, setAuthRequired] = useState(false);
  const [channel, setChannel] = useState("QRIS2");
  // Inisialisasi sekali dari query (bukan setState dalam effect).
  const [messages, setMessages] = useState<number>(() => {
    const p = Number.parseInt(searchParams.get("creditMessages") ?? "", 10);
    return Number.isInteger(p) && p > 0 ? p : 50;
  });
  const [walletAmountIdr, setWalletAmountIdr] = useState<number>(() => {
    const w = Number.parseInt(searchParams.get("amount") ?? "", 10);
    return Number.isInteger(w) && w >= AI_WALLET_MIN_TOPUP_IDR ? w : 99_000;
  });
  const [termMonths, setTermMonths] = useState<BillingTermMonths>(() => {
    const parsed = parseBillingTerm(searchParams.get("term"), 1);
    return parsed ?? 1;
  });
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [order, setOrder] = useState<PayableOrder | null>(null);
  const [paid, setPaid] = useState(false);
  const [expired, setExpired] = useState(false);
  const paidRef = useRef(false);

  const planParam = searchParams.get("plan");
  const addonParam = searchParams.get("addon");
  const topupParam = searchParams.get("topup");
  const aiWalletParam = searchParams.get("ai_wallet");
  const creditParam = searchParams.get("creditMessages");

  useEffect(() => {
    let mounted = true;
    const load = async () => {
      try {
        const catalogUrl = planParam
          ? `/api/public/catalog?plan=${encodeURIComponent(planParam)}`
          : searchParams.get("scope") === "campus"
            ? "/api/public/catalog?scope=campus"
            : "/api/public/catalog";
        const [catalogRes, myRes] = await Promise.all([
          fetch(catalogUrl),
          fetch("/api/billing/my"),
        ]);
        if (catalogRes.ok) {
          const d = (await catalogRes.json()) as { catalog: PublicCatalog };
          if (mounted) setCatalog(d.catalog);
        }
        if (myRes.status === 401) {
          if (mounted) setAuthRequired(true);
          return;
        }
        if (myRes.ok) {
          // /api/billing/my mengembalikan { plan, pending, balance, ... } —
          // field ekstra (orders/catalog) tidak dipakai di sini.
          const d = (await myRes.json()) as MyBilling;
          if (mounted) setMy(d);
        }
      } catch {
        if (mounted) setError("Gagal memuat data checkout. Muat ulang halaman.");
      }
    };
    void load();
    return () => {
      mounted = false;
    };
  }, []);

  const plan = useMemo(() => catalog?.plans.find((p) => p.id === planParam), [catalog, planParam]);
  const addon = useMemo(
    () => (addonParam ? catalog?.addons.find((a) => a.key === addonParam && a.priceMonthly != null) ?? null : null),
    [catalog, addonParam],
  );

  // Mode order diturunkan dari query + status tenant.
  const mode: Mode | null = (() => {
    if (aiWalletParam === "1") return "ai_wallet";
    if (searchParams.get("kind") === "renewal" && my && !my.pending && my.plan?.planId) return "renewal";
    if (topupParam === "1" || (plan && plan.kind === "prepaid")) return "topup";
    if (plan && plan.kind === "subscription") return "subscription";
    if (addon) return "addon";
    return null;
  })();

  const allowedTerms: BillingTermMonths[] = useMemo(() => {
    if (mode === "subscription" && plan) return allowedTermMonthsForPlan(plan);
    if (mode === "renewal" && my?.plan) return allowedTermMonthsForPlan(my.plan);
    return [1, 3, 6, 12];
  }, [mode, plan, my]);

  const effectiveTerm: BillingTermMonths = allowedTerms.includes(termMonths)
    ? termMonths
    : allowedTerms[0];

  const minMessages = catalog
    ? Math.ceil(catalog.settings.creditMinTopupRp / catalog.settings.creditPerMessageRp)
    : 50;
  void creditParam;

  const rate = catalog?.settings.creditPerMessageRp ?? 400;
  const topupAmount = messages * rate;

  const summary = useMemo(() => {
    if (!catalog || !my) return null;
    if (mode === "subscription" && plan) {
      const term = BILLING_TERMS[effectiveTerm];
      const planTotal = computeTermAmount(plan.priceMonthly ?? 0, effectiveTerm);
      const rows = [
        {
          label: `Paket ${plan.name} (${term.label}${term.bonusMonths > 0 ? `, bayar ${term.paidMonths}` : ""})`,
          value: plan.priceMonthly != null ? rupiah(planTotal) : "",
        },
      ];
      const waiveActivation = Boolean(plan.waiveActivationFee);
      if (my.pending && !waiveActivation) {
        rows.push({ label: "Biaya aktivasi (sekali)", value: rupiah(catalog.settings.activationFeeRp) });
      }
      const addonTotal = addon ? computeTermAmount(addon.priceMonthly!, effectiveTerm) : 0;
      if (addon) {
        rows.push({
          label: `Add-on ${addon.name}${term.paidMonths > 1 ? ` (×${term.paidMonths} bln)` : ""}`,
          value: rupiah(addonTotal),
        });
      }
      const total =
        planTotal +
        (my.pending && !waiveActivation ? catalog.settings.activationFeeRp : 0) +
        addonTotal;
      return { rows, total };
    }
    if (mode === "renewal" && my.plan) {
      const term = BILLING_TERMS[effectiveTerm];
      const labelPlan = catalog.plans.find((p) => p.id === my.plan!.planId);
      const total = computeTermAmount(my.plan.priceMonthly ?? 0, effectiveTerm);
      return {
        rows: [
          {
            label: `Perpanjangan ${my.plan.planName ?? labelPlan?.name ?? "paket"} (${term.label}${term.bonusMonths > 0 ? `, bayar ${term.paidMonths}` : ""})`,
            value: rupiah(total),
          },
        ],
        total,
      };
    }
    if (mode === "ai_wallet") {
      const amt = Math.max(AI_WALLET_MIN_TOPUP_IDR, Math.trunc(walletAmountIdr));
      return {
        rows: [{ label: "Top-Up Saldo AI Wallet (bonus saldo · hemat 35%)", value: rupiah(amt) }],
        total: amt,
      };
    }
    if (mode === "topup") {
      return {
        rows: [{ label: `Pulsa pesan × ${messages}`, value: rupiah(topupAmount) }],
        total: topupAmount,
      };
    }
    if (mode === "addon" && addon) {
      return { rows: [{ label: `Add-on ${addon.name}`, value: rupiah(addon.priceMonthly!) }], total: addon.priceMonthly! };
    }
    return null;
  }, [catalog, my, mode, plan, addon, messages, topupAmount, walletAmountIdr, effectiveTerm]);

  useEffect(() => {
    if (!summary) return;
    if (!isPaymentMethodAllowedForAmount(channel, summary.total)) {
      setChannel("BCAVA");
    }
  }, [summary, channel]);

  // Polling status order tiap 5 dtk sampai paid/expired.
  useEffect(() => {
    if (!order || paidRef.current) return;
    const poll = async () => {
      try {
        const res = await fetch(`/api/billing/orders/${order.id}`);
        if (!res.ok) return;
        const d = (await res.json()) as { order: PayableOrder };
        const st = d.order.status;
        if (st === "paid") {
          paidRef.current = true;
          setPaid(true);
          setTimeout(() => router.push("/langganan?paid=1"), 1400);
        } else if (st === "expired") {
          setExpired(true);
        } else {
          setOrder(d.order);
        }
      } catch {
        /* polling berikutnya */
      }
    };
    const t = setInterval(poll, 5000);
    return () => clearInterval(t);
  }, [order, router]);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (!mode || !channel) return;
    setSubmitting(true);
    try {
      const body: Record<string, unknown> = { payMethod: channel };
      if (mode === "subscription" && plan) {
        body.kind = "first_subscription";
        body.planId = plan.id;
        body.termMonths = effectiveTerm;
        if (addon) body.addonKeys = [addon.key];
      } else if (mode === "renewal" && my?.plan?.planId) {
        body.kind = "renewal_subscription";
        body.planId = my.plan.planId;
        body.termMonths = effectiveTerm;
      } else if (mode === "ai_wallet") {
        body.kind = "ai_wallet_topup";
        body.walletAmountIdr = Math.max(AI_WALLET_MIN_TOPUP_IDR, Math.trunc(walletAmountIdr));
      } else if (mode === "topup") {
        body.kind = "topup";
        // Clamp ke minimal top-up dari katalog (server memvalidasi ulang).
        body.creditMessages = Math.max(minMessages, messages);
        // Aktivasi Espresso (tenant pending): order top-up pertama membawa planId prepaid.
        if (my?.pending && plan?.kind === "prepaid") body.planId = plan.id;
      } else if (mode === "addon" && addon) {
        body.kind = "addon";
        body.addonKey = addon.key;
      }
      const res = await fetch("/api/billing/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = (await res.json()) as {
        order?: PayableOrder & { kind: string };
        redirectUrl?: string | null;
        error?: string;
      };
      if (!res.ok || !data.order) {
        setError(data.error ?? "Gagal membuat pesanan. Coba lagi.");
        return;
      }
      const o: PayableOrder = {
        id: data.order.id,
        kind: data.order.kind,
        status: data.order.status,
        amount: data.order.amount,
        payCode: data.order.payCode,
        checkoutUrl: data.order.checkoutUrl,
        expiresAt: data.order.expiresAt,
        expiresInSec: null,
        paidAt: data.order.paidAt,
        payMethod: data.order.payMethod ?? null,
      };
      // Redirect method (e-wallet dsb): buka checkout_url gateway.
      if (o.checkoutUrl && !o.payCode) {
        window.open(o.checkoutUrl, "_self");
      }
      setOrder(o);
    } catch {
      setError("Terjadi kesalahan jaringan. Coba lagi.");
    } finally {
      setSubmitting(false);
    }
  }

  if (authRequired) {
    return (
      <Shell>
        <div className="rounded-2xl border border-line bg-surface p-8 text-center">
          <Warning size={32} weight="fill" className="mx-auto text-amber-300" />
          <h1 className="mt-4 font-display text-xl font-semibold">Masuk dulu untuk checkout</h1>
          <p className="mt-2 text-sm text-fg-muted">Kamu perlu login ke akun tenant sebelum melanjutkan pembayaran.</p>
          <Link
            href={`/login?callbackUrl=${encodeURIComponent("/checkout" + window.location.search)}`}
            className="mt-6 inline-flex items-center gap-2 rounded-full bg-accent px-6 py-3 text-sm font-semibold text-accent-ink"
          >
            Masuk <ArrowRight size={15} weight="bold" />
          </Link>
        </div>
      </Shell>
    );
  }

  if (!catalog || !my || !mode || !summary) {
    return (
      <Shell>
        <div className="h-72 animate-pulse rounded-2xl border border-line bg-surface/60" />
        {error && <p className="mt-4 text-center text-sm text-red-600">{error}</p>}
      </Shell>
    );
  }

  const isPendingOnly = my.pending && mode !== "subscription" && !(plan?.kind === "prepaid");
  // Tenant subscription sudah aktif: beli paket pertama tidak berlaku lagi.
  const activeSubscriptionOnly =
    !my.pending && mode === "subscription";

  return (
    <Shell>
      <Link href="/langganan" className="mb-6 inline-flex items-center gap-2 text-sm text-fg-muted hover:text-fg">
        <ArrowLeft size={15} weight="bold" /> Kembali ke Langganan
      </Link>

      <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
        {/* Kiri: ringkasan + metode bayar */}
        <div className="rounded-2xl border border-line bg-surface p-6">
          <p className="font-mono text-xs uppercase tracking-[0.2em] text-accent-bright">Checkout</p>
          <h1 className="mt-2 font-display text-2xl font-semibold tracking-tight">
            {mode === "subscription"
              ? "Aktivasi paket"
              : mode === "renewal"
                ? "Perpanjangan paket"
                : mode === "ai_wallet"
                  ? "Top-up AI Wallet"
                  : mode === "topup"
                    ? "Top-up pulsa pesan"
                    : "Beli add-on"}
          </h1>

          {my.pending && (
            <p className="mt-3 flex items-start gap-2 rounded-xl border border-amber-300/30 bg-amber-300/10 px-3.5 py-2.5 text-sm text-amber-200">
              <Warning size={16} className="mt-0.5 shrink-0" weight="fill" />
              Tenant belum aktif — pembayaran pertama ini akan mengaktifkan akunmu.
            </p>
          )}

          {mode === "ai_wallet" ? (
            <div className="mt-6 space-y-4">
              <div>
                <label htmlFor="walletAmountIdr" className="mb-1.5 block text-sm font-medium text-fg">
                  Nominal Saldo AI Wallet (min {rupiah(AI_WALLET_MIN_TOPUP_IDR)})
                </label>
                <input
                  id="walletAmountIdr"
                  type="number"
                  min={AI_WALLET_MIN_TOPUP_IDR}
                  step={1000}
                  value={walletAmountIdr}
                  onChange={(e) => setWalletAmountIdr(Math.max(AI_WALLET_MIN_TOPUP_IDR, Number.parseInt(e.target.value, 10) || AI_WALLET_MIN_TOPUP_IDR))}
                  className="min-h-12 w-full rounded-xl border border-line bg-ink-2 px-4 py-3 text-base text-fg focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/30"
                />
                <div className="mt-2 flex flex-wrap gap-2">
                  {[99_000, 250_000, 500_000, 1_000_000].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setWalletAmountIdr(preset)}
                      className={`rounded-full border px-3 py-1 text-xs font-medium ${walletAmountIdr === preset ? "border-accent bg-accent/10 text-fg" : "border-line bg-ink-2 text-fg-muted"}`}
                    >
                      {rupiah(preset)}
                    </button>
                  ))}
                </div>
                <p className="mt-2 text-xs text-fg-faint">
                  Bonus saldo: top-up Rp 99.000 jadi Rp 100.000, Rp 250.000 jadi Rp 260.000, Rp 500.000 jadi Rp 540.000, Rp 1.000.000 jadi Rp 1.100.000. Nominal lain masuk 1:1. Pemakaian AI di luar kuota paket otomatis mendapat diskon 35%.
                </p>
              </div>
            </div>
          ) : mode === "topup" ? (
            <div className="mt-6 space-y-5">
              <div>
                <label htmlFor="messages" className="mb-1.5 block text-sm font-medium text-fg">
                  Jumlah pesan (min {minMessages})
                </label>
                <input
                  id="messages"
                  type="number"
                  min={minMessages}
                  step={1}
                  value={messages}
                  onChange={(e) => setMessages(Math.max(1, Number.parseInt(e.target.value, 10) || 1))}
                  className="min-h-12 w-full rounded-xl border border-line bg-ink-2 px-4 py-3 text-base text-fg focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/30"
                />
                <p className="mt-2 text-xs text-fg-faint">
                  {rupiah(rate)}/pesan · total <span className="font-semibold text-fg-muted">{rupiah(topupAmount)}</span>
                </p>
              </div>
              {plan?.kind === "prepaid" && (
                <p className="text-xs text-fg-muted">
                  Top-up pertama sekaligus mengaktifkan tenant dengan paket <b>{plan.name}</b> — tanpa biaya aktivasi.
                </p>
              )}
            </div>
          ) : (
            <div className="mt-6 space-y-1 text-sm">
              {plan && mode === "subscription" && (
                <p className="flex items-center gap-2 rounded-xl border border-line bg-ink-2 p-3.5">
                  <CheckCircle size={18} className="shrink-0 text-accent-bright" weight="fill" />
                  Paket <b>{plan.name}</b> — {plan.tagline}
                </p>
              )}
              {addon && (
                <p className="flex items-center gap-2 rounded-xl border border-line bg-ink-2 p-3.5">
                  <CheckCircle size={18} className="shrink-0 text-accent-bright" weight="fill" />
                  Add-on <b>{addon.name}</b>
                </p>
              )}
            </div>
          )}

          {mode === "renewal" && my.plan && (
            <p className="mt-3 flex items-start gap-2 rounded-xl border border-accent/20 bg-accent/5 px-3.5 py-2.5 text-sm text-fg-muted">
              <CheckCircle size={16} className="mt-0.5 shrink-0 text-accent-bright" weight="fill" />
              Perpanjang paket <b>{my.plan.planName}</b> — {rupiah(my.plan.priceMonthly ?? 0)}/bulan.
            </p>
          )}

          {isPendingOnly && (
            <p className="mt-5 rounded-xl border border-line bg-ink-2 p-4 text-sm text-fg-muted">
              Tenant belum aktif. Pilih paket bulanan atau paket Espresso untuk aktivasi terlebih dahulu —{" "}
              <Link href="/register" className="font-semibold text-accent-bright hover:underline">
                mulai dari sini
              </Link>
              .
            </p>
          )}

          {activeSubscriptionOnly && (
            <p className="mt-5 rounded-xl border border-line bg-ink-2 p-4 text-sm text-fg-muted">
              Akunmu sudah aktif. Kelola perpanjangan, top-up, dan add-on lewat{" "}
              <Link href="/langganan" className="font-semibold text-accent-bright hover:underline">
                menu Langganan
              </Link>
              .
            </p>
          )}

          {(mode === "subscription" || mode === "renewal") && (
            <div className="mt-6">
              <p className="mb-2 text-sm font-medium text-fg">Pilih termin pembayaran</p>
              <div className="grid gap-2 sm:grid-cols-2">
                {allowedTerms.map((t) => {
                  const def = BILLING_TERMS[t];
                  const active = effectiveTerm === t;
                  const unitPrice = mode === "subscription" ? (plan?.priceMonthly ?? 0) : (my.plan?.priceMonthly ?? 0);
                  const termTotal = computeTermAmount(unitPrice, t);
                  const endDate = computeTermPeriodEnd(new Date(), t).toLocaleDateString("id-ID", {
                    day: "2-digit",
                    month: "short",
                    year: "numeric",
                    timeZone: "Asia/Jakarta",
                  });
                  return (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setTermMonths(t)}
                      aria-pressed={active}
                      className={`rounded-xl border px-3.5 py-3 text-left transition-colors ${
                        active ? "border-accent bg-accent/5" : "border-line bg-ink-2"
                      }`}
                    >
                      <span className="flex items-center justify-between gap-2">
                        <span className="text-sm font-semibold text-fg">{def.label}</span>
                        {def.badge && (
                          <span className="rounded-full bg-accent/15 px-2 py-0.5 text-[10px] font-semibold text-accent-bright">
                            {def.badge}
                          </span>
                        )}
                      </span>
                      <span className="mt-1 block text-xs font-semibold text-fg-muted">{rupiah(termTotal)}</span>
                      <span className="mt-0.5 block text-[11px] text-fg-faint">Aktif s.d. {endDate}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Pilih channel pembayaran */}
          <div className="mt-7">
            <p className="mb-2 text-sm font-medium text-fg">Metode pembayaran</p>
            {summary.total > 10_000_000 && (
              <p className="mb-2 rounded-xl border border-amber-300/40 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                Nominal di atas Rp 10.000.000 hanya mendukung transfer <b>Virtual Account</b> (BCA/BRI/Mandiri).
              </p>
            )}
            <div className="grid gap-2 sm:grid-cols-2">
              {CHANNELS.map((c) => {
                const allowed = isPaymentMethodAllowedForAmount(c.code, summary.total);
                const active = channel === c.code;
                return (
                  <button
                    key={c.code}
                    type="button"
                    disabled={!allowed}
                    onClick={() => allowed && setChannel(c.code)}
                    aria-pressed={active}
                    className={`flex items-center gap-3 rounded-xl border px-3.5 py-3 text-left transition-colors ${
                      !allowed
                        ? "cursor-not-allowed border-line bg-ink-2/50 opacity-45"
                        : active
                          ? "border-accent/60 bg-accent/5"
                          : "border-line bg-ink-2 hover:border-line"
                    }`}
                  >
                    <span className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border-2 ${active ? "border-accent" : "border-line"}`}>
                      {active && <span className="h-2 w-2 rounded-full bg-accent" />}
                    </span>
                    <span className="min-w-0">
                      <span className="block text-sm font-semibold text-fg">{c.name}</span>
                      <span className="block text-xs text-fg-faint">{c.group}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {error && (
            <p className="mt-5 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-600">
              <Warning size={16} className="mt-0.5 shrink-0" weight="fill" />
              {error}
            </p>
          )}

          {!order && (
            <button
              type="button"
              onClick={onSubmit}
              disabled={submitting || isPendingOnly || activeSubscriptionOnly}
              className="mt-7 flex w-full items-center justify-center gap-2 rounded-full bg-accent px-5 py-3 text-sm font-semibold text-accent-ink transition-all hover:bg-accent-bright active:scale-[0.98] disabled:opacity-50"
            >
              {submitting ? "Membuat pesanan…" : (
                <>
                  Bayar {rupiah(summary.total)}
                  <ArrowRight size={15} weight="bold" />
                </>
              )}
            </button>
          )}
        </div>

        {/* Kanan: ringkasan + panel pembayaran */}
        <div className="space-y-6">
          {order ? (
            <>
              <PayCodePanel
                order={order}
                paid={paid}
                expired={expired}
                onOpenCheckout={(url) => window.open(url, "_self")}
              />
              {!paid && !expired && (
                <button
                  type="button"
                  onClick={async () => {
                    const res = await fetch(`/api/billing/orders/${order.id}`);
                    if (!res.ok) return;
                    const d = (await res.json()) as { order: PayableOrder };
                    if (d.order.status === "paid") {
                      paidRef.current = true;
                      setPaid(true);
                      setTimeout(() => router.push("/langganan?paid=1"), 1400);
                    } else {
                      setOrder(d.order);
                    }
                  }}
                  className="w-full rounded-full border border-line px-5 py-3 text-sm font-semibold text-fg transition-colors hover:border-accent/50"
                >
                  Saya sudah bayar
                </button>
              )}
            </>
          ) : (
            <div className="rounded-2xl border border-line bg-surface p-6">
              <h2 className="font-display text-lg font-semibold">Ringkasan</h2>
              <dl className="mt-4 space-y-2.5">
                {summary.rows.map((r) => (
                  <div key={r.label} className="flex items-center justify-between gap-4 text-sm">
                    <dt className="text-fg-muted">{r.label}</dt>
                    <dd className="font-medium text-fg">{r.value}</dd>
                  </div>
                ))}
              </dl>
              <div className="mt-4 flex items-center justify-between border-t border-line pt-4">
                <span className="text-sm font-semibold">Total</span>
                <span className="font-display text-xl font-semibold tracking-tight">{rupiah(summary.total)}</span>
              </div>
            </div>
          )}
        </div>
      </div>
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="relative min-h-[100dvh] overflow-hidden">
      <div aria-hidden className="pointer-events-none absolute inset-0 -z-10">
        <div className="absolute inset-0 bg-grid bg-grid-fade opacity-70" />
        <div className="bk-breath absolute left-1/2 top-[-40%] h-[560px] w-[900px] -translate-x-1/2 rounded-full bg-accent/10 blur-[150px]" />
      </div>
      <div className="mx-auto w-full max-w-5xl px-5 py-12">
        <div className="mb-8 flex items-center justify-between">
          <Link href="/">
            <Logo />
          </Link>
          <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-fg-faint">Pembayaran aman</span>
        </div>
        {children}
      </div>
    </main>
  );
}

export default function CheckoutPage() {
  return (
    <Suspense fallback={<div className="min-h-[100dvh]" />}>
      <CheckoutContent />
    </Suspense>
  );
}
