"use client";

import { Fragment, useMemo, useState, type Dispatch, type SetStateAction } from "react";
import {
  ArrowsClockwise,
  CaretRight,
  Check,
  Key,
  MagnifyingGlass,
  Plus,
  Robot,
  Star,
  Trash,
  WarningCircle,
  X,
} from "@phosphor-icons/react";
import { computePer1MPreview } from "@/lib/ai/pricingCalc";
import type { EnrichedLlmModel, NotifyFn, PreviewConfig } from "./types";
import {
  Field,
  Switch,
  btnPrimary,
  btnSecondary,
  compactInputCls,
  compactMonoCls,
  iconBtn,
  inputCls,
  inputMonoCls,
  sectionDescCls,
  sectionTitleCls,
  selectCls,
} from "./ui";

const PROVIDER_OPTIONS = ["google", "openai", "anthropic", "deepseek", "groq", "custom"];
const fmtRp = (n: number) => `Rp ${Math.round(n || 0).toLocaleString("id-ID")}`;

function snapshot(m: EnrichedLlmModel): string {
  return JSON.stringify([
    m.provider,
    m.realModel,
    m.displayName,
    m.realInputCostPer1MUsd,
    m.realOutputCostPer1MUsd,
    m.inputCostPer1MUsd,
    m.outputCostPer1MUsd,
    m.isDefault,
    m.baseUrl,
    m.apiKeyEnv,
    m.isActive,
  ]);
}

function KeyBadge({ ok, env }: { ok: boolean; env?: string }) {
  return (
    <span
      title={env || undefined}
      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium ${
        ok
          ? "border-emerald-200 bg-emerald-50 text-emerald-800"
          : "border-amber-200 bg-amber-50 text-amber-800"
      }`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${ok ? "bg-emerald-500" : "bg-amber-500"}`} />
      {ok ? "Key siap" : "Key belum diset"}
    </span>
  );
}

function CostPair({
  ariaIn,
  ariaOut,
  valueIn,
  valueOut,
  onChangeIn,
  onChangeOut,
}: {
  ariaIn: string;
  ariaOut: string;
  valueIn: number;
  valueOut: number;
  onChangeIn: (n: number) => void;
  onChangeOut: (n: number) => void;
}) {
  const cls = `${compactMonoCls} px-1.5`;
  return (
    <div className="flex items-center gap-1">
      <div className="w-[68px]">
        <input
          aria-label={ariaIn}
          type="number"
          inputMode="decimal"
          step="0.001"
          min="0"
          value={valueIn}
          onChange={(e) => onChangeIn(Number(e.target.value) || 0)}
          className={cls}
        />
      </div>
      <span aria-hidden="true" className="text-fg-faint">
        /
      </span>
      <div className="w-[68px]">
        <input
          aria-label={ariaOut}
          type="number"
          inputMode="decimal"
          step="0.001"
          min="0"
          value={valueOut}
          onChange={(e) => onChangeOut(Number(e.target.value) || 0)}
          className={cls}
        />
      </div>
    </div>
  );
}

function MobileCostPair({
  ariaIn,
  ariaOut,
  valueIn,
  valueOut,
  onChangeIn,
  onChangeOut,
}: {
  ariaIn: string;
  ariaOut: string;
  valueIn: number;
  valueOut: number;
  onChangeIn: (n: number) => void;
  onChangeOut: (n: number) => void;
}) {
  return (
    <div className="flex items-center gap-2">
      <input
        aria-label={ariaIn}
        type="number"
        inputMode="decimal"
        step="0.001"
        min="0"
        value={valueIn}
        onChange={(e) => onChangeIn(Number(e.target.value) || 0)}
        className={`${inputMonoCls} px-2.5`}
      />
      <span aria-hidden="true" className="text-fg-faint">
        /
      </span>
      <input
        aria-label={ariaOut}
        type="number"
        inputMode="decimal"
        step="0.001"
        min="0"
        value={valueOut}
        onChange={(e) => onChangeOut(Number(e.target.value) || 0)}
        className={`${inputMonoCls} px-2.5`}
      />
    </div>
  );
}

export function LlmModelMappingPanel({
  models,
  onChange,
  previewConfig,
  notify,
}: {
  models: EnrichedLlmModel[];
  onChange: Dispatch<SetStateAction<EnrichedLlmModel[]>>;
  previewConfig: PreviewConfig;
  notify: NotifyFn;
}) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [baseline, setBaseline] = useState<Record<string, string>>(() =>
    Object.fromEntries(models.map((m) => [m.id, snapshot(m)])),
  );

  // Tambah mapping baru
  const [addOpen, setAddOpen] = useState(false);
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

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return models;
    return models.filter((m) =>
      [m.displayName, m.realModel, m.provider].some((v) => (v || "").toLowerCase().includes(q)),
    );
  }, [models, search]);

  const activeCount = models.filter((m) => m.isActive).length;

  function patchModel(id: string, patch: Partial<EnrichedLlmModel>) {
    onChange((prev) => prev.map((x) => (x.id === id ? { ...x, ...patch } : x)));
  }

  function toggleExpanded(id: string) {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  }

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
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
        notify("err", data.error ?? "Gagal menambah mapping model");
        return;
      }
      const added = data.model;
      onChange((prev) =>
        isDefaultNew
          ? [...prev.map((x) => ({ ...x, isDefault: false })), added]
          : [...prev, added],
      );
      setBaseline((prev) => {
        const next = { ...prev };
        if (isDefaultNew) {
          for (const x of models) {
            if (x.isDefault) next[x.id] = snapshot({ ...x, isDefault: false });
          }
        }
        next[added.id] = snapshot(added);
        return next;
      });
      setRealModel("");
      setDisplayName("");
      setBaseUrlNew("");
      setApiKeyEnvNew("");
      setIsDefaultNew(false);
      setShowAddAdvanced(false);
      setAddOpen(false);
      setSearch("");
      notify("ok", `Mapping '${added.realModel}' → '${added.displayName}' ditambahkan.`);
    } catch {
      notify("err", "Gagal menghubungi server");
    } finally {
      setAdding(false);
    }
  }

  async function handleSave(m: EnrichedLlmModel) {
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
        notify("err", data.error ?? "Gagal menyimpan perubahan");
        return;
      }
      const saved = { ...m, ...data.model };
      onChange((prev) =>
        prev.map((x) => {
          if (x.id === m.id) return saved;
          if (data.model!.isDefault) return { ...x, isDefault: false };
          return x;
        }),
      );
      setBaseline((prev) => {
        const next = { ...prev, [m.id]: snapshot(saved) };
        if (data.model!.isDefault) {
          for (const x of models) {
            if (x.id !== m.id && x.isDefault) next[x.id] = snapshot({ ...x, isDefault: false });
          }
        }
        return next;
      });
      notify("ok", `Mapping '${saved.displayName}' disimpan.`);
    } catch {
      notify("err", "Gagal menghubungi server");
    } finally {
      setBusyId(null);
    }
  }

  async function handleSetDefault(m: EnrichedLlmModel) {
    if (m.isDefault) return;
    setBusyId(m.id);
    try {
      const res = await fetch(`/api/platform/llm-models/${m.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isDefault: true }),
      });
      const data = (await res.json()) as { ok?: boolean; model?: EnrichedLlmModel; error?: string };
      if (!res.ok || !data.model) {
        notify("err", data.error ?? "Gagal mengubah model default");
        return;
      }
      onChange((prev) =>
        prev.map((x) =>
          x.id === m.id ? { ...x, ...data.model!, isDefault: true } : { ...x, isDefault: false },
        ),
      );
      setBaseline((prev) => {
        const next = { ...prev };
        for (const x of models) {
          if (x.id === m.id) next[x.id] = snapshot({ ...x, ...data.model!, isDefault: true });
          else if (x.isDefault) next[x.id] = snapshot({ ...x, isDefault: false });
        }
        return next;
      });
      notify("ok", `'${m.displayName}' ditetapkan sebagai model default.`);
    } catch {
      notify("err", "Gagal menghubungi server");
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete(m: EnrichedLlmModel) {
    setBusyId(m.id);
    try {
      const res = await fetch(`/api/platform/llm-models/${m.id}`, { method: "DELETE" });
      if (!res.ok) {
        notify("err", "Gagal menghapus mapping");
        return;
      }
      onChange((prev) => prev.filter((x) => x.id !== m.id));
      setBaseline((prev) => {
        const next = { ...prev };
        delete next[m.id];
        return next;
      });
      setConfirmDeleteId(null);
      notify("ok", `Mapping '${m.displayName}' dihapus.`);
    } catch {
      notify("err", "Gagal menghubungi server");
    } finally {
      setBusyId(null);
    }
  }

  function renderPreview(m: EnrichedLlmModel) {
    return computePer1MPreview({
      realInputCostPer1MUsd: m.realInputCostPer1MUsd || 0,
      realOutputCostPer1MUsd: m.realOutputCostPer1MUsd || 0,
      sellInputCostPer1MUsd: previewConfig.overrideIn ?? m.inputCostPer1MUsd ?? 0,
      sellOutputCostPer1MUsd: previewConfig.overrideOut ?? m.outputCostPer1MUsd ?? 0,
      markupPercent: previewConfig.markupPercent,
      baseUsdToIdrRate: previewConfig.baseFx,
      sellUsdToIdrRate: previewConfig.sellFx,
    });
  }

  return (
    <section
      aria-labelledby="llm-mapping-title"
      className="overflow-hidden rounded-2xl border border-line bg-surface"
    >
      <div className="flex flex-col gap-3 p-5 sm:flex-row sm:items-start sm:justify-between sm:p-6">
        <div className="flex items-start gap-3">
          <span className="hidden h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent/10 text-emerald-700 sm:flex">
            <Robot size={20} weight="duotone" />
          </span>
          <div>
            <h2 id="llm-mapping-title" className={sectionTitleCls}>
              Mapping Provider &amp; Model
            </h2>
            <p className={sectionDescCls}>
              Nama model asli disembunyikan dari tenant dan diganti alias. Tarif dalam USD per 1
              juta token.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setAddOpen((v) => !v)}
          aria-expanded={addOpen}
          aria-controls="llm-add-model-form"
          className={`${btnPrimary} w-full sm:w-auto`}
        >
          {addOpen ? <X size={14} weight="bold" /> : <Plus size={14} weight="bold" />}
          {addOpen ? "Tutup" : "Tambah Model"}
        </button>
      </div>

      {addOpen && (
        <form
          id="llm-add-model-form"
          onSubmit={handleAdd}
          className="border-t border-line-soft bg-ink-2/50 p-5 sm:p-6"
        >
          <h3 className="font-display text-sm font-semibold text-fg">Model baru</h3>
          <div className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Field label="Provider">
              <select value={provider} onChange={(e) => setProvider(e.target.value)} className={selectCls}>
                {PROVIDER_OPTIONS.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Model Asli (internal)" hint="Tidak pernah ditampilkan ke tenant.">
              <input
                type="text"
                required
                value={realModel}
                onChange={(e) => setRealModel(e.target.value)}
                placeholder="cth: gemini-3.1-flash-lite"
                className={inputMonoCls}
              />
            </Field>
            <Field label="Alias Tenant">
              <input
                type="text"
                required
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="cth: Basic LLM"
                className={inputCls}
              />
            </Field>
            <label className="flex min-h-[42px] cursor-pointer items-center gap-2.5 self-end rounded-xl border border-line bg-surface px-3 text-xs font-medium text-fg transition-colors hover:border-fg-faint/40">
              <input
                type="checkbox"
                checked={isDefaultNew}
                onChange={(e) => setIsDefaultNew(e.target.checked)}
                className="h-4 w-4 accent-accent"
              />
              Jadikan model default
            </label>

            <Field label="Modal Input ($/1M)">
              <input
                type="number"
                inputMode="decimal"
                step="0.001"
                min="0"
                value={realInputCost}
                onChange={(e) => setRealInputCost(e.target.value)}
                className={inputMonoCls}
              />
            </Field>
            <Field label="Modal Output ($/1M)">
              <input
                type="number"
                inputMode="decimal"
                step="0.001"
                min="0"
                value={realOutputCost}
                onChange={(e) => setRealOutputCost(e.target.value)}
                className={inputMonoCls}
              />
            </Field>
            <Field label="Jual Input ($/1M)">
              <input
                type="number"
                inputMode="decimal"
                step="0.001"
                min="0"
                value={inputCost}
                onChange={(e) => setInputCost(e.target.value)}
                className={inputMonoCls}
              />
            </Field>
            <Field label="Jual Output ($/1M)">
              <input
                type="number"
                inputMode="decimal"
                step="0.001"
                min="0"
                value={outputCost}
                onChange={(e) => setOutputCost(e.target.value)}
                className={inputMonoCls}
              />
            </Field>
          </div>

          <div className="mt-4 border-t border-line-soft pt-3">
            <button
              type="button"
              onClick={() => setShowAddAdvanced((v) => !v)}
              aria-expanded={showAddAdvanced}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-fg-muted transition-colors hover:text-fg"
            >
              <CaretRight
                size={12}
                className={`transition-transform ${showAddAdvanced ? "rotate-90" : ""}`}
              />
              Pengaturan lanjutan (Custom URL / Env Key)
            </button>
            {showAddAdvanced && (
              <div className="mt-3 grid gap-4 sm:grid-cols-2">
                <Field label="Custom Base URL (opsional)">
                  <input
                    type="url"
                    value={baseUrlNew}
                    onChange={(e) => setBaseUrlNew(e.target.value)}
                    placeholder="cth: https://api.openai.com/v1"
                    className={inputMonoCls}
                  />
                </Field>
                <Field label="Custom API Key Env Name (opsional)">
                  <input
                    type="text"
                    value={apiKeyEnvNew}
                    onChange={(e) => setApiKeyEnvNew(e.target.value)}
                    placeholder="cth: OPENAI_API_KEY"
                    className={inputMonoCls}
                  />
                </Field>
              </div>
            )}
          </div>

          <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button type="button" onClick={() => setAddOpen(false)} className={btnSecondary}>
              Batal
            </button>
            <button type="submit" disabled={adding} className={btnPrimary}>
              {adding ? (
                <ArrowsClockwise size={14} className="animate-spin" />
              ) : (
                <Plus size={14} weight="bold" />
              )}
              {adding ? "Menambah..." : "Tambah Mapping"}
            </button>
          </div>
        </form>
      )}

      <div className="flex flex-col gap-3 border-t border-line-soft px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <div className="relative w-full sm:max-w-xs">
          <MagnifyingGlass
            size={15}
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-fg-faint"
          />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari alias, model, atau provider"
            aria-label="Cari model"
            className={`${inputCls} py-2 pl-9 sm:py-2`}
          />
        </div>
        <p className="bk-tabular text-[11px] text-fg-muted">
          {search.trim()
            ? `${filtered.length} dari ${models.length} model cocok`
            : `${models.length} model · ${activeCount} aktif`}
        </p>
      </div>

      {models.length === 0 ? (
        <div className="flex flex-col items-center gap-3 border-t border-line-soft px-6 py-12 text-center">
          <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-accent/10 text-emerald-700">
            <Robot size={24} weight="duotone" />
          </span>
          <div>
            <p className="text-sm font-semibold text-fg">Belum ada model terdaftar</p>
            <p className="mx-auto mt-1 max-w-[42ch] text-xs leading-relaxed text-fg-muted">
              Tambahkan mapping provider dan model pertama agar fitur AI bisa memakai alias yang
              aman untuk tenant.
            </p>
          </div>
          {!addOpen && (
            <button type="button" onClick={() => setAddOpen(true)} className={btnPrimary}>
              <Plus size={14} weight="bold" />
              Tambah Model
            </button>
          )}
        </div>
      ) : filtered.length === 0 ? (
        <div className="flex flex-col items-center gap-2 border-t border-line-soft px-6 py-10 text-center">
          <p className="text-sm font-semibold text-fg">Tidak ada model yang cocok</p>
          <p className="text-xs text-fg-muted">
            Tidak ada alias, model, atau provider yang mengandung &ldquo;{search.trim()}&rdquo;.
          </p>
          <button
            type="button"
            onClick={() => setSearch("")}
            className="mt-1 text-xs font-semibold text-emerald-700 underline-offset-4 hover:underline"
          >
            Hapus pencarian
          </button>
        </div>
      ) : (
        <>
          {/* Desktop / wide table */}
          <div className="hidden overflow-x-auto border-t border-line-soft xl:block">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-line bg-ink-2/70 font-mono text-[10px] uppercase tracking-wider text-fg-muted">
                <tr>
                  <th scope="col" className="px-5 py-3 lg:px-6">
                    Model &amp; Alias
                  </th>
                  <th scope="col" className="px-3 py-3">
                    Tarif $/1M
                  </th>
                  <th scope="col" className="px-3 py-3 text-right">
                    Hasil (Rp/1M)
                  </th>
                  <th scope="col" className="px-3 py-3 text-center">
                    Aktif
                  </th>
                  <th scope="col" className="px-5 py-3 text-right lg:px-6">
                    Aksi
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line-soft">
                {filtered.map((m) => {
                  const isExpanded = Boolean(expandedIds[m.id]);
                  const busy = busyId === m.id;
                  const dirty = baseline[m.id] !== snapshot(m);
                  const confirming = confirmDeleteId === m.id;
                  const missingRealCost =
                    (m.realInputCostPer1MUsd || 0) === 0 && (m.realOutputCostPer1MUsd || 0) === 0;
                  const preview = renderPreview(m);
                  const overrideActive =
                    previewConfig.overrideIn !== null || previewConfig.overrideOut !== null;

                  return (
                    <Fragment key={m.id}>
                      <tr
                        className={`align-top transition-colors hover:bg-ink-2/40 ${
                          dirty ? "bg-amber-50/30" : ""
                        }`}
                      >
                        <td className="px-5 py-4 lg:px-6">
                          <div className="min-w-[220px] max-w-[340px] space-y-2">
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleSetDefault(m)}
                                title={m.isDefault ? "Model default" : "Jadikan model default"}
                                aria-label={
                                  m.isDefault
                                    ? `${m.displayName} adalah model default`
                                    : `Jadikan ${m.displayName} model default`
                                }
                                aria-pressed={m.isDefault}
                                className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 disabled:opacity-50 ${
                                  m.isDefault
                                    ? "border-amber-200 bg-amber-50 text-amber-500"
                                    : "border-line bg-surface text-fg-faint hover:border-amber-200 hover:bg-amber-50 hover:text-amber-500"
                                }`}
                              >
                                <Star size={15} weight={m.isDefault ? "fill" : "regular"} />
                              </button>
                              <input
                                aria-label="Alias tenant"
                                type="text"
                                value={m.displayName}
                                onChange={(e) => patchModel(m.id, { displayName: e.target.value })}
                                placeholder="Alias tenant"
                                className={`${compactInputCls} font-semibold`}
                              />
                            </div>
                            <input
                              aria-label="Model asli"
                              type="text"
                              value={m.realModel}
                              onChange={(e) => patchModel(m.id, { realModel: e.target.value })}
                              placeholder="model-asli"
                              className={compactMonoCls}
                            />
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
                              <select
                                aria-label="Provider"
                                value={m.provider}
                                onChange={(e) => patchModel(m.id, { provider: e.target.value })}
                                className={`${compactInputCls} w-[104px] pr-6`}
                              >
                                {PROVIDER_OPTIONS.map((p) => (
                                  <option key={p} value={p}>
                                    {p}
                                  </option>
                                ))}
                              </select>
                              {m.apiKeyConfigured !== undefined && (
                                <KeyBadge ok={m.apiKeyConfigured} env={m.apiKeyEnvName} />
                              )}
                              <button
                                type="button"
                                onClick={() => toggleExpanded(m.id)}
                                aria-expanded={isExpanded}
                                className="inline-flex items-center gap-1 text-[10px] font-medium text-fg-muted transition-colors hover:text-fg"
                              >
                                <Key size={11} />
                                URL / Env Key
                                <CaretRight
                                  size={10}
                                  className={`transition-transform ${isExpanded ? "rotate-90" : ""}`}
                                />
                              </button>
                              {dirty && (
                                <span className="inline-flex items-center gap-1 text-[10px] font-medium text-amber-800">
                                  <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
                                  Belum disimpan
                                </span>
                              )}
                            </div>
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-3 py-4">
                          <div className="space-y-2">
                            <div className="flex items-center gap-2">
                              <span className="w-9 shrink-0 text-[10px] font-semibold uppercase tracking-wider text-fg-faint">
                                Modal
                              </span>
                              <CostPair
                                ariaIn="Modal input per 1M USD"
                                ariaOut="Modal output per 1M USD"
                                valueIn={m.realInputCostPer1MUsd}
                                valueOut={m.realOutputCostPer1MUsd}
                                onChangeIn={(n) => patchModel(m.id, { realInputCostPer1MUsd: n })}
                                onChangeOut={(n) => patchModel(m.id, { realOutputCostPer1MUsd: n })}
                              />
                            </div>
                            <div className="flex items-center gap-2">
                              <span className="w-9 shrink-0 text-[10px] font-semibold uppercase tracking-wider text-fg-faint">
                                Jual
                              </span>
                              <CostPair
                                ariaIn="Harga jual input per 1M USD"
                                ariaOut="Harga jual output per 1M USD"
                                valueIn={m.inputCostPer1MUsd}
                                valueOut={m.outputCostPer1MUsd}
                                onChangeIn={(n) => patchModel(m.id, { inputCostPer1MUsd: n })}
                                onChangeOut={(n) => patchModel(m.id, { outputCostPer1MUsd: n })}
                              />
                            </div>
                          </div>
                          {missingRealCost && (
                            <p className="mt-1.5 inline-flex items-center gap-1 text-[10px] font-medium text-amber-800">
                              <WarningCircle size={11} />
                              Modal belum diisi
                            </p>
                          )}
                          {overrideActive && (
                            <p className="mt-1.5 text-[10px] text-fg-faint">Override global aktif</p>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-3 py-4 text-right">
                          <div className="bk-tabular inline-flex flex-col items-end gap-2.5 font-mono text-[11px]">
                            <div className="text-fg">
                              <div className="font-sans text-[10px] font-semibold uppercase tracking-wider text-fg-faint">
                                Jual Net
                              </div>
                              <div>
                                <span className="text-fg-faint">In</span>{" "}
                                <span className="font-medium">{fmtRp(preview.sellInputIdr)}</span>
                              </div>
                              <div>
                                <span className="text-fg-faint">Out</span>{" "}
                                <span className="font-medium">{fmtRp(preview.sellOutputIdr)}</span>
                              </div>
                            </div>
                            <div className="text-emerald-700">
                              <div className="font-sans text-[10px] font-semibold uppercase tracking-wider text-emerald-700">
                                Profit
                              </div>
                              <div className="font-semibold">In {fmtRp(preview.profitInputIdr)}</div>
                              <div>Out {fmtRp(preview.profitOutputIdr)}</div>
                            </div>
                          </div>
                        </td>
                        <td className="px-3 py-4 text-center">
                          <Switch
                            size="sm"
                            checked={m.isActive}
                            onChange={(next) => patchModel(m.id, { isActive: next })}
                            label={`Aktifkan ${m.displayName}`}
                          />
                        </td>
                        <td className="whitespace-nowrap px-5 py-4 text-right lg:px-6">
                          {confirming ? (
                            <div className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 p-0.5 pl-2.5">
                              <span className="text-[10px] font-medium text-rose-700">Hapus?</span>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleDelete(m)}
                                className="rounded-full bg-rose-600 px-2.5 py-1 text-[10px] font-semibold text-white transition hover:bg-rose-700 disabled:opacity-50"
                              >
                                Ya
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="rounded-full px-2 py-1 text-[10px] font-semibold text-fg-muted transition hover:text-fg"
                              >
                                Batal
                              </button>
                            </div>
                          ) : (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleSave(m)}
                                className="inline-flex items-center gap-1 rounded-full bg-accent px-3 py-1.5 text-[11px] font-semibold text-accent-ink transition hover:bg-accent-bright active:scale-[0.97] disabled:opacity-50"
                              >
                                {busy ? (
                                  <ArrowsClockwise size={12} className="animate-spin" />
                                ) : (
                                  <Check size={12} weight="bold" />
                                )}
                                Simpan
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => setConfirmDeleteId(m.id)}
                                aria-label={`Hapus ${m.displayName}`}
                                title="Hapus mapping"
                                className={iconBtn}
                              >
                                <Trash size={14} />
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                      {isExpanded && (
                        <tr className="bg-ink-2/50">
                          <td colSpan={5} className="px-5 py-4 lg:px-6">
                            <div className="grid gap-4 md:grid-cols-2">
                              <Field label="Custom Base URL">
                                <input
                                  type="url"
                                  value={m.baseUrl ?? ""}
                                  onChange={(e) => patchModel(m.id, { baseUrl: e.target.value })}
                                  placeholder="Default provider"
                                  className={compactMonoCls}
                                />
                              </Field>
                              <Field label="Custom API Key Env Name">
                                <input
                                  type="text"
                                  value={m.apiKeyEnv ?? ""}
                                  onChange={(e) => patchModel(m.id, { apiKeyEnv: e.target.value })}
                                  placeholder="Default provider"
                                  className={compactMonoCls}
                                />
                              </Field>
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

          {/* Mobile & tablet cards */}
          <ul className="divide-y divide-line-soft border-t border-line-soft xl:hidden">
            {filtered.map((m) => {
              const isExpanded = Boolean(expandedIds[m.id]);
              const busy = busyId === m.id;
              const dirty = baseline[m.id] !== snapshot(m);
              const confirming = confirmDeleteId === m.id;
              const missingRealCost =
                (m.realInputCostPer1MUsd || 0) === 0 && (m.realOutputCostPer1MUsd || 0) === 0;
              const preview = renderPreview(m);

              return (
                <li key={m.id} className={`space-y-4 p-5 sm:p-6 ${dirty ? "bg-amber-50/30" : ""}`}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-start gap-2.5">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleSetDefault(m)}
                        title={m.isDefault ? "Model default" : "Jadikan model default"}
                        aria-label={
                          m.isDefault
                            ? `${m.displayName} adalah model default`
                            : `Jadikan ${m.displayName} model default`
                        }
                        aria-pressed={m.isDefault}
                        className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 disabled:opacity-50 ${
                          m.isDefault
                            ? "border-amber-200 bg-amber-50 text-amber-500"
                            : "border-line bg-surface text-fg-faint hover:border-amber-200 hover:bg-amber-50 hover:text-amber-500"
                        }`}
                      >
                        <Star size={15} weight={m.isDefault ? "fill" : "regular"} />
                      </button>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="truncate text-sm font-semibold text-fg">
                            {m.displayName || "Tanpa alias"}
                          </p>
                          {m.isDefault && (
                            <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                              Default
                            </span>
                          )}
                          {dirty && (
                            <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                              Belum disimpan
                            </span>
                          )}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
                          <span className="break-all font-mono text-[11px] text-fg-muted">
                            {m.realModel || "model-asli"}
                          </span>
                          <span className="rounded-full border border-line bg-ink-2 px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider text-fg-muted">
                            {m.provider}
                          </span>
                          {m.apiKeyConfigured !== undefined && (
                            <KeyBadge ok={m.apiKeyConfigured} env={m.apiKeyEnvName} />
                          )}
                        </div>
                      </div>
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1">
                      <span className="text-[10px] font-medium text-fg-muted">Aktif</span>
                      <Switch
                        size="sm"
                        checked={m.isActive}
                        onChange={(next) => patchModel(m.id, { isActive: next })}
                        label={`Aktifkan ${m.displayName}`}
                      />
                    </div>
                  </div>

                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field label="Alias Tenant">
                      <input
                        aria-label="Alias tenant"
                        type="text"
                        value={m.displayName}
                        onChange={(e) => patchModel(m.id, { displayName: e.target.value })}
                        placeholder="cth: Basic LLM"
                        className={inputCls}
                      />
                    </Field>
                    <Field label="Model Asli (internal)" hint="Tidak pernah ditampilkan ke tenant.">
                      <input
                        aria-label="Model asli"
                        type="text"
                        value={m.realModel}
                        onChange={(e) => patchModel(m.id, { realModel: e.target.value })}
                        placeholder="cth: gemini-3.1-flash-lite"
                        className={inputMonoCls}
                      />
                    </Field>
                    <Field label="Provider">
                      <select
                        aria-label="Provider"
                        value={m.provider}
                        onChange={(e) => patchModel(m.id, { provider: e.target.value })}
                        className={selectCls}
                      >
                        {PROVIDER_OPTIONS.map((p) => (
                          <option key={p} value={p}>
                            {p}
                          </option>
                        ))}
                      </select>
                    </Field>
                    <Field
                      label="Modal ($/1M)"
                      hint={missingRealCost ? "Modal belum diisi. Profit tidak bisa dihitung akurat." : undefined}
                    >
                      <MobileCostPair
                        ariaIn="Modal input per 1M USD"
                        ariaOut="Modal output per 1M USD"
                        valueIn={m.realInputCostPer1MUsd}
                        valueOut={m.realOutputCostPer1MUsd}
                        onChangeIn={(n) => patchModel(m.id, { realInputCostPer1MUsd: n })}
                        onChangeOut={(n) => patchModel(m.id, { realOutputCostPer1MUsd: n })}
                      />
                    </Field>
                    <Field
                      label="Jual ($/1M)"
                      hint={
                        previewConfig.overrideIn !== null || previewConfig.overrideOut !== null
                          ? "Override global sedang aktif dan menggantikan tarif ini."
                          : undefined
                      }
                    >
                      <MobileCostPair
                        ariaIn="Harga jual input per 1M USD"
                        ariaOut="Harga jual output per 1M USD"
                        valueIn={m.inputCostPer1MUsd}
                        valueOut={m.outputCostPer1MUsd}
                        onChangeIn={(n) => patchModel(m.id, { inputCostPer1MUsd: n })}
                        onChangeOut={(n) => patchModel(m.id, { outputCostPer1MUsd: n })}
                      />
                    </Field>
                    <div className="flex items-end">
                      <button
                        type="button"
                        onClick={() => toggleExpanded(m.id)}
                        aria-expanded={isExpanded}
                        className={`${btnSecondary} w-full`}
                      >
                        <Key size={14} />
                        {isExpanded ? "Tutup URL / Env Key" : "URL / Env Key"}
                        <CaretRight
                          size={12}
                          className={`transition-transform ${isExpanded ? "rotate-90" : ""}`}
                        />
                      </button>
                    </div>
                  </div>

                  {isExpanded && (
                    <div className="grid gap-4 border-t border-line-soft pt-4 sm:grid-cols-2">
                      <Field label="Custom Base URL">
                        <input
                          type="url"
                          value={m.baseUrl ?? ""}
                          onChange={(e) => patchModel(m.id, { baseUrl: e.target.value })}
                          placeholder="Default provider"
                          className={inputMonoCls}
                        />
                      </Field>
                      <Field label="Custom API Key Env Name">
                        <input
                          type="text"
                          value={m.apiKeyEnv ?? ""}
                          onChange={(e) => patchModel(m.id, { apiKeyEnv: e.target.value })}
                          placeholder="Default provider"
                          className={inputMonoCls}
                        />
                      </Field>
                    </div>
                  )}

                  <dl className="grid grid-cols-2 gap-4 border-t border-line-soft pt-4">
                    <div>
                      <dt className="text-[10px] font-semibold uppercase tracking-wider text-fg-faint">
                        Jual Net /1M
                      </dt>
                      <dd className="bk-tabular mt-1 space-y-0.5 font-mono text-xs text-fg">
                        <div>
                          <span className="text-fg-faint">In</span> {fmtRp(preview.sellInputIdr)}
                        </div>
                        <div>
                          <span className="text-fg-faint">Out</span> {fmtRp(preview.sellOutputIdr)}
                        </div>
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[10px] font-semibold uppercase tracking-wider text-emerald-700">
                        Estimasi Profit /1M
                      </dt>
                      <dd className="bk-tabular mt-1 space-y-0.5 font-mono text-xs font-semibold text-emerald-700">
                        <div>In {fmtRp(preview.profitInputIdr)}</div>
                        <div>Out {fmtRp(preview.profitOutputIdr)}</div>
                      </dd>
                      <dd className="bk-tabular mt-1 text-[10px] text-fg-muted">
                        Margin In {preview.inputMarginPercent}% · Out {preview.outputMarginPercent}%
                      </dd>
                    </div>
                  </dl>

                  <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line-soft pt-4">
                    {confirming ? (
                      <>
                        <p className="mr-auto text-xs font-medium text-rose-700">
                          Hapus mapping &ldquo;{m.displayName}&rdquo;?
                        </p>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className={btnSecondary}
                        >
                          Batal
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleDelete(m)}
                          className="inline-flex items-center justify-center gap-1.5 rounded-full bg-rose-600 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-rose-700 active:scale-[0.97] disabled:opacity-50 sm:py-2"
                        >
                          {busy && <ArrowsClockwise size={13} className="animate-spin" />}
                          Ya, hapus
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setConfirmDeleteId(m.id)}
                          aria-label={`Hapus ${m.displayName}`}
                          className="inline-flex items-center justify-center gap-1.5 rounded-full border border-line bg-surface px-4 py-2.5 text-xs font-semibold text-fg-muted transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600 active:scale-[0.97] disabled:opacity-50 sm:py-2"
                        >
                          <Trash size={13} />
                          Hapus
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleSave(m)}
                          className={`${btnPrimary} flex-1 sm:flex-none`}
                        >
                          {busy ? (
                            <ArrowsClockwise size={14} className="animate-spin" />
                          ) : (
                            <Check size={14} weight="bold" />
                          )}
                          Simpan
                        </button>
                      </>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}
      <p className="border-t border-line-soft px-5 py-3 text-[11px] leading-relaxed text-fg-faint sm:px-6">
        Jual Net = tarif jual × (1 + markup) × kurs jual. Profit = Jual Net − modal × kurs modal.
      </p>
    </section>
  );
}
