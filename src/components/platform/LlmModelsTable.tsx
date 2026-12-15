"use client";

import { useState } from "react";
import { Check, Plus, Trash } from "@phosphor-icons/react";
import type { LlmModelMapping } from "@/lib/ai/modelAliases";

const PROVIDER_OPTIONS = ["google", "openai", "anthropic", "deepseek", "groq", "custom"];

export function LlmModelsTable({ initial }: { initial: LlmModelMapping[] }) {
  const [models, setModels] = useState<LlmModelMapping[]>(initial);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");

  // Form tambah mapping baru
  const [provider, setProvider] = useState("google");
  const [realModel, setRealModel] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [inputCost, setInputCost] = useState("0.075");
  const [outputCost, setOutputCost] = useState("0.30");
  const [adding, setAdding] = useState(false);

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
          inputCostPer1MUsd: Number(inputCost) || 0,
          outputCostPer1MUsd: Number(outputCost) || 0,
          isActive: true,
        }),
      });
      const data = (await res.json()) as { ok?: boolean; model?: LlmModelMapping; error?: string };
      if (!res.ok || !data.model) {
        setErr(data.error ?? "Gagal menambah mapping model");
        return;
      }
      setModels((prev) => [...prev, data.model!]);
      setRealModel("");
      setDisplayName("");
      setMsg(`Mapping '${data.model.realModel}' → '${data.model.displayName}' ditambahkan.`);
    } catch {
      setErr("Gagal menghubungi server");
    } finally {
      setAdding(false);
    }
  }

  async function handleSave(m: LlmModelMapping) {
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
          inputCostPer1MUsd: m.inputCostPer1MUsd,
          outputCostPer1MUsd: m.outputCostPer1MUsd,
          isActive: m.isActive,
        }),
      });
      const data = (await res.json()) as { ok?: boolean; model?: LlmModelMapping; error?: string };
      if (!res.ok || !data.model) {
        setErr(data.error ?? "Gagal menyimpan perubahan");
        return;
      }
      setModels((prev) => prev.map((x) => (x.id === m.id ? data.model! : x)));
      setMsg(`Mapping '${data.model.displayName}' disimpan.`);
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
        <h2 className="mb-4 font-display text-base font-semibold text-fg">
          Tambah Mapping Provider & Model LLM
        </h2>
        <div className="grid gap-3 md:grid-cols-6">
          <div>
            <label className="mb-1 block text-xs font-medium text-fg-muted">Provider</label>
            <select
              value={provider}
              onChange={(e) => setProvider(e.target.value)}
              className="w-full rounded-xl border border-line bg-ink-2 px-3 py-2 text-xs text-fg focus:border-accent focus:outline-none"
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
              Nama Model Asli (Internal)
            </label>
            <input
              type="text"
              required
              value={realModel}
              onChange={(e) => setRealModel(e.target.value)}
              placeholder="cth: gemini-3.5-flash-lite"
              className="w-full rounded-xl border border-line bg-ink-2 px-3 py-2 font-mono text-xs text-fg focus:border-accent focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-fg-muted">
              Nama Masking (Tenant)
            </label>
            <input
              type="text"
              required
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="cth: Basic LLM"
              className="w-full rounded-xl border border-line bg-ink-2 px-3 py-2 text-xs text-fg focus:border-accent focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-fg-muted">In $/1M</label>
            <input
              type="number"
              step="0.001"
              min="0"
              value={inputCost}
              onChange={(e) => setInputCost(e.target.value)}
              className="w-full rounded-xl border border-line bg-ink-2 px-3 py-2 font-mono text-xs text-fg focus:border-accent focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-fg-muted">Out $/1M</label>
            <input
              type="number"
              step="0.001"
              min="0"
              value={outputCost}
              onChange={(e) => setOutputCost(e.target.value)}
              className="w-full rounded-xl border border-line bg-ink-2 px-3 py-2 font-mono text-xs text-fg focus:border-accent focus:outline-none"
            />
          </div>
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
            <thead className="border-b border-line bg-ink-2 font-mono text-[10px] uppercase tracking-wider text-fg-faint">
              <tr>
                <th className="px-4 py-3">Provider</th>
                <th className="px-4 py-3">Model Asli (Rahasia)</th>
                <th className="px-4 py-3">Alias Tampil ke Tenant</th>
                <th className="px-4 py-3">In ($/1M)</th>
                <th className="px-4 py-3">Out ($/1M)</th>
                <th className="px-4 py-3">Aktif</th>
                <th className="px-4 py-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line-soft">
              {models.map((m) => (
                <tr key={m.id} className="hover:bg-surface-2/40">
                  <td className="px-4 py-2.5">
                    <select
                      aria-label="Provider"
                      value={m.provider}
                      onChange={(e) =>
                        setModels((prev) =>
                          prev.map((x) => (x.id === m.id ? { ...x, provider: e.target.value } : x)),
                        )
                      }
                      className="rounded-lg border border-line bg-ink-2 px-2 py-1 text-xs text-fg"
                    >
                      {PROVIDER_OPTIONS.map((p) => (
                        <option key={p} value={p}>
                          {p}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="px-4 py-2.5">
                    <input
                      aria-label="Model asli"
                      type="text"
                      value={m.realModel}
                      onChange={(e) =>
                        setModels((prev) =>
                          prev.map((x) => (x.id === m.id ? { ...x, realModel: e.target.value } : x)),
                        )
                      }
                      className="w-full min-w-[160px] rounded-lg border border-line bg-ink-2 px-2 py-1 font-mono text-xs text-fg"
                    />
                  </td>
                  <td className="px-4 py-2.5">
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
                      className="w-full min-w-[140px] rounded-lg border border-line bg-ink-2 px-2 py-1 text-xs font-semibold text-fg"
                    />
                  </td>
                  <td className="px-4 py-2.5">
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
                      className="w-20 rounded-lg border border-line bg-ink-2 px-2 py-1 font-mono text-xs text-fg"
                    />
                  </td>
                  <td className="px-4 py-2.5">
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
                      className="w-20 rounded-lg border border-line bg-ink-2 px-2 py-1 font-mono text-xs text-fg"
                    />
                  </td>
                  <td className="px-4 py-2.5">
                    <input
                      aria-label="Aktif"
                      type="checkbox"
                      checked={m.isActive}
                      onChange={(e) =>
                        setModels((prev) =>
                          prev.map((x) => (x.id === m.id ? { ...x, isActive: e.target.checked } : x)),
                        )
                      }
                      className="h-4 w-4 accent-accent"
                    />
                  </td>
                  <td className="whitespace-nowrap px-4 py-2.5 text-right">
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
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
