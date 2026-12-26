"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { CheckCircle, WarningCircle, X } from "@phosphor-icons/react";
import type { AiFeatureRouteRecord, AiPricingRule } from "@/lib/ai/modelAliases";
import { LlmFeatureRoutesCard } from "./llm/LlmFeatureRoutesCard";
import { LlmGlobalPricingCard } from "./llm/LlmGlobalPricingCard";
import { LlmModelMappingPanel } from "./llm/LlmModelMappingPanel";
import { LlmProfitReportCard } from "./llm/LlmProfitReportCard";
import { LlmTenantPricingCard } from "./llm/LlmTenantPricingCard";
import type { EnrichedLlmModel, GlobalPricingDraft, NotifyFn, NotifyKind } from "./llm/types";

export type { EnrichedLlmModel } from "./llm/types";

type TabId = "model" | "routing" | "harga-global" | "harga-tenant" | "profit";

const TABS: ReadonlyArray<{ id: TabId; label: string }> = [
  { id: "model", label: "Mapping Model" },
  { id: "routing", label: "Routing Fitur" },
  { id: "harga-global", label: "Harga Global" },
  { id: "harga-tenant", label: "Harga Tenant" },
  { id: "profit", label: "Laporan Profit" },
];

type Notice = { id: number; kind: NotifyKind; text: string };

function NoticeToast({ notice, onClose }: { notice: Notice | null; onClose: () => void }) {
  useEffect(() => {
    if (!notice || notice.kind !== "ok") return;
    const timer = window.setTimeout(onClose, 4500);
    return () => window.clearTimeout(timer);
  }, [notice, onClose]);

  return (
    <div className="pointer-events-none fixed inset-x-4 bottom-4 z-50 flex sm:inset-x-auto sm:bottom-6 sm:right-6">
      {notice && (
        <div
          role={notice.kind === "err" ? "alert" : "status"}
          className="bk-panel-in pointer-events-auto flex w-full items-start gap-2.5 rounded-2xl border border-line bg-surface px-4 py-3 shadow-lg shadow-ink/10 sm:w-auto sm:max-w-sm"
        >
          {notice.kind === "ok" ? (
            <CheckCircle size={18} weight="fill" className="mt-0.5 shrink-0 text-emerald-600" />
          ) : (
            <WarningCircle size={18} weight="fill" className="mt-0.5 shrink-0 text-rose-600" />
          )}
          <p className="flex-1 text-xs leading-relaxed text-fg">{notice.text}</p>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup notifikasi"
            className="-mr-1 -mt-1 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-fg-muted transition hover:bg-ink-2 hover:text-fg"
          >
            <X size={14} />
          </button>
        </div>
      )}
    </div>
  );
}

export function LlmModelsTable({
  initialModels,
  initialRoutes,
  initialGlobalPricing,
  initialTenantPricing,
  tenants,
}: {
  initialModels: EnrichedLlmModel[];
  initialRoutes: AiFeatureRouteRecord[];
  initialGlobalPricing: AiPricingRule;
  initialTenantPricing: AiPricingRule[];
  tenants: Array<{ id: string; name: string }>;
}) {
  const [tab, setTab] = useState<TabId>("model");
  const [notice, setNotice] = useState<Notice | null>(null);
  const notify = useCallback<NotifyFn>((kind, text) => {
    setNotice({ id: Date.now(), kind, text });
  }, []);
  const closeNotice = useCallback(() => setNotice(null), []);

  const [models, setModels] = useState<EnrichedLlmModel[]>(initialModels);
  const [tenantRules, setTenantRules] = useState<AiPricingRule[]>(initialTenantPricing);

  const [global, setGlobal] = useState<GlobalPricingDraft>(() => ({
    fxRateMode: initialGlobalPricing.fxRateMode ?? "auto_bank",
    fxBankCode: (initialGlobalPricing.fxBankCode ?? "bca") as GlobalPricingDraft["fxBankCode"],
    fxBufferPercent: String(initialGlobalPricing.fxBufferPercent ?? 5),
    usdToIdrRate: String(initialGlobalPricing.usdToIdrRate),
    markupPercent: String(initialGlobalPricing.markupPercent),
    overrideIn:
      initialGlobalPricing.overrideInputPer1MUsd !== null
        ? String(initialGlobalPricing.overrideInputPer1MUsd)
        : "",
    overrideOut:
      initialGlobalPricing.overrideOutputPer1MUsd !== null
        ? String(initialGlobalPricing.overrideOutputPer1MUsd)
        : "",
    spendCap: String(initialGlobalPricing.monthlySpendCapIdr ?? 500000),
  }));
  const [fxBaseRate, setFxBaseRate] = useState<number>(
    initialGlobalPricing.baseUsdToIdrRate ?? initialGlobalPricing.usdToIdrRate ?? 16000,
  );
  const [fxRateType, setFxRateType] = useState<string | null>(
    initialGlobalPricing.fxRateType ?? null,
  );
  const [fxFetchedDate, setFxFetchedDate] = useState<string | null>(
    initialGlobalPricing.fxFetchedDate ?? null,
  );
  const [refreshingFx, setRefreshingFx] = useState(false);
  const [savingGlobal, setSavingGlobal] = useState(false);

  const updateGlobal = useCallback((patch: Partial<GlobalPricingDraft>) => {
    setGlobal((prev) => ({ ...prev, ...patch }));
  }, []);

  useEffect(() => {
    // Hash is browser-only; sync it after hydration so deep links open the right tab.
    const hash = window.location.hash.replace(/^#/, "");
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (TABS.some((t) => t.id === hash)) setTab(hash as TabId);
  }, []);

  useEffect(() => {
    const activeTab = document.getElementById(`tab-${tab}`);
    activeTab?.scrollIntoView({ block: "nearest", inline: "center" });
  }, [tab]);

  function selectTab(id: TabId) {
    setTab(id);
    if (typeof window !== "undefined") window.history.replaceState(null, "", `#${id}`);
  }

  function handleTabKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    if (!["ArrowRight", "ArrowLeft", "Home", "End"].includes(e.key)) return;
    const buttons = Array.from(
      e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]'),
    );
    const idx = buttons.findIndex((b) => b === document.activeElement);
    if (idx === -1) return;
    e.preventDefault();
    let nextIdx = idx;
    if (e.key === "ArrowRight") nextIdx = (idx + 1) % buttons.length;
    else if (e.key === "ArrowLeft") nextIdx = (idx - 1 + buttons.length) % buttons.length;
    else if (e.key === "Home") nextIdx = 0;
    else nextIdx = buttons.length - 1;
    const target = buttons[nextIdx];
    target?.focus();
    const id = target?.dataset.tab as TabId | undefined;
    if (id) selectTab(id);
  }

  const effectiveBaseFx = useMemo(() => {
    if (global.fxRateMode === "auto_bank") {
      const buf = Number(global.fxBufferPercent) || 0;
      return Math.ceil((fxBaseRate || 16000) * (1 + buf / 100));
    }
    return Number(global.usdToIdrRate) || 16000;
  }, [global.fxRateMode, global.fxBufferPercent, global.usdToIdrRate, fxBaseRate]);

  const effectiveSellFx = Number(global.usdToIdrRate) || effectiveBaseFx;
  const activeMarkup = Number(global.markupPercent) || 0;

  const previewConfig = {
    baseFx: effectiveBaseFx,
    sellFx: effectiveSellFx,
    markupPercent: activeMarkup,
    overrideIn: global.overrideIn.trim() ? Number(global.overrideIn) : null,
    overrideOut: global.overrideOut.trim() ? Number(global.overrideOut) : null,
  };

  async function handleRefreshFx() {
    setRefreshingFx(true);
    try {
      const res = await fetch("/api/platform/llm-fx/refresh", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bankCode: global.fxBankCode }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        fx?: {
          rate?: number;
          rateType?: string | null;
          fetchedDate?: string | null;
          warning?: string;
        };
        error?: string;
      };
      if (!res.ok) {
        notify("err", data.error ?? "Gagal menyegarkan kurs bank");
        return;
      }
      if (typeof data.fx?.rate === "number" && data.fx.rate > 0) {
        setFxBaseRate(data.fx.rate);
      }
      if (data.fx && data.fx.rateType !== undefined) {
        setFxRateType(data.fx.rateType);
      }
      if (data.fx && data.fx.fetchedDate !== undefined) {
        setFxFetchedDate(data.fx.fetchedDate);
      }
      notify(
        "ok",
        data.fx?.warning
          ? `Kurs modal diperbarui (${data.fx.warning}).`
          : "Kurs modal bank berhasil diperbarui.",
      );
    } catch {
      notify("err", "Gagal menghubungi server");
    } finally {
      setRefreshingFx(false);
    }
  }

  async function handleSaveGlobalPricing(e: React.FormEvent) {
    e.preventDefault();
    setSavingGlobal(true);
    try {
      const res = await fetch("/api/platform/llm-pricing", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tenantId: null,
          fxRateMode: global.fxRateMode,
          fxBankCode: global.fxBankCode,
          fxBufferPercent: Number(global.fxBufferPercent) || 0,
          usdToIdrRate: Number(global.usdToIdrRate) || effectiveBaseFx,
          markupPercent: Number(global.markupPercent) || 0,
          overrideInputPer1MUsd: global.overrideIn.trim() ? Number(global.overrideIn) : null,
          overrideOutputPer1MUsd: global.overrideOut.trim() ? Number(global.overrideOut) : null,
          monthlySpendCapIdr: global.spendCap.trim() ? Number(global.spendCap) : 500000,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        tenantRules?: AiPricingRule[];
        error?: string;
      };
      if (!res.ok) {
        notify("err", data.error ?? "Gagal menyimpan harga global");
        return;
      }
      if (data.tenantRules) setTenantRules(data.tenantRules);
      notify("ok", "Pengaturan harga LLM global/default disimpan.");
    } catch {
      notify("err", "Gagal menghubungi server");
    } finally {
      setSavingGlobal(false);
    }
  }

  const counts: Partial<Record<TabId, number>> = {
    model: models.length,
    "harga-tenant": tenantRules.length,
  };

  const activeModelsCount = models.filter((m) => m.isActive).length;
  const defaultModelName = models.find((m) => m.isDefault)?.displayName ?? "Belum diatur";
  const parsedSpendCap = global.spendCap.trim() === "" ? 500000 : Number(global.spendCap);
  const summary = [
    { label: "Model aktif", value: `${activeModelsCount}/${models.length}` },
    { label: "Model default", value: defaultModelName },
    { label: "Kurs jual", value: `Rp ${Math.round(effectiveSellFx).toLocaleString("id-ID")}` },
    { label: "Markup global", value: `${activeMarkup}%` },
    {
      label: "Spend cap / bln",
      value:
        !Number.isFinite(parsedSpendCap) || parsedSpendCap === 0
          ? "Tanpa batas"
          : `Rp ${Math.round(parsedSpendCap).toLocaleString("id-ID")}`,
    },
    { label: "Aturan tenant", value: `${tenantRules.length} khusus` },
  ];

  return (
    <div className="space-y-5">
      <dl className="flex flex-wrap items-center gap-x-6 gap-y-3 rounded-2xl border border-line bg-surface px-4 py-3.5 sm:px-5">
        {summary.map((s) => (
          <div key={s.label} className="flex items-baseline gap-2">
            <dt className="text-[11px] text-fg-muted">{s.label}</dt>
            <dd className="bk-tabular font-mono text-xs font-semibold text-fg">{s.value}</dd>
          </div>
        ))}
      </dl>

      <div
        role="tablist"
        aria-label="Bagian pengaturan LLM"
        onKeyDown={handleTabKeyDown}
        className="inline-flex max-w-full items-center gap-1 overflow-x-auto rounded-2xl border border-line bg-surface p-1.5"
      >
        {TABS.map((t) => {
          const active = tab === t.id;
          const count = counts[t.id];
          return (
            <button
              key={t.id}
              id={`tab-${t.id}`}
              type="button"
              role="tab"
              data-tab={t.id}
              aria-selected={active}
              aria-controls={`panel-${t.id}`}
              tabIndex={active ? 0 : -1}
              onClick={() => selectTab(t.id)}
              className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 py-2 text-[13px] font-semibold transition ${
                active
                  ? "bg-accent text-accent-ink shadow-sm"
                  : "text-fg-muted hover:bg-ink-2 hover:text-fg"
              }`}
            >
              {t.label}
              {count !== undefined && count > 0 && (
                <span
                  className={`bk-tabular rounded-full px-1.5 py-0.5 text-[10px] font-semibold leading-none ${
                    active ? "bg-white/25 text-accent-ink" : "bg-ink-2 text-fg-muted"
                  }`}
                >
                  {count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      <div
        role="tabpanel"
        id="panel-model"
        aria-labelledby="tab-model"
        hidden={tab !== "model"}
      >
        <LlmModelMappingPanel
          models={models}
          onChange={setModels}
          previewConfig={previewConfig}
          notify={notify}
        />
      </div>

      <div
        role="tabpanel"
        id="panel-routing"
        aria-labelledby="tab-routing"
        hidden={tab !== "routing"}
      >
        <LlmFeatureRoutesCard
          models={models}
          initialRoutes={initialRoutes}
          onNotify={notify}
        />
      </div>

      <div
        role="tabpanel"
        id="panel-harga-global"
        aria-labelledby="tab-harga-global"
        hidden={tab !== "harga-global"}
      >
        <LlmGlobalPricingCard
          draft={global}
          onChange={updateGlobal}
          effectiveBaseFx={effectiveBaseFx}
          effectiveSellFx={effectiveSellFx}
          fxRateType={fxRateType}
          fxFetchedDate={fxFetchedDate}
          refreshingFx={refreshingFx}
          saving={savingGlobal}
          onRefreshFx={() => void handleRefreshFx()}
          onSave={handleSaveGlobalPricing}
        />
      </div>

      <div
        role="tabpanel"
        id="panel-harga-tenant"
        aria-labelledby="tab-harga-tenant"
        hidden={tab !== "harga-tenant"}
      >
        <LlmTenantPricingCard
          tenants={tenants}
          models={models}
          rules={tenantRules}
          onRulesChange={setTenantRules}
          defaultUsdRate={effectiveSellFx}
          defaultMarkup={activeMarkup}
          notify={notify}
        />
      </div>

      <div
        role="tabpanel"
        id="panel-profit"
        aria-labelledby="tab-profit"
        hidden={tab !== "profit"}
      >
        <LlmProfitReportCard />
      </div>

      <NoticeToast notice={notice} onClose={closeNotice} />
    </div>
  );
}
