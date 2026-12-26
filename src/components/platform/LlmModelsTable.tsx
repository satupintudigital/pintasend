"use client";

import { Fragment, useMemo, useState } from "react";
import {
  ArrowsClockwise,
  CaretDown,
  CaretRight,
  Check,
  Plus,
  Star,
  Trash,
} from "@phosphor-icons/react";
import type {
  AiFeatureRouteRecord,
  AiPricingRule,
  LlmModelMapping,
} from "@/lib/ai/modelAliases";
import { computePer1MPreview } from "@/lib/ai/pricingCalc";
import { LlmFeatureRoutesCard } from "./llm/LlmFeatureRoutesCard";
import { LlmProfitReportCard } from "./llm/LlmProfitReportCard";

export type EnrichedLlmModel = LlmModelMapping & {
  apiKeyConfigured?: boolean;
  apiKeyEnvName?: string;
};

const PROVIDER_OPTIONS = ["google", "openai", "anthropic", "deepseek", "groq", "custom"];
const BANK_OPTIONS = [
  { value: "bca", label: "BCA" },
  { value: "bri", label: "BRI" },
  { value: "mandiri", label: "Mandiri" },
] as const;

const fmtRp = (n: number) => `Rp ${Math.round(n || 0).toLocaleString("id-ID")}`;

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
  const [models, setModels] = useState<EnrichedLlmModel[]>(initialModels);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");

  // Pricing Global Default
  const [fxRateMode, setFxRateMode] = useState<"auto_bank" | "manual">(
    initialGlobalPricing.fxRateMode ?? "auto_bank",
  );
  const [fxBankCode, setFxBankCode] = useState<"bca" | "bri" | "mandiri">(
    initialGlobalPricing.fxBankCode ?? "bca",
  );
  const [fxBufferPercent, setFxBufferPercent] = useState(
    String(initialGlobalPricing.fxBufferPercent ?? 5),
  );
  const [fxBaseRate, setFxBaseRate] = useState<number>(
    initialGlobalPricing.baseUsdToIdrRate ?? initialGlobalPricing.usdToIdrRate ?? 16000,
  );
  const [fxRateType, setFxRateType] = useState<string | null>(
    initialGlobalPricing.fxRateType ?? null,
  );
  const [fxFetchedDate, setFxFetchedDate] = useState<string | null>(
    initialGlobalPricing.fxFetchedDate ?? null,
  );
  const [globalUsdRate, setGlobalUsdRate] = useState(String(initialGlobalPricing.usdToIdrRate));
  const [globalMarkup, setGlobalMarkup] = useState(String(initialGlobalPricing.markupPercent));
  const [globalOvIn, setGlobalOvIn] = useState(
    initialGlobalPricing.overrideInputPer1MUsd !== null
      ? String(initialGlobalPricing.overrideInputPer1MUsd)
      : "",
  );
  const [globalOvOut, setGlobalOvOut] = useState(
    initialGlobalPricing.overrideOutputPer1MUsd !== null
      ? String(initialGlobalPricing.overrideOutputPer1MUsd)
      : "",
  );
  const [globalSpendCap, setGlobalSpendCap] = useState(
    String(initialGlobalPricing.monthlySpendCapIdr ?? 500000),
  );
  const [savingGlobal, setSavingGlobal] = useState(false);
  const [refreshingFx, setRefreshingFx] = useState(false);

  // Pricing Custom Per Tenant
  const [tenantRules, setTenantRules] = useState<AiPricingRule[]>(initialTenantPricing);
  const [selectedTenantId, setSelectedTenantId] = useState(tenants[0]?.id ?? "");
  const [tenantUsdRate, setTenantUsdRate] = useState(String(initialGlobalPricing.usdToIdrRate));
  const [tenantMarkup, setTenantMarkup] = useState(String(initialGlobalPricing.markupPercent));
  const [tenantOvIn, setTenantOvIn] = useState("");
  const [tenantOvOut, setTenantOvOut] = useState("");
  const [tenantSpendCap, setTenantSpendCap] = useState("");
  const [tenantDefaultModelId, setTenantDefaultModelId] = useState("");
  const [tenantNotes, setTenantNotes] = useState("");
  const [savingTenantPricing, setSavingTenantPricing] = useState(false);

  // Form tambah mapping baru
  const [provider, setProvider] = useState("google");
  const [realModel, setRealModel] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [realInputCost, setRealInputCost] = useState("0.075");
  const [realOutputCost, setRealOutputCost] = useState("0.30");
  const [inputCost, setInputCost] = useState("0.075");
  const [outputCost, setOutputCost] = useState("0.30");
  const [isDefaultNew, setIsDefaultNew] = useState(false);
  const [baseUrlNew, setBaseUrlNew] = useState("");
  const [apiKeyEnvNew, setApiKeyEnvNew] = useState("");
  const [showAddAdvanced, setShowAddAdvanced] = useState(false);
  const [adding, setAdding] = useState(false);

  const effectiveBaseFx = useMemo(() => {
    if (fxRateMode === "auto_bank") {
      const buf = Number(fxBufferPercent) || 0;
      return Math.ceil((fxBaseRate || 16000) * (1 + buf / 100));
    }
    return Number(globalUsdRate) || 16000;
  }, [fxRateMode, fxBaseRate, fxBufferPercent, globalUsdRate]);

  const effectiveSellFx = useMemo(() => {
    return Number(globalUsdRate) || effectiveBaseFx;
  }, [globalUsdRate, effectiveBaseFx]);

  const activeMarkup = Number(globalMarkup) || 0;
  const activeOvIn = globalOvIn.trim() ? Number(globalOvIn) : null;
  const activeOvOut = globalOvOut.trim() ? Number(globalOvOut) : null;

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    setErr("");
    setMsg("");
    setAdding(true);
    try {
      const res = await fetch("/api/platform/llm-models", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider,
          realModel,
          displayName,
          realInputCostPer1MUsd: Number(realInputCost) || 0,
          realOutputCostPer1MUsd: Number(realOutputCost) || 0,
          inputCostPer1MUsd: Number(inputCost) || 0,
          outputCostPer1MUsd: Number(outputCost) || 0,
          isDefault: isDefaultNew,
          baseUrl: baseUrlNew.trim() || null,
          apiKeyEnv: apiKeyEnvNew.trim() || null,
          isActive: true,
        }),
      });
      const data = (await res.json()) as { ok?: boolean; model?: EnrichedLlmModel; error?: string };
      if (!res.ok || !data.model) {
        setErr(data.error ?? "Gagal menambah mapping model");
        return;
      }
      setModels((prev) =>
        isDefaultNew
          ? [...prev.map((x) => ({ ...x, isDefault: false })), data.model!]
          : [...prev, data.model!],
      );
      setRealModel("");
      setDisplayName("");
      setBaseUrlNew("");
      setApiKeyEnvNew("");
      setIsDefaultNew(false);
      setMsg(`Mapping '${data.model.realModel}' → '${data.model.displayName}' ditambahkan.`);
    } catch {
      setErr("Gagal menghubungi server");
    } finally {
      setAdding(false);
    }
  }

  async function handleSave(m: EnrichedLlmModel) {
    setErr("");
    setMsg("");
    setBusyId(m.id);
    try {
      const res = await fetch(`/api/platform/llm-models/${m.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider: m.provider,
          realModel: m.realModel,
          displayName: m.displayName,
          realInputCostPer1MUsd: m.realInputCostPer1MUsd,
          realOutputCostPer1MUsd: m.realOutputCostPer1MUsd,
          inputCostPer1MUsd: m.inputCostPer1MUsd,
          outputCostPer1MUsd: m.outputCostPer1MUsd,
          isDefault: m.isDefault,
          baseUrl: m.baseUrl || null,
          apiKeyEnv: m.apiKeyEnv || null,
          isActive: m.isActive,
        }),
      });
      const data = (await res.json()) as { ok?: boolean; model?: EnrichedLlmModel; error?: string };
      if (!res.ok || !data.model) {
        setErr(data.error ?? "Gagal menyimpan perubahan");
        return;
      }
      setModels((prev) =>
        prev.map((x) => {
          if (x.id === m.id) return { ...x, ...data.model! };
          if (data.model!.isDefault) return { ...x, isDefault: false };
          return x;
        }),
      );
      setMsg(`Mapping '${data.model.displayName}' disimpan.`);
    } catch {
      setErr("Gagal menghubungi server");
    } finally {
      setBusyId(null);
    }
  }

  async function handleSetDefault(m: EnrichedLlmModel) {
    if (m.isDefault) return;
    setErr("");
    setMsg("");
    setBusyId(m.id);
    try {
      const res = await fetch(`/api/platform/llm-models/${m.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isDefault: true }),
      });
      const data = (await res.json()) as { ok?: boolean; model?: EnrichedLlmModel; error?: string };
      if (!res.ok || !data.model) {
        setErr(data.error ?? "Gagal mengubah model default");
        return;
      }
      setModels((prev) =>
        prev.map((x) => (x.id === m.id ? { ...x, ...data.model!, isDefault: true } : { ...x, isDefault: false })),
      );
      setMsg(`'${m.displayName}' ditetapkan sebagai model default.`);
    } catch {
      setErr("Gagal menghubungi server");
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete(id: string) {
    setErr("");
    setMsg("");
    setBusyId(id);
    try {
      const res = await fetch(`/api/platform/llm-models/${id}`, { method: "DELETE" });
      if (!res.ok) {
        setErr("Gagal menghapus mapping");
        return;
      }
      setModels((prev) => prev.filter((x) => x.id !== id));
      setMsg("Mapping dihapus.");
    } catch {
      setErr("Gagal menghubungi server");
    } finally {
      setBusyId(null);
    }
  }

  async function handleRefreshFx() {
    setErr("");
    setMsg("");
    setRefreshingFx(true);
    try {
      const res = await fetch("/api/platform/llm-fx/refresh", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bank: fxBankCode }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        baseUsdToIdrRate?: number;
        usdToIdrRate?: number;
        fxRateType?: string | null;
        fxFetchedDate?: string | null;
        error?: string;
      };
      if (!res.ok) {
        setErr(data.error ?? "Gagal menyegarkan kurs bank");
        return;
      }
      if (data.baseUsdToIdrRate) setFxBaseRate(data.baseUsdToIdrRate);
      if (data.usdToIdrRate) setGlobalUsdRate(String(data.usdToIdrRate));
      if (data.fxRateType !== undefined) setFxRateType(data.fxRateType);
      if (data.fxFetchedDate !== undefined) setFxFetchedDate(data.fxFetchedDate);
      setMsg("Kurs bank berhasil diperbarui.");
    } catch {
      setErr("Gagal menghubungi server");
    } finally {
      setRefreshingFx(false);
    }
  }

  async function handleSaveGlobalPricing(e: React.FormEvent) {
    e.preventDefault();
    setErr("");
    setMsg("");
    setSavingGlobal(true);
    try {
      const res = await fetch("/api/platform/llm-pricing", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tenantId: null,
          fxRateMode,
          fxBankCode,
          fxBufferPercent: Number(fxBufferPercent) || 0,
          usdToIdrRate: Number(globalUsdRate) || effectiveBaseFx,
          markupPercent: Number(globalMarkup) || 0,
          overrideInputPer1MUsd: globalOvIn.trim() ? Number(globalOvIn) : null,
          overrideOutputPer1MUsd: globalOvOut.trim() ? Number(globalOvOut) : null,
          monthlySpendCapIdr: globalSpendCap.trim() ? Number(globalSpendCap) : 500000,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        tenantRules?: AiPricingRule[];
        error?: string;
      };
      if (!res.ok) {
        setErr(data.error ?? "Gagal menyimpan harga global");
        return;
      }
      if (data.tenantRules) setTenantRules(data.tenantRules);
      setMsg("Pengaturan harga LLM global/default disimpan.");
    } catch {
      setErr("Gagal menghubungi server");
    } finally {
      setSavingGlobal(false);
    }
  }

  async function handleSaveTenantPricing(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedTenantId) return;
    setErr("");
    setMsg("");
    setSavingTenantPricing(true);
    try {
      const res = await fetch("/api/platform/llm-pricing", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tenantId: selectedTenantId,
          usdToIdrRate: Number(tenantUsdRate) || effectiveSellFx || 16000,
          markupPercent: Number(tenantMarkup) || 0,
          overrideInputPer1MUsd: tenantOvIn.trim() ? Number(tenantOvIn) : null,
          overrideOutputPer1MUsd: tenantOvOut.trim() ? Number(tenantOvOut) : null,
          monthlySpendCapIdr: tenantSpendCap.trim() ? Number(tenantSpendCap) : null,
          defaultModelId: tenantDefaultModelId || null,
          notes: tenantNotes,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        tenantRules?: AiPricingRule[];
        error?: string;
      };
      if (!res.ok) {
        setErr(data.error ?? "Gagal menyimpan harga tenant");
        return;
      }
      if (data.tenantRules) setTenantRules(data.tenantRules);
      setMsg("Harga LLM khusus tenant disimpan.");
    } catch {
      setErr("Gagal menghubungi server");
    } finally {
      setSavingTenantPricing(false);
    }
  }

  async function handleResetTenantPricing(tenantId: string) {
    setErr("");
    setMsg("");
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
        setErr(data.error ?? "Gagal mereset harga tenant");
        return;
      }
      if (data.tenantRules) setTenantRules(data.tenantRules);
      setMsg("Harga tenant dikembalikan ke Global Default.");
    } catch {
      setErr("Gagal menghubungi server");
    }
  }

  const activeModels = models.filter((m) => m.isActive);

  return (
    <div className="space-y-6">
      {err && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {err}
        </div>
      )}
      {msg && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">
          {msg}
        </div>
      )}

      {/* Tambah Mapping */}
      <form onSubmit={handleAdd} className="rounded-2xl border border-line bg-surface p-6">
        <div className="mb-4 flex items-center justify-between gap-2">
          <h2 className="font-display text-base font-semibold text-fg">
            Tambah Mapping Provider &amp; Model LLM
          </h2>
          <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-fg-muted">
            <input
              type="checkbox"
              checked={isDefaultNew}
              onChange={(e) => setIsDefaultNew(e.target.checked)}
              className="h-3.5 w-3.5 accent-accent"
            />
            Jadikan Default
          </label>
        </div>
        <div className="grid gap-3 md:grid-cols-8">
          <div>
            <label className="mb-1 block text-xs font-medium text-fg-muted">Provider</label>
            <select
              value={provider}
              onChange={(e) => setProvider(e.target.value)}
              className="w-full rounded-xl border border-fg-faint/30 bg-ink-2 px-3 py-2 text-xs text-fg focus:border-accent focus:bg-surface focus:outline-none focus:ring-2 focus:ring-accent/20"
            >
              {PROVIDER_OPTIONS.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </div>
          <div className="md:col-span-2">
            <label className="mb-1 block text-xs font-medium text-fg-muted">
              Model Asli (Internal)
            </label>
            <input
              type="text"
              required
              value={realModel}
              onChange={(e) => setRealModel(e.target.value)}
              placeholder="cth: gemini-2.5-flash"
              className="w-full rounded-xl border border-fg-faint/30 bg-ink-2 px-3 py-2 font-mono text-xs text-fg focus:border-accent focus:bg-surface focus:outline-none focus:ring-2 focus:ring-accent/20"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-fg-muted">
              Alias (Tenant)
            </label>
            <input
              type="text"
              required
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="cth: Basic LLM"
              className="w-full rounded-xl border border-fg-faint/30 bg-ink-2 px-3 py-2 text-xs text-fg focus:border-accent focus:bg-surface focus:outline-none focus:ring-2 focus:ring-accent/20"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-fg-muted">Modal In $/1M</label>
            <input
              type="number"
              step="0.001"
              min="0"
              value={realInputCost}
              onChange={(e) => setRealInputCost(e.target.value)}
              className="w-full rounded-xl border border-fg-faint/30 bg-ink-2 px-3 py-2 font-mono text-xs text-fg focus:border-accent focus:bg-surface focus:outline-none focus:ring-2 focus:ring-accent/20"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-fg-muted">Modal Out $/1M</label>
            <input
              type="number"
              step="0.001"
              min="0"
              value={realOutputCost}
              onChange={(e) => setRealOutputCost(e.target.value)}
              className="w-full rounded-xl border border-fg-faint/30 bg-ink-2 px-3 py-2 font-mono text-xs text-fg focus:border-accent focus:bg-surface focus:outline-none focus:ring-2 focus:ring-accent/20"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-fg-muted">Jual In $/1M</label>
            <input
              type="number"
              step="0.001"
              min="0"
              value={inputCost}
              onChange={(e) => setInputCost(e.target.value)}
              className="w-full rounded-xl border border-fg-faint/30 bg-ink-2 px-3 py-2 font-mono text-xs text-fg focus:border-accent focus:bg-surface focus:outline-none focus:ring-2 focus:ring-accent/20"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-fg-muted">Jual Out $/1M</label>
            <input
              type="number"
              step="0.001"
              min="0"
              value={outputCost}
              onChange={(e) => setOutputCost(e.target.value)}
              className="w-full rounded-xl border border-fg-faint/30 bg-ink-2 px-3 py-2 font-mono text-xs text-fg focus:border-accent focus:bg-surface focus:outline-none focus:ring-2 focus:ring-accent/20"
            />
          </div>
        </div>

        <div className="mt-3">
          <button
            type="button"
            onClick={() => setShowAddAdvanced((v) => !v)}
            className="inline-flex items-center gap-1 text-xs font-medium text-fg-muted hover:text-fg"
          >
            {showAddAdvanced ? <CaretDown size={13} /> : <CaretRight size={13} />}
            Advanced (Custom URL / Env Key)
          </button>
          {showAddAdvanced && (
            <div className="mt-2.5 grid gap-3 md:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-fg-muted">
                  Custom Base URL (opsional)
                </label>
                <input
                  type="url"
                  value={baseUrlNew}
                  onChange={(e) => setBaseUrlNew(e.target.value)}
                  placeholder="cth: https://api.openai.com/v1"
                  className="w-full rounded-xl border border-fg-faint/30 bg-ink-2 px-3 py-2 font-mono text-xs text-fg"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-fg-muted">
                  Custom API Key Env Name (opsional)
                </label>
                <input
                  type="text"
                  value={apiKeyEnvNew}
                  onChange={(e) => setApiKeyEnvNew(e.target.value)}
                  placeholder="cth: OPENAI_API_KEY"
                  className="w-full rounded-xl border border-fg-faint/30 bg-ink-2 px-3 py-2 font-mono text-xs text-fg"
                />
              </div>
            </div>
          )}
        </div>

        <div className="mt-4 flex justify-end">
          <button
            type="submit"
            disabled={adding}
            className="inline-flex items-center gap-1.5 rounded-xl bg-accent px-4 py-2 text-xs font-semibold text-accent-ink hover:opacity-90 disabled:opacity-50"
          >
            <Plus size={14} weight="bold" />
            {adding ? "Menambah..." : "Tambah Mapping"}
          </button>
        </div>
      </form>

      {/* Tabel Mapping */}
      <div className="overflow-hidden rounded-2xl border border-line bg-surface">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-fg-faint/30 bg-ink-2 font-mono text-[10px] uppercase tracking-wider text-fg-muted">
              <tr>
                <th className="px-3 py-3 text-center">Def</th>
                <th className="px-3 py-3">Provider</th>
                <th className="px-3 py-3">Model Asli (Rahasia)</th>
                <th className="px-3 py-3">Alias Tenant</th>
                <th className="px-3 py-3">Modal In/Out ($/1M)</th>
                <th className="px-3 py-3">Jual In/Out ($/1M)</th>
                <th className="px-3 py-3">Jual Net/1M (Rp)</th>
                <th className="px-3 py-3">Est. Profit/1M (Rp)</th>
                <th className="px-3 py-3">Aktif</th>
                <th className="px-3 py-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line-soft">
              {models.map((m) => {
                const isExpanded = Boolean(expandedIds[m.id]);
                const missingRealCost =
                  (m.realInputCostPer1MUsd || 0) === 0 && (m.realOutputCostPer1MUsd || 0) === 0;
                const preview = computePer1MPreview({
                  realInputCostPer1MUsd: m.realInputCostPer1MUsd || 0,
                  realOutputCostPer1MUsd: m.realOutputCostPer1MUsd || 0,
                  sellInputCostPer1MUsd: activeOvIn ?? m.inputCostPer1MUsd ?? 0,
                  sellOutputCostPer1MUsd: activeOvOut ?? m.outputCostPer1MUsd ?? 0,
                  markupPercent: activeMarkup,
                  baseUsdToIdrRate: effectiveBaseFx,
                  sellUsdToIdrRate: effectiveSellFx,
                });

                return (
                  <Fragment key={m.id}>
                    <tr className="hover:bg-surface-2/40">
                      <td className="px-3 py-2.5 text-center">
                        <button
                          type="button"
                          disabled={busyId === m.id}
                          onClick={() => void handleSetDefault(m)}
                          title={m.isDefault ? "Model Default" : "Jadikan Default"}
                          aria-label={`Set default ${m.displayName}`}
                          className={`rounded-lg p-1 transition ${
                            m.isDefault
                              ? "text-amber-500"
                              : "text-fg-muted/40 hover:text-amber-500"
                          }`}
                        >
                          <Star size={15} weight={m.isDefault ? "fill" : "regular"} />
                        </button>
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="space-y-1">
                          <select
                            aria-label="Provider"
                            value={m.provider}
                            onChange={(e) =>
                              setModels((prev) =>
                                prev.map((x) =>
                                  x.id === m.id ? { ...x, provider: e.target.value } : x,
                                ),
                              )
                            }
                            className="rounded-lg border border-fg-faint/30 bg-ink-2 px-2 py-1 text-xs text-fg"
                          >
                            {PROVIDER_OPTIONS.map((p) => (
                              <option key={p} value={p}>
                                {p}
                              </option>
                            ))}
                          </select>
                          {m.apiKeyConfigured !== undefined && (
                            <div>
                              <span
                                title={m.apiKeyEnvName || undefined}
                                className={`inline-block rounded-full px-1.5 py-0.5 text-[10px] font-medium ${
                                  m.apiKeyConfigured
                                    ? "bg-emerald-100 text-emerald-800"
                                    : "bg-amber-100 text-amber-800"
                                }`}
                              >
                                {m.apiKeyConfigured ? "Siap" : "Key belum diset"}
                              </span>
                            </div>
                          )}
                        </div>
                      </td>
                      <td className="px-3 py-2.5">
                        <input
                          aria-label="Model asli"
                          type="text"
                          value={m.realModel}
                          onChange={(e) =>
                            setModels((prev) =>
                              prev.map((x) =>
                                x.id === m.id ? { ...x, realModel: e.target.value } : x,
                              ),
                            )
                          }
                          className="w-full min-w-[150px] rounded-lg border border-fg-faint/30 bg-ink-2 px-2 py-1 font-mono text-xs text-fg"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedIds((prev) => ({ ...prev, [m.id]: !prev[m.id] }))
                          }
                          className="mt-1 inline-flex items-center gap-0.5 text-[10px] text-fg-muted hover:text-fg"
                        >
                          {isExpanded ? <CaretDown size={10} /> : <CaretRight size={10} />}
                          URL / Env Key
                        </button>
                      </td>
                      <td className="px-3 py-2.5">
                        <input
                          aria-label="Alias masking"
                          type="text"
                          value={m.displayName}
                          onChange={(e) =>
                            setModels((prev) =>
                              prev.map((x) =>
                                x.id === m.id ? { ...x, displayName: e.target.value } : x,
                              ),
                            )
                          }
                          className="w-full min-w-[120px] rounded-lg border border-fg-faint/30 bg-ink-2 px-2 py-1 text-xs font-semibold text-fg"
                        />
                      </td>
                      <td className={`px-3 py-2.5 ${missingRealCost ? "bg-amber-50/60" : ""}`}>
                        <div className="flex items-center gap-1">
                          <input
                            aria-label="Modal input per 1M USD"
                            type="number"
                            step="0.001"
                            min="0"
                            value={m.realInputCostPer1MUsd}
                            onChange={(e) =>
                              setModels((prev) =>
                                prev.map((x) =>
                                  x.id === m.id
                                    ? { ...x, realInputCostPer1MUsd: Number(e.target.value) || 0 }
                                    : x,
                                ),
                              )
                            }
                            className="w-16 rounded-lg border border-fg-faint/30 bg-ink-2 px-1.5 py-1 font-mono text-xs text-fg"
                          />
                          <span className="text-fg-muted">/</span>
                          <input
                            aria-label="Modal output per 1M USD"
                            type="number"
                            step="0.001"
                            min="0"
                            value={m.realOutputCostPer1MUsd}
                            onChange={(e) =>
                              setModels((prev) =>
                                prev.map((x) =>
                                  x.id === m.id
                                    ? { ...x, realOutputCostPer1MUsd: Number(e.target.value) || 0 }
                                    : x,
                                ),
                              )
                            }
                            className="w-16 rounded-lg border border-fg-faint/30 bg-ink-2 px-1.5 py-1 font-mono text-xs text-fg"
                          />
                        </div>
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex items-center gap-1">
                          <input
                            aria-label="Input cost per 1M USD"
                            type="number"
                            step="0.001"
                            min="0"
                            value={m.inputCostPer1MUsd}
                            onChange={(e) =>
                              setModels((prev) =>
                                prev.map((x) =>
                                  x.id === m.id
                                    ? { ...x, inputCostPer1MUsd: Number(e.target.value) || 0 }
                                    : x,
                                ),
                              )
                            }
                            className="w-16 rounded-lg border border-fg-faint/30 bg-ink-2 px-1.5 py-1 font-mono text-xs text-fg"
                          />
                          <span className="text-fg-muted">/</span>
                          <input
                            aria-label="Output cost per 1M USD"
                            type="number"
                            step="0.001"
                            min="0"
                            value={m.outputCostPer1MUsd}
                            onChange={(e) =>
                              setModels((prev) =>
                                prev.map((x) =>
                                  x.id === m.id
                                    ? { ...x, outputCostPer1MUsd: Number(e.target.value) || 0 }
                                    : x,
                                ),
                              )
                            }
                            className="w-16 rounded-lg border border-fg-faint/30 bg-ink-2 px-1.5 py-1 font-mono text-xs text-fg"
                          />
                        </div>
                      </td>
                      <td className="px-3 py-2.5 font-mono text-[11px] text-fg whitespace-nowrap">
                        <div>In: {fmtRp(preview.sellInputIdr)}</div>
                        <div className="text-fg-muted">Out: {fmtRp(preview.sellOutputIdr)}</div>
                      </td>
                      <td className="px-3 py-2.5 font-mono text-[11px] whitespace-nowrap">
                        <div className="font-semibold text-emerald-700">
                          In: {fmtRp(preview.profitInputIdr)}
                        </div>
                        <div className="text-emerald-700/80">
                          Out: {fmtRp(preview.profitOutputIdr)}
                        </div>
                      </td>
                      <td className="px-3 py-2.5">
                        <input
                          aria-label="Aktif"
                          type="checkbox"
                          checked={m.isActive}
                          onChange={(e) =>
                            setModels((prev) =>
                              prev.map((x) =>
                                x.id === m.id ? { ...x, isActive: e.target.checked } : x,
                              ),
                            )
                          }
                          className="h-4 w-4 accent-accent"
                        />
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={busyId === m.id}
                            onClick={() => void handleSave(m)}
                            className="inline-flex items-center gap-1 rounded-lg bg-accent px-2.5 py-1 text-[11px] font-semibold text-accent-ink hover:opacity-90 disabled:opacity-50"
                          >
                            <Check size={12} weight="bold" />
                            Simpan
                          </button>
                          <button
                            type="button"
                            disabled={busyId === m.id}
                            onClick={() => void handleDelete(m.id)}
                            aria-label={`Hapus ${m.displayName}`}
                            className="rounded-lg border border-line p-1.5 text-fg-muted hover:border-rose-300 hover:text-rose-600 disabled:opacity-50"
                          >
                            <Trash size={13} />
                          </button>
                        </div>
                      </td>
                    </tr>
                    {isExpanded && (
                      <tr className="bg-ink-2/50">
                        <td colSpan={10} className="px-4 py-3">
                          <div className="grid gap-3 md:grid-cols-2">
                            <div>
                              <label className="mb-1 block text-[11px] font-medium text-fg-muted">
                                Custom Base URL
                              </label>
                              <input
                                type="url"
                                value={m.baseUrl ?? ""}
                                onChange={(e) =>
                                  setModels((prev) =>
                                    prev.map((x) =>
                                      x.id === m.id ? { ...x, baseUrl: e.target.value } : x,
                                    ),
                                  )
                                }
                                placeholder="Default provider"
                                className="w-full rounded-lg border border-fg-faint/30 bg-surface px-2.5 py-1.5 font-mono text-xs text-fg"
                              />
                            </div>
                            <div>
                              <label className="mb-1 block text-[11px] font-medium text-fg-muted">
                                Custom API Key Env Name
                              </label>
                              <input
                                type="text"
                                value={m.apiKeyEnv ?? ""}
                                onChange={(e) =>
                                  setModels((prev) =>
                                    prev.map((x) =>
                                      x.id === m.id ? { ...x, apiKeyEnv: e.target.value } : x,
                                    ),
                                  )
                                }
                                placeholder="Default provider"
                                className="w-full rounded-lg border border-fg-faint/30 bg-surface px-2.5 py-1.5 font-mono text-xs text-fg"
                              />
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Routing Model per Fitur AI */}
      <LlmFeatureRoutesCard models={models} initialRoutes={initialRoutes} />

      {/* Pengaturan Harga Global / Default */}
      <form
        onSubmit={handleSaveGlobalPricing}
        className="rounded-2xl border border-line bg-surface p-6 space-y-5"
      >
        <div>
          <h2 className="font-display text-base font-semibold text-fg">
            Pengaturan Harga LLM Global / Default
          </h2>
          <p className="mt-1 text-sm leading-relaxed text-fg-muted">
            Berlaku untuk semua tenant yang tidak memiliki aturan harga khusus. Tarif per 1M token
            menggunakan tarif masing-masing model di atas kecuali di-override di sini.
          </p>
        </div>

        {/* Readout Kurs */}
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-line bg-ink-2 p-4">
          <div className="flex flex-wrap items-center gap-6 text-xs">
            <div>
              <div className="text-fg-muted">Kurs Modal Asli (Rp)</div>
              <div className="mt-0.5 font-mono text-base font-semibold text-fg">
                {fmtRp(effectiveBaseFx)}
              </div>
              <div className="mt-0.5 font-mono text-[10px] text-fg-muted">
                {fxRateType ? `Tipe: ${fxRateType}` : "Tipe: —"} ·{" "}
                {fxFetchedDate ? `Tgl: ${fxFetchedDate} WIB` : "Belum ditarik"}
              </div>
            </div>
            <div>
              <div className="text-fg-muted">Kurs Jual Efektif (Rp)</div>
              <div className="mt-0.5 font-mono text-base font-semibold text-emerald-700">
                {fmtRp(effectiveSellFx)}
              </div>
              <div className="mt-0.5 font-mono text-[10px] text-fg-muted">
                {fxRateMode === "auto_bank"
                  ? `${fxBankCode.toUpperCase()} + buffer ${fxBufferPercent || 0}%`
                  : "Mode Manual"}
              </div>
            </div>
          </div>
          <button
            type="button"
            disabled={refreshingFx}
            onClick={() => void handleRefreshFx()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-surface px-3.5 py-2 text-xs font-semibold text-fg hover:bg-surface-2 disabled:opacity-50"
          >
            <ArrowsClockwise size={14} className={refreshingFx ? "animate-spin" : ""} />
            {refreshingFx ? "Menyegarkan..." : "Refresh Kurs Sekarang"}
          </button>
        </div>

        <div className="grid gap-3 md:grid-cols-4">
          <div>
            <label className="mb-1 block text-xs font-medium text-fg-muted">Mode Kurs</label>
            <select
              value={fxRateMode}
              onChange={(e) => setFxRateMode(e.target.value as "auto_bank" | "manual")}
              className="w-full rounded-xl border border-fg-faint/30 bg-ink-2 px-3 py-2 text-xs text-fg"
            >
              <option value="auto_bank">Otomatis Bank (api.co.id)</option>
              <option value="manual">Manual</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-fg-muted">Bank Sumber</label>
            <select
              value={fxBankCode}
              disabled={fxRateMode !== "auto_bank"}
              onChange={(e) => setFxBankCode(e.target.value as "bca" | "bri" | "mandiri")}
              className="w-full rounded-xl border border-fg-faint/30 bg-ink-2 px-3 py-2 text-xs text-fg disabled:opacity-50"
            >
              {BANK_OPTIONS.map((b) => (
                <option key={b.value} value={b.value}>
                  {b.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-fg-muted">Buffer Kurs (%)</label>
            <input
              type="number"
              step="0.5"
              min="0"
              disabled={fxRateMode !== "auto_bank"}
              value={fxBufferPercent}
              onChange={(e) => setFxBufferPercent(e.target.value)}
              className="w-full rounded-xl border border-fg-faint/30 bg-ink-2 px-3 py-2 font-mono text-xs text-fg disabled:opacity-50"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-fg-muted">
              Kurs Jual (Override) USD → IDR
            </label>
            <input
              type="number"
              min="1000"
              value={globalUsdRate}
              onChange={(e) => setGlobalUsdRate(e.target.value)}
              className="w-full rounded-xl border border-fg-faint/30 bg-ink-2 px-3 py-2 font-mono text-xs text-fg"
            />
            <p className="mt-1 text-[10px] text-fg-muted">
              Selisih terhadap kurs modal (+{fxBufferPercent || 0}% buffer) = profit kurs.
            </p>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-fg-muted">Markup / Margin (%)</label>
            <input
              type="number"
              step="0.5"
              min="0"
              value={globalMarkup}
              onChange={(e) => setGlobalMarkup(e.target.value)}
              className="w-full rounded-xl border border-fg-faint/30 bg-ink-2 px-3 py-2 font-mono text-xs text-fg"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-fg-muted">
              Override Input ($/1M, opsional)
            </label>
            <input
              type="number"
              step="0.001"
              min="0"
              value={globalOvIn}
              onChange={(e) => setGlobalOvIn(e.target.value)}
              placeholder="Ikuti tarif model"
              className="w-full rounded-xl border border-fg-faint/30 bg-ink-2 px-3 py-2 font-mono text-xs text-fg"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-fg-muted">
              Override Output ($/1M, opsional)
            </label>
            <input
              type="number"
              step="0.001"
              min="0"
              value={globalOvOut}
              onChange={(e) => setGlobalOvOut(e.target.value)}
              placeholder="Ikuti tarif model"
              className="w-full rounded-xl border border-fg-faint/30 bg-ink-2 px-3 py-2 font-mono text-xs text-fg"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-fg-muted">
              Spend Cap / Bln (Rp, 0 = tanpa batas)
            </label>
            <input
              type="number"
              min="0"
              step="10000"
              value={globalSpendCap}
              onChange={(e) => setGlobalSpendCap(e.target.value)}
              className="w-full rounded-xl border border-fg-faint/30 bg-ink-2 px-3 py-2 font-mono text-xs text-fg"
            />
          </div>
        </div>
        <div className="flex justify-end">
          <button
            type="submit"
            disabled={savingGlobal}
            className="inline-flex items-center gap-1.5 rounded-xl bg-accent px-4 py-2 text-xs font-semibold text-accent-ink hover:opacity-90 disabled:opacity-50"
          >
            <Check size={14} weight="bold" />
            {savingGlobal ? "Menyimpan..." : "Simpan Harga Global"}
          </button>
        </div>
      </form>

      {/* Pengaturan Harga Khusus Per Tenant */}
      <div className="rounded-2xl border border-line bg-surface p-6 space-y-5">
        <div>
          <h2 className="font-display text-base font-semibold text-fg">
            Kustomisasi Harga LLM Per Tenant
          </h2>
          <p className="mt-1 text-sm leading-relaxed text-fg-muted">
            Tetapkan kurs, persentase markup, tarif override, atau model default khusus untuk
            tenant tertentu.
          </p>
        </div>

        <form onSubmit={handleSaveTenantPricing} className="grid gap-3 md:grid-cols-6">
          <div className="md:col-span-2">
            <label className="mb-1 block text-xs font-medium text-fg-muted">Pilih Tenant</label>
            <select
              value={selectedTenantId}
              onChange={(e) => setSelectedTenantId(e.target.value)}
              className="w-full rounded-xl border border-fg-faint/30 bg-ink-2 px-3 py-2 text-xs text-fg"
            >
              {tenants.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-fg-muted">Kurs USD→IDR</label>
            <input
              type="number"
              min="1000"
              value={tenantUsdRate}
              onChange={(e) => setTenantUsdRate(e.target.value)}
              className="w-full rounded-xl border border-fg-faint/30 bg-ink-2 px-3 py-2 font-mono text-xs text-fg"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-fg-muted">Markup (%)</label>
            <input
              type="number"
              step="0.5"
              min="0"
              value={tenantMarkup}
              onChange={(e) => setTenantMarkup(e.target.value)}
              className="w-full rounded-xl border border-fg-faint/30 bg-ink-2 px-3 py-2 font-mono text-xs text-fg"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-fg-muted">Ov. In $/1M</label>
            <input
              type="number"
              step="0.001"
              min="0"
              value={tenantOvIn}
              onChange={(e) => setTenantOvIn(e.target.value)}
              placeholder="Opsional"
              className="w-full rounded-xl border border-fg-faint/30 bg-ink-2 px-3 py-2 font-mono text-xs text-fg"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-fg-muted">Ov. Out $/1M</label>
            <input
              type="number"
              step="0.001"
              min="0"
              value={tenantOvOut}
              onChange={(e) => setTenantOvOut(e.target.value)}
              placeholder="Opsional"
              className="w-full rounded-xl border border-fg-faint/30 bg-ink-2 px-3 py-2 font-mono text-xs text-fg"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-fg-muted">Spend Cap (Rp)</label>
            <input
              type="number"
              min="0"
              step="10000"
              value={tenantSpendCap}
              onChange={(e) => setTenantSpendCap(e.target.value)}
              placeholder="Kosong = Global, 0 = Unlimited"
              className="w-full rounded-xl border border-fg-faint/30 bg-ink-2 px-3 py-2 font-mono text-xs text-fg"
            />
          </div>
          <div className="md:col-span-2">
            <label className="mb-1 block text-xs font-medium text-fg-muted">
              Model Default Tenant (opsional)
            </label>
            <select
              value={tenantDefaultModelId}
              onChange={(e) => setTenantDefaultModelId(e.target.value)}
              className="w-full rounded-xl border border-fg-faint/30 bg-ink-2 px-3 py-2 text-xs text-fg"
            >
              <option value="">Ikuti Routing Global / Default</option>
              {activeModels.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.displayName} ({m.provider} / {m.realModel})
                </option>
              ))}
            </select>
          </div>
          <div className="md:col-span-2">
            <label className="mb-1 block text-xs font-medium text-fg-muted">Catatan</label>
            <input
              type="text"
              value={tenantNotes}
              onChange={(e) => setTenantNotes(e.target.value)}
              placeholder="cth: Kontrak Enterprise 2026"
              className="w-full rounded-xl border border-fg-faint/30 bg-ink-2 px-3 py-2 text-xs text-fg"
            />
          </div>
          <div className="flex items-end justify-end">
            <button
              type="submit"
              disabled={savingTenantPricing || !selectedTenantId}
              className="inline-flex items-center gap-1.5 rounded-xl bg-accent px-4 py-2 text-xs font-semibold text-accent-ink hover:opacity-90 disabled:opacity-50"
            >
              <Check size={14} weight="bold" />
              {savingTenantPricing ? "Menyimpan..." : "Simpan Harga Tenant"}
            </button>
          </div>
        </form>

        {tenantRules.length > 0 && (
          <div className="overflow-x-auto rounded-xl border border-line">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-fg-faint/30 bg-ink-2 font-mono text-[10px] uppercase tracking-wider text-fg-muted">
                <tr>
                  <th className="px-3 py-2.5">Tenant</th>
                  <th className="px-3 py-2.5">Kurs</th>
                  <th className="px-3 py-2.5">Markup</th>
                  <th className="px-3 py-2.5">Override In / Out ($/1M)</th>
                  <th className="px-3 py-2.5">Spend Cap / Bln</th>
                  <th className="px-3 py-2.5">Model Default</th>
                  <th className="px-3 py-2.5">Catatan</th>
                  <th className="px-3 py-2.5 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line-soft">
                {tenantRules.map((tr) => {
                  const defaultModel = tr.defaultModelId
                    ? models.find((m) => m.id === tr.defaultModelId)
                    : undefined;
                  return (
                    <tr key={tr.id}>
                      <td className="px-3 py-2 font-semibold text-fg">
                        {tr.tenantName || tr.tenantId}
                      </td>
                      <td className="px-3 py-2 font-mono">
                        Rp {tr.usdToIdrRate.toLocaleString("id-ID")}
                      </td>
                      <td className="px-3 py-2 font-mono">{tr.markupPercent}%</td>
                      <td className="px-3 py-2 font-mono text-fg-muted">
                        {tr.overrideInputPer1MUsd ?? "Model"} /{" "}
                        {tr.overrideOutputPer1MUsd ?? "Model"}
                      </td>
                      <td className="px-3 py-2 font-mono text-fg-muted">
                        {tr.monthlySpendCapIdr === 0
                          ? "Tanpa batas"
                          : tr.monthlySpendCapIdr != null
                            ? `Rp ${tr.monthlySpendCapIdr.toLocaleString("id-ID")}`
                            : "Ikut Global"}
                      </td>
                      <td className="px-3 py-2 text-fg-muted">
                        {defaultModel ? defaultModel.displayName : "Global"}
                      </td>
                      <td className="px-3 py-2 text-fg-muted">{tr.notes || "—"}</td>
                      <td className="px-3 py-2 text-right">
                        <button
                          type="button"
                          onClick={() => tr.tenantId && void handleResetTenantPricing(tr.tenantId)}
                          className="rounded-lg border border-line px-2.5 py-1 text-[11px] font-medium text-fg-muted hover:border-rose-300 hover:text-rose-600"
                        >
                          Reset ke Global
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Laporan Profit & Margin LLM */}
      <LlmProfitReportCard />
    </div>
  );
}
