"use client";

import { useCallback, useMemo, useState, type Dispatch, type SetStateAction } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  ArrowsClockwise,
  CaretRight,
  Check,
  Key,
  Plus,
  Robot,
  Star,
  Trash,
  WarningCircle,
  X,
} from "@phosphor-icons/react";
import {
  DataTable,
  DataTableColumnHeader,
  DataTableRowActions,
  type DataTableColumnDef,
} from "@/components/data-table";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { HoldToDeleteButton } from "@/components/ui/HoldToDeleteButton";
import { Dialog } from "@/components/ui/Dialog";
import {
  Checkbox,
  Field,
  Switch,
  btnPrimary,
  btnSecondary,
  compactInputCls,
  compactMonoCls,
  inputCls,
  inputMonoCls,
  sectionDescCls,
  sectionTitleCls,
  selectCls,
} from "@/components/ui/controls";
import { computePer1MPreview } from "@/lib/ai/pricingCalc";
import {
  AI_FEATURE_META,
  DEFAULT_TEXT_AI_FEATURES,
  parseAllowedFeatures,
  type AiFeatureGroup,
  type AiFeatureKey,
} from "@/lib/ai/modelAliases";
import { formatRupiah } from "@/lib/format";
import type { EnrichedLlmModel, NotifyFn, PreviewConfig } from "./types";

const PROVIDER_OPTIONS = ["google", "openai", "anthropic", "deepseek", "groq", "custom"];
const FEATURE_GROUPS: readonly AiFeatureGroup[] = ["Chat & Bot", "Generator", "Analitik & QA", "OCR"];
const fmtRp = (n: number) => formatRupiah(n || 0);

function getModelFeatures(m: EnrichedLlmModel): AiFeatureKey[] {
  return parseAllowedFeatures(m.allowedFeatures ?? m.allowedFeaturesJson);
}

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
    [...getModelFeatures(m)].sort(),
    m.isActive,
  ]);
}

function FeatureScopeChecklist({
  selected,
  onChange,
  lockAutoReply = false,
}: {
  selected: AiFeatureKey[];
  onChange: (next: AiFeatureKey[]) => void;
  lockAutoReply?: boolean;
}) {
  const selectedSet = useMemo(() => new Set(selected), [selected]);

  const toggle = (key: AiFeatureKey) => {
    if (lockAutoReply && key === "auto_reply") return;
    if (selectedSet.has(key)) {
      const next = selected.filter((k) => k !== key);
      if (next.length === 0) return;
      onChange(next);
    } else {
      onChange([...selected, key]);
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-semibold text-fg">
          Digunakan untuk ({selected.length}/{AI_FEATURE_META.length} fitur AI)
        </p>
        <div className="flex items-center gap-2 text-[11px]">
          <button
            type="button"
            onClick={() => onChange(AI_FEATURE_META.map((f) => f.key))}
            className="font-medium text-emerald-700 hover:underline"
          >
            Pilih semua
          </button>
          <span className="text-fg-faint">·</span>
          <button
            type="button"
            onClick={() => onChange([...DEFAULT_TEXT_AI_FEATURES])}
            className="font-medium text-fg-muted hover:text-fg hover:underline"
          >
            Default teks
          </button>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        {FEATURE_GROUPS.map((group) => {
          const items = AI_FEATURE_META.filter((f) => f.group === group);
          return (
            <div key={group} className="rounded-xl border border-line-soft bg-surface p-3">
              <p className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-fg-faint">
                {group}
              </p>
              <div className="space-y-1.5">
                {items.map((item) => {
                  const checked = selectedSet.has(item.key);
                  const locked = lockAutoReply && item.key === "auto_reply";
                  return (
                    <label
                      key={item.key}
                      title={
                        locked
                          ? "Model default wajib mengizinkan Auto Reply WA / Livechat."
                          : item.hint
                      }
                      className={`flex items-start gap-2 rounded-lg px-1.5 py-1 text-xs transition-colors ${
                        locked ? "cursor-not-allowed opacity-75" : "cursor-pointer hover:bg-ink-2/60"
                      }`}
                    >
                      <Checkbox
                        checked={checked}
                        disabled={locked}
                        onChange={() => toggle(item.key)}
                      />
                      <span className="min-w-0 leading-snug">
                        <span className="block font-medium text-fg">{item.label}</span>
                        {item.hint && (
                          <span className="block text-[10px] text-fg-faint">{item.hint}</span>
                        )}
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function FeatureSummaryBadges({
  features,
  onClick,
}: {
  features: AiFeatureKey[];
  onClick: () => void;
}) {
  const metaByKey = useMemo(
    () => new Map(AI_FEATURE_META.map((f) => [f.key, f])),
    [],
  );
  const selectedSet = useMemo(() => new Set(features), [features]);
  const labels = features.map((k) => metaByKey.get(k)?.shortLabel ?? k);
  const missing = AI_FEATURE_META.filter((f) => !selectedSet.has(f.key));
  const tooltip = labels.join(", ");

  return (
    <button
      type="button"
      onClick={onClick}
      title={`Ubah fitur AI: ${tooltip}`}
      className="group flex max-w-[260px] flex-wrap items-center gap-1 rounded-lg text-left transition hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
    >
      {features.length === AI_FEATURE_META.length ? (
        <Badge tone="success">Semua ({AI_FEATURE_META.length})</Badge>
      ) : missing.length > 0 && missing.length <= 2 ? (
        <>
          <Badge tone="neutral">
            {features.length}/{AI_FEATURE_META.length} fitur
          </Badge>
          <span className="text-[10px] text-fg-faint transition-colors group-hover:text-fg-muted">
            kec. {missing.map((m) => m.shortLabel).join(", ")}
          </span>
        </>
      ) : (
        <>
          {features.slice(0, 3).map((k) => (
            <Badge key={k} tone="accent">
              {metaByKey.get(k)?.shortLabel ?? k}
            </Badge>
          ))}
          {features.length > 3 && (
            <Badge tone="neutral">+{features.length - 3}</Badge>
          )}
        </>
      )}
    </button>
  );
}

function KeyBadge({ ok, env }: { ok: boolean; env?: string }) {
  return (
    <span title={env || undefined} className="inline-flex">
      <Badge tone={ok ? "success" : "warning"}>
        {ok ? "Key siap" : "Key belum diset"}
      </Badge>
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
  const [advancedModelId, setAdvancedModelId] = useState<string | null>(null);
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
  const [allowedFeaturesNew, setAllowedFeaturesNew] = useState<AiFeatureKey[]>([
    ...DEFAULT_TEXT_AI_FEATURES,
  ]);
  const [baseUrlNew, setBaseUrlNew] = useState("");
  const [apiKeyEnvNew, setApiKeyEnvNew] = useState("");
  const [showAddAdvanced, setShowAddAdvanced] = useState(false);
  const [adding, setAdding] = useState(false);

  const advancedModel = useMemo(
    () => (advancedModelId ? models.find((m) => m.id === advancedModelId) ?? null : null),
    [advancedModelId, models],
  );

  const patchModel = useCallback(
    (id: string, patch: Partial<EnrichedLlmModel>) => {
      onChange((prev) => prev.map((x) => (x.id === id ? { ...x, ...patch } : x)));
    },
    [onChange],
  );

  const renderPreview = useCallback(
    (m: EnrichedLlmModel) =>
      computePer1MPreview({
        realInputCostPer1MUsd: m.realInputCostPer1MUsd || 0,
        realOutputCostPer1MUsd: m.realOutputCostPer1MUsd || 0,
        sellInputCostPer1MUsd: previewConfig.overrideIn ?? m.inputCostPer1MUsd ?? 0,
        sellOutputCostPer1MUsd: previewConfig.overrideOut ?? m.outputCostPer1MUsd ?? 0,
        markupPercent: previewConfig.markupPercent,
        baseUsdToIdrRate: previewConfig.baseFx,
        sellUsdToIdrRate: previewConfig.sellFx,
      }),
    [previewConfig],
  );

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
          allowedFeatures: isDefaultNew
            ? Array.from(new Set<AiFeatureKey>(["auto_reply", ...allowedFeaturesNew]))
            : allowedFeaturesNew,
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
      setAllowedFeaturesNew([...DEFAULT_TEXT_AI_FEATURES]);
      setShowAddAdvanced(false);
      setAddOpen(false);
      notify("ok", `Mapping '${added.realModel}' → '${added.displayName}' ditambahkan.`);
    } catch {
      notify("err", "Gagal menghubungi server");
    } finally {
      setAdding(false);
    }
  }

  const handleSave = useCallback(
    async (m: EnrichedLlmModel) => {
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
            allowedFeatures: getModelFeatures(m),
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
    },
    [models, notify, onChange],
  );

  const handleSetDefault = useCallback(
    async (m: EnrichedLlmModel) => {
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
    },
    [models, notify, onChange],
  );

  const handleDelete = useCallback(
    async (m: EnrichedLlmModel) => {
      setBusyId(m.id);
      try {
        const res = await fetch(`/api/platform/llm-models/${m.id}`, { method: "DELETE" });
        if (!res.ok) {
          throw new Error("Gagal menghapus mapping");
        }
        onChange((prev) => prev.filter((x) => x.id !== m.id));
        setBaseline((prev) => {
          const next = { ...prev };
          delete next[m.id];
          return next;
        });
        notify("ok", `Mapping '${m.displayName}' dihapus.`);
      } finally {
        setBusyId(null);
      }
    },
    [notify, onChange],
  );

  const overrideActive = previewConfig.overrideIn !== null || previewConfig.overrideOut !== null;
  const dirtyCount = useMemo(
    () => models.filter((m) => baseline[m.id] !== snapshot(m)).length,
    [baseline, models],
  );

  const columns = useMemo<DataTableColumnDef<EnrichedLlmModel>[]>(
    () => [
      {
        id: "model",
        accessorFn: (m) => `${m.displayName} ${m.realModel} ${m.provider}`,
        header: ({ column }) => <DataTableColumnHeader column={column} title="Model & Alias" />,
        cell: ({ row }) => {
          const m = row.original;
          const busy = busyId === m.id;
          const dirty = baseline[m.id] !== snapshot(m);
          return (
            <div className="min-w-[260px] max-w-[380px] space-y-2">
              <div className="flex items-center gap-1.5">
                <motion.button
                  whileTap={{ scale: 0.88 }}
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
                      ? "border-amber-200 bg-amber-50 text-amber-700 shadow-xs"
                      : "border-line bg-surface text-fg-faint hover:border-amber-200 hover:bg-amber-50 hover:text-amber-700"
                  }`}
                >
                  <Star size={15} weight={m.isDefault ? "fill" : "regular"} />
                </motion.button>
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
                <div className="w-[108px] shrink-0">
                  <select
                    aria-label="Provider"
                    value={m.provider}
                    onChange={(e) => patchModel(m.id, { provider: e.target.value })}
                    className={`${compactInputCls} pr-6`}
                  >
                    {PROVIDER_OPTIONS.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                </div>
                {m.apiKeyConfigured !== undefined && (
                  <KeyBadge ok={m.apiKeyConfigured} env={m.apiKeyEnvName} />
                )}
                <button
                  type="button"
                  onClick={() => setAdvancedModelId(m.id)}
                  className="inline-flex items-center gap-1 text-[10px] font-medium text-fg-muted transition-colors hover:text-fg"
                >
                  <Key size={11} />
                  URL / Env Key
                </button>
                {dirty && (
                  <motion.span
                    initial={{ opacity: 0, scale: 0.9 }}
                    animate={{ opacity: 1, scale: 1 }}
                    transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                    className="inline-flex"
                  >
                    <Badge tone="warning">Belum disimpan</Badge>
                  </motion.span>
                )}
              </div>
            </div>
          );
        },
        meta: {
          exportHeader: "Alias Tenant",
          exportValue: (m) => m.displayName,
        },
      },
      {
        id: "providerExport",
        accessorKey: "provider",
        header: "Provider",
        cell: ({ row }) => (
          <span className="font-mono text-[11px] uppercase text-fg-muted">
            {row.original.provider}
          </span>
        ),
        meta: {
          exportOnly: true,
          exportHeader: "Provider",
          exportValue: (m) => m.provider,
        },
      },
      {
        id: "realModelExport",
        accessorKey: "realModel",
        header: "Model Asli",
        cell: ({ row }) => (
          <span className="font-mono text-[11px] text-fg-muted">{row.original.realModel}</span>
        ),
        meta: {
          exportOnly: true,
          exportHeader: "Model Asli",
          exportValue: (m) => m.realModel,
        },
      },
      {
        id: "rates",
        accessorFn: (m) => m.inputCostPer1MUsd,
        header: "Tarif $/1M",
        enableSorting: false,
        cell: ({ row }) => {
          const m = row.original;
          const missingRealCost =
            (m.realInputCostPer1MUsd || 0) === 0 && (m.realOutputCostPer1MUsd || 0) === 0;
          return (
            <div className="whitespace-nowrap">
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
            </div>
          );
        },
        meta: {
          exportHeader: "Modal/Jual ($/1M)",
          exportValue: (m) =>
            `Modal ${m.realInputCostPer1MUsd}/${m.realOutputCostPer1MUsd} | Jual ${m.inputCostPer1MUsd}/${m.outputCostPer1MUsd}`,
        },
      },
      {
        id: "preview",
        accessorFn: (m) => renderPreview(m).profitInputIdr,
        header: "Hasil (Rp/1M)",
        enableSorting: false,
        meta: {
          align: "right",
          numeric: true,
          exportHeader: "Profit Net In/Out (Rp/1M)",
          exportValue: (m) => {
            const p = renderPreview(m);
            return `In ${Math.round(p.profitInputIdr)} / Out ${Math.round(p.profitOutputIdr)}`;
          },
        },
        cell: ({ row }) => {
          const preview = renderPreview(row.original);
          return (
            <div className="bk-tabular inline-flex flex-col items-end gap-1.5 whitespace-nowrap font-mono text-[11px]">
              <div className="grid grid-cols-2 gap-x-4 text-right">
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
                  <div className="font-semibold">Out {fmtRp(preview.profitOutputIdr)}</div>
                </div>
              </div>
              <span className="rounded-full bg-emerald-50 px-2 py-0.5 font-sans text-[10px] font-medium text-emerald-800">
                Margin In {preview.inputMarginPercent}% · Out {preview.outputMarginPercent}%
              </span>
            </div>
          );
        },
      },
      {
        id: "features",
        accessorFn: (m) => getModelFeatures(m).length,
        header: "Fitur AI",
        meta: {
          exportHeader: "Fitur AI",
          exportValue: (m) => getModelFeatures(m).join(", "),
        },
        cell: ({ row }) => {
          const m = row.original;
          return (
            <FeatureSummaryBadges
              features={getModelFeatures(m)}
              onClick={() => setAdvancedModelId(m.id)}
            />
          );
        },
      },
      {
        accessorKey: "isActive",
        header: "Aktif",
        meta: {
          align: "center",
          exportHeader: "Aktif",
          exportValue: (m) => (m.isActive ? "Ya" : "Tidak"),
        },
        cell: ({ row }) => {
          const m = row.original;
          return (
            <Switch
              size="sm"
              checked={m.isActive}
              onChange={(next) => patchModel(m.id, { isActive: next })}
              label={`Aktifkan ${m.displayName}`}
            />
          );
        },
      },
      {
        id: "actions",
        header: "Aksi",
        enableSorting: false,
        enableHiding: false,
        meta: { align: "right", exportable: false },
        cell: ({ row }) => {
          const m = row.original;
          const busy = busyId === m.id;
          return (
            <DataTableRowActions
              actions={[
                {
                  label: "Simpan",
                  ariaLabel: `Simpan mapping ${m.displayName}`,
                  icon: <Check size={15} weight="bold" aria-hidden="true" />,
                  tone: "accent",
                  loading: busy,
                  onClick: () => void handleSave(m),
                },
                {
                  label: "Hapus mapping",
                  ariaLabel: `Hapus mapping ${m.displayName}`,
                  icon: <Trash size={15} aria-hidden="true" />,
                  tone: "danger",
                  holdToConfirm: true,
                  overflowOnly: true,
                  disabled: busy,
                  onClick: () => handleDelete(m),
                },
              ]}
            />
          );
        },
      },
    ],
    [baseline, busyId, handleDelete, handleSave, handleSetDefault, overrideActive, patchModel, renderPreview],
  );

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
            <div className="flex flex-wrap items-center gap-2">
              <h2 id="llm-mapping-title" className={sectionTitleCls}>
                Mapping Provider &amp; Model
              </h2>
              <AnimatePresence>
                {dirtyCount > 0 && (
                  <motion.span
                    initial={{ opacity: 0, scale: 0.9 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.9 }}
                    transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                    className="inline-flex"
                  >
                    <Badge tone="warning">{dirtyCount} belum disimpan</Badge>
                  </motion.span>
                )}
              </AnimatePresence>
            </div>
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

      <AnimatePresence initial={false}>
        {addOpen && (
          <motion.form
            key="llm-add-model-form"
            id="llm-add-model-form"
            onSubmit={handleAdd}
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
            className="overflow-hidden border-t border-line-soft bg-ink-2/50"
          >
            <div className="p-5 sm:p-6">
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
                  <Checkbox
                    checked={isDefaultNew}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setIsDefaultNew(checked);
                      if (checked) {
                        setAllowedFeaturesNew((prev) =>
                          prev.includes("auto_reply") ? prev : ["auto_reply", ...prev],
                        );
                      }
                    }}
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

              <div className="mt-4 border-t border-line-soft pt-4">
                <FeatureScopeChecklist
                  selected={allowedFeaturesNew}
                  onChange={setAllowedFeaturesNew}
                  lockAutoReply={isDefaultNew}
                />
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
                    className={`transition-transform duration-200 ${showAddAdvanced ? "rotate-90" : ""}`}
                  />
                  Pengaturan lanjutan (Custom URL / Env Key)
                </button>
                <AnimatePresence initial={false}>
                  {showAddAdvanced && (
                    <motion.div
                      key="add-advanced-fields"
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: "auto" }}
                      exit={{ opacity: 0, height: 0 }}
                      transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
                      className="overflow-hidden"
                    >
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
                    </motion.div>
                  )}
                </AnimatePresence>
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
            </div>
          </motion.form>
        )}
      </AnimatePresence>

      <div className="border-t border-line-soft p-5 sm:p-6">
        <DataTable
          tableId="platform-llm-mappings"
          mode="client"
          data={models}
          columns={columns}
          getRowId={(m) => m.id}
          exportFilename="platform-llm-mappings"
          exportSheetName="Mapping Model"
          searchPlaceholder="Cari alias, model, atau provider..."
          rowClassName={(m) =>
            baseline[m.id] !== snapshot(m)
              ? "bg-amber-50/45 hover:bg-amber-50/75"
              : undefined
          }
          emptyTitle="Belum ada model terdaftar"
          emptyDescription="Tambahkan mapping provider dan model pertama agar fitur AI bisa memakai alias yang aman untuk tenant."
          emptyAction={
            !addOpen ? (
              <Button size="sm" onClick={() => setAddOpen(true)}>
                <Plus size={14} weight="bold" />
                Tambah Model
              </Button>
            ) : undefined
          }
          renderMobileCard={(m) => {
            const busy = busyId === m.id;
            const dirty = baseline[m.id] !== snapshot(m);
            const missingRealCost =
              (m.realInputCostPer1MUsd || 0) === 0 && (m.realOutputCostPer1MUsd || 0) === 0;
            const preview = renderPreview(m);
            return (
              <div className="space-y-4">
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
                      className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border transition disabled:opacity-50 ${
                        m.isDefault
                          ? "border-amber-200 bg-amber-50 text-amber-700"
                          : "border-line bg-surface text-fg-faint hover:border-amber-200 hover:bg-amber-50 hover:text-amber-700"
                      }`}
                    >
                      <Star size={15} weight={m.isDefault ? "fill" : "regular"} />
                    </button>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p className="truncate text-sm font-semibold text-fg">
                          {m.displayName || "Tanpa alias"}
                        </p>
                        {m.isDefault && <Badge tone="warning">Default</Badge>}
                        {dirty && <Badge tone="warning">Belum disimpan</Badge>}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span className="break-all font-mono text-[11px] text-fg-muted">
                          {m.realModel || "model-asli"}
                        </span>
                        <Badge tone="neutral">{m.provider}</Badge>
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

                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Alias Tenant">
                    <input
                      aria-label="Alias tenant"
                      type="text"
                      value={m.displayName}
                      onChange={(e) => patchModel(m.id, { displayName: e.target.value })}
                      className={inputCls}
                    />
                  </Field>
                  <Field label="Model Asli (internal)">
                    <input
                      aria-label="Model asli"
                      type="text"
                      value={m.realModel}
                      onChange={(e) => patchModel(m.id, { realModel: e.target.value })}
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
                    hint={
                      missingRealCost
                        ? "Modal belum diisi. Profit tidak bisa dihitung akurat."
                        : undefined
                    }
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
                      overrideActive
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
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setAdvancedModelId(m.id)}
                      className="w-full"
                    >
                      <Key size={14} />
                      Fitur AI ({getModelFeatures(m).length}) &amp; Key
                    </Button>
                  </div>
                </div>

                <dl className="grid grid-cols-2 gap-4 border-t border-line-soft pt-3">
                  <div>
                    <dt className="text-[10px] font-semibold uppercase tracking-wider text-fg-faint">
                      Jual Net /1M
                    </dt>
                    <dd className="bk-tabular mt-1 space-y-0.5 font-mono text-xs text-fg">
                      <div>In {fmtRp(preview.sellInputIdr)}</div>
                      <div>Out {fmtRp(preview.sellOutputIdr)}</div>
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

                <div className="flex items-center justify-end gap-2 border-t border-line-soft pt-3">
                  <HoldToDeleteButton
                    variant="outline"
                    size="sm"
                    disabled={busy}
                    label={`Hapus mapping ${m.displayName}`}
                    onDelete={() => handleDelete(m)}
                    className="text-rose-700 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-800"
                  >
                    <Trash size={13} />
                    Hapus
                  </HoldToDeleteButton>
                  <Button size="sm" loading={busy} onClick={() => void handleSave(m)}>
                    <Check size={14} weight="bold" />
                    Simpan
                  </Button>
                </div>
              </div>
            );
          }}
        />
      </div>

      <p className="border-t border-line-soft px-5 py-3 text-[11px] leading-relaxed text-fg-faint sm:px-6">
        Jual Net = tarif jual × (1 + markup) × kurs jual. Profit = Jual Net − modal × kurs modal.
      </p>

      <Dialog
        open={Boolean(advancedModel)}
        onOpenChange={(open) => {
          if (!open) setAdvancedModelId(null);
        }}
        title={advancedModel ? `Fitur AI & Key — ${advancedModel.displayName}` : "Fitur AI & Key"}
        description="Atur fitur AI mana saja yang diizinkan memakai model ini, serta opsional base URL / API key env khusus."
        size="lg"
        footer={
          <Button size="sm" onClick={() => setAdvancedModelId(null)}>
            Selesai
          </Button>
        }
      >
        {advancedModel && (
          <div className="space-y-5">
            <FeatureScopeChecklist
              selected={getModelFeatures(advancedModel)}
              onChange={(next) =>
                patchModel(advancedModel.id, {
                  allowedFeatures: next,
                  allowedFeaturesJson: JSON.stringify(next),
                })
              }
              lockAutoReply={advancedModel.isDefault}
            />
            <div className="grid gap-4 border-t border-line-soft pt-4 sm:grid-cols-2">
              <Field label="Custom Base URL">
                <input
                  type="url"
                  value={advancedModel.baseUrl ?? ""}
                  onChange={(e) => patchModel(advancedModel.id, { baseUrl: e.target.value })}
                  placeholder="Default provider"
                  className={inputMonoCls}
                />
              </Field>
              <Field label="Custom API Key Env Name">
                <input
                  type="text"
                  value={advancedModel.apiKeyEnv ?? ""}
                  onChange={(e) => patchModel(advancedModel.id, { apiKeyEnv: e.target.value })}
                  placeholder="Default provider"
                  className={inputMonoCls}
                />
              </Field>
            </div>
            <p className="text-[11px] text-fg-muted">
              Setelah mengubah pilihan di atas, klik tombol <strong>Simpan</strong> pada baris model
              untuk menyimpan perubahan ke server.
            </p>
          </div>
        )}
      </Dialog>

    </section>
  );
}
