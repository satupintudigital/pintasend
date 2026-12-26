"use client";

import { useState } from "react";
import { Check, GitBranch } from "@phosphor-icons/react";
import type {
  AiFeatureKey,
  AiFeatureRouteRecord,
  LlmModelMapping,
} from "@/lib/ai/modelAliases";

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
}: {
  models: LlmModelMapping[];
  initialRoutes: AiFeatureRouteRecord[];
}) {
  const activeModels = models.filter((m) => m.isActive);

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
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");

  async function handleSave() {
    setErr("");
    setMsg("");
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
        setErr(data.error ?? "Gagal menyimpan routing fitur LLM");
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
      setMsg("Routing model per fitur berhasil disimpan.");
    } catch {
      setErr("Gagal menghubungi server");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="rounded-2xl border border-line bg-surface p-6 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 font-display text-base font-semibold text-fg">
            <GitBranch size={18} className="text-fg-muted" />
            Routing Model per Fitur AI
          </h2>
          <p className="mt-1 text-sm leading-relaxed text-fg-muted">
            Pilih model utama dan opsional model fallback untuk masing-masing fitur. Jika belum
            diatur, sistem menggunakan model default.
          </p>
        </div>
        <button
          type="button"
          disabled={saving || activeModels.length === 0}
          onClick={() => void handleSave()}
          className="inline-flex items-center gap-1.5 rounded-xl bg-accent px-4 py-2 text-xs font-semibold text-accent-ink hover:opacity-90 disabled:opacity-50"
        >
          <Check size={14} weight="bold" />
          {saving ? "Menyimpan..." : "Simpan Routing Fitur"}
        </button>
      </div>

      {err && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs text-rose-700">
          {err}
        </div>
      )}
      {msg && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-700">
          {msg}
        </div>
      )}

      <div className="overflow-x-auto rounded-xl border border-line">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-fg-faint/30 bg-ink-2 font-mono text-[10px] uppercase tracking-wider text-fg-muted">
            <tr>
              <th className="px-4 py-2.5">Fitur AI</th>
              <th className="px-4 py-2.5">Model Utama</th>
              <th className="px-4 py-2.5">Model Fallback (Opsional)</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line-soft">
            {FEATURE_LABELS.map((f) => (
              <tr key={f.key} className="hover:bg-surface-2/40">
                <td className="px-4 py-2.5">
                  <div className="font-semibold text-fg">{f.label}</div>
                  <div className="font-mono text-[10px] text-fg-muted">{f.key}</div>
                </td>
                <td className="px-4 py-2.5">
                  <select
                    aria-label={`Model utama ${f.label}`}
                    value={draft[f.key].modelId}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        [f.key]: { ...prev[f.key], modelId: e.target.value },
                      }))
                    }
                    className="w-full min-w-[200px] rounded-lg border border-fg-faint/30 bg-ink-2 px-2.5 py-1.5 text-xs text-fg focus:border-accent focus:bg-surface focus:outline-none"
                  >
                    <option value="">Ikuti Model Default</option>
                    {activeModels.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.displayName} ({m.provider} / {m.realModel})
                      </option>
                    ))}
                  </select>
                </td>
                <td className="px-4 py-2.5">
                  <select
                    aria-label={`Model fallback ${f.label}`}
                    value={draft[f.key].fallbackModelId}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        [f.key]: { ...prev[f.key], fallbackModelId: e.target.value },
                      }))
                    }
                    className="w-full min-w-[200px] rounded-lg border border-fg-faint/30 bg-ink-2 px-2.5 py-1.5 text-xs text-fg focus:border-accent focus:bg-surface focus:outline-none"
                  >
                    <option value="">Tanpa Fallback</option>
                    {activeModels.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.displayName} ({m.provider} / {m.realModel})
                      </option>
                    ))}
                  </select>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
