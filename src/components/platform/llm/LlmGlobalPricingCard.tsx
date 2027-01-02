"use client";

import { ArrowsClockwise, Check, CurrencyDollar } from "@phosphor-icons/react";
import { AnimatedCounter } from "@/components/ui/AnimatedCounter";
import { StatusPulseDot } from "@/components/ui/StatusPulseDot";
import {
  Field,
  btnPrimary,
  btnSecondary,
  inputMonoCls,
  sectionDescCls,
  sectionTitleCls,
  selectCls,
} from "@/components/ui/controls";
import { formatRupiah } from "@/lib/format";
import { handleSpotlightMove } from "./useSpotlight";
import type { GlobalPricingDraft } from "./types";

const BANK_OPTIONS = [
  { value: "bca", label: "BCA" },
  { value: "bri", label: "BRI" },
  { value: "mandiri", label: "Mandiri" },
] as const;

const fmtRp = (n: number) => formatRupiah(n || 0);

export function LlmGlobalPricingCard({
  draft,
  onChange,
  effectiveBaseFx,
  effectiveSellFx,
  fxRateType,
  fxFetchedDate,
  refreshingFx,
  saving,
  onRefreshFx,
  onSave,
}: {
  draft: GlobalPricingDraft;
  onChange: (patch: Partial<GlobalPricingDraft>) => void;
  effectiveBaseFx: number;
  effectiveSellFx: number;
  fxRateType: string | null;
  fxFetchedDate: string | null;
  refreshingFx: boolean;
  saving: boolean;
  onRefreshFx: () => void;
  onSave: (e: React.FormEvent) => void;
}) {
  const autoBank = draft.fxRateMode === "auto_bank";
  const fxSpread = effectiveSellFx - effectiveBaseFx;
  const fxSpreadText =
    fxSpread > 0
      ? `Selisih +${fmtRp(fxSpread)} dari modal`
      : fxSpread < 0
        ? `Di bawah modal (${fmtRp(fxSpread)})`
        : "Sama dengan kurs modal";

  return (
    <form
      onSubmit={onSave}
      aria-labelledby="llm-global-pricing-title"
      className="rounded-2xl border border-line bg-surface"
    >
      <div className="flex flex-col gap-3 border-b border-line-soft p-5 sm:p-6 lg:flex-row lg:items-start lg:justify-between">
        <div className="flex items-start gap-3">
          <span className="hidden h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent/10 text-emerald-700 sm:flex">
            <CurrencyDollar size={20} weight="duotone" />
          </span>
          <div>
            <h2 id="llm-global-pricing-title" className={sectionTitleCls}>
              Harga Global / Default
            </h2>
            <p className={sectionDescCls}>
              Berlaku untuk semua tenant yang tidak punya aturan harga khusus. Tarif tiap model
              mengikuti mapping, kecuali di-override di sini.
            </p>
          </div>
        </div>
        <button
          type="button"
          disabled={refreshingFx}
          onClick={onRefreshFx}
          className={`${btnSecondary} w-full shrink-0 sm:w-auto`}
        >
          <ArrowsClockwise size={14} className={refreshingFx ? "animate-spin" : ""} />
          {refreshingFx ? "Menyegarkan..." : "Refresh Kurs"}
        </button>
      </div>

      <div className="space-y-7 p-5 sm:p-6">
        {/* Readout kurs */}
        <dl className="grid gap-4 border-b border-line-soft pb-6 sm:grid-cols-2">
          <div
            onPointerMove={handleSpotlightMove}
            className="bk-spotlight rounded-2xl border border-line-soft bg-ink-2/40 p-4 transition-colors hover:border-line sm:p-5"
          >
            <dt className="flex items-center gap-2 text-xs font-medium text-fg-muted">
              <StatusPulseDot
                tone={autoBank ? "success" : "warning"}
                size="sm"
                active={autoBank}
              />
              Kurs modal asli
            </dt>
            <dd className="mt-1.5 flex items-baseline gap-2">
              <span className="font-mono text-2xl font-semibold tracking-tight text-fg sm:text-3xl">
                <AnimatedCounter value={effectiveBaseFx} formatKind="rupiah" duration={500} />
              </span>
              <span className="text-[11px] text-fg-muted">per USD</span>
            </dd>
            <dd className="mt-1.5 text-[11px] leading-relaxed text-fg-muted">
              {autoBank
                ? `${draft.fxBankCode.toUpperCase()} + buffer ${draft.fxBufferPercent || 0}%`
                : "Mode manual"}{" "}
              · {fxRateType ? `Sumber: ${fxRateType}` : "Sumber: —"} ·{" "}
              {fxFetchedDate ? `Diperbarui ${fxFetchedDate} WIB` : "Belum ditarik"}
            </dd>
          </div>
          <div
            onPointerMove={handleSpotlightMove}
            className="bk-spotlight rounded-2xl border border-emerald-200/70 bg-emerald-50/40 p-4 transition-colors hover:border-emerald-300/80 sm:p-5"
          >
            <dt className="text-xs font-medium text-emerald-800">Kurs jual efektif</dt>
            <dd className="mt-1.5 flex items-baseline gap-2">
              <span className="font-mono text-2xl font-semibold tracking-tight text-emerald-700 sm:text-3xl">
                <AnimatedCounter value={effectiveSellFx} formatKind="rupiah" duration={500} />
              </span>
              <span className="text-[11px] text-emerald-800/80">per USD</span>
            </dd>
            <dd className="mt-1.5 text-[11px] leading-relaxed text-emerald-900/80">
              {fxSpreadText} · dipakai untuk menagih tenant
            </dd>
          </div>
        </dl>

        {/* Kurs */}
        <fieldset>
          <legend className="text-xs font-semibold uppercase tracking-wider text-fg-muted">
            Kurs
          </legend>
          <div className="mt-3 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Field label="Mode Kurs">
              <select
                value={draft.fxRateMode}
                onChange={(e) =>
                  onChange({ fxRateMode: e.target.value as GlobalPricingDraft["fxRateMode"] })
                }
                className={selectCls}
              >
                <option value="auto_bank">Otomatis bank (api.co.id)</option>
                <option value="manual">Manual</option>
              </select>
            </Field>
            <Field label="Bank Sumber">
              <select
                value={draft.fxBankCode}
                disabled={!autoBank}
                onChange={(e) =>
                  onChange({ fxBankCode: e.target.value as GlobalPricingDraft["fxBankCode"] })
                }
                className={selectCls}
              >
                {BANK_OPTIONS.map((b) => (
                  <option key={b.value} value={b.value}>
                    {b.label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Buffer Kurs (%)">
              <input
                type="number"
                inputMode="decimal"
                step="0.5"
                min="0"
                disabled={!autoBank}
                value={draft.fxBufferPercent}
                onChange={(e) => onChange({ fxBufferPercent: e.target.value })}
                className={inputMonoCls}
              />
            </Field>
            <Field
              label="Kurs Jual USD → IDR"
              hint="Angka yang dipakai menagih tenant. Selisih dengan kurs modal menjadi profit kurs."
            >
              <input
                type="number"
                inputMode="decimal"
                min="1000"
                value={draft.usdToIdrRate}
                onChange={(e) => onChange({ usdToIdrRate: e.target.value })}
                className={inputMonoCls}
              />
            </Field>
          </div>
        </fieldset>

        {/* Markup & override */}
        <fieldset>
          <legend className="text-xs font-semibold uppercase tracking-wider text-fg-muted">
            Markup &amp; override tarif
          </legend>
          <div className="mt-3 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            <Field label="Markup / Margin (%)" hint="Dikalikan ke tarif jual tiap model.">
              <input
                type="number"
                inputMode="decimal"
                step="0.5"
                min="0"
                value={draft.markupPercent}
                onChange={(e) => onChange({ markupPercent: e.target.value })}
                className={inputMonoCls}
              />
            </Field>
            <Field label="Override Input ($/1M, opsional)" hint="Kosong = ikuti tarif jual model.">
              <input
                type="number"
                inputMode="decimal"
                step="0.001"
                min="0"
                value={draft.overrideIn}
                onChange={(e) => onChange({ overrideIn: e.target.value })}
                placeholder="Ikuti tarif model"
                className={inputMonoCls}
              />
            </Field>
            <Field label="Override Output ($/1M, opsional)" hint="Kosong = ikuti tarif jual model.">
              <input
                type="number"
                inputMode="decimal"
                step="0.001"
                min="0"
                value={draft.overrideOut}
                onChange={(e) => onChange({ overrideOut: e.target.value })}
                placeholder="Ikuti tarif model"
                className={inputMonoCls}
              />
            </Field>
          </div>
        </fieldset>

        {/* Spend cap */}
        <fieldset>
          <legend className="text-xs font-semibold uppercase tracking-wider text-fg-muted">
            Batas biaya bulanan
          </legend>
          <div className="mt-3 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            <Field
              label="Spend Cap / Bulan (Rp)"
              hint="Batas per tenant. Isi 0 untuk tanpa batas."
            >
              <input
                type="number"
                inputMode="numeric"
                min="0"
                step="10000"
                value={draft.spendCap}
                onChange={(e) => onChange({ spendCap: e.target.value })}
                className={inputMonoCls}
              />
            </Field>
          </div>
        </fieldset>

        {/* Ringkasan chat operator */}
        <fieldset>
          <legend className="text-xs font-semibold uppercase tracking-wider text-fg-muted">
            Ringkasan chat AI
          </legend>
          <div className="mt-3 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            <Field
              label="Biaya Kredit Summarize Chat (Global)"
              hint="Default 2 kredit per ringkasan (rentang 0–50). Isi 0 untuk gratis."
            >
              <input
                type="number"
                inputMode="decimal"
                min="0"
                max="50"
                step="0.5"
                value={draft.chatSummaryCreditCost}
                onChange={(e) => onChange({ chatSummaryCreditCost: e.target.value })}
                className={inputMonoCls}
              />
            </Field>
            <Field
              label="Biaya AI Insights (Kredit)"
              hint="Default 5 kredit per analisa AI Insights (rentang 0–50). Isi 0 untuk gratis."
            >
              <input
                type="number"
                inputMode="decimal"
                min="0"
                max="50"
                step="0.01"
                value={draft.aiInsightsCreditCost}
                onChange={(e) => onChange({ aiInsightsCreditCost: e.target.value })}
                className={inputMonoCls}
              />
            </Field>
          </div>
        </fieldset>

        {/* AI Media Reply (Gambar) */}
        <fieldset>
          <legend className="text-xs font-semibold uppercase tracking-wider text-fg-muted">
            AI Media Reply (Gambar)
          </legend>
          <div className="mt-3 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            <Field
              label="Surcharge Gambar AI (Rp/gambar)"
              hint="Default Rp 150/gambar terkirim (auto-reply LLM). Ikut diskon AI Wallet −35%."
            >
              <input
                type="number"
                inputMode="numeric"
                min="0"
                max="100000"
                step="10"
                value={draft.aiMediaSurchargeIdr}
                onChange={(e) => onChange({ aiMediaSurchargeIdr: e.target.value })}
                className={inputMonoCls}
              />
            </Field>
            <Field
              label="Kredit Tambahan / Gambar"
              hint="Default +1 kredit AI per gambar terkirim (rentang 0–10)."
            >
              <input
                type="number"
                inputMode="decimal"
                min="0"
                max="10"
                step="0.5"
                value={draft.aiMediaCreditCost}
                onChange={(e) => onChange({ aiMediaCreditCost: e.target.value })}
                className={inputMonoCls}
              />
            </Field>
            <Field
              label="Surcharge Gambar FAQ Instan (Rp)"
              hint="Default Rp 50/gambar untuk FAQ Instan bergambar (tanpa gambar tetap gratis)."
            >
              <input
                type="number"
                inputMode="numeric"
                min="0"
                max="100000"
                step="10"
                value={draft.aiFaqMediaSurchargeIdr}
                onChange={(e) => onChange({ aiFaqMediaSurchargeIdr: e.target.value })}
                className={inputMonoCls}
              />
            </Field>
          </div>
        </fieldset>
      </div>

      <div className="flex flex-col-reverse gap-3 border-t border-line-soft p-5 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <p className="text-[11px] leading-relaxed text-fg-faint">
          Perubahan berlaku untuk perhitungan tagihan tenant setelah disimpan.
        </p>
        <button
          type="submit"
          disabled={saving}
          className={`${btnPrimary} w-full shrink-0 sm:w-auto`}
        >
          {saving ? (
            <ArrowsClockwise size={14} className="animate-spin" />
          ) : (
            <Check size={14} weight="bold" />
          )}
          {saving ? "Menyimpan..." : "Simpan Harga Global"}
        </button>
      </div>
    </form>
  );
}
