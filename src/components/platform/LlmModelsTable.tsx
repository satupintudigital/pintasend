"use client";

import { useState } from "react";
import { Check, Plus, Trash } from "@phosphor-icons/react";
import type { AiPricingRule, LlmModelMapping } from "@/lib/ai/modelAliases";

const PROVIDER_OPTIONS = ["google", "openai", "anthropic", "deepseek", "groq", "custom"];

export function LlmModelsTable({
  initial,
  initialGlobalPricing,
  initialTenantPricing,
  tenants,
}: {
  initial: LlmModelMapping[];
  initialGlobalPricing: AiPricingRule;
  initialTenantPricing: AiPricingRule[];
  tenants: Array<{ id: string; name: string }>;
}) {
  const [models, setModels] = useState<LlmModelMapping[]>(initial);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");

  // Pricing Global Default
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

  // Pricing Custom Per Tenant
  const [tenantRules, setTenantRules] = useState<AiPricingRule[]>(initialTenantPricing);
  const [selectedTenantId, setSelectedTenantId] = useState(tenants[0]?.id ?? "");
  const [tenantUsdRate, setTenantUsdRate] = useState(String(initialGlobalPricing.usdToIdrRate));
  const [tenantMarkup, setTenantMarkup] = useState(String(initialGlobalPricing.markupPercent));
  const [tenantOvIn, setTenantOvIn] = useState("");
  const [tenantOvOut, setTenantOvOut] = useState("");
  const [tenantSpendCap, setTenantSpendCap] = useState("");
  const [tenantNotes, setTenantNotes] = useState("");
  const [savingTenantPricing, setSavingTenantPricing] = useState(false);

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
          usdToIdrRate: Number(globalUsdRate) || 16000,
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
          usdToIdrRate: Number(tenantUsdRate) || 16000,
          markupPercent: Number(tenantMarkup) || 0,
          overrideInputPer1MUsd: tenantOvIn.trim() ? Number(tenantOvIn) : null,
          overrideOutputPer1MUsd: tenantOvOut.trim() ? Number(tenantOvOut) : null,
          monthlySpendCapIdr: tenantSpendCap.trim() ? Number(tenantSpendCap) : null,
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
              Nama Model Asli (Internal)
            </label>
            <input
              type="text"
              required
              value={realModel}
              onChange={(e) => setRealModel(e.target.value)}
              placeholder="cth: gemini-3.5-flash-lite"
              className="w-full rounded-xl border border-fg-faint/30 bg-ink-2 px-3 py-2 font-mono text-xs text-fg focus:border-accent focus:bg-surface focus:outline-none focus:ring-2 focus:ring-accent/20"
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
              className="w-full rounded-xl border border-fg-faint/30 bg-ink-2 px-3 py-2 text-xs text-fg focus:border-accent focus:bg-surface focus:outline-none focus:ring-2 focus:ring-accent/20"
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
              className="w-full rounded-xl border border-fg-faint/30 bg-ink-2 px-3 py-2 font-mono text-xs text-fg focus:border-accent focus:bg-surface focus:outline-none focus:ring-2 focus:ring-accent/20"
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
              className="w-full rounded-xl border border-fg-faint/30 bg-ink-2 px-3 py-2 font-mono text-xs text-fg focus:border-accent focus:bg-surface focus:outline-none focus:ring-2 focus:ring-accent/20"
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
            <thead className="border-b border-fg-faint/30 bg-ink-2 font-mono text-[10px] uppercase tracking-wider text-fg-muted">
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
                      className="rounded-lg border border-fg-faint/30 bg-ink-2 px-2 py-1 text-xs text-fg"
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
                      className="w-full min-w-[160px] rounded-lg border border-fg-faint/30 bg-ink-2 px-2 py-1 font-mono text-xs text-fg"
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
                      className="w-full min-w-[140px] rounded-lg border border-fg-faint/30 bg-ink-2 px-2 py-1 text-xs font-semibold text-fg"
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
                      className="w-20 rounded-lg border border-fg-faint/30 bg-ink-2 px-2 py-1 font-mono text-xs text-fg"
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
                      className="w-20 rounded-lg border border-fg-faint/30 bg-ink-2 px-2 py-1 font-mono text-xs text-fg"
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

      {/* Pengaturan Harga Global / Default */}
      <form onSubmit={handleSaveGlobalPricing} className="rounded-2xl border border-line bg-surface p-6">
        <h2 className="font-display text-base font-semibold text-fg">
          Pengaturan Harga LLM Global / Default
        </h2>
        <p className="mt-1 mb-4 text-sm leading-relaxed text-fg-muted">
          Berlaku untuk semua tenant yang tidak memiliki aturan harga khusus. Tarif per 1M token
          menggunakan tarif masing-masing model di atas kecuali di-override di sini.
        </p>
        <div className="grid gap-3 md:grid-cols-4">
          <div>
            <label className="mb-1 block text-xs font-medium text-fg-muted">Kurs USD → IDR</label>
            <input
              type="number"
              min="1000"
              value={globalUsdRate}
              onChange={(e) => setGlobalUsdRate(e.target.value)}
              className="w-full rounded-xl border border-fg-faint/30 bg-ink-2 px-3 py-2 font-mono text-xs text-fg"
            />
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
        <div className="mt-4 flex justify-end">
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
            Tetapkan kurs, persentase markup, atau tarif override khusus untuk tenant tertentu.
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
          <div className="md:col-span-3">
            <input
              type="text"
              value={tenantNotes}
              onChange={(e) => setTenantNotes(e.target.value)}
              placeholder="Catatan (opsional, mis. Kontrak Enterprise 2026)"
              className="w-full rounded-xl border border-fg-faint/30 bg-ink-2 px-3 py-2 text-xs text-fg"
            />
          </div>
          <div className="md:col-span-2 flex justify-end">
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
                  <th className="px-3 py-2.5">Catatan</th>
                  <th className="px-3 py-2.5 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line-soft">
                {tenantRules.map((tr) => (
                  <tr key={tr.id}>
                    <td className="px-3 py-2 font-semibold text-fg">{tr.tenantName || tr.tenantId}</td>
                    <td className="px-3 py-2 font-mono">Rp {tr.usdToIdrRate.toLocaleString("id-ID")}</td>
                    <td className="px-3 py-2 font-mono">{tr.markupPercent}%</td>
                    <td className="px-3 py-2 font-mono text-fg-muted">
                      {tr.overrideInputPer1MUsd ?? "Model"} / {tr.overrideOutputPer1MUsd ?? "Model"}
                    </td>
                    <td className="px-3 py-2 font-mono text-fg-muted">
                      {tr.monthlySpendCapIdr === 0
                        ? "Tanpa batas"
                        : tr.monthlySpendCapIdr != null
                          ? `Rp ${tr.monthlySpendCapIdr.toLocaleString("id-ID")}`
                          : "Ikut Global"}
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
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
