"use client";

import { useState } from "react";
import { ArrowsClockwise, Check, Trash, UsersThree } from "@phosphor-icons/react";
import type { AiPricingRule } from "@/lib/ai/modelAliases";
import type { EnrichedLlmModel, NotifyFn } from "./types";
import {
  Field,
  btnPrimary,
  btnSecondary,
  inputCls,
  inputMonoCls,
  sectionDescCls,
  sectionTitleCls,
  selectCls,
} from "./ui";

type TenantDraft = {
  usdRate: string | null;
  markup: string | null;
  ovIn: string;
  ovOut: string;
  spendCap: string;
  defaultModelId: string;
  fallbackModelId: string;
  notes: string;
};

function draftFromRule(rule: AiPricingRule | undefined): TenantDraft {
  if (!rule) {
    return {
      usdRate: null,
      markup: null,
      ovIn: "",
      ovOut: "",
      spendCap: "",
      defaultModelId: "",
      fallbackModelId: "",
      notes: "",
    };
  }
  return {
    usdRate: String(rule.usdToIdrRate),
    markup: String(rule.markupPercent),
    ovIn: rule.overrideInputPer1MUsd != null ? String(rule.overrideInputPer1MUsd) : "",
    ovOut: rule.overrideOutputPer1MUsd != null ? String(rule.overrideOutputPer1MUsd) : "",
    spendCap: rule.monthlySpendCapIdr != null ? String(rule.monthlySpendCapIdr) : "",
    defaultModelId: rule.defaultModelId ?? "",
    fallbackModelId: rule.fallbackModelId ?? "",
    notes: rule.notes ?? "",
  };
}

function spendCapLabel(cap: number | null | undefined): string {
  if (cap === 0) return "Tanpa batas";
  if (cap != null) return `Rp ${cap.toLocaleString("id-ID")}`;
  return "Ikut global";
}

export function LlmTenantPricingCard({
  tenants,
  models,
  rules,
  onRulesChange,
  defaultUsdRate,
  defaultMarkup,
  notify,
}: {
  tenants: Array<{ id: string; name: string }>;
  models: EnrichedLlmModel[];
  rules: AiPricingRule[];
  onRulesChange: (rules: AiPricingRule[]) => void;
  defaultUsdRate: number;
  defaultMarkup: number;
  notify: NotifyFn;
}) {
  const firstTenantId = tenants[0]?.id ?? "";
  const [selectedTenantId, setSelectedTenantId] = useState(firstTenantId);
  const [draft, setDraft] = useState<TenantDraft>(() =>
    draftFromRule(rules.find((r) => r.tenantId === firstTenantId)),
  );
  const [saving, setSaving] = useState(false);
  const [busyResetId, setBusyResetId] = useState<string | null>(null);
  const [resetConfirmId, setResetConfirmId] = useState<string | null>(null);

  const activeModels = models.filter((m) => m.isActive);
  const currentRule = rules.find((r) => r.tenantId === selectedTenantId);
  const usdRateValue = draft.usdRate ?? String(defaultUsdRate);
  const markupValue = draft.markup ?? String(defaultMarkup);

  function patchDraft(patch: Partial<TenantDraft>) {
    setDraft((prev) => ({ ...prev, ...patch }));
  }

  function handleSelectTenant(id: string) {
    setSelectedTenantId(id);
    setDraft(draftFromRule(rules.find((r) => r.tenantId === id)));
  }

  async function handleSaveTenantPricing(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedTenantId) return;
    setSaving(true);
    try {
      const res = await fetch("/api/platform/llm-pricing", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tenantId: selectedTenantId,
          usdToIdrRate: Number(usdRateValue) || defaultUsdRate || 16000,
          markupPercent: Number(markupValue) || 0,
          overrideInputPer1MUsd: draft.ovIn.trim() ? Number(draft.ovIn) : null,
          overrideOutputPer1MUsd: draft.ovOut.trim() ? Number(draft.ovOut) : null,
          monthlySpendCapIdr: draft.spendCap.trim() ? Number(draft.spendCap) : null,
          defaultModelId: draft.defaultModelId || null,
          fallbackModelId: draft.fallbackModelId || null,
          notes: draft.notes,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        tenantRules?: AiPricingRule[];
        error?: string;
      };
      if (!res.ok) {
        notify("err", data.error ?? "Gagal menyimpan harga tenant");
        return;
      }
      if (data.tenantRules) {
        onRulesChange(data.tenantRules);
        setDraft(draftFromRule(data.tenantRules.find((r) => r.tenantId === selectedTenantId)));
      }
      notify("ok", "Harga LLM khusus tenant disimpan.");
    } catch {
      notify("err", "Gagal menghubungi server");
    } finally {
      setSaving(false);
    }
  }

  async function handleResetTenantPricing(tenantId: string) {
    setBusyResetId(tenantId);
    try {
      const res = await fetch(`/api/platform/llm-pricing?tenantId=${encodeURIComponent(tenantId)}`, {
        method: "DELETE",
      });
      const data = (await res.json()) as {
        ok?: boolean;
        tenantRules?: AiPricingRule[];
        error?: string;
      };
      if (!res.ok) {
        notify("err", data.error ?? "Gagal mereset harga tenant");
        return;
      }
      if (data.tenantRules) onRulesChange(data.tenantRules);
      if (tenantId === selectedTenantId) {
        setDraft(draftFromRule(undefined));
      }
      setResetConfirmId(null);
      notify("ok", "Harga tenant dikembalikan ke Global Default.");
    } catch {
      notify("err", "Gagal menghubungi server");
    } finally {
      setBusyResetId(null);
    }
  }

  return (
    <section
      aria-labelledby="llm-tenant-pricing-title"
      className="rounded-2xl border border-line bg-surface"
    >
      <div className="flex items-start gap-3 border-b border-line-soft p-5 sm:p-6">
        <span className="hidden h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent/10 text-emerald-700 sm:flex">
          <UsersThree size={20} weight="duotone" />
        </span>
        <div>
          <h2 id="llm-tenant-pricing-title" className={sectionTitleCls}>
            Harga Khusus Tenant
          </h2>
          <p className={sectionDescCls}>
            Tetapkan kurs, markup, override tarif, batas biaya, atau model default khusus untuk
            tenant tertentu.
          </p>
        </div>
      </div>

      <form onSubmit={handleSaveTenantPricing} className="p-5 sm:p-6">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Field
            label="Pilih Tenant"
            className="sm:col-span-2"
            hint={
              !tenants.length
                ? "Belum ada tenant yang bisa dipilih."
                : currentRule
                  ? "Tenant ini punya aturan khusus. Form menampilkan nilai tersimpan."
                  : "Belum ada aturan khusus. Form menampilkan default global."
            }
          >
            <select
              value={selectedTenantId}
              disabled={!tenants.length}
              onChange={(e) => handleSelectTenant(e.target.value)}
              className={selectCls}
            >
              {tenants.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                  {rules.some((r) => r.tenantId === t.id) ? " · aturan khusus" : ""}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Kurs USD → IDR">
            <input
              type="number"
              inputMode="numeric"
              min="1000"
              value={usdRateValue}
              onChange={(e) => patchDraft({ usdRate: e.target.value })}
              className={inputMonoCls}
            />
          </Field>
          <Field label="Markup (%)">
            <input
              type="number"
              inputMode="decimal"
              step="0.5"
              min="0"
              value={markupValue}
              onChange={(e) => patchDraft({ markup: e.target.value })}
              className={inputMonoCls}
            />
          </Field>

          <Field label="Override Input ($/1M)" hint="Kosong = ikuti tarif model.">
            <input
              type="number"
              inputMode="decimal"
              step="0.001"
              min="0"
              value={draft.ovIn}
              onChange={(e) => patchDraft({ ovIn: e.target.value })}
              placeholder="Opsional"
              className={inputMonoCls}
            />
          </Field>
          <Field label="Override Output ($/1M)" hint="Kosong = ikuti tarif model.">
            <input
              type="number"
              inputMode="decimal"
              step="0.001"
              min="0"
              value={draft.ovOut}
              onChange={(e) => patchDraft({ ovOut: e.target.value })}
              placeholder="Opsional"
              className={inputMonoCls}
            />
          </Field>
          <Field label="Spend Cap / Bulan (Rp)" hint="Kosong = ikut global · 0 = tanpa batas.">
            <input
              type="number"
              inputMode="numeric"
              min="0"
              step="10000"
              value={draft.spendCap}
              onChange={(e) => patchDraft({ spendCap: e.target.value })}
              placeholder="Ikut global"
              className={inputMonoCls}
            />
          </Field>
          <Field label="Model Default Tenant">
            <select
              value={draft.defaultModelId}
              onChange={(e) => {
                const nextDefault = e.target.value;
                patchDraft({
                  defaultModelId: nextDefault,
                  ...(draft.fallbackModelId && draft.fallbackModelId === nextDefault
                    ? { fallbackModelId: "" }
                    : {}),
                });
              }}
              className={selectCls}
            >
              <option value="">Ikuti Routing Global / Default</option>
              {activeModels.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.displayName} ({m.provider} / {m.realModel})
                </option>
              ))}
            </select>
          </Field>
          {activeModels.length >= 2 && (
            <Field label="Model Fallback Tenant">
              <select
                value={draft.fallbackModelId}
                onChange={(e) => patchDraft({ fallbackModelId: e.target.value })}
                className={selectCls}
              >
                <option value="">Ikuti Routing Global / Tanpa Fallback</option>
                {activeModels
                  .filter((m) => m.id !== draft.defaultModelId)
                  .map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.displayName} ({m.provider} / {m.realModel})
                    </option>
                  ))}
              </select>
            </Field>
          )}

          <Field label="Catatan" className="sm:col-span-2 lg:col-span-3">
            <input
              type="text"
              value={draft.notes}
              onChange={(e) => patchDraft({ notes: e.target.value })}
              placeholder="cth: Kontrak Enterprise 2026"
              className={inputCls}
            />
          </Field>
          <div className="flex items-end">
            <button
              type="submit"
              disabled={saving || !selectedTenantId}
              className={`${btnPrimary} w-full`}
            >
              {saving ? (
                <ArrowsClockwise size={14} className="animate-spin" />
              ) : (
                <Check size={14} weight="bold" />
              )}
              {saving ? "Menyimpan..." : "Simpan Harga Tenant"}
            </button>
          </div>
        </div>
      </form>

      <div className="border-t border-line-soft">
        <div className="flex items-center justify-between gap-2 px-5 py-4 sm:px-6">
          <h3 className="text-sm font-semibold text-fg">Aturan khusus aktif</h3>
          <span className="bk-tabular text-[11px] text-fg-muted">{rules.length} tenant</span>
        </div>

        {rules.length === 0 ? (
          <p className="border-t border-line-soft px-5 py-5 text-xs leading-relaxed text-fg-muted sm:px-6">
            Belum ada aturan khusus. Semua tenant memakai harga global.
          </p>
        ) : (
          <>
            <div className="hidden overflow-x-auto border-t border-line-soft lg:block">
              <table className="w-full min-w-[880px] text-left text-xs">
                <thead className="border-b border-line bg-ink-2/70 font-mono text-[10px] uppercase tracking-wider text-fg-muted">
                  <tr>
                    <th scope="col" className="px-4 py-3">
                      Tenant
                    </th>
                    <th scope="col" className="px-3 py-3">
                      Kurs
                    </th>
                    <th scope="col" className="px-3 py-3">
                      Markup
                    </th>
                    <th scope="col" className="px-3 py-3">
                      Override In / Out
                    </th>
                    <th scope="col" className="px-3 py-3">
                      Spend Cap / Bln
                    </th>
                    <th scope="col" className="px-3 py-3">
                      Model Default
                    </th>
                    <th scope="col" className="px-3 py-3">
                      Model Fallback
                    </th>
                    <th scope="col" className="px-3 py-3">
                      Catatan
                    </th>
                    <th scope="col" className="px-4 py-3 text-right">
                      Aksi
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line-soft">
                  {rules.map((tr) => {
                    const defaultModel = tr.defaultModelId
                      ? models.find((m) => m.id === tr.defaultModelId)
                      : undefined;
                    const fallbackModel = tr.fallbackModelId
                      ? models.find((m) => m.id === tr.fallbackModelId)
                      : undefined;
                    const busy = busyResetId === tr.tenantId;
                    const confirming = resetConfirmId === tr.tenantId;
                    return (
                      <tr key={tr.id} className="align-middle transition-colors hover:bg-ink-2/40">
                        <td className="px-4 py-3 font-semibold text-fg">
                          {tr.tenantName || tr.tenantId}
                        </td>
                        <td className="bk-tabular whitespace-nowrap px-3 py-3 font-mono text-fg">
                          Rp {tr.usdToIdrRate.toLocaleString("id-ID")}
                        </td>
                        <td className="bk-tabular px-3 py-3 font-mono text-fg">{tr.markupPercent}%</td>
                        <td className="bk-tabular whitespace-nowrap px-3 py-3 font-mono text-fg-muted">
                          {tr.overrideInputPer1MUsd ?? "Model"} / {tr.overrideOutputPer1MUsd ?? "Model"}
                        </td>
                        <td className="bk-tabular whitespace-nowrap px-3 py-3 font-mono text-fg-muted">
                          {spendCapLabel(tr.monthlySpendCapIdr)}
                        </td>
                        <td className="px-3 py-3 text-fg-muted">
                          {defaultModel ? defaultModel.displayName : "Global"}
                        </td>
                        <td className="px-3 py-3 text-fg-muted">
                          {fallbackModel ? fallbackModel.displayName : "Global"}
                        </td>
                        <td className="max-w-[200px] px-3 py-3 text-fg-muted">{tr.notes || "—"}</td>
                        <td className="whitespace-nowrap px-4 py-3 text-right">
                          {confirming ? (
                            <div className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 p-0.5 pl-2.5">
                              <span className="text-[10px] font-medium text-rose-700">Reset?</span>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => tr.tenantId && void handleResetTenantPricing(tr.tenantId)}
                                className="rounded-full bg-rose-600 px-2.5 py-1 text-[10px] font-semibold text-white transition hover:bg-rose-700 disabled:opacity-50"
                              >
                                Ya
                              </button>
                              <button
                                type="button"
                                onClick={() => setResetConfirmId(null)}
                                className="rounded-full px-2 py-1 text-[10px] font-semibold text-fg-muted transition hover:text-fg"
                              >
                                Batal
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => tr.tenantId && setResetConfirmId(tr.tenantId)}
                              className="inline-flex items-center gap-1 rounded-full border border-line px-3 py-1.5 text-[11px] font-medium text-fg-muted transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-50"
                            >
                              Reset ke Global
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <ul className="divide-y divide-line-soft border-t border-line-soft lg:hidden">
              {rules.map((tr) => {
                const defaultModel = tr.defaultModelId
                  ? models.find((m) => m.id === tr.defaultModelId)
                  : undefined;
                const fallbackModel = tr.fallbackModelId
                  ? models.find((m) => m.id === tr.fallbackModelId)
                  : undefined;
                const busy = busyResetId === tr.tenantId;
                const confirming = resetConfirmId === tr.tenantId;
                return (
                  <li key={tr.id} className="space-y-3 p-5 sm:p-6">
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-sm font-semibold text-fg">{tr.tenantName || tr.tenantId}</p>
                      {tr.notes && <p className="max-w-[50%] text-right text-[11px] text-fg-muted">{tr.notes}</p>}
                    </div>
                    <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-xs">
                      <div>
                        <dt className="text-[10px] font-semibold uppercase tracking-wider text-fg-faint">
                          Kurs
                        </dt>
                        <dd className="bk-tabular mt-0.5 font-mono text-fg">
                          Rp {tr.usdToIdrRate.toLocaleString("id-ID")}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[10px] font-semibold uppercase tracking-wider text-fg-faint">
                          Markup
                        </dt>
                        <dd className="bk-tabular mt-0.5 font-mono text-fg">{tr.markupPercent}%</dd>
                      </div>
                      <div>
                        <dt className="text-[10px] font-semibold uppercase tracking-wider text-fg-faint">
                          Override In / Out
                        </dt>
                        <dd className="bk-tabular mt-0.5 font-mono text-fg-muted">
                          {tr.overrideInputPer1MUsd ?? "Model"} / {tr.overrideOutputPer1MUsd ?? "Model"}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[10px] font-semibold uppercase tracking-wider text-fg-faint">
                          Spend Cap / Bln
                        </dt>
                        <dd className="bk-tabular mt-0.5 font-mono text-fg-muted">
                          {spendCapLabel(tr.monthlySpendCapIdr)}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[10px] font-semibold uppercase tracking-wider text-fg-faint">
                          Model Default
                        </dt>
                        <dd className="mt-0.5 text-fg-muted">
                          {defaultModel ? defaultModel.displayName : "Global"}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[10px] font-semibold uppercase tracking-wider text-fg-faint">
                          Model Fallback
                        </dt>
                        <dd className="mt-0.5 text-fg-muted">
                          {fallbackModel ? fallbackModel.displayName : "Global"}
                        </dd>
                      </div>
                    </dl>
                    <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line-soft pt-3">
                      {confirming ? (
                        <>
                          <p className="mr-auto text-xs font-medium text-rose-700">
                            Reset ke harga global?
                          </p>
                          <button
                            type="button"
                            onClick={() => setResetConfirmId(null)}
                            className={btnSecondary}
                          >
                            Batal
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => tr.tenantId && void handleResetTenantPricing(tr.tenantId)}
                            className="inline-flex items-center justify-center gap-1.5 rounded-full bg-rose-600 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-rose-700 active:scale-[0.97] disabled:opacity-50 sm:py-2"
                          >
                            {busy && <ArrowsClockwise size={13} className="animate-spin" />}
                            Ya, reset
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => tr.tenantId && setResetConfirmId(tr.tenantId)}
                          className={btnSecondary}
                        >
                          <Trash size={13} />
                          Reset ke Global
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </div>
    </section>
  );
}
