"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, CheckCircle, PuzzlePiece } from "@phosphor-icons/react";
import { Reveal } from "@/components/Reveal";
import { AmbientParallax } from "@/components/AmbientParallax";
import type { PublicCatalog } from "@/lib/catalog";
import { generalizeLandingAddons } from "@/lib/landingAddons";
import { PricingComparison } from "@/components/landing/PricingComparison";

// ─── Landing paket — dinamis dari /api/public/catalog (Plan + Addon) ─────────
// Harga tidak ditampilkan di landing: paket menampilkan "Hubungi Kami" dan
// add-on hanya menampilkan daftar modul yang tersedia. CTA paket → WhatsApp.

const CONTACT_WHATSAPP = "6281776753715";

function contactUrl(planName?: string): string {
  const text = planName
    ? `Halo PintaSend, saya ingin bertanya tentang paket ${planName}.`
    : "Halo PintaSend, saya ingin bertanya tentang paket dan add-on.";
  return `https://wa.me/${CONTACT_WHATSAPP}?text=${encodeURIComponent(text)}`;
}

function planNote(plan: PublicCatalog["plans"][number]): string {
  if (plan.kind === "prepaid") return "Fleksibel sesuai pemakaian";
  if (plan.maxMessagesPerMonth != null) {
    return `${plan.maxMessagesPerMonth.toLocaleString("id-ID")} pesan per bulan`;
  }
  return "Tanpa batas pesan";
}

export function Pricing() {
  const [catalog, setCatalog] = useState<PublicCatalog | null>(null);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(true);
  const [compareOpen, setCompareOpen] = useState(false);

  useEffect(() => {
    let mounted = true;
    fetch("/api/public/catalog")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((data: { catalog: PublicCatalog }) => {
        if (!mounted) return;
        setCatalog(data.catalog);
      })
      .catch(() => {
        if (mounted) setError(true);
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, []);

  const plans = catalog?.plans ?? [];
  const addons = generalizeLandingAddons(catalog?.addons ?? []);
  // Highlight tengah (Latte bila 3 kartu) agar konsisten dengan seed.
  const highlightIndex = plans.length === 3 ? 1 : 0;

  return (
    <section id="paket" className="relative overflow-hidden border-t border-line-soft bg-surface/40">
      <div aria-hidden className="pointer-events-none absolute inset-0 -z-10">
        <AmbientParallax className="h-full">
          <div
            data-parallax="0.28"
            className="absolute left-1/2 top-[-30%] h-[420px] w-[720px] -ml-[360px] rounded-full bg-accent/5 blur-[140px] will-change-transform"
          />
        </AmbientParallax>
      </div>

      <div className="mx-auto max-w-7xl px-5 py-24 md:py-32">
        <Reveal>
          <div className="text-center">
            <p className="font-mono text-xs uppercase tracking-[0.2em] text-accent-bright">Paket</p>
            <h2 className="mx-auto mt-3 max-w-[22ch] text-3xl font-semibold leading-tight tracking-tight md:text-4xl">
              Paket yang fleksibel untuk setiap kebutuhan.
            </h2>
            <p className="mx-auto mt-4 max-w-[58ch] leading-relaxed text-fg-muted">
              Pilih kapasitas sesuai skala bisnis Anda. Hubungi kami untuk konsultasi dan
              informasi lebih lanjut.
            </p>
          </div>
        </Reveal>

        {error && (
          <p className="mt-10 rounded-2xl border border-line bg-surface p-4 text-center text-sm text-fg-muted">
            Katalog paket gagal dimuat — silakan muat ulang halaman.
          </p>
        )}

        <Reveal>
          <div className="mt-10 flex flex-col gap-6 rounded-2xl border border-accent/30 bg-gradient-to-r from-accent/10 via-surface to-surface p-6 md:flex-row md:items-center md:justify-between">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-full bg-accent px-3 py-1 font-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-accent-ink">
                  Demo Gratis 14 Hari
                </span>
                <span className="text-xs text-fg-faint">Langsung aktif · tanpa kartu kredit</span>
              </div>
              <h3 className="mt-3 font-display text-xl font-semibold tracking-tight md:text-2xl">
                Coba semua fitur inti gratis 14 hari sebelum memilih paket.
              </h3>
              <ul className="mt-4 grid gap-x-6 gap-y-1.5 text-sm text-fg-muted sm:grid-cols-2">
                <li>• Maks. 50 balasan AI/hari (beralih ke bot auto-reply biasa/keyword saat tercapai)</li>
                <li>• 2 perangkat WhatsApp dan 1 user</li>
                <li>• 100 MAU dan 50 kontak</li>
                <li>• 1 campaign/bulan (maks. 50 penerima) dan 1 livechat widget</li>
                <li>• 10 entri Knowledge Base dan 100 MB storage</li>
              </ul>
              <p className="mt-3 text-xs text-fg-faint">
                Setelah 14 hari, pilih paket untuk melanjutkan. Data tetap tersimpan.
              </p>
            </div>
            <Link
              href="/register?mode=demo"
              className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-full bg-accent px-6 py-3 text-sm font-semibold text-accent-ink shadow-[0_0_28px_-10px_rgba(16,185,129,0.9)] transition-all hover:bg-accent-bright active:scale-[0.98]"
            >
              Mulai Demo Gratis 14 Hari
              <ArrowUpRight size={14} weight="bold" />
            </Link>
          </div>
        </Reveal>

        <div className="mt-8 grid items-stretch gap-4 md:grid-cols-3">
          {loading && !error
            ? [0, 1, 2].map((i) => (
                <div key={i} className="h-[420px] animate-pulse rounded-2xl border border-line bg-surface/60" />
              ))
            : plans.map((p, i) => {
                const highlighted = i === highlightIndex;
                const card = (
                  <div className={`flex h-full flex-col rounded-2xl p-6 ${highlighted ? "bg-surface" : "border border-line bg-surface"}`}>
                    <div className="flex items-center justify-between">
                      <h3 className="font-display text-lg font-semibold">{p.name}</h3>
                      {highlighted && (
                        <span className="rounded-full bg-accent px-3 py-1 text-[11px] font-semibold text-accent-ink">{p.tagline}</span>
                      )}
                    </div>
                    {!highlighted && <p className="mt-1 text-sm text-fg-faint">{p.tagline}</p>}

                    <div className="mt-5">
                      <a
                        href={contactUrl(p.name)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="bk-tabular font-display text-3xl font-semibold tracking-tight text-fg transition-colors hover:text-accent-bright"
                      >
                        Hubungi Kami
                      </a>
                    </div>
                    <p className="mt-1.5 text-xs text-fg-faint">{planNote(p)}</p>

                    <ul className="mt-6 flex-1 space-y-3">
                      {p.features.map((f) => (
                        <li key={f} className="flex items-start gap-2.5 text-sm text-fg-muted">
                          <CheckCircle size={18} className="mt-0.5 shrink-0 text-accent-bright" weight="fill" />
                          {f}
                        </li>
                      ))}
                    </ul>

                    <a
                      href={contactUrl(p.name)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={`mt-8 inline-flex items-center justify-center gap-1.5 rounded-full px-5 py-3 text-sm font-semibold transition-all active:scale-[0.98] ${
                        highlighted
                          ? "bg-accent text-accent-ink shadow-[0_0_28px_-10px_rgba(16,185,129,0.9)] hover:bg-accent-bright"
                          : "border border-line text-fg hover:border-accent/50"
                      }`}
                    >
                      Hubungi Kami
                      {highlighted && <ArrowUpRight size={14} weight="bold" />}
                    </a>
                  </div>
                );
                return (
                  <Reveal key={p.id} delay={i * 80}>
                    {highlighted ? (
                      <div className="relative h-full rounded-2xl bg-gradient-to-b from-accent/50 via-accent/15 to-transparent p-px shadow-[0_24px_80px_-32px_rgba(16,185,129,0.45)]">
                        <div className="h-full rounded-[calc(1rem-1px)]">{card}</div>
                      </div>
                    ) : (
                      card
                    )}
                  </Reveal>
                );
              })}
        </div>

        {plans.length > 0 && (
          <Reveal delay={120}>
            <div className="mt-8 flex justify-center">
              <button
                type="button"
                onClick={() => setCompareOpen(true)}
                className="inline-flex items-center justify-center gap-2 rounded-full border border-line bg-surface px-5 py-3 text-sm font-semibold text-fg transition-all hover:border-accent/50 hover:text-accent-bright active:scale-[0.98]"
              >
                Bandingkan fitur lengkap
                <ArrowUpRight size={14} weight="bold" />
              </button>
            </div>
          </Reveal>
        )}

        <PricingComparison
          open={compareOpen}
          onClose={() => setCompareOpen(false)}
          plans={plans}
        />

        {/* Daftar add-on tersedia dari katalog (tanpa harga) */}
        {addons.length > 0 && (
          <div className="mt-16">
            <Reveal>
              <div className="text-center">
                <p className="font-mono text-xs uppercase tracking-[0.2em] text-accent-bright">Add-on</p>
                <h3 className="mx-auto mt-3 max-w-[24ch] font-display text-2xl font-semibold leading-tight tracking-tight md:text-3xl">
                  Add-on yang tersedia
                </h3>
                <p className="mx-auto mt-3 max-w-[52ch] text-sm leading-relaxed text-fg-muted">
                  Lengkapi paket Anda dengan modul tambahan yang sesuai dengan kebutuhan bisnis.
                </p>
              </div>
            </Reveal>
            <div className="mt-8 grid gap-4 md:grid-cols-2">
              {addons.map((addon, i) => (
                <Reveal key={addon.key} delay={100 + i * 50}>
                  <div className="flex h-full items-start gap-4 rounded-2xl border border-line bg-surface p-5 transition-colors duration-300 hover:border-accent/30">
                    <span
                      aria-hidden
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-accent/20 bg-accent/10 text-accent-bright"
                    >
                      <PuzzlePiece size={20} weight="fill" />
                    </span>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h4 className="font-display text-base font-semibold">{addon.name}</h4>
                        <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-fg-faint">Add-on</span>
                      </div>
                      <p className="mt-1.5 text-sm leading-relaxed text-fg-muted">{addon.tagline}</p>
                    </div>
                  </div>
                </Reveal>
              ))}
            </div>
          </div>
        )}

        <Reveal delay={300}>
          <p className="mt-10 text-center text-xs text-fg-faint">
            Semua paket termasuk dukungan via WhatsApp dan riwayat pesan 30 hari. Rincian
            batas FAQ, MAU, kontak, balasan AI, kampanye, dan penerima broadcast ada di
            perbandingan fitur.
          </p>
        </Reveal>
      </div>
    </section>
  );
}
