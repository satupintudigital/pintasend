"use client";

import { useCallback, useEffect, useState } from "react";
import { CheckCircle, PlugsConnected, Sparkle, Warning } from "@phosphor-icons/react";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { ErrorBanner } from "@/components/ui/ErrorBanner";
import { notify } from "@/lib/notify";

interface TemplateItem {
  key: string;
  label: string;
  industry: string;
  description: string;
  supportsCommerceConnector: boolean;
  isExclusive?: boolean;
  isApprovedForTenant?: boolean;
  canUseForTenant?: boolean;
}

interface NalaniagaFormConfig {
  storeId: string;
  storeSlug: string;
  storefrontBaseUrl: string;
  apiBaseUrl: string;
}

const DEFAULT_NALANIAGA_FORM: NalaniagaFormConfig = {
  storeId: "01a00243-57f4-7267-a05c-6d38ec43cad1",
  storeSlug: "babykita",
  storefrontBaseUrl: "https://babykita.nalaniaga.id",
  apiBaseUrl: "https://api.nalaniaga.id",
};

interface DemoPersonaSwitcherCardProps {
  apiBasePath?: string;
  switchPath?: string;
  nalaniagaBasePath?: string;
}

export function DemoPersonaSwitcherCard({
  apiBasePath = "/api/bot/demo-persona",
  switchPath,
  nalaniagaBasePath = "/api/bot/integrations/nalaniaga",
}: DemoPersonaSwitcherCardProps) {
  const isPlatformMode = apiBasePath.startsWith("/api/platform/");
  const canManageNalaniaga =
    apiBasePath === "/api/bot/demo-persona" ||
    nalaniagaBasePath !== "/api/bot/integrations/nalaniaga";
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [canSwitch, setCanSwitch] = useState(true);
  const [templates, setTemplates] = useState<TemplateItem[]>([]);
  const [activeTemplateKey, setActiveTemplateKey] = useState<string | null>(null);
  const [selectedKey, setSelectedKey] = useState<string>("");
  const [seedSampleKb, setSeedSampleKb] = useState(true);

  const [enableNalaniaga, setEnableNalaniaga] = useState(false);
  const [provider, setProvider] = useState<"nalaniaga" | "generic_rest">("nalaniaga");
  const [apiKeyInput, setApiKeyInput] = useState("");
  const [hasApiKey, setHasApiKey] = useState(false);
  const [apiKeyPrefix, setApiKeyPrefix] = useState<string | null>(null);
  const [nalaniagaConfig, setNalaniagaConfig] = useState<NalaniagaFormConfig>(
    DEFAULT_NALANIAGA_FORM,
  );
  const [testLoading, setTestLoading] = useState(false);
  const [testMessage, setTestMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [approvalLoadingKey, setApprovalLoadingKey] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await fetch(apiBasePath, { cache: "no-store" });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        canSwitch?: boolean;
        activeTemplateKey?: string | null;
        enabledIntegrations?: string[];
        templates?: TemplateItem[];
        error?: string;
      } | null;

      if (!res.ok) {
        if (res.status === 403 || data?.canSwitch === false) {
          setCanSwitch(false);
          return;
        }
        throw new Error(data?.error ?? "Gagal memuat daftar template persona demo.");
      }
      if (!data) {
        throw new Error("Respons daftar template persona demo tidak valid.");
      }

      if (data.canSwitch === false) {
        setCanSwitch(false);
        return;
      }

      const list = Array.isArray(data.templates) ? data.templates : [];
      setTemplates(list);
      setActiveTemplateKey(data.activeTemplateKey ?? null);
      setSelectedKey(data.activeTemplateKey ?? list[0]?.key ?? "");
      const integrations = Array.isArray(data.enabledIntegrations)
        ? data.enabledIntegrations
        : [];
      setEnableNalaniaga(
        integrations.includes("nalaniaga") || integrations.includes("generic_rest"),
      );

      if (canManageNalaniaga) {
        const connRes = await fetch(nalaniagaBasePath, { cache: "no-store" });
        const connData = (await connRes.json().catch(() => null)) as {
          provider?: "nalaniaga" | "generic_rest";
          hasApiKey?: boolean;
          apiKeyPrefix?: string | null;
          config?: Partial<NalaniagaFormConfig>;
          error?: string;
        } | null;
        if (!connRes.ok) {
          notify.error(connData?.error ?? "Gagal memuat konfigurasi integrasi NalaNiaga.");
        } else if (connData) {
          if (connData.provider === "generic_rest" || connData.provider === "nalaniaga") {
            setProvider(connData.provider);
          }
          setHasApiKey(Boolean(connData.hasApiKey));
          setApiKeyPrefix(connData.apiKeyPrefix ?? null);
          if (connData.config) {
            setNalaniagaConfig((prev) => ({ ...prev, ...connData.config }));
          }
        }
      }
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Gagal memuat template persona demo.";
      setLoadError(message);
      notify.error(message);
    } finally {
      setLoading(false);
    }
  }, [apiBasePath, canManageNalaniaga, nalaniagaBasePath]);

  useEffect(() => {
    const t = setTimeout(() => {
      void load();
    }, 0);
    return () => clearTimeout(t);
  }, [load]);

  async function handleTestConnection() {
    if (!canManageNalaniaga) {
      const msg =
        "Pengujian koneksi NalaNiaga hanya tersedia dari halaman /bot tenant.";
      setTestMessage({ ok: false, text: msg });
      notify.info(msg);
      return;
    }
    setTestLoading(true);
    setTestMessage(null);
    try {
      const res = await fetch(`${nalaniagaBasePath}/test`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider,
          ...(apiKeyInput.trim() ? { apiKey: apiKeyInput.trim() } : {}),
          config: {
            ...nalaniagaConfig,
            attachToPersonaKeys: ["toko_online"],
          },
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        categoryCount?: number;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        const msg = data.error ?? "Gagal terhubung ke NalaNiaga.";
        setTestMessage({ ok: false, text: msg });
        notify.error(msg);
      } else {
        const msg = `Koneksi berhasil (${data.categoryCount ?? 0} kategori ditemukan).`;
        setTestMessage({ ok: true, text: msg });
        notify.success(msg);
      }
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Gagal menghubungi endpoint tes koneksi.";
      setTestMessage({ ok: false, text: msg });
      notify.error(msg);
    } finally {
      setTestLoading(false);
    }
  }

  async function handleToggleApproval(templateKey: string, approved: boolean) {
    setApprovalLoadingKey(templateKey);
    setFeedback(null);
    try {
      const res = await fetch(apiBasePath, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ templateKey, approved }),
      });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        templates?: TemplateItem[];
        error?: string;
      } | null;

      if (!res.ok || !data?.ok) {
        throw new Error(data?.error ?? "Gagal memperbarui akses template persona.");
      }

      if (Array.isArray(data.templates)) {
        setTemplates(data.templates);
      } else {
        await load();
      }

      notify.success(
        approved
          ? "Akses template eksklusif berhasil di-approve."
          : "Akses template eksklusif berhasil dicabut.",
      );
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Gagal memperbarui akses template persona.";
      notify.error(message);
    } finally {
      setApprovalLoadingKey(null);
    }
  }

  async function applyPersona() {
    const currentSelected = templates.find((tpl) => tpl.key === selectedKey);
    if (!selectedKey || currentSelected?.canUseForTenant === false) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      const targetUrl = switchPath ?? `${apiBasePath}/switch`;
      const payload: Record<string, unknown> = {
        templateKey: selectedKey,
        seedSampleKb,
      };

      if (selectedKey === "toko_online") {
        payload.enableNalaniaga = enableNalaniaga;
        payload.provider = provider;
        if (apiKeyInput.trim()) {
          payload.apiKey = apiKeyInput.trim();
        }
        payload.nalaniagaConfig = {
          ...nalaniagaConfig,
          attachToPersonaKeys: ["toko_online"],
        };

        if (canManageNalaniaga) {
          const connRes = await fetch(nalaniagaBasePath, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              provider,
              isEnabled: enableNalaniaga,
              ...(apiKeyInput.trim() ? { apiKey: apiKeyInput.trim() } : {}),
              config: {
                ...nalaniagaConfig,
                attachToPersonaKeys: ["toko_online"],
              },
            }),
          });
          const connData = (await connRes.json().catch(() => ({}))) as {
            ok?: boolean;
            error?: string;
          };
          if (!connRes.ok || connData.ok === false) {
            throw new Error(
              connData.error ?? "Gagal menyimpan konfigurasi integrasi NalaNiaga.",
            );
          }
        }
      }

      const res = await fetch(targetUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        seededKbCount?: number;
      };
      if (!res.ok || !data.ok) {
        throw new Error(data.error ?? "Gagal menerapkan template persona.");
      }

      const successText = `Persona berhasil diterapkan${
        typeof data.seededKbCount === "number" && data.seededKbCount > 0
          ? ` (${data.seededKbCount} contoh KB diperbarui)`
          : ""
      }.`;
      setActiveTemplateKey(selectedKey);
      setFeedback({ ok: true, text: successText });
      notify.success(successText);
      setConfirmOpen(false);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Terjadi kesalahan saat menyimpan.";
      setFeedback({ ok: false, text: message });
      throw err instanceof Error ? err : new Error(message);
    } finally {
      setSubmitting(false);
    }
  }

  if (!canSwitch || (!loading && !loadError && templates.length === 0)) {
    return null;
  }

  const selectedTemplate = templates.find((tpl) => tpl.key === selectedKey) ?? null;
  const isSelectedBlocked = selectedTemplate?.canUseForTenant === false;

  const inputClass =
    "min-h-10 w-full rounded-xl border border-line bg-ink-2 px-3 py-2 text-sm text-fg placeholder:text-fg-faint focus:border-accent focus:bg-surface focus:outline-none focus:ring-2 focus:ring-accent/20";

  return (
    <section className="rounded-2xl border border-line bg-surface p-5 shadow-sm">
      <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2">
          <Sparkle size={18} weight="fill" className="text-accent-bright" aria-hidden="true" />
          <h2 className="text-base font-semibold text-fg">Template Persona Demo</h2>
        </div>
        <span className="text-xs text-fg-muted">
          Pilih preset industri siap pakai untuk akun demo ini
        </span>
      </div>

      {loadError ? (
        <div className="mt-4">
          <ErrorBanner message={loadError} onRetry={() => void load()} />
        </div>
      ) : loading ? (
        <p className="mt-4 text-sm text-fg-muted">Memuat daftar template persona…</p>
      ) : (
        <div className="mt-4 space-y-5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {templates.map((tpl) => {
              const isSelected = selectedKey === tpl.key;
              const isActive = activeTemplateKey === tpl.key;
              const isApprovalBusy = approvalLoadingKey === tpl.key;
              const selectCard = () => {
                setSelectedKey(tpl.key);
                setFeedback(null);
              };

              return (
                <div
                  key={tpl.key}
                  role="button"
                  tabIndex={0}
                  aria-pressed={isSelected}
                  onClick={selectCard}
                  onKeyDown={(e) => {
                    if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
                      e.preventDefault();
                      selectCard();
                    }
                  }}
                  className={`flex cursor-pointer flex-col items-start rounded-xl border p-3.5 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 ${
                    isSelected
                      ? "border-accent bg-accent/10 ring-1 ring-accent/40"
                      : "border-line bg-ink-2/60 hover:border-fg-faint/50"
                  }`}
                >
                  <div className="flex w-full items-start justify-between gap-2">
                    <span className="text-sm font-semibold text-fg">{tpl.label}</span>
                    <div className="flex shrink-0 flex-wrap items-center justify-end gap-1">
                      {tpl.isExclusive ? (
                        <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-700">
                          Eksklusif
                        </span>
                      ) : null}
                      {isActive ? (
                        <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                          Aktif
                        </span>
                      ) : null}
                    </div>
                  </div>
                  <span className="mt-0.5 text-xs font-medium text-fg-muted">{tpl.industry}</span>
                  <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-fg-muted">
                    {tpl.description}
                  </p>
                  {tpl.supportsCommerceConnector ? (
                    <span className="mt-2.5 inline-flex items-center gap-1 rounded-full bg-accent/15 px-2 py-0.5 text-[10px] font-semibold text-accent-bright">
                      <PlugsConnected size={12} weight="bold" aria-hidden="true" />
                      Integrasi NalaNiaga
                    </span>
                  ) : null}
                  {isPlatformMode && tpl.isExclusive ? (
                    <div className="mt-auto flex w-full flex-wrap items-center justify-between gap-2 pt-3">
                      {tpl.canUseForTenant ? (
                        <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                          {!tpl.isApprovedForTenant ? "Demo Default" : "Diizinkan"}
                        </span>
                      ) : (
                        <span className="rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-[10px] font-semibold text-rose-700">
                          Perlu Approval
                        </span>
                      )}
                      {tpl.canUseForTenant && !tpl.isApprovedForTenant ? (
                        <span className="text-[11px] text-fg-muted">
                          Akses bawaan akun demo
                        </span>
                      ) : tpl.isApprovedForTenant ? (
                        <button
                          type="button"
                          disabled={Boolean(approvalLoadingKey)}
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleToggleApproval(tpl.key, false);
                          }}
                          className="rounded-full border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-rose-700 transition hover:bg-rose-100 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          {isApprovalBusy ? "Memproses…" : "Cabut Akses"}
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={Boolean(approvalLoadingKey)}
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleToggleApproval(tpl.key, true);
                          }}
                          className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 transition hover:bg-emerald-100 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          {isApprovalBusy ? "Memproses…" : "Approve Akses"}
                        </button>
                      )}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>

          <label className="flex cursor-pointer items-center gap-2.5 text-sm text-fg">
            <input
              type="checkbox"
              checked={seedSampleKb}
              onChange={(e) => setSeedSampleKb(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-accent accent-emerald-600 focus:ring-accent"
            />
            <span>Ganti contoh Knowledge Base bawaan template</span>
          </label>

          {selectedKey === "toko_online" ? (
            <div className="space-y-3 rounded-xl border border-accent/25 bg-accent/5 p-4">
              <label className="flex cursor-pointer items-center justify-between gap-3">
                <span className="text-sm font-semibold text-fg">
                  Aktifkan Integrasi Toko NalaNiaga
                </span>
                <input
                  type="checkbox"
                  checked={enableNalaniaga}
                  onChange={(e) => setEnableNalaniaga(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-accent accent-emerald-600 focus:ring-accent"
                />
              </label>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-fg-muted">Provider</label>
                  <select
                    value={provider}
                    onChange={(e) =>
                      setProvider(
                        e.target.value === "generic_rest" ? "generic_rest" : "nalaniaga",
                      )
                    }
                    className={inputClass}
                  >
                    <option value="nalaniaga">NalaNiaga</option>
                    <option value="generic_rest">Middleware REST Lain</option>
                  </select>
                </div>
                <div>
                  <div className="mb-1 flex items-center justify-between gap-2">
                    <label className="text-xs font-medium text-fg-muted">API Key (Bearer)</label>
                    {hasApiKey ? (
                      <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                        Tersimpan: {apiKeyPrefix ?? "****"}...
                      </span>
                    ) : null}
                  </div>
                  <input
                    type="password"
                    value={apiKeyInput}
                    onChange={(e) => setApiKeyInput(e.target.value)}
                    className={inputClass}
                    placeholder={
                      hasApiKey ? "Biarkan kosong untuk mempertahankan key" : "nl_sk_..."
                    }
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-fg-muted">Store ID</label>
                  <input
                    value={nalaniagaConfig.storeId}
                    onChange={(e) =>
                      setNalaniagaConfig((prev) => ({ ...prev, storeId: e.target.value }))
                    }
                    className={inputClass}
                    placeholder="UUID Store"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-fg-muted">Store Slug</label>
                  <input
                    value={nalaniagaConfig.storeSlug}
                    onChange={(e) =>
                      setNalaniagaConfig((prev) => ({ ...prev, storeSlug: e.target.value }))
                    }
                    className={inputClass}
                    placeholder="babykita"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-fg-muted">
                    Storefront Base URL
                  </label>
                  <input
                    value={nalaniagaConfig.storefrontBaseUrl}
                    onChange={(e) =>
                      setNalaniagaConfig((prev) => ({
                        ...prev,
                        storefrontBaseUrl: e.target.value,
                      }))
                    }
                    className={inputClass}
                    placeholder="https://babykita.nalaniaga.id"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-fg-muted">
                    API Base URL
                  </label>
                  <input
                    value={nalaniagaConfig.apiBaseUrl}
                    onChange={(e) =>
                      setNalaniagaConfig((prev) => ({ ...prev, apiBaseUrl: e.target.value }))
                    }
                    className={inputClass}
                    placeholder="https://api.nalaniaga.id"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                {canManageNalaniaga ? (
                  <Button
                    variant="outline"
                    size="sm"
                    loading={testLoading}
                    onClick={() => void handleTestConnection()}
                  >
                    <PlugsConnected size={14} weight="bold" aria-hidden="true" />
                    {testLoading ? "Menguji…" : "Tes Koneksi"}
                  </Button>
                ) : (
                  <p className="text-xs text-fg-muted">
                    Pengujian dan penyimpanan langsung konektor NalaNiaga hanya tersedia dari
                    halaman <span className="font-mono">/bot</span> milik tenant.
                  </p>
                )}
                {testMessage ? (
                  <p
                    className={`flex items-center gap-1.5 text-xs ${
                      testMessage.ok ? "text-emerald-700" : "text-rose-700"
                    }`}
                  >
                    {testMessage.ok ? (
                      <CheckCircle size={14} weight="fill" aria-hidden="true" />
                    ) : (
                      <Warning size={14} weight="fill" aria-hidden="true" />
                    )}
                    {testMessage.text}
                  </p>
                ) : null}
              </div>
            </div>
          ) : null}

          <div className="flex flex-wrap items-center gap-3">
            <Button
              variant="primary"
              loading={submitting}
              disabled={!selectedKey || isSelectedBlocked}
              onClick={() => setConfirmOpen(true)}
            >
              {submitting ? "Menerapkan…" : "Terapkan Persona"}
            </Button>
            {isSelectedBlocked ? (
              <p className="flex items-center gap-1.5 text-xs font-medium text-amber-700">
                <Warning size={14} weight="fill" aria-hidden="true" />
                Approve akses template eksklusif ini terlebih dahulu sebelum menerapkan ke tenant ini.
              </p>
            ) : null}
            {feedback ? (
              <p
                className={`flex items-center gap-1.5 text-sm ${
                  feedback.ok ? "text-emerald-700" : "text-rose-700"
                }`}
              >
                {feedback.ok ? (
                  <CheckCircle size={15} weight="fill" aria-hidden="true" />
                ) : (
                  <Warning size={15} weight="fill" aria-hidden="true" />
                )}
                {feedback.text}
              </p>
            ) : null}
          </div>
        </div>
      )}

      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title="Terapkan template persona demo?"
        description={
          selectedTemplate
            ? `Preset "${selectedTemplate.label}" akan diterapkan ke akun demo ini.${
                seedSampleKb
                  ? " Contoh Knowledge Base bawaan template akan menggantikan contoh sebelumnya."
                  : ""
              }`
            : "Template persona yang dipilih akan diterapkan ke akun demo ini."
        }
        confirmLabel="Terapkan Persona"
        tone="warning"
        onConfirm={applyPersona}
      />
    </section>
  );
}
