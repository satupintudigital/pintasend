"use client";

import { useMemo, useState } from "react";
import { Check, GitBranch, Info } from "@phosphor-icons/react";
import {
  DataTable,
  DataTableColumnHeader,
  type DataTableColumnDef,
} from "@/components/data-table";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { StatusPulseDot } from "@/components/ui/StatusPulseDot";
import {
  Field,
  sectionDescCls,
  sectionTitleCls,
  selectCls,
} from "@/components/ui/controls";
import {
  AI_FEATURE_META,
  modelSupportsFeature,
  type AiFeatureKey,
  type AiFeatureMeta,
  type AiFeatureRouteRecord,
  type LlmModelMapping,
} from "@/lib/ai/modelAliases";
import type { NotifyFn } from "./types";

const FEATURE_LABELS: ReadonlyArray<AiFeatureMeta> = AI_FEATURE_META;

export function LlmFeatureRoutesCard({
  models,
  initialRoutes,
  onNotify,
}: {
  models: LlmModelMapping[];
  initialRoutes: AiFeatureRouteRecord[];
  onNotify: NotifyFn;
}) {
  const activeModels = useMemo(() => models.filter((m) => m.isActive), [models]);
  const defaultModelId = activeModels.find((m) => m.isDefault)?.id ?? "";

  const [draft, setDraft] = useState<
    Record<AiFeatureKey, { modelId: string; fallbackModelId: string }>
  >(() => {
    const initial = {} as Record<AiFeatureKey, { modelId: string; fallbackModelId: string }>;
    for (const f of FEATURE_LABELS) {
      const existing = initialRoutes.find((r) => r.feature === f.key);
      initial[f.key] = {
        modelId: existing?.modelId ?? "",
        fallbackModelId: existing?.fallbackModelId ?? "",
      };
    }
    return initial;
  });

  const [saving, setSaving] = useState(false);
  const customRoutesCount = useMemo(
    () => FEATURE_LABELS.filter((f) => Boolean(draft[f.key]?.modelId)).length,
    [draft],
  );

  async function handleSave() {
    setSaving(true);
    try {
      const routes = FEATURE_LABELS.map((f) => ({
        feature: f.key,
        modelId: draft[f.key].modelId,
        fallbackModelId: draft[f.key].fallbackModelId || null,
      })).filter((r) => Boolean(r.modelId));

      const res = await fetch("/api/platform/llm-routes", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ routes }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        routes?: AiFeatureRouteRecord[];
        error?: string;
      };
      if (!res.ok) {
        onNotify("err", data.error ?? "Gagal menyimpan routing fitur LLM");
        return;
      }
      if (data.routes) {
        setDraft((prev) => {
          const next = { ...prev };
          for (const r of data.routes!) {
            next[r.feature] = {
              modelId: r.modelId,
              fallbackModelId: r.fallbackModelId ?? "",
            };
          }
          return next;
        });
      }
      onNotify("ok", "Routing model per fitur disimpan.");
    } catch {
      onNotify("err", "Gagal menghubungi server");
    } finally {
      setSaving(false);
    }
  }

  const columns = useMemo<DataTableColumnDef<AiFeatureMeta>[]>(() => {
    const resolveName = (id: string, fallback: string) => {
      if (!id) return fallback;
      const found = activeModels.find((m) => m.id === id);
      return found ? `${found.displayName} (${found.provider} / ${found.realModel})` : id;
    };

    return [
      {
        accessorKey: "label",
        header: ({ column }) => <DataTableColumnHeader column={column} title="Fitur AI" />,
        cell: ({ row }) => {
          const isCustom = Boolean(draft[row.original.key]?.modelId);
          return (
            <div>
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-semibold text-fg">{row.original.label}</span>
                <span className="rounded bg-ink-2 px-1.5 py-0.5 text-[10px] font-medium text-fg-muted">
                  {row.original.group}
                </span>
                {isCustom && <Badge tone="success">Kustom</Badge>}
              </div>
              <div className="mt-0.5 font-mono text-[10px] text-fg-faint">{row.original.key}</div>
              {row.original.hint && (
                <div className="mt-0.5 text-[10px] text-fg-muted">{row.original.hint}</div>
              )}
            </div>
          );
        },
        meta: {
          exportHeader: "Fitur AI",
          exportValue: (r) => r.label,
        },
      },
      {
        id: "primaryModel",
        accessorFn: (r) => draft[r.key].modelId || "",
        header: "Model Utama",
        enableSorting: false,
        cell: ({ row }) => {
          const f = row.original;
          const eligible = activeModels.filter((m) => modelSupportsFeature(m, f.key));
          return (
            <div className="space-y-1">
              <select
                aria-label={`Model utama ${f.label}`}
                value={draft[f.key].modelId}
                onChange={(e) => {
                  const nextModelId = e.target.value;
                  const nextEffective = nextModelId || defaultModelId;
                  setDraft((prev) => ({
                    ...prev,
                    [f.key]: {
                      modelId: nextModelId,
                      fallbackModelId:
                        prev[f.key].fallbackModelId === nextEffective
                          ? ""
                          : prev[f.key].fallbackModelId,
                    },
                  }));
                }}
                className={`${selectCls} min-w-[240px] max-w-[420px] py-2 text-xs`}
              >
                <option value="">
                  {eligible.length === 0 ? "Memakai env default" : "Ikuti Model Default"}
                </option>
                {eligible.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.displayName} ({m.provider} / {m.realModel})
                  </option>
                ))}
              </select>
              {eligible.length === 0 && (
                <p className="text-[10px] text-fg-faint">
                  Belum ada model aktif yang mengizinkan fitur ini.
                </p>
              )}
            </div>
          );
        },
        meta: {
          exportHeader: "Model Utama",
          exportValue: (r) => resolveName(draft[r.key].modelId, "Ikuti Model Default"),
        },
      },
      {
        id: "fallbackModel",
        accessorFn: (r) => draft[r.key].fallbackModelId || "",
        header: "Model Fallback (opsional)",
        enableSorting: false,
        cell: ({ row }) => {
          const f = row.original;
          const effectivePrimaryId = draft[f.key].modelId || defaultModelId;
          const fallbackOptions = activeModels.filter(
            (m) => m.id !== effectivePrimaryId && modelSupportsFeature(m, f.key),
          );
          return (
            <select
              aria-label={`Model fallback ${f.label}`}
              value={draft[f.key].fallbackModelId}
              onChange={(e) =>
                setDraft((prev) => ({
                  ...prev,
                  [f.key]: { ...prev[f.key], fallbackModelId: e.target.value },
                }))
              }
              className={`${selectCls} min-w-[240px] max-w-[420px] py-2 text-xs`}
            >
              <option value="">Tanpa Fallback</option>
              {fallbackOptions.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.displayName} ({m.provider} / {m.realModel})
                </option>
              ))}
            </select>
          );
        },
        meta: {
          exportHeader: "Model Fallback",
          exportValue: (r) => resolveName(draft[r.key].fallbackModelId, "Tanpa Fallback"),
        },
      },
    ];
  }, [activeModels, defaultModelId, draft]);

  const featureRows = useMemo(() => [...FEATURE_LABELS], []);

  return (
    <section
      aria-labelledby="llm-routing-title"
      className="rounded-2xl border border-line bg-surface"
    >
      <div className="flex flex-col gap-3 border-b border-line-soft p-5 sm:flex-row sm:items-start sm:justify-between sm:p-6">
        <div className="flex items-start gap-3">
          <span className="hidden h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent/10 text-emerald-700 sm:flex">
            <GitBranch size={20} weight="duotone" />
          </span>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 id="llm-routing-title" className={sectionTitleCls}>
                Routing Model per Fitur AI
              </h2>
              <Badge tone={customRoutesCount > 0 ? "success" : "neutral"} className="gap-1.5">
                <StatusPulseDot
                  tone={customRoutesCount > 0 ? "success" : "neutral"}
                  size="sm"
                  active={customRoutesCount > 0}
                />
                {customRoutesCount}/{FEATURE_LABELS.length} kustom
              </Badge>
            </div>
            <p className={sectionDescCls}>
              Pilih model utama dan opsional model fallback untuk tiap fitur. Jika belum diatur,
              sistem memakai model default.
            </p>
          </div>
        </div>
        <Button
          size="sm"
          loading={saving}
          disabled={activeModels.length === 0}
          onClick={() => void handleSave()}
          className="w-full shrink-0 sm:w-auto"
        >
          <Check size={14} weight="bold" />
          {saving ? "Menyimpan..." : "Simpan Routing"}
        </Button>
      </div>

      {activeModels.length === 0 && (
        <div className="flex items-start gap-2.5 border-b border-line-soft bg-amber-50/60 px-5 py-3.5 text-xs leading-relaxed text-amber-800 sm:px-6">
          <Info size={15} className="mt-0.5 shrink-0" />
          <span>
            Belum ada model aktif. Tambahkan atau aktifkan model di tab Mapping Model sebelum
            mengatur routing fitur.
          </span>
        </div>
      )}

      <div className="p-4 sm:p-6">
        <DataTable
          tableId="platform-llm-feature-routes"
          mode="client"
          data={featureRows}
          columns={columns}
          getRowId={(r) => r.key}
          exportFilename="platform-llm-feature-routes"
          exportSheetName="Routing Fitur"
          searchPlaceholder="Cari fitur AI..."
          rowClassName={(f) =>
            draft[f.key]?.modelId ? "bg-emerald-50/30 hover:bg-emerald-50/55" : undefined
          }
          pageSize={20}
          pageSizeOptions={[10, 20]}
          renderMobileCard={(f) => {
            const eligible = activeModels.filter((m) => modelSupportsFeature(m, f.key));
            const effectivePrimaryId = draft[f.key].modelId || defaultModelId;
            const fallbackOptions = eligible.filter((m) => m.id !== effectivePrimaryId);
            return (
              <div className="space-y-3">
                <div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <p className="text-sm font-semibold text-fg">{f.label}</p>
                    <span className="rounded bg-ink-2 px-1.5 py-0.5 text-[10px] font-medium text-fg-muted">
                      {f.group}
                    </span>
                  </div>
                  <p className="mt-0.5 font-mono text-[10px] text-fg-faint">{f.key}</p>
                  {f.hint && <p className="mt-0.5 text-[10px] text-fg-muted">{f.hint}</p>}
                </div>
                <Field label="Model utama">
                  <select
                    aria-label={`Model utama ${f.label}`}
                    value={draft[f.key].modelId}
                    onChange={(e) => {
                      const nextModelId = e.target.value;
                      const nextEffective = nextModelId || defaultModelId;
                      setDraft((prev) => ({
                        ...prev,
                        [f.key]: {
                          modelId: nextModelId,
                          fallbackModelId:
                            prev[f.key].fallbackModelId === nextEffective
                              ? ""
                              : prev[f.key].fallbackModelId,
                        },
                      }));
                    }}
                    className={selectCls}
                  >
                    <option value="">
                      {eligible.length === 0 ? "Memakai env default" : "Ikuti Model Default"}
                    </option>
                    {eligible.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.displayName} ({m.provider} / {m.realModel})
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Model fallback (opsional)">
                  <select
                    aria-label={`Model fallback ${f.label}`}
                    value={draft[f.key].fallbackModelId}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        [f.key]: { ...prev[f.key], fallbackModelId: e.target.value },
                      }))
                    }
                    className={selectCls}
                  >
                    <option value="">Tanpa Fallback</option>
                    {fallbackOptions.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.displayName} ({m.provider} / {m.realModel})
                      </option>
                    ))}
                  </select>
                </Field>
              </div>
            );
          }}
        />
      </div>
    </section>
  );
}
