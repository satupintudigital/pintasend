"use client";

import { useCallback, useEffect, useMemo, useState, type ComponentType } from "react";
import { MotionConfig, motion } from "motion/react";
import {
  ChartLineUp,
  CurrencyDollar,
  GitBranch,
  Robot,
  UsersThree,
  type IconProps,
} from "@phosphor-icons/react";
import {
  DEFAULT_AI_FAQ_MEDIA_SURCHARGE_IDR,
  DEFAULT_AI_INSIGHTS_CREDIT_COST,
  DEFAULT_AI_MEDIA_CREDIT_COST,
  DEFAULT_AI_MEDIA_SURCHARGE_IDR,
  type AiFeatureRouteRecord,
  type AiPricingRule,
} from "@/lib/ai/modelAliases";
import { AnimatedCounter } from "@/components/ui/AnimatedCounter";
import { StatusPulseDot } from "@/components/ui/StatusPulseDot";
import { notify as toast } from "@/lib/notify";
import { LlmFeatureRoutesCard } from "./llm/LlmFeatureRoutesCard";
import { LlmGlobalPricingCard } from "./llm/LlmGlobalPricingCard";
import { LlmModelMappingPanel } from "./llm/LlmModelMappingPanel";
import { LlmProfitReportCard } from "./llm/LlmProfitReportCard";
import { LlmTenantPricingCard } from "./llm/LlmTenantPricingCard";
import { handleSpotlightMove } from "./llm/useSpotlight";
import type { EnrichedLlmModel, GlobalPricingDraft, NotifyFn } from "./llm/types";

export type { EnrichedLlmModel } from "./llm/types";

type TabId = "model" | "routing" | "harga-global" | "harga-tenant" | "profit";

const TABS: ReadonlyArray<{
  id: TabId;
  label: string;
  Icon: ComponentType<IconProps>;
}> = [
  { id: "model", label: "Mapping Model", Icon: Robot },
  { id: "routing", label: "Routing Fitur", Icon: GitBranch },
  { id: "harga-global", label: "Harga Global", Icon: CurrencyDollar },
  { id: "harga-tenant", label: "Harga Tenant", Icon: UsersThree },
  { id: "profit", label: "Laporan Profit", Icon: ChartLineUp },
];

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
  const notify = useCallback<NotifyFn>((kind, text) => {
    if (kind === "ok") {
      toast.success(text);
    } else {
      toast.error(text);
    }
  }, []);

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
    chatSummaryCreditCost: String(initialGlobalPricing.chatSummaryCreditCost ?? 2),
    aiInsightsCreditCost: String(initialGlobalPricing.aiInsightsCreditCost ?? DEFAULT_AI_INSIGHTS_CREDIT_COST),
    aiMediaSurchargeIdr: String(initialGlobalPricing.aiMediaSurchargeIdr ?? DEFAULT_AI_MEDIA_SURCHARGE_IDR),
    aiMediaCreditCost: String(initialGlobalPricing.aiMediaCreditCost ?? DEFAULT_AI_MEDIA_CREDIT_COST),
    aiFaqMediaSurchargeIdr: String(initialGlobalPricing.aiFaqMediaSurchargeIdr ?? DEFAULT_AI_FAQ_MEDIA_SURCHARGE_IDR),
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
          chatSummaryCreditCost:
            global.chatSummaryCreditCost.trim() === "" ? 2 : Number(global.chatSummaryCreditCost),
          aiInsightsCreditCost:
            global.aiInsightsCreditCost.trim() === ""
              ? DEFAULT_AI_INSIGHTS_CREDIT_COST
              : Number(global.aiInsightsCreditCost),
          aiMediaSurchargeIdr:
            global.aiMediaSurchargeIdr.trim() === ""
              ? DEFAULT_AI_MEDIA_SURCHARGE_IDR
              : Number(global.aiMediaSurchargeIdr),
          aiMediaCreditCost:
            global.aiMediaCreditCost.trim() === ""
              ? DEFAULT_AI_MEDIA_CREDIT_COST
              : Number(global.aiMediaCreditCost),
          aiFaqMediaSurchargeIdr:
            global.aiFaqMediaSurchargeIdr.trim() === ""
              ? DEFAULT_AI_FAQ_MEDIA_SURCHARGE_IDR
              : Number(global.aiFaqMediaSurchargeIdr),
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        rule?: AiPricingRule;
        tenantRules?: AiPricingRule[];
        error?: string;
      };
      if (!res.ok) {
        notify("err", data.error ?? "Gagal menyimpan harga global");
        return;
      }
      if (data.tenantRules) setTenantRules(data.tenantRules);
      if (data.rule && data.rule.aiInsightsCreditCost != null) {
        setGlobal((prev) => ({
          ...prev,
          aiInsightsCreditCost: String(data.rule!.aiInsightsCreditCost),
        }));
      }
      notify("ok", "Pengaturan harga LLM global/default disimpan.");
    } catch {
      notify("err", "Gagal menghubungi server");
    } finally {
      setSavingGlobal(false);
    }
  }

  const counts: Partial<Record<TabId, number>> = {
    model: models.length,
    routing: initialRoutes.length,
    "harga-tenant": tenantRules.length,
  };

  const activeModelsCount = models.filter((m) => m.isActive).length;
  const defaultModelName = models.find((m) => m.isDefault)?.displayName ?? "Belum diatur";
  const parsedSpendCap = global.spendCap.trim() === "" ? 500000 : Number(global.spendCap);
  const unlimitedSpendCap = !Number.isFinite(parsedSpendCap) || parsedSpendCap === 0;

  return (
    <MotionConfig reducedMotion="user">
      <div className="space-y-5">
        <dl className="grid grid-cols-2 divide-line-soft overflow-hidden rounded-2xl border border-line bg-surface sm:grid-cols-3 xl:grid-cols-6">
          <div
            onPointerMove={handleSpotlightMove}
            className="bk-spotlight flex flex-col justify-between gap-1 border-b border-r border-line-soft px-4 py-3.5 transition-colors hover:bg-ink-2/40 xl:border-b-0"
          >
            <dt className="flex items-center gap-1.5 text-[11px] font-medium text-fg-muted">
              <StatusPulseDot
                tone={activeModelsCount > 0 ? "success" : "warning"}
                size="sm"
                active={activeModelsCount > 0}
              />
              Model aktif
            </dt>
            <dd className="bk-tabular font-mono text-sm font-semibold text-fg">
              {activeModelsCount}
              <span className="text-fg-faint">/{models.length}</span>
            </dd>
          </div>

          <div
            onPointerMove={handleSpotlightMove}
            className="bk-spotlight flex flex-col justify-between gap-1 border-b border-line-soft px-4 py-3.5 transition-colors hover:bg-ink-2/40 sm:border-r xl:border-b-0"
          >
            <dt className="text-[11px] font-medium text-fg-muted">Model default</dt>
            <dd className="truncate font-display text-sm font-semibold text-fg" title={defaultModelName}>
              {defaultModelName}
            </dd>
          </div>

          <div
            onPointerMove={handleSpotlightMove}
            className="bk-spotlight flex flex-col justify-between gap-1 border-b border-r border-line-soft px-4 py-3.5 transition-colors hover:bg-ink-2/40 sm:border-r-0 xl:border-b-0 xl:border-r"
          >
            <dt className="text-[11px] font-medium text-fg-muted">Kurs jual</dt>
            <dd className="font-mono text-sm font-semibold text-emerald-700">
              <AnimatedCounter value={effectiveSellFx} formatKind="rupiah" duration={450} />
            </dd>
          </div>

          <div
            onPointerMove={handleSpotlightMove}
            className="bk-spotlight flex flex-col justify-between gap-1 border-b border-line-soft px-4 py-3.5 transition-colors hover:bg-ink-2/40 sm:border-b-0 sm:border-r"
          >
            <dt className="text-[11px] font-medium text-fg-muted">Markup global</dt>
            <dd className="font-mono text-sm font-semibold text-fg">
              <AnimatedCounter value={activeMarkup} decimals={activeMarkup % 1 === 0 ? 0 : 1} suffix="%" duration={420} />
            </dd>
          </div>

          <div
            onPointerMove={handleSpotlightMove}
            className="bk-spotlight flex flex-col justify-between gap-1 border-r border-line-soft px-4 py-3.5 transition-colors hover:bg-ink-2/40"
          >
            <dt className="text-[11px] font-medium text-fg-muted">Spend cap / bln</dt>
            <dd className="font-mono text-sm font-semibold text-fg">
              {unlimitedSpendCap ? (
                "Tanpa batas"
              ) : (
                <AnimatedCounter value={parsedSpendCap} formatKind="rupiah" duration={450} />
              )}
            </dd>
          </div>

          <div
            onPointerMove={handleSpotlightMove}
            className="bk-spotlight flex flex-col justify-between gap-1 px-4 py-3.5 transition-colors hover:bg-ink-2/40"
          >
            <dt className="text-[11px] font-medium text-fg-muted">Aturan tenant</dt>
            <dd className="bk-tabular font-mono text-sm font-semibold text-fg">
              <AnimatedCounter value={tenantRules.length} suffix=" khusus" duration={400} />
            </dd>
          </div>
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
            const Icon = t.Icon;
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
                className={`relative inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 py-2 text-[13px] font-semibold transition-colors ${
                  active ? "text-accent-ink" : "text-fg-muted hover:text-fg"
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="llm-active-tab"
                    transition={{ type: "spring", stiffness: 440, damping: 34 }}
                    className="absolute inset-0 rounded-full bg-accent shadow-sm shadow-accent/25"
                    aria-hidden="true"
                  />
                )}
                <Icon
                  size={15}
                  weight={active ? "duotone" : "regular"}
                  className="relative z-10 shrink-0"
                  aria-hidden="true"
                />
                <span className="relative z-10">{t.label}</span>
                {count !== undefined && count > 0 && (
                  <span
                    className={`bk-tabular relative z-10 rounded-full px-1.5 py-0.5 text-[10px] font-semibold leading-none transition-colors ${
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
          className={tab === "model" ? "bk-llm-panel-in" : undefined}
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
          className={tab === "routing" ? "bk-llm-panel-in" : undefined}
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
          className={tab === "harga-global" ? "bk-llm-panel-in" : undefined}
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
          className={tab === "harga-tenant" ? "bk-llm-panel-in" : undefined}
        >
          <LlmTenantPricingCard
            tenants={tenants}
            models={models}
            rules={tenantRules}
            onRulesChange={setTenantRules}
            defaultUsdRate={effectiveSellFx}
            defaultMarkup={activeMarkup}
            defaultChatSummaryCreditCost={
              global.chatSummaryCreditCost.trim() === "" ||
              !Number.isFinite(Number(global.chatSummaryCreditCost))
                ? 2
                : Number(global.chatSummaryCreditCost)
            }
            defaultAiInsightsCreditCost={
              global.aiInsightsCreditCost.trim() === "" ||
              !Number.isFinite(Number(global.aiInsightsCreditCost))
                ? DEFAULT_AI_INSIGHTS_CREDIT_COST
                : Number(global.aiInsightsCreditCost)
            }
            defaultAiMediaSurchargeIdr={
              global.aiMediaSurchargeIdr.trim() === "" ||
              !Number.isFinite(Number(global.aiMediaSurchargeIdr))
                ? DEFAULT_AI_MEDIA_SURCHARGE_IDR
                : Number(global.aiMediaSurchargeIdr)
            }
            defaultAiMediaCreditCost={
              global.aiMediaCreditCost.trim() === "" ||
              !Number.isFinite(Number(global.aiMediaCreditCost))
                ? DEFAULT_AI_MEDIA_CREDIT_COST
                : Number(global.aiMediaCreditCost)
            }
            defaultAiFaqMediaSurchargeIdr={
              global.aiFaqMediaSurchargeIdr.trim() === "" ||
              !Number.isFinite(Number(global.aiFaqMediaSurchargeIdr))
                ? DEFAULT_AI_FAQ_MEDIA_SURCHARGE_IDR
                : Number(global.aiFaqMediaSurchargeIdr)
            }
            notify={notify}
          />
        </div>

        <div
          role="tabpanel"
          id="panel-profit"
          aria-labelledby="tab-profit"
          hidden={tab !== "profit"}
          className={tab === "profit" ? "bk-llm-panel-in" : undefined}
        >
          <LlmProfitReportCard />
        </div>
      </div>
    </MotionConfig>
  );
}
