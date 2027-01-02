"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import Script from "next/script";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowRight, CheckCircle, GraduationCap, Storefront, Warning } from "@phosphor-icons/react";
import { Logo } from "@/components/Logo";
import type { CatalogScope, PublicCatalog } from "@/lib/catalog";
import { TOS_LAST_UPDATED_LABEL, TOS_PATH } from "@/lib/tos";

// text-base (16px) wajib di mobile: font < 16px memicu auto-zoom iOS saat fokus.
const fieldClass =
  "min-h-12 w-full rounded-xl border border-line bg-ink-2 px-4 py-3 text-base text-fg placeholder:text-fg-faint transition-all focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/30";

const TURNSTILE_SITEKEY =
  process.env.NEXT_PUBLIC_TURNSTILE_SITEKEY ?? "0x4AAAAAAESpUhXE0d_l2Z_l";
// Bila env siteverify belum diset (dev/sandbox), server tidak memverifikasi —
// widget & token tidak wajib.
const TURNSTILE_REQUIRED = Boolean(process.env.NEXT_PUBLIC_TURNSTILE_SITEVERIFY_URL);

const rupiah = (n: number) => `Rp ${n.toLocaleString("id-ID")}`;

function parseScopeParam(raw: string | null): CatalogScope {
  const v = (raw ?? "").trim().toLowerCase();
  if (v === "campus" || v === "kampus" || v === "universitas" || v === "university") {
    return "campus";
  }
  return "umkm";
}

function RegisterContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const presetPlan = searchParams.get("plan") ?? undefined;
  const presetAddon = searchParams.get("addon") ?? undefined;
  const initialScope = parseScopeParam(
    searchParams.get("scope") ?? searchParams.get("instansi") ?? searchParams.get("type"),
  );

  const [catalog, setCatalog] = useState<PublicCatalog | null>(null);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [mode, setMode] = useState<"paid" | "demo">(
    searchParams.get("mode") === "demo" ? "demo" : "paid",
  );
  const [catalogScope, setCatalogScope] = useState<CatalogScope>(initialScope);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [tenantName, setTenantName] = useState("");
  const [planId, setPlanId] = useState<string>("");
  const [addonKeys, setAddonKeys] = useState<string[]>([]);
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState("");
  const turnstileRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let mounted = true;
    // Sudah login (mis. klik harga dari dashboard) → langsung ke checkout,
    // jangan buat akun duplikat.
    fetch("/api/billing/my")
      .then((r) => {
        if (r.ok && mounted) {
          const q = new URLSearchParams();
          if (presetPlan) q.set("plan", presetPlan);
          if (presetAddon) q.set("addon", presetAddon);
          if (initialScope === "campus") q.set("scope", "campus");
          const qs = q.toString();
          router.replace(qs ? `/checkout?${qs}` : "/checkout");
        }
        return r;
      })
      .catch(() => undefined);
    return () => {
      mounted = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [presetPlan, presetAddon, initialScope]);

  useEffect(() => {
    let mounted = true;
    const url =
      catalogScope === "campus" ? "/api/public/catalog?scope=campus" : "/api/public/catalog";
    fetch(url)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((data: { catalog: PublicCatalog }) => {
        if (!mounted) return;
        setCatalog(data.catalog);
        const plans = data.catalog.plans;
        const preferred =
          plans.find((p) => p.id === presetPlan) ??
          (catalogScope === "campus"
            ? plans.find((p) => p.name.toLowerCase().includes("kampus pro")) ??
              plans.find((p) => p.kind === "subscription")
            : plans.find((p) => p.name.toLowerCase() === "latte") ??
              plans.find((p) => p.kind === "subscription"));
        setPlanId(preferred?.id ?? "");
        if (
          presetAddon &&
          data.catalog.addons.some((a) => a.key === presetAddon && a.priceMonthly != null)
        ) {
          setAddonKeys((prev) => (prev.length > 0 ? prev : [presetAddon]));
        }
        setError("");
      })
      .catch(() => {
        if (mounted && mode !== "demo") {
          setError("Katalog harga gagal dimuat. Muat ulang halaman.");
        }
      })
      .finally(() => {
        if (mounted) setCatalogLoading(false);
      });
    return () => {
      mounted = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [catalogScope, presetPlan, presetAddon]);

  // Render widget Turnstile secara eksplisit (callback fungsi tidak bisa via
  // atribut data-*). Hanya bila server akan memverifikasi (env siteverify ada).
  useEffect(() => {
    if (!TURNSTILE_REQUIRED) return;
    let cancelled = false;
    let interval: ReturnType<typeof setInterval> | null = null;
    const render = () => {
      const el = turnstileRef.current;
      if (!el || !window.turnstile) return false;
      window.turnstile.render(el, {
        sitekey: TURNSTILE_SITEKEY,
        callback: (token: string) => setTurnstileToken(token),
        "expired-callback": () => setTurnstileToken(""),
        "error-callback": () => setTurnstileToken(""),
      });
      return true;
    };
    if (!render()) {
      interval = setInterval(() => {
        if (cancelled || render()) {
          if (interval) clearInterval(interval);
        }
      }, 200);
    }
    return () => {
      cancelled = true;
      if (interval) clearInterval(interval);
    };
  }, []);

  const handleScopeChange = (next: CatalogScope) => {
    if (next === catalogScope) return;
    setCatalogScope(next);
    setPlanId("");
    setCatalogLoading(true);
  };

  const toggleAddon = (key: string) => {
    setAddonKeys((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]));
  };

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    const token =
      turnstileToken ||
      (turnstileRef.current && window.turnstile ? (window.turnstile.getResponse(turnstileRef.current) as string) : "") ||
      "";
    if (!termsAccepted) {
      setError("Kamu harus menyetujui Syarat & Ketentuan dulu.");
      return;
    }
    if (TURNSTILE_REQUIRED && !token) {
      setError("Selesaikan verifikasi keamanan dulu.");
      return;
    }
    setLoading(true);
    try {
      const res = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          email,
          password,
          tenantName,
          catalogScope,
          termsAccepted,
          ...(mode === "demo"
            ? { demo: true }
            : { plan: planId || undefined, addon: addonKeys[0] || undefined }),
          turnstileToken: token || undefined,
        }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string; redirectTo?: string };
      if (!res.ok) {
        setError(data.error ?? "Pendaftaran gagal. Coba lagi.");
        window.turnstile?.reset();
        setTurnstileToken("");
        return;
      }
      const target =
        data.redirectTo && data.redirectTo.startsWith("/")
          ? data.redirectTo
          : mode === "demo"
            ? "/home"
            : "/checkout";
      router.push(target);
      router.refresh();
    } catch {
      setError("Terjadi kesalahan jaringan. Coba lagi.");
    } finally {
      setLoading(false);
    }
  }

  const isCampus = catalogScope === "campus";
  const plans = catalog?.plans ?? [];
  const purchasableAddons = (catalog?.addons ?? []).filter((a) => a.priceMonthly != null);
  const selectedPlan = plans.find((p) => p.id === planId);

  return (
    <main className="relative min-h-[100dvh] overflow-hidden">
      {TURNSTILE_REQUIRED && (
        <Script src="https://challenges.cloudflare.com/turnstile/v0/api.js" strategy="afterInteractive" async defer />
      )}
      <div aria-hidden className="pointer-events-none absolute inset-0 -z-10">
        <div className="absolute inset-0 bg-grid bg-grid-fade opacity-70" />
        <div className="bk-breath absolute left-1/2 top-[-40%] h-[560px] w-[900px] -translate-x-1/2 rounded-full bg-accent/10 blur-[150px]" />
      </div>

      <div className="mx-auto flex min-h-[100dvh] w-full max-w-xl flex-col justify-center px-5 py-12">
        <div className="mb-8 flex flex-col items-center gap-2 text-center">
          <Logo />
          <h1 className="mt-2 font-display text-2xl font-semibold tracking-tight md:text-3xl">Buat akun PintaSend</h1>
          <p className="max-w-[46ch] text-sm leading-relaxed text-fg-muted">
            {mode === "demo"
              ? "Coba semua fitur gratis 14 hari. Akun langsung aktif tanpa pembayaran."
              : "Setelah daftar kamu langsung diarahkan ke pembayaran untuk mengaktifkan paket."}
          </p>
        </div>

        <div className="rounded-2xl border border-line bg-surface p-6 shadow-[0_40px_100px_-50px_rgba(16,185,129,0.35)] md:p-8">
          <form onSubmit={onSubmit} className="space-y-5">
            <div className="grid grid-cols-2 gap-2 rounded-2xl border border-line bg-ink-2 p-1">
              <button
                type="button"
                onClick={() => setMode("paid")}
                aria-pressed={mode === "paid"}
                className={`rounded-xl px-3 py-2 text-xs font-semibold transition-colors ${
                  mode === "paid" ? "bg-accent text-accent-ink" : "text-fg-muted hover:text-fg"
                }`}
              >
                Paket Berbayar
              </button>
              <button
                type="button"
                onClick={() => setMode("demo")}
                aria-pressed={mode === "demo"}
                className={`rounded-xl px-3 py-2 text-xs font-semibold transition-colors ${
                  mode === "demo" ? "bg-accent text-accent-ink" : "text-fg-muted hover:text-fg"
                }`}
              >
                Coba Demo Gratis 14 Hari
              </button>
            </div>

            {/* Pilihan tipe instansi — menentukan katalog paket & halaman /langganan */}
            <div>
              <p className="mb-2 text-sm font-medium text-fg">Tipe instansi</p>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => handleScopeChange("umkm")}
                  aria-pressed={!isCampus}
                  className={`flex items-start gap-2.5 rounded-xl border p-3 text-left transition-colors ${
                    !isCampus
                      ? "border-accent/60 bg-accent/5"
                      : "border-line bg-ink-2 hover:border-slate-300"
                  }`}
                >
                  <Storefront
                    size={18}
                    weight={!isCampus ? "duotone" : "regular"}
                    className={`mt-0.5 shrink-0 ${!isCampus ? "text-accent-bright" : "text-fg-faint"}`}
                  />
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold text-fg">UMKM / Bisnis</span>
                    <span className="block text-[11px] leading-snug text-fg-faint">
                      Toko, jasa, klinik &amp; perusahaan
                    </span>
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => handleScopeChange("campus")}
                  aria-pressed={isCampus}
                  className={`flex items-start gap-2.5 rounded-xl border p-3 text-left transition-colors ${
                    isCampus
                      ? "border-accent/60 bg-accent/5"
                      : "border-line bg-ink-2 hover:border-slate-300"
                  }`}
                >
                  <GraduationCap
                    size={18}
                    weight={isCampus ? "duotone" : "regular"}
                    className={`mt-0.5 shrink-0 ${isCampus ? "text-accent-bright" : "text-fg-faint"}`}
                  />
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold text-fg">Universitas / Kampus</span>
                    <span className="block text-[11px] leading-snug text-fg-faint">
                      PMB, fakultas, BAAK &amp; perguruan tinggi
                    </span>
                  </span>
                </button>
              </div>
            </div>

            <div className="grid gap-5 sm:grid-cols-2">
              <div>
                <label htmlFor="name" className="mb-1.5 block text-sm font-medium text-fg">Nama lengkap</label>
                <input id="name" value={name} onChange={(e) => setName(e.target.value)} className={fieldClass} placeholder="Nama kamu" autoComplete="name" required />
              </div>
              <div>
                <label htmlFor="tenantName" className="mb-1.5 block text-sm font-medium text-fg">
                  {isCampus ? "Nama universitas / institusi" : "Nama bisnis / toko"}
                </label>
                <input
                  id="tenantName"
                  value={tenantName}
                  onChange={(e) => setTenantName(e.target.value)}
                  className={fieldClass}
                  placeholder={isCampus ? "mis. Universitas Nusantara" : "mis. PT Maju Jaya"}
                  autoComplete="organization"
                  required
                />
              </div>
            </div>
            <div>
              <label htmlFor="email" className="mb-1.5 block text-sm font-medium text-fg">Email</label>
              <input
                id="email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className={fieldClass}
                placeholder={isCampus ? "admin@kampus.ac.id" : "nama@bisnis.id"}
                autoComplete="email"
                required
              />
            </div>
            <div>
              <label htmlFor="password" className="mb-1.5 block text-sm font-medium text-fg">Password</label>
              <input id="password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} className={fieldClass} placeholder="Minimal 8 karakter" autoComplete="new-password" minLength={8} required />
            </div>

            {mode === "demo" ? (
              <div className="space-y-2 rounded-2xl border border-accent/30 bg-accent/5 p-4 text-sm">
                <p className="font-semibold text-fg">Yang kamu dapat selama 14 hari gratis:</p>
                <ul className="space-y-1 text-xs text-fg-muted">
                  <li>• Maks. 50 balasan AI/hari (beralih ke bot auto-reply biasa/keyword saat tercapai)</li>
                  <li>• 2 perangkat WhatsApp dan 1 user</li>
                  <li>• 100 MAU dan 50 kontak</li>
                  <li>• 1 campaign/bulan (maks. 50 penerima), 1 livechat widget, dan 10 entri Knowledge Base</li>
                  <li>• Langsung aktif tanpa pembayaran, tanpa kartu kredit</li>
                </ul>
                <p className="text-xs text-fg-faint">
                  {isCampus
                    ? "Setelah 14 hari, pilih paket khusus universitas (Kampus Starter / Kampus Pro / Enterprise). Data tetap tersimpan."
                    : "Setelah 14 hari, pilih paket berbayar untuk melanjutkan. Data tetap tersimpan."}
                </p>
              </div>
            ) : (
              <>
            {/* Pilihan paket — dinamis dari katalog */}
            <div>
              <div className="mb-2 flex items-center justify-between gap-2">
                <p className="text-sm font-medium text-fg">
                  {isCampus ? "Pilih paket kampus" : "Pilih paket"}
                </p>
                {isCampus && (
                  <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-800">
                    Khusus Universitas
                  </span>
                )}
              </div>
              {!catalog || catalogLoading ? (
                <div className="h-24 animate-pulse rounded-xl border border-line bg-ink-2" />
              ) : (
                <div className="grid gap-2 sm:grid-cols-2">
                  {plans.map((p) => {
                    const checked = planId === p.id;
                    const recommended =
                      isCampus && p.name.toLowerCase().includes("kampus pro");
                    const price = "Hubungi kami";
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => setPlanId(p.id)}
                        aria-pressed={checked}
                        className={`flex items-start gap-3 rounded-xl border p-3.5 text-left transition-colors ${
                          checked ? "border-accent/60 bg-accent/5" : "border-line bg-ink-2 hover:border-slate-300"
                        }`}
                      >
                        <span className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border-2 ${checked ? "border-accent" : "border-line"}`}>
                          {checked && <span className="h-2 w-2 rounded-full bg-accent" />}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="flex flex-wrap items-center gap-1.5">
                            <span className="text-sm font-semibold text-fg">{p.name}</span>
                            {recommended && (
                              <span className="rounded-full bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800">
                                Rekomendasi
                              </span>
                            )}
                          </span>
                          <span className="block text-xs text-fg-faint">{p.tagline}</span>
                          <span className="mt-0.5 block text-xs font-medium text-accent-bright">{price}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
              <p className="mt-2 text-xs text-fg-faint">
                {isCampus
                  ? "Paket kampus bebas biaya aktivasi · minimal kontrak 3 bulan (pilihan 3 / 6 / 12 bulan)."
                  : selectedPlan?.kind === "prepaid"
                    ? "Espresso = pulsa pesan (top-up pertama mengaktifkan tenant, tanpa biaya aktivasi)."
                    : `Paket bulanan dikenakan biaya aktivasi ${catalog ? rupiah(catalog.settings.activationFeeRp) : ""} sekali.`}
              </p>
            </div>

            {/* Add-on berbayar (opsional, di-bundle order pertama) */}
            {purchasableAddons.length > 0 && (
              <div>
                <p className="mb-2 text-sm font-medium text-fg">Add-on (opsional)</p>
                <div className="grid gap-2 sm:grid-cols-2">
                  {purchasableAddons.map((a) => {
                    const checked = addonKeys.includes(a.key);
                    return (
                      <button
                        key={a.key}
                        type="button"
                        onClick={() => toggleAddon(a.key)}
                        aria-pressed={checked}
                        className={`flex items-start gap-3 rounded-xl border p-3.5 text-left transition-colors ${
                          checked ? "border-accent/60 bg-accent/5" : "border-line bg-ink-2 hover:border-line"
                        }`}
                      >
                        <CheckCircle size={18} className={`mt-0.5 shrink-0 ${checked ? "text-accent-bright" : "text-fg-faint"}`} weight={checked ? "fill" : "regular"} />
                        <span className="min-w-0">
                          <span className="block text-sm font-semibold text-fg">{a.name}</span>
                          <span className="block text-xs text-fg-faint">{a.tagline}</span>
                          <span className="mt-0.5 block text-xs font-medium text-accent-bright">Hubungi kami</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

              </>
            )}

            <label className="flex items-start gap-2.5 rounded-xl border border-line bg-ink-2 p-3.5 text-sm text-fg-muted">
              <input
                type="checkbox"
                checked={termsAccepted}
                onChange={(e) => setTermsAccepted(e.target.checked)}
                className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--accent)]"
                required
              />
              <span className="leading-snug">
                Saya menyetujui{" "}
                <Link
                  href={TOS_PATH}
                  target="_blank"
                  className="font-semibold text-accent-bright hover:underline"
                >
                  Syarat &amp; Ketentuan
                </Link>{" "}
                (terakhir diperbarui {TOS_LAST_UPDATED_LABEL}), termasuk penggunaan data
                akun demo untuk pelatihan model AI setelah masking PII.
              </span>
            </label>

            {TURNSTILE_REQUIRED && (
              <div className="flex justify-center">
                <div ref={turnstileRef} />
              </div>
            )}

            {error && (
              <p className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-600">
                <Warning size={16} className="mt-0.5 shrink-0" weight="fill" />
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={loading || !termsAccepted || (mode === "paid" && (!catalog || catalogLoading))}
              className="flex w-full items-center justify-center gap-2 rounded-full bg-accent px-5 py-3 text-sm font-semibold text-accent-ink shadow-[0_0_32px_-12px_rgba(16,185,129,0.9)] transition-all hover:bg-accent-bright active:scale-[0.98] disabled:opacity-50"
            >
              {loading ? "Membuat akun…" : (
                <>
                  {mode === "demo" ? "Mulai Demo Gratis 14 Hari" : "Lanjut ke pembayaran"}
                  <ArrowRight size={15} weight="bold" />
                </>
              )}
            </button>
          </form>
        </div>

        <p className="mt-5 text-center text-sm text-fg-muted">
          Sudah punya akun?{" "}
          <Link href="/login" className="font-semibold text-accent-bright hover:underline">
            Masuk
          </Link>
        </p>
      </div>
    </main>
  );
}

export default function RegisterPage() {
  return (
    <Suspense fallback={<div className="min-h-[100dvh]" />}>
      <RegisterContent />
    </Suspense>
  );
}
