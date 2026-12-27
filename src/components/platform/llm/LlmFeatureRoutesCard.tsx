"use client";

import { useState } from "react";
import { ArrowsClockwise, Check, GitBranch, Info } from "@phosphor-icons/react";
import type { AiFeatureKey, AiFeatureRouteRecord, LlmModelMapping } from "@/lib/ai/modelAliases";
import type { NotifyFn } from "./types";
import {
  Field,
  btnPrimary,
  sectionDescCls,
  sectionTitleCls,
  selectCls,
} from "./ui";

const FEATURE_LABELS: ReadonlyArray<{ key: AiFeatureKey; label: string }> = [
  { key: "auto_reply", label: "Auto Reply WA / Livechat" },
  { key: "playground", label: "Playground Simulasi AI" },
  { key: "system_prompt_generate", label: "Generator System Prompt" },
  { key: "campaign_generate", label: "Generator Campaign Broadcast" },
  { key: "template_generate", label: "Generator Template Pesan" },
  { key: "chat_audit", label: "Audit Chat QA" },
];

export function LlmFeatureRoutesCard({
  models,
  initialRoutes,
  onNotify,
}: {
  models: LlmModelMapping[];
  initialRoutes: AiFeatureRouteRecord[];
  onNotify: NotifyFn;
}) {
  const activeModels = models.filter((m) => m.isActive);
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
            <h2 id="llm-routing-title" className={sectionTitleCls}>
              Routing Model per Fitur AI
            </h2>
            <p className={sectionDescCls}>
              Pilih model utama dan opsional model fallback untuk tiap fitur. Jika belum diatur,
              sistem memakai model default.
            </p>
          </div>
        </div>
        <button
          type="button"
          disabled={saving || activeModels.length === 0}
          onClick={() => void handleSave()}
          className={`${btnPrimary} w-full shrink-0 sm:w-auto`}
        >
          {saving ? (
            <ArrowsClockwise size={14} className="animate-spin" />
          ) : (
            <Check size={14} weight="bold" />
          )}
          {saving ? "Menyimpan..." : "Simpan Routing"}
        </button>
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

      {/* Mobile & tablet stacked fields */}
      <ul className="divide-y divide-line-soft md:hidden">
        {FEATURE_LABELS.map((f) => {
          const effectivePrimaryId = draft[f.key].modelId || defaultModelId;
          const fallbackOptions = activeModels.filter((m) => m.id !== effectivePrimaryId);
          return (
          <li key={f.key} className="space-y-3 p-5 sm:p-6">
            <div>
              <p className="text-sm font-semibold text-fg">{f.label}</p>
              <p className="mt-0.5 font-mono text-[10px] text-fg-faint">{f.key}</p>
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
                <option value="">Ikuti Model Default</option>
                {activeModels.map((m) => (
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
          </li>
          );
        })}
      </ul>

      {/* Desktop table */}
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-line bg-ink-2/70 font-mono text-[10px] uppercase tracking-wider text-fg-muted">
            <tr>
              <th scope="col" className="px-5 py-3 lg:px-6">
                Fitur AI
              </th>
              <th scope="col" className="px-3 py-3">
                Model Utama
              </th>
              <th scope="col" className="px-5 py-3 lg:px-6">
                Model Fallback (opsional)
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line-soft">
            {FEATURE_LABELS.map((f) => {
              const effectivePrimaryId = draft[f.key].modelId || defaultModelId;
              const fallbackOptions = activeModels.filter((m) => m.id !== effectivePrimaryId);
              return (
              <tr key={f.key} className="transition-colors hover:bg-ink-2/40">
                <td className="px-5 py-3 lg:px-6">
                  <div className="font-semibold text-fg">{f.label}</div>
                  <div className="mt-0.5 font-mono text-[10px] text-fg-faint">{f.key}</div>
                </td>
                <td className="px-3 py-3">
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
                    className={`${selectCls} min-w-[200px] py-2 text-xs`}
                  >
                    <option value="">Ikuti Model Default</option>
                    {activeModels.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.displayName} ({m.provider} / {m.realModel})
                      </option>
                    ))}
                  </select>
                </td>
                <td className="px-5 py-3 lg:px-6">
                  <select
                    aria-label={`Model fallback ${f.label}`}
                    value={draft[f.key].fallbackModelId}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        [f.key]: { ...prev[f.key], fallbackModelId: e.target.value },
                      }))
                    }
                    className={`${selectCls} min-w-[200px] py-2 text-xs`}
                  >
                    <option value="">Tanpa Fallback</option>
                    {fallbackOptions.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.displayName} ({m.provider} / {m.realModel})
                      </option>
                    ))}
                  </select>
                </td>
              </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
