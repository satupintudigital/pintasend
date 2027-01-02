"use client";

import { useCallback, useMemo, useState } from "react";
import { ArrowsClockwise, Check, Trash, UsersThree } from "@phosphor-icons/react";
import {
  DataTable,
  DataTableColumnHeader,
  DataTableRowActions,
  type DataTableColumnDef,
} from "@/components/data-table";
import { HoldToDeleteButton } from "@/components/ui/HoldToDeleteButton";
import {
  Field,
  btnPrimary,
  inputCls,
  inputMonoCls,
  sectionDescCls,
  sectionTitleCls,
  selectCls,
} from "@/components/ui/controls";
import type { AiPricingRule } from "@/lib/ai/modelAliases";
import { formatRupiah } from "@/lib/format";
import type { EnrichedLlmModel, NotifyFn } from "./types";

type TenantDraft = {
  usdRate: string | null;
  markup: string | null;
  ovIn: string;
  ovOut: string;
  spendCap: string;
  chatSummaryCreditCost: string;
  aiInsightsCreditCost: string;
  aiMediaSurchargeIdr: string;
  aiMediaCreditCost: string;
  aiFaqMediaSurchargeIdr: string;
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
      chatSummaryCreditCost: "",
      aiInsightsCreditCost: "",
      aiMediaSurchargeIdr: "",
      aiMediaCreditCost: "",
      aiFaqMediaSurchargeIdr: "",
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
    chatSummaryCreditCost:
      rule.chatSummaryCreditCost != null ? String(rule.chatSummaryCreditCost) : "",
    aiInsightsCreditCost:
      rule.aiInsightsCreditCost != null ? String(rule.aiInsightsCreditCost) : "",
    aiMediaSurchargeIdr:
      rule.aiMediaSurchargeIdr != null ? String(rule.aiMediaSurchargeIdr) : "",
    aiMediaCreditCost:
      rule.aiMediaCreditCost != null ? String(rule.aiMediaCreditCost) : "",
    aiFaqMediaSurchargeIdr:
      rule.aiFaqMediaSurchargeIdr != null ? String(rule.aiFaqMediaSurchargeIdr) : "",
    defaultModelId: rule.defaultModelId ?? "",
    fallbackModelId: rule.fallbackModelId ?? "",
    notes: rule.notes ?? "",
  };
}

function spendCapLabel(cap: number | null | undefined): string {
  if (cap === 0) return "Tanpa batas";
  if (cap != null) return formatRupiah(cap);
  return "Ikut global";
}

function chatSummaryCostLabel(cost: number | null | undefined): string {
  if (cost === 0) return "Gratis";
  if (cost != null) return `${cost} kredit`;
  return "Ikut global";
}

function aiInsightsCostLabel(cost: number | null | undefined): string {
  if (cost === 0) return "Gratis";
  if (cost != null) return `${cost} kredit`;
  return "Ikut global";
}

export function LlmTenantPricingCard({
  tenants,
  models,
  rules,
  onRulesChange,
  defaultUsdRate,
  defaultMarkup,
  defaultChatSummaryCreditCost = 2,
  defaultAiInsightsCreditCost = 5,
  defaultAiMediaSurchargeIdr = 150,
  defaultAiMediaCreditCost = 1,
  defaultAiFaqMediaSurchargeIdr = 50,
  notify,
}: {
  tenants: Array<{ id: string; name: string }>;
  models: EnrichedLlmModel[];
  rules: AiPricingRule[];
  onRulesChange: (rules: AiPricingRule[]) => void;
  defaultUsdRate: number;
  defaultMarkup: number;
  defaultChatSummaryCreditCost?: number;
  defaultAiInsightsCreditCost?: number;
  defaultAiMediaSurchargeIdr?: number;
  defaultAiMediaCreditCost?: number;
  defaultAiFaqMediaSurchargeIdr?: number;
  notify: NotifyFn;
}) {
  const firstTenantId = tenants[0]?.id ?? "";
  const [selectedTenantId, setSelectedTenantId] = useState(firstTenantId);
  const [draft, setDraft] = useState<TenantDraft>(() =>
    draftFromRule(rules.find((r) => r.tenantId === firstTenantId)),
  );
  const [saving, setSaving] = useState(false);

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
          chatSummaryCreditCost:
            draft.chatSummaryCreditCost.trim() === "" ? null : Number(draft.chatSummaryCreditCost),
          aiInsightsCreditCost:
            draft.aiInsightsCreditCost.trim() === "" ? null : Number(draft.aiInsightsCreditCost),
          aiMediaSurchargeIdr:
            draft.aiMediaSurchargeIdr.trim() === "" ? null : Number(draft.aiMediaSurchargeIdr),
          aiMediaCreditCost:
            draft.aiMediaCreditCost.trim() === "" ? null : Number(draft.aiMediaCreditCost),
          aiFaqMediaSurchargeIdr:
            draft.aiFaqMediaSurchargeIdr.trim() === "" ? null : Number(draft.aiFaqMediaSurchargeIdr),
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

  const handleResetTenantPricing = useCallback(
    async (tenantId: string) => {
      const res = await fetch(`/api/platform/llm-pricing?tenantId=${encodeURIComponent(tenantId)}`, {
        method: "DELETE",
      });
      const data = (await res.json()) as {
        ok?: boolean;
        tenantRules?: AiPricingRule[];
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error ?? "Gagal mereset harga tenant");
      }
      if (data.tenantRules) onRulesChange(data.tenantRules);
      if (tenantId === selectedTenantId) {
        setDraft(draftFromRule(undefined));
      }
      notify("ok", "Harga tenant dikembalikan ke Global Default.");
    },
    [notify, onRulesChange, selectedTenantId],
  );

  const columns = useMemo<DataTableColumnDef<AiPricingRule>[]>(() => {
    const modelName = (id: string | null | undefined) => {
      if (!id) return "Global";
      return models.find((m) => m.id === id)?.displayName ?? "Global";
    };

    return [
      {
        id: "tenant",
        accessorFn: (r) => r.tenantName || r.tenantId || "",
        header: ({ column }) => <DataTableColumnHeader column={column} title="Tenant" />,
        cell: ({ row }) => (
          <span className="font-semibold text-fg">
            {row.original.tenantName || row.original.tenantId}
          </span>
        ),
        meta: {
          exportHeader: "Tenant",
          exportValue: (r) => r.tenantName || r.tenantId,
        },
      },
      {
        accessorKey: "usdToIdrRate",
        header: ({ column }) => <DataTableColumnHeader column={column} title="Kurs" />,
        cell: ({ row }) => (
          <span className="bk-tabular whitespace-nowrap font-mono text-fg">
            {formatRupiah(row.original.usdToIdrRate)}
          </span>
        ),
        meta: {
          align: "right",
          numeric: true,
          exportHeader: "Kurs USD->IDR",
        },
      },
      {
        accessorKey: "markupPercent",
        header: ({ column }) => <DataTableColumnHeader column={column} title="Markup" />,
        cell: ({ row }) => (
          <span className="bk-tabular font-mono text-fg">{row.original.markupPercent}%</span>
        ),
        meta: {
          align: "right",
          numeric: true,
          exportHeader: "Markup (%)",
        },
      },
      {
        id: "override",
        accessorFn: (r) =>
          `${r.overrideInputPer1MUsd ?? "Model"} / ${r.overrideOutputPer1MUsd ?? "Model"}`,
        header: "Override In / Out",
        enableSorting: false,
        cell: ({ row }) => (
          <span className="bk-tabular whitespace-nowrap font-mono text-fg-muted">
            {row.original.overrideInputPer1MUsd ?? "Model"} /{" "}
            {row.original.overrideOutputPer1MUsd ?? "Model"}
          </span>
        ),
        meta: {
          exportHeader: "Override In / Out ($/1M)",
          exportValue: (r) =>
            `${r.overrideInputPer1MUsd ?? "Model"} / ${r.overrideOutputPer1MUsd ?? "Model"}`,
        },
      },
      {
        accessorKey: "monthlySpendCapIdr",
        header: "Spend Cap",
        cell: ({ row }) => (
          <span className="bk-tabular whitespace-nowrap font-mono text-fg-muted">
            {spendCapLabel(row.original.monthlySpendCapIdr)}
          </span>
        ),
        meta: {
          exportHeader: "Spend Cap / Bulan",
          exportValue: (r) => spendCapLabel(r.monthlySpendCapIdr),
        },
      },
      {
        accessorKey: "chatSummaryCreditCost",
        header: "Summarize",
        cell: ({ row }) => (
          <span className="bk-tabular whitespace-nowrap font-mono text-fg-muted">
            {chatSummaryCostLabel(row.original.chatSummaryCreditCost)}
          </span>
        ),
        meta: {
          exportHeader: "Biaya Summarize (Kredit)",
          exportValue: (r) => chatSummaryCostLabel(r.chatSummaryCreditCost),
        },
      },
      {
        accessorKey: "aiInsightsCreditCost",
        header: "AI Insights",
        cell: ({ row }) => (
          <span className="bk-tabular whitespace-nowrap font-mono text-fg-muted">
            {aiInsightsCostLabel(row.original.aiInsightsCreditCost)}
          </span>
        ),
        meta: {
          exportHeader: "Biaya AI Insights (Kredit)",
          exportValue: (r) => aiInsightsCostLabel(r.aiInsightsCreditCost),
        },
      },
      {
        id: "defaultModel",
        accessorFn: (r) => modelName(r.defaultModelId),
        header: "Default",
        cell: ({ row }) => (
          <span className="text-fg-muted">{modelName(row.original.defaultModelId)}</span>
        ),
        meta: {
          exportHeader: "Model Default",
          exportValue: (r) => modelName(r.defaultModelId),
        },
      },
      {
        id: "fallbackModel",
        accessorFn: (r) => modelName(r.fallbackModelId),
        header: "Fallback",
        cell: ({ row }) => (
          <span className="text-fg-muted">{modelName(row.original.fallbackModelId)}</span>
        ),
        meta: {
          exportHeader: "Model Fallback",
          exportValue: (r) => modelName(r.fallbackModelId),
        },
      },
      {
        accessorKey: "notes",
        header: "Catatan",
        cell: ({ row }) => (
          <span className="block max-w-[200px] truncate text-fg-muted" title={row.original.notes || undefined}>
            {row.original.notes || "—"}
          </span>
        ),
        meta: {
          exportHeader: "Catatan",
          exportValue: (r) => r.notes || "",
        },
      },
      {
        id: "actions",
        header: "Aksi",
        enableSorting: false,
        enableHiding: false,
        meta: { align: "right", exportable: false },
        cell: ({ row }) => {
          const tr = row.original;
          return (
            <DataTableRowActions
              actions={[
                {
                  label: "Reset ke Global",
                  ariaLabel: `Reset harga ${tr.tenantName || tr.tenantId} ke Global`,
                  icon: <Trash size={15} aria-hidden="true" />,
                  tone: "danger",
                  holdToConfirm: true,
                  disabled: !tr.tenantId,
                  onClick: async () => {
                    if (tr.tenantId) await handleResetTenantPricing(tr.tenantId);
                  },
                },
              ]}
            />
          );
        },
      },
    ];
  }, [handleResetTenantPricing, models]);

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
          <Field label="Biaya Kredit Summarize" hint="Kosong = ikut global · 0 = gratis.">
            <input
              type="number"
              inputMode="decimal"
              min="0"
              max="50"
              step="0.5"
              value={draft.chatSummaryCreditCost}
              onChange={(e) => patchDraft({ chatSummaryCreditCost: e.target.value })}
              placeholder={
                defaultChatSummaryCreditCost === 0
                  ? "Ikut global (Gratis)"
                  : `Ikut global (${defaultChatSummaryCreditCost} kredit)`
              }
              className={inputMonoCls}
            />
          </Field>
          <Field label="Biaya Kredit AI Insights" hint="Kosong = ikut global · 0 = gratis.">
            <input
              type="number"
              inputMode="decimal"
              min="0"
              max="50"
              step="0.01"
              value={draft.aiInsightsCreditCost}
              onChange={(e) => patchDraft({ aiInsightsCreditCost: e.target.value })}
              placeholder={
                defaultAiInsightsCreditCost === 0
                  ? "Ikut global (Gratis)"
                  : `Ikut global (${defaultAiInsightsCreditCost} kredit)`
              }
              className={inputMonoCls}
            />
          </Field>
          <Field label="Surcharge Gambar AI (Rp)" hint="Kosong = ikut global · 0 = gratis.">
            <input
              type="number"
              inputMode="numeric"
              min="0"
              max="100000"
              step="10"
              value={draft.aiMediaSurchargeIdr}
              onChange={(e) => patchDraft({ aiMediaSurchargeIdr: e.target.value })}
              placeholder={`Ikut global (Rp ${defaultAiMediaSurchargeIdr})`}
              className={inputMonoCls}
            />
          </Field>
          <Field label="Kredit Gambar AI" hint="Kosong = ikut global · 0 = tanpa bonus kredit.">
            <input
              type="number"
              inputMode="decimal"
              min="0"
              max="10"
              step="0.5"
              value={draft.aiMediaCreditCost}
              onChange={(e) => patchDraft({ aiMediaCreditCost: e.target.value })}
              placeholder={`Ikut global (+${defaultAiMediaCreditCost} kredit)`}
              className={inputMonoCls}
            />
          </Field>
          <Field label="Surcharge Gambar FAQ (Rp)" hint="Kosong = ikut global · 0 = gratis.">
            <input
              type="number"
              inputMode="numeric"
              min="0"
              max="100000"
              step="10"
              value={draft.aiFaqMediaSurchargeIdr}
              onChange={(e) => patchDraft({ aiFaqMediaSurchargeIdr: e.target.value })}
              placeholder={`Ikut global (Rp ${defaultAiFaqMediaSurchargeIdr})`}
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

      <div className="border-t border-line-soft p-5 sm:p-6">
        <div className="mb-3 flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-fg">Aturan khusus aktif</h3>
          <span className="bk-tabular text-[11px] text-fg-muted">{rules.length} tenant</span>
        </div>

        <DataTable
          tableId="platform-llm-tenant-pricing"
          mode="client"
          density="compact"
          data={rules}
          columns={columns}
          getRowId={(r) => r.id}
          exportFilename="platform-llm-tenant-pricing"
          exportSheetName="Harga Tenant"
          searchPlaceholder="Cari tenant atau catatan..."
          emptyTitle="Belum ada aturan khusus"
          emptyDescription="Semua tenant saat ini memakai harga global/default."
          renderMobileCard={(tr) => {
            const defaultModel = tr.defaultModelId
              ? models.find((m) => m.id === tr.defaultModelId)
              : undefined;
            const fallbackModel = tr.fallbackModelId
              ? models.find((m) => m.id === tr.fallbackModelId)
              : undefined;
            return (
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <p className="text-sm font-semibold text-fg">{tr.tenantName || tr.tenantId}</p>
                  {tr.notes && (
                    <p className="max-w-[50%] text-right text-[11px] text-fg-muted">{tr.notes}</p>
                  )}
                </div>
                <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-xs">
                  <div>
                    <dt className="text-[10px] font-semibold uppercase tracking-wider text-fg-faint">
                      Kurs
                    </dt>
                    <dd className="bk-tabular mt-0.5 font-mono text-fg">
                      {formatRupiah(tr.usdToIdrRate)}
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
                      Biaya Summarize
                    </dt>
                    <dd className="bk-tabular mt-0.5 font-mono text-fg-muted">
                      {chatSummaryCostLabel(tr.chatSummaryCreditCost)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[10px] font-semibold uppercase tracking-wider text-fg-faint">
                      Biaya AI Insights
                    </dt>
                    <dd className="bk-tabular mt-0.5 font-mono text-fg-muted">
                      {aiInsightsCostLabel(tr.aiInsightsCreditCost)}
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
                <div className="flex justify-end border-t border-line-soft pt-3">
                  <HoldToDeleteButton
                    variant="outline"
                    size="sm"
                    disabled={!tr.tenantId}
                    label={`Reset harga ${tr.tenantName || tr.tenantId} ke Global`}
                    onDelete={async () => {
                      if (tr.tenantId) await handleResetTenantPricing(tr.tenantId);
                    }}
                    className="text-rose-700 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-800"
                  >
                    <Trash size={13} />
                    Reset ke Global
                  </HoldToDeleteButton>
                </div>
              </div>
            );
          }}
        />
      </div>

    </section>
  );
}
