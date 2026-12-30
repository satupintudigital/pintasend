"use client";

import { useMemo, useState } from "react";
import { ArrowUpRight, Calculator } from "@phosphor-icons/react";
import { Reveal } from "@/components/Reveal";

// Tarif resmi Meta Indonesia (+62) per pesan delivered (sebelum PPN 11%)
const META_UTILITY_RATE_IDR = 356.65;
const META_MARKETING_RATE_IDR = 586.33;
const PPN_FACTOR = 1.11;
const CONTACT_WHATSAPP = "6281776753715";

function formatIdr(value: number): string {
  return `Rp ${Math.round(value).toLocaleString("id-ID")}`;
}

export function TcoEstimator() {
  const [utilityMsgs, setUtilityMsgs] = useState(6000);
  const [marketingMsgs, setMarketingMsgs] = useState(4000);
  const [includePpn, setIncludePpn] = useState(true);

  const calc = useMemo(() => {
    const subtotal =
      utilityMsgs * META_UTILITY_RATE_IDR + marketingMsgs * META_MARKETING_RATE_IDR;
    const totalMonthly = includePpn ? subtotal * PPN_FACTOR : subtotal;
    return {
      subtotal,
      totalMonthly,
      totalYearly: totalMonthly * 12,
      totalMessages: utilityMsgs + marketingMsgs,
    };
  }, [utilityMsgs, marketingMsgs, includePpn]);

  const waHref = `https://wa.me/${CONTACT_WHATSAPP}?text=${encodeURIComponent(
    `Halo PintaSend, estimasi volume saya sekitar ${calc.totalMessages.toLocaleString("id-ID")} pesan keluar/bln (${utilityMsgs.toLocaleString("id-ID")} utility/reminder + ${marketingMsgs.toLocaleString("id-ID")} promo). Mohon rekomendasi paket terbaik.`,
  )}`;

  return (
    <section id="estimasi-biaya" className="border-t border-line-soft bg-surface/25">
      <div className="mx-auto max-w-7xl px-5 py-20 md:py-24">
        <Reveal>
          <div className="grid gap-8 rounded-2xl border border-line bg-surface p-6 md:p-8 lg:grid-cols-12 lg:items-center">
            {/* Left controls */}
            <div className="lg:col-span-7">
              <div className="flex items-center gap-2 font-mono text-xs uppercase tracking-[0.18em] text-accent-bright">
                <Calculator size={16} />
                Kalkulator Penghematan Biaya Meta
              </div>
              <h3 className="mt-3 font-display text-2xl font-semibold tracking-tight text-fg md:text-3xl">
                Hitung biaya pesan Meta (+62) yang bisa Anda hemat tiap bulan.
              </h3>
              <p className="mt-2 max-w-[56ch] text-sm leading-relaxed text-fg-muted">
                Platform Cloud API resmi membebankan tarif per pesan Meta di luar langganan bulanan. Geser perkiraan volume pesan keluar Anda di bawah ini.
              </p>

              <div className="mt-6 space-y-5">
                <div>
                  <div className="mb-2 flex items-center justify-between text-sm">
                    <label htmlFor="tco-utility" className="font-medium text-fg">
                      Pesan Utility / Reminder / Konfirmasi
                    </label>
                    <span className="bk-tabular font-mono text-xs font-semibold text-accent-bright">
                      {utilityMsgs.toLocaleString("id-ID")} pesan/bln
                    </span>
                  </div>
                  <input
                    id="tco-utility"
                    type="range"
                    min={0}
                    max={25000}
                    step={500}
                    value={utilityMsgs}
                    onChange={(e) => setUtilityMsgs(Number(e.target.value))}
                    className="h-2 w-full cursor-pointer appearance-none rounded-lg bg-ink-2 accent-emerald-500"
                  />
                  <div className="mt-1 flex justify-between text-[11px] text-fg-faint">
                    <span>0</span>
                    <span>Tarif acuan ±Rp 356,65/pesan</span>
                    <span>25.000</span>
                  </div>
                </div>

                <div>
                  <div className="mb-2 flex items-center justify-between text-sm">
                    <label htmlFor="tco-marketing" className="font-medium text-fg">
                      Pesan Marketing / Promo / Broadcast
                    </label>
                    <span className="bk-tabular font-mono text-xs font-semibold text-accent-bright">
                      {marketingMsgs.toLocaleString("id-ID")} pesan/bln
                    </span>
                  </div>
                  <input
                    id="tco-marketing"
                    type="range"
                    min={0}
                    max={15000}
                    step={500}
                    value={marketingMsgs}
                    onChange={(e) => setMarketingMsgs(Number(e.target.value))}
                    className="h-2 w-full cursor-pointer appearance-none rounded-lg bg-ink-2 accent-emerald-500"
                  />
                  <div className="mt-1 flex justify-between text-[11px] text-fg-faint">
                    <span>0</span>
                    <span>Tarif acuan ±Rp 586,33/pesan</span>
                    <span>15.000</span>
                  </div>
                </div>

                <label className="inline-flex cursor-pointer items-center gap-2.5 text-xs text-fg-muted">
                  <input
                    type="checkbox"
                    checked={includePpn}
                    onChange={(e) => setIncludePpn(e.target.checked)}
                    className="h-4 w-4 rounded border-line bg-ink-2 accent-emerald-500"
                  />
                  Sertakan estimasi PPN 11% pada tarif Meta
                </label>
              </div>
            </div>

            {/* Right summary card */}
            <div className="rounded-2xl border border-accent/25 bg-ink-2 p-6 lg:col-span-5">
              <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-fg-faint">
                Estimasi Biaya per Pesan Meta (+62)
              </p>

              <div className="mt-4 space-y-3">
                <div className="rounded-xl border border-line-soft bg-surface/60 px-4 py-3">
                  <p className="text-xs text-fg-faint">Di platform Cloud API resmi</p>
                  <p className="bk-tabular mt-1 font-display text-2xl font-semibold text-fg">
                    {formatIdr(calc.totalMonthly)}
                    <span className="text-xs font-normal text-fg-faint"> / bulan</span>
                  </p>
                  <p className="bk-tabular mt-0.5 text-[11px] text-fg-faint">
                    ≈ {formatIdr(calc.totalYearly)} / tahun · di luar langganan &amp; add-on
                  </p>
                </div>

                <div className="rounded-xl border border-accent/40 bg-accent/10 px-4 py-3.5">
                  <p className="text-xs font-medium text-accent-bright">
                    PintaSend (jalur perangkat tertaut)
                  </p>
                  <p className="bk-tabular mt-1 font-display text-3xl font-bold text-accent-bright">
                    Rp 0
                    <span className="text-xs font-normal text-fg-muted"> biaya per pesan Meta</span>
                  </p>
                  <p className="mt-1 text-[11px] text-fg-muted">
                    Cukup biaya langganan paket flat. Pesan masuk dari pelanggan selalu gratis.
                  </p>
                </div>
              </div>

              <a
                href={waHref}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-full bg-accent px-5 py-3 text-sm font-semibold text-accent-ink transition-all hover:bg-accent-bright active:scale-[0.98]"
              >
                Konsultasikan Estimasi Paket
                <ArrowUpRight size={15} weight="bold" />
              </a>

              <p className="mt-3 text-[10px] leading-relaxed text-fg-faint">
                *Simulasi memakai tarif acuan Meta Indonesia (+62) untuk pesan keluar template (belum termasuk markup penyedia/BSP lain, nomor WA tambahan, atau extra kontak aktif).
              </p>
            </div>
          </div>
        </Reveal>
      </div>
    </section>
  );
}
