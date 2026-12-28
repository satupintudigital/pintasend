"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowClockwise,
  ArrowLeft,
  ArrowRight,
  CheckCircle,
  Code,
  Copy,
  Devices,
  FloppyDisk,
  Info,
  Key,
  PaperPlaneTilt,
  Robot,
  ShieldWarning,
  Sliders,
  Sparkle,
  UsersThree,
  Warning,
} from "@phosphor-icons/react";
import type { AiPersonaRecord } from "@/lib/ai/personaRouting";
import type { DeviceRow } from "@/lib/devices";
import {
  NOTIFICATION_PRESETS,
  SENSITIVE_PRESET_KEYS,
  getNotificationPreset,
  type NotificationCategory,
  type NotificationPresetKey,
  type NotificationTargetMode,
  type TemplateVariable,
} from "@/lib/notifications/presets";
import { buildIntegrationSnippets, type IntegrationSnippets } from "@/lib/notifications/snippets";
import type { NotificationTemplateRecord } from "@/lib/notifications/store";
import {
  MAX_TEMPLATE_VARS,
  extractTemplateVariables,
  isValidSlug,
  normalizeSlug,
} from "@/lib/notifications/templateEngine";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { ErrorBanner } from "@/components/ui/ErrorBanner";
import { notify } from "@/lib/notify";
import { WaLivePreview } from "./WaLivePreview";

interface GatewayGroupItem {
  id: string;
  name: string;
  participantsCount?: number;
}

interface NotificationWizardProps {
  devices: DeviceRow[];
  personas: AiPersonaRecord[];
  initialTemplate?: NotificationTemplateRecord | null;
  initialPresetKey?: string;
  webhookOrigin: string;
}

const STEPS = [
  { id: 1, label: "1. Preset" },
  { id: 2, label: "2. Template" },
  { id: 3, label: "3. Target & Device" },
  { id: 4, label: "4. AI Asisten" },
  { id: 5, label: "5. Simpan & Uji" },
] as const;

type SnippetTabKey = keyof IntegrationSnippets;

const SNIPPET_TABS: { key: SnippetTabKey; label: string }[] = [
  { key: "webhookJson", label: "Webhook JSON" },
  { key: "curl", label: "cURL" },
  { key: "nodejs", label: "Node.js" },
  { key: "python", label: "Python" },
  { key: "middlewareGuide", label: "n8n / Grafana / Uptime Kuma" },
];

const inputClass =
  "min-h-11 w-full rounded-xl border border-line bg-ink-2 px-3.5 py-2.5 text-sm text-fg placeholder:text-fg-faint transition-colors focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/25";

function buildPreviewText(bodyTemplate: string, variables: TemplateVariable[]): string {
  const sampleMap = new Map(variables.map((v) => [v.key, v.sample?.trim()]));
  return bodyTemplate.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_m, key: string) => {
    const sample = sampleMap.get(key);
    return sample && sample.length > 0 ? sample : `[${key}]`;
  });
}

function syncVariablesFromBody(
  body: string,
  prevVars: TemplateVariable[],
): TemplateVariable[] {
  const detected = extractTemplateVariables(body).slice(0, MAX_TEMPLATE_VARS);
  const byKey = new Map(prevVars.map((v) => [v.key, v]));
  return detected.map((key) => byKey.get(key) ?? { key, sample: "", required: false });
}

function parseMentionsInput(raw: string): string[] {
  return raw
    .split(/[\s,;]+/)
    .map((s) => s.replace(/\D/g, ""))
    .filter((d) => d.length >= 8 && d.length <= 15)
    .slice(0, 20);
}

export function NotificationWizard({
  devices,
  personas,
  initialTemplate = null,
  initialPresetKey,
  webhookOrigin,
}: NotificationWizardProps) {
  const resolvedPreset = getNotificationPreset(
    initialTemplate?.presetKey ?? initialPresetKey ?? "iot_down",
  );
  const readyDevices = devices.filter((d) => d.status === "ready");
  const firstReadyDeviceId = readyDevices[0]?.id ?? devices[0]?.id ?? "";

  const [step, setStep] = useState<number>(initialTemplate ? 2 : 1);
  const [presetKey, setPresetKey] = useState<NotificationPresetKey>(
    initialTemplate?.presetKey ?? resolvedPreset.key,
  );
  const [category, setCategory] = useState<NotificationCategory>(
    initialTemplate?.category ?? resolvedPreset.category,
  );
  const [name, setName] = useState<string>(initialTemplate?.name ?? resolvedPreset.defaultName);
  const [slug, setSlug] = useState<string>(initialTemplate?.slug ?? resolvedPreset.defaultSlug);
  const [slugTouched, setSlugTouched] = useState<boolean>(Boolean(initialTemplate));
  const [bodyTemplate, setBodyTemplate] = useState<string>(
    initialTemplate?.bodyTemplate ?? resolvedPreset.bodyTemplate,
  );
  const [variables, setVariables] = useState<TemplateVariable[]>(
    initialTemplate?.variables ?? resolvedPreset.variables,
  );
  const [targetMode, setTargetMode] = useState<NotificationTargetMode>(
    initialTemplate?.targetMode ?? resolvedPreset.defaultTargetMode,
  );
  const [defaultTarget, setDefaultTarget] = useState<string>(
    initialTemplate?.defaultTarget ?? "",
  );
  const [defaultDeviceId, setDefaultDeviceId] = useState<string>(
    initialTemplate?.defaultDeviceId ?? firstReadyDeviceId,
  );
  const [mentionsRaw, setMentionsRaw] = useState<string>(
    (initialTemplate?.mentions ?? []).join(", "),
  );
  const [isSensitive, setIsSensitive] = useState<boolean>(
    initialTemplate?.isSensitive ?? resolvedPreset.isSensitive,
  );
  const [aiFollowUpEnabled, setAiFollowUpEnabled] = useState<boolean>(
    initialTemplate
      ? initialTemplate.aiFollowUpEnabled
      : !resolvedPreset.isSensitive && Boolean(resolvedPreset.aiContextTemplate),
  );
  const [aiPersonaId, setAiPersonaId] = useState<string>(initialTemplate?.aiPersonaId ?? "");
  const [aiContextTemplate, setAiContextTemplate] = useState<string>(
    initialTemplate?.aiContextTemplate ?? resolvedPreset.aiContextTemplate ?? "",
  );
  const [isActive, setIsActive] = useState<boolean>(initialTemplate?.isActive ?? true);

  // Groups dropdown state
  const [groups, setGroups] = useState<GatewayGroupItem[]>([]);
  const [loadingGroups, setLoadingGroups] = useState(false);
  const [groupsError, setGroupsError] = useState("");
  const [groupsLoadedOnce, setGroupsLoadedOnce] = useState(false);

  // Save, token, test send & snippet state
  const [savedTemplate, setSavedTemplate] = useState<NotificationTemplateRecord | null>(
    initialTemplate,
  );
  const [revealedToken, setRevealedToken] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [rotating, setRotating] = useState(false);
  const [confirmRotateOpen, setConfirmRotateOpen] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [saveSuccess, setSaveSuccess] = useState("");

  const [testTo, setTestTo] = useState<string>("");
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [activeTab, setActiveTab] = useState<SnippetTabKey>("webhookJson");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const normalizedOrigin = webhookOrigin.replace(/\/+$/, "");
  const forcedSensitive = SENSITIVE_PRESET_KEYS.has(presetKey);
  const effectiveSensitive = forcedSensitive || isSensitive;
  const parsedMentions = useMemo(() => parseMentionsInput(mentionsRaw), [mentionsRaw]);
  const previewText = useMemo(
    () => buildPreviewText(bodyTemplate, variables),
    [bodyTemplate, variables],
  );
  const selectedDevice = devices.find((d) => d.id === defaultDeviceId);

  const fullWebhookUrl = revealedToken ? `${normalizedOrigin}/v1/hooks/${revealedToken}` : null;

  const snippetTemplateShape = useMemo(
    () =>
      savedTemplate ?? {
        slug: slug || "notifikasi-custom",
        targetMode,
        defaultTarget: targetMode === "dynamic" ? null : defaultTarget || null,
        variables,
      },
    [savedTemplate, slug, targetMode, defaultTarget, variables],
  );

  const snippets = useMemo(
    () =>
      buildIntegrationSnippets({
        template: snippetTemplateShape,
        webhookUrl: fullWebhookUrl,
      }),
    [snippetTemplateShape, fullWebhookUrl],
  );

  function applyPreset(key: NotificationPresetKey) {
    const p = getNotificationPreset(key);
    setPresetKey(p.key);
    setCategory(p.category);
    setName(p.defaultName);
    setSlug(p.defaultSlug);
    setSlugTouched(false);
    setBodyTemplate(p.bodyTemplate);
    setVariables(p.variables);
    setTargetMode(p.defaultTargetMode);
    setIsSensitive(p.isSensitive);
    if (p.isSensitive) {
      setAiFollowUpEnabled(false);
      setAiPersonaId("");
      setAiContextTemplate("");
    } else {
      setAiFollowUpEnabled(Boolean(p.aiContextTemplate));
      setAiContextTemplate(p.aiContextTemplate ?? "");
    }
    setStep(2);
  }

  function handleNameChange(val: string) {
    setName(val);
    if (!slugTouched && !savedTemplate) {
      const next = normalizeSlug(val);
      if (next.length >= 3) setSlug(next);
    }
  }

  function handleBodyChange(val: string) {
    setBodyTemplate(val);
    setVariables((prev) => syncVariablesFromBody(val, prev));
  }

  function updateVarField(key: string, patch: Partial<TemplateVariable>) {
    setVariables((prev) => prev.map((v) => (v.key === key ? { ...v, ...patch } : v)));
  }

  async function loadGroups() {
    setLoadingGroups(true);
    setGroupsError("");
    try {
      const qs = defaultDeviceId ? `?deviceId=${encodeURIComponent(defaultDeviceId)}` : "";
      const res = await fetch(`/api/integrations/notifications/groups${qs}`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Gagal memuat daftar grup WhatsApp");
      const list: GatewayGroupItem[] = Array.isArray(data.groups) ? data.groups : [];
      setGroups(list);
      setGroupsLoadedOnce(true);
      if (list.length > 0 && !defaultTarget) {
        setDefaultTarget(list[0].id);
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Gagal memuat daftar grup WhatsApp";
      setGroupsError(msg);
      notify.error(msg);
    } finally {
      setLoadingGroups(false);
    }
  }

  async function handleSave() {
    setSaveError("");
    setSaveSuccess("");

    const cleanSlug = slug.trim().toLowerCase();
    if (!isValidSlug(cleanSlug)) {
      setSaveError(
        "Slug wajib 3–64 karakter huruf kecil, angka, atau tanda hubung (mis. iot-device-down).",
      );
      return;
    }
    if (!name.trim() || !bodyTemplate.trim()) {
      setSaveError("Nama template dan isi pesan wajib diisi.");
      return;
    }
    if (targetMode !== "dynamic" && !defaultTarget.trim()) {
      setSaveError(
        targetMode === "group"
          ? "Pilih atau masukkan ID grup WhatsApp (@g.us) pada Langkah 3."
          : "Masukkan nomor WhatsApp tujuan default pada Langkah 3.",
      );
      return;
    }

    setSaving(true);
    try {
      const payload = {
        slug: cleanSlug,
        name: name.trim(),
        presetKey,
        category,
        bodyTemplate: bodyTemplate.trim(),
        variables,
        targetMode,
        defaultTarget: targetMode === "dynamic" ? null : defaultTarget.trim(),
        defaultDeviceId: defaultDeviceId || null,
        mentions: targetMode === "group" ? parsedMentions : [],
        isSensitive: effectiveSensitive,
        aiFollowUpEnabled: effectiveSensitive ? false : aiFollowUpEnabled,
        aiPersonaId: effectiveSensitive || !aiFollowUpEnabled ? null : aiPersonaId || null,
        aiContextTemplate:
          effectiveSensitive || !aiFollowUpEnabled ? null : aiContextTemplate.trim() || null,
        isActive,
      };

      const isEdit = Boolean(savedTemplate?.id);
      const url = isEdit
        ? `/api/integrations/notifications/${savedTemplate!.id}`
        : "/api/integrations/notifications";
      const res = await fetch(url, {
        method: isEdit ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Gagal menyimpan template notifikasi");

      setSavedTemplate(data.template);
      if (typeof data.webhookToken === "string" && data.webhookToken) {
        setRevealedToken(data.webhookToken);
      }
      const successMsg = isEdit
        ? "Perubahan template berhasil disimpan."
        : "Template notifikasi berhasil dibuat! Segera simpan URL Webhook di bawah.";
      setSaveSuccess(successMsg);
      notify.success(successMsg);
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Gagal menyimpan template notifikasi";
      setSaveError(msg);
      notify.error(msg);
    } finally {
      setSaving(false);
    }
  }

  async function confirmRotateToken() {
    if (!savedTemplate || rotating) return;
    setRotating(true);
    setSaveError("");
    try {
      const res = await fetch(`/api/integrations/notifications/${savedTemplate.id}/rotate-token`, {
        method: "POST",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Gagal merotasi webhook token");
      setSavedTemplate(data.template);
      setRevealedToken(data.webhookToken);
      setSaveSuccess("Token webhook baru berhasil dibuat.");
      notify.success("Token webhook baru berhasil dibuat.");
      setConfirmRotateOpen(false);
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Gagal merotasi webhook token";
      setSaveError(msg);
      throw new Error(msg);
    } finally {
      setRotating(false);
    }
  }

  async function handleTestSend(e: React.FormEvent) {
    e.preventDefault();
    if (!savedTemplate || testing) return;
    setTesting(true);
    setTestResult(null);
    try {
      const sampleVars: Record<string, string> = {};
      for (const v of variables) {
        sampleVars[v.key] = v.sample?.trim() || `contoh_${v.key}`;
      }
      const res = await fetch(`/api/integrations/notifications/${savedTemplate.id}/test`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          vars: sampleVars,
          ...(testTo.trim() ? { to: testTo.trim() } : {}),
          ...(defaultDeviceId ? { deviceId: defaultDeviceId } : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error ?? "Gagal mengirim pesan uji");
      }
      setTestResult({
        ok: true,
        message: "Pesan uji berhasil dikirim ke antrean WhatsApp!",
      });
      notify.success("Pesan uji berhasil dikirim ke antrean WhatsApp!");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Gagal mengirim pesan uji";
      setTestResult({
        ok: false,
        message: msg,
      });
      notify.error(msg);
    } finally {
      setTesting(false);
    }
  }

  async function copyText(text: string, key: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      notify.success(key === "webhookUrl" ? "URL webhook disalin." : "Snippet kode disalin.");
      setTimeout(() => setCopiedKey(null), 2000);
    } catch {
      notify.error("Gagal menyalin ke clipboard.");
    }
  }

  const slugInvalid = slug.trim().length > 0 && !isValidSlug(slug.trim().toLowerCase());

  return (
    <div className="space-y-6">
      {/* Header & Back link */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link
            href="/integrasi"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-fg-muted hover:text-fg"
          >
            <ArrowLeft size={14} />
            Kembali ke Daftar Integrasi
          </Link>
          <h1 className="mt-2 font-display text-3xl font-semibold leading-tight tracking-tight text-fg md:text-4xl">
            {savedTemplate ? `Edit: ${savedTemplate.name}` : "Wizard Template Notifikasi"}
          </h1>
          <p className="mt-1.5 max-w-2xl text-sm text-fg-muted">
            Rakit pesan WhatsApp otomatis, pilih tujuan (nomor/grup/dinamis), atur tindak lanjut AI
            Asisten, lalu salin snippet integrasi.
          </p>
        </div>
      </div>

      {/* Step Indicator */}
      <div className="flex flex-wrap gap-2 rounded-2xl border border-line bg-surface p-2.5">
        {STEPS.map((s) => {
          const active = step === s.id;
          return (
            <button
              key={s.id}
              type="button"
              onClick={() => setStep(s.id)}
              className={`min-h-10 flex-1 rounded-xl px-3.5 py-2 text-xs font-semibold whitespace-nowrap transition-colors ${
                active
                  ? "bg-emerald-700 text-white shadow-xs"
                  : "bg-ink-2 text-fg-muted hover:bg-surface-2 hover:text-fg"
              }`}
            >
              {s.label}
            </button>
          );
        })}
      </div>

      {/* Step 1: Pilih Preset */}
      {step === 1 && (
        <section className="rounded-2xl border border-line bg-surface p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-xl font-semibold text-fg">
                Langkah 1: Pilih Preset Use Case
              </h2>
              <p className="mt-1 text-sm text-fg-muted">
                Pilih template awal yang sesuai dengan sistem Anda, atau mulai dari Custom Template.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setStep(2)}
              className="inline-flex items-center gap-1.5 rounded-full bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800"
            >
              Lanjut dengan Pilihan Saat Ini
              <ArrowRight size={14} />
            </button>
          </div>

          <div className="mt-6 grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
            {NOTIFICATION_PRESETS.map((preset) => {
              const selected = presetKey === preset.key;
              return (
                <button
                  key={preset.key}
                  type="button"
                  onClick={() => applyPreset(preset.key)}
                  className={`flex flex-col justify-between rounded-2xl border p-4 text-left transition-all ${
                    selected
                      ? "border-emerald-600 bg-emerald-50/70 ring-2 ring-emerald-600/20"
                      : "border-line bg-ink-2 hover:border-slate-300 hover:bg-surface"
                  }`}
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <span className="font-display text-base font-semibold text-fg">
                        {preset.title}
                      </span>
                      {preset.isSensitive && (
                        <span className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-900">
                          Sensitif
                        </span>
                      )}
                    </div>
                    <p className="mt-1.5 text-xs leading-relaxed text-fg-muted">
                      {preset.description}
                    </p>
                  </div>
                  <div className="mt-3 flex items-center justify-between pt-2 text-[11px] font-medium text-accent-bright">
                    <span className="font-mono">{preset.defaultSlug}</span>
                    <span>Pilih →</span>
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Step 2: Rakit Template & Variabel */}
      {step === 2 && (
        <section className="grid gap-6 lg:grid-cols-[1.25fr_0.9fr]">
          <div className="space-y-5 rounded-2xl border border-line bg-surface p-6">
            <div>
              <h2 className="font-display text-xl font-semibold text-fg">
                Langkah 2: Rakit Template &amp; Variabel
              </h2>
              <p className="mt-1 text-sm text-fg-muted">
                Gunakan format <code className="font-mono text-accent-bright">{"{{nama_var}}"}</code>{" "}
                di dalam pesan. Variabel akan terdeteksi otomatis.
              </p>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="tpl-name" className="mb-1.5 block text-xs font-semibold text-fg">
                  Nama Template
                </label>
                <input
                  id="tpl-name"
                  value={name}
                  onChange={(e) => handleNameChange(e.target.value)}
                  className={inputClass}
                  placeholder="mis. Alert Server Produksi"
                  maxLength={100}
                />
              </div>

              <div>
                <label htmlFor="tpl-slug" className="mb-1.5 block text-xs font-semibold text-fg">
                  Slug Unik (untuk API{" "}
                  <code className="font-mono text-accent-bright">templateName</code>)
                </label>
                <input
                  id="tpl-slug"
                  value={slug}
                  onChange={(e) => {
                    setSlugTouched(true);
                    setSlug(e.target.value.toLowerCase());
                  }}
                  className={`${inputClass} font-mono`}
                  placeholder="iot-device-down"
                  maxLength={64}
                />
                {slugInvalid && (
                  <p className="mt-1 text-xs text-red-700">
                    Slug hanya boleh huruf kecil, angka, dan tanda hubung (minimal 3 karakter).
                  </p>
                )}
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="tpl-category"
                  className="mb-1.5 block text-xs font-semibold text-fg"
                >
                  Kategori
                </label>
                <select
                  id="tpl-category"
                  value={category}
                  onChange={(e) => setCategory(e.target.value as NotificationCategory)}
                  className={inputClass}
                >
                  <option value="alert">Alert &amp; Monitoring</option>
                  <option value="transactional">Transaksional (Invoice / Tagihan)</option>
                  <option value="security">Keamanan (OTP / Reset Password)</option>
                  <option value="crm">CRM &amp; Follow-up Lead</option>
                </select>
              </div>

              <div className="flex items-end pb-2">
                <label className="inline-flex cursor-pointer items-center gap-2.5 text-sm font-medium text-fg">
                  <input
                    type="checkbox"
                    checked={isActive}
                    onChange={(e) => setIsActive(e.target.checked)}
                    className="h-4 w-4 rounded border-line text-emerald-700 focus:ring-emerald-600"
                  />
                  Template aktif dan siap dipicu
                </label>
              </div>
            </div>

            <div>
              <label htmlFor="tpl-body" className="mb-1.5 block text-xs font-semibold text-fg">
                Isi Pesan WhatsApp
              </label>
              <textarea
                id="tpl-body"
                rows={6}
                value={bodyTemplate}
                onChange={(e) => handleBodyChange(e.target.value)}
                className={`${inputClass} font-mono text-[13px] leading-relaxed`}
                placeholder="Halo *{{name}}*, tagihan {{invoice_no}} jatuh tempo {{due_date}}."
                maxLength={4000}
              />
              <p className="mt-1 text-[11px] text-fg-faint">
                Mendukung format WhatsApp seperti <code className="font-mono">*tebal*</code> dan{" "}
                <code className="font-mono">{"{{variabel}}"}</code> (maks {MAX_TEMPLATE_VARS}{" "}
                variabel).
              </p>
            </div>

            {/* Variabel terdeteksi */}
            <div className="rounded-xl border border-line bg-ink-2 p-4">
              <p className="text-xs font-semibold text-fg">
                Variabel Terdeteksi ({variables.length})
              </p>
              {variables.length === 0 ? (
                <p className="mt-1.5 text-xs text-fg-muted">
                  Belum ada token <code className="font-mono">{"{{variabel}}"}</code> di isi pesan.
                </p>
              ) : (
                <div className="mt-3 space-y-2.5">
                  {variables.map((v) => (
                    <div
                      key={v.key}
                      className="grid items-center gap-2.5 rounded-xl border border-line bg-surface p-2.5 sm:grid-cols-[0.9fr_1.4fr_auto]"
                    >
                      <code className="truncate font-mono text-xs font-semibold text-accent-bright">
                        {`{{${v.key}}}`}
                      </code>
                      <input
                        type="text"
                        value={v.sample}
                        onChange={(e) => updateVarField(v.key, { sample: e.target.value })}
                        placeholder={`Contoh nilai ${v.key}`}
                        maxLength={200}
                        className="min-h-9 w-full rounded-lg border border-line bg-ink-2 px-3 py-1.5 text-xs text-fg focus:border-accent focus:outline-none"
                      />
                      <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-fg-muted">
                        <input
                          type="checkbox"
                          checked={v.required}
                          onChange={(e) => updateVarField(v.key, { required: e.target.checked })}
                          className="h-4 w-4 rounded border-line text-emerald-700"
                        />
                        Wajib
                      </label>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="flex justify-between pt-2">
              <button
                type="button"
                onClick={() => setStep(1)}
                className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-4 py-2 text-xs font-semibold text-fg hover:bg-ink-2"
              >
                <ArrowLeft size={14} />
                Kembali
              </button>
              <button
                type="button"
                onClick={() => setStep(3)}
                className="inline-flex items-center gap-1.5 rounded-full bg-emerald-700 px-5 py-2 text-xs font-semibold text-white hover:bg-emerald-800"
              >
                Lanjut: Target &amp; Device
                <ArrowRight size={14} />
              </button>
            </div>
          </div>

          {/* Live Preview */}
          <div className="space-y-3 lg:sticky lg:top-6 lg:self-start">
            <div className="rounded-2xl border border-line bg-surface p-5">
              <p className="mb-3 font-mono text-[11px] uppercase tracking-[0.18em] text-fg-faint">
                Pratinjau Live WhatsApp
              </p>
              <WaLivePreview
                title={selectedDevice?.label || "PintaSend Bisnis"}
                subtitle={
                  targetMode === "group"
                    ? "Grup WhatsApp · Alert"
                    : "Akun Bisnis · Notifikasi Otomatis"
                }
                messageText={previewText}
                mentions={targetMode === "group" ? parsedMentions : []}
                caption="Pratinjau memakai nilai contoh variabel di samping."
              />
            </div>
          </div>
        </section>
      )}

      {/* Step 3: Target & Device Pengirim */}
      {step === 3 && (
        <section className="space-y-6 rounded-2xl border border-line bg-surface p-6">
          <div>
            <h2 className="font-display text-xl font-semibold text-fg">
              Langkah 3: Target Penerima &amp; Device Pengirim
            </h2>
            <p className="mt-1 text-sm text-fg-muted">
              Tentukan device WhatsApp pengirim dan apakah tujuan pesan bersifat tetap atau dinamis.
            </p>
          </div>

          {readyDevices.length === 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
              <div className="flex items-start gap-2.5">
                <Warning size={19} weight="fill" className="mt-0.5 shrink-0 text-amber-700" />
                <div>
                  <p className="font-semibold">Belum ada device WhatsApp berstatus siap (ready).</p>
                  <p className="text-xs text-amber-900">
                    Anda tetap dapat menyimpan template, namun pengujian kirim membutuhkan minimal 1
                    device tersambung.
                  </p>
                </div>
              </div>
              <Link
                href="/devices"
                className="inline-flex items-center gap-1.5 rounded-full bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800"
              >
                <Devices size={14} />
                Kelola Device
              </Link>
            </div>
          )}

          <div>
            <label htmlFor="tpl-device" className="mb-1.5 block text-xs font-semibold text-fg">
              Device WhatsApp Pengirim Default
            </label>
            <select
              id="tpl-device"
              value={defaultDeviceId}
              onChange={(e) => setDefaultDeviceId(e.target.value)}
              className={inputClass}
            >
              <option value="">Otomatis (pilih device ready pertama milik tenant)</option>
              {devices.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.label} ({d.phone || d.sessionId}) — {d.status}
                </option>
              ))}
            </select>
          </div>

          <div>
            <p className="mb-2 text-xs font-semibold text-fg">Mode Target Penerima</p>
            <div className="grid gap-3 md:grid-cols-3">
              {(
                [
                  {
                    mode: "number",
                    title: "Nomor WhatsApp Tetap",
                    desc: "Cocok untuk alert admin/PIC tunggal. Webhook tidak bisa di-override ke nomor lain.",
                  },
                  {
                    mode: "group",
                    title: "Grup WhatsApp",
                    desc: "Cocok untuk grup DevOps, teknisi lapangan, atau tim CS lengkap dengan @mention.",
                  },
                  {
                    mode: "dynamic",
                    title: "Dinamis dari Payload",
                    desc: "Cocok untuk OTP, invoice, tagihan, dan prospek CRM sesuai field `to` pemanggil.",
                  },
                ] as const
              ).map((opt) => {
                const active = targetMode === opt.mode;
                return (
                  <button
                    key={opt.mode}
                    type="button"
                    onClick={() => setTargetMode(opt.mode)}
                    className={`rounded-2xl border p-4 text-left transition-all ${
                      active
                        ? "border-emerald-600 bg-emerald-50/70 ring-2 ring-emerald-600/20"
                        : "border-line bg-ink-2 hover:bg-surface"
                    }`}
                  >
                    <p className="text-sm font-semibold text-fg">{opt.title}</p>
                    <p className="mt-1 text-xs text-fg-muted">{opt.desc}</p>
                  </button>
                );
              })}
            </div>
          </div>

          {targetMode === "number" && (
            <div>
              <label
                htmlFor="tpl-target-number"
                className="mb-1.5 block text-xs font-semibold text-fg"
              >
                Nomor WhatsApp Tujuan Default
              </label>
              <input
                id="tpl-target-number"
                value={defaultTarget}
                onChange={(e) => setDefaultTarget(e.target.value)}
                className={`${inputClass} font-mono`}
                placeholder="6281234567890 atau 081234567890"
              />
              <p className="mt-1 text-xs text-fg-faint">
                Demi keamanan, panggilan Inbound Webhook ke template ini akan selalu mengirim ke
                nomor di atas.
              </p>
            </div>
          )}

          {targetMode === "group" && (
            <div className="space-y-4 rounded-2xl border border-line bg-ink-2 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <UsersThree size={18} className="text-accent-bright" />
                  <p className="text-sm font-semibold text-fg">Pilih Grup WhatsApp Tujuan</p>
                </div>
                <button
                  type="button"
                  disabled={loadingGroups}
                  onClick={loadGroups}
                  className="inline-flex items-center gap-1.5 rounded-full bg-emerald-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                >
                  <ArrowClockwise size={14} className={loadingGroups ? "animate-spin" : ""} />
                  {loadingGroups ? "Memuat Grup..." : groupsLoadedOnce ? "Muat Ulang Grup" : "Ambil Daftar Grup"}
                </button>
              </div>

              {groupsError && (
                <p className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                  {groupsError}
                </p>
              )}

              {groups.length > 0 && (
                <div>
                  <label
                    htmlFor="tpl-group-select"
                    className="mb-1.5 block text-xs font-semibold text-fg"
                  >
                    Daftar Grup dari Device
                  </label>
                  <select
                    id="tpl-group-select"
                    value={groups.some((g) => g.id === defaultTarget) ? defaultTarget : ""}
                    onChange={(e) => setDefaultTarget(e.target.value)}
                    className={inputClass}
                  >
                    <option value="">-- Pilih grup --</option>
                    {groups.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.name} ({g.id})
                        {typeof g.participantsCount === "number"
                          ? ` · ${g.participantsCount} anggota`
                          : ""}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label
                  htmlFor="tpl-group-jid"
                  className="mb-1.5 block text-xs font-semibold text-fg"
                >
                  JID Grup WhatsApp
                </label>
                <input
                  id="tpl-group-jid"
                  value={defaultTarget}
                  onChange={(e) => setDefaultTarget(e.target.value)}
                  className={`${inputClass} font-mono bg-surface`}
                  placeholder="120363000111222333@g.us"
                />
              </div>

              <div>
                <label
                  htmlFor="tpl-mentions"
                  className="mb-1.5 block text-xs font-semibold text-fg"
                >
                  Nomor @Mention On-Call (opsional, pisahkan dengan koma)
                </label>
                <input
                  id="tpl-mentions"
                  value={mentionsRaw}
                  onChange={(e) => setMentionsRaw(e.target.value)}
                  className={`${inputClass} font-mono bg-surface`}
                  placeholder="628111111111, 628222222222"
                />
                {parsedMentions.length > 0 && (
                  <p className="mt-1 text-xs text-fg-muted">
                    Akan di-mention: {parsedMentions.map((m) => `@${m}`).join(", ")}
                  </p>
                )}
              </div>
            </div>
          )}

          {targetMode === "dynamic" && (
            <div className="flex items-start gap-2.5 rounded-2xl border border-line bg-ink-2 p-4 text-xs text-fg-muted">
              <Info size={18} className="mt-0.5 shrink-0 text-accent-bright" />
              <p>
                Mode dinamis mewajibkan sistem pemanggil menyertakan field{" "}
                <code className="font-mono font-semibold text-fg">to</code> (nomor{" "}
                <code className="font-mono">628...</code> atau JID grup{" "}
                <code className="font-mono">@g.us</code>) pada setiap payload Webhook atau REST
                API.
              </p>
            </div>
          )}

          <div className="flex justify-between pt-2">
            <button
              type="button"
              onClick={() => setStep(2)}
              className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-4 py-2 text-xs font-semibold text-fg hover:bg-ink-2"
            >
              <ArrowLeft size={14} />
              Kembali
            </button>
            <button
              type="button"
              onClick={() => setStep(4)}
              className="inline-flex items-center gap-1.5 rounded-full bg-emerald-700 px-5 py-2 text-xs font-semibold text-white hover:bg-emerald-800"
            >
              Lanjut: Tindak Lanjut AI
              <ArrowRight size={14} />
            </button>
          </div>
        </section>
      )}

      {/* Step 4: Tindak Lanjut AI Asisten */}
      {step === 4 && (
        <section className="space-y-6 rounded-2xl border border-line bg-surface p-6">
          <div>
            <h2 className="font-display text-xl font-semibold text-fg">
              Langkah 4: Tindak Lanjut AI Asisten
            </h2>
            <p className="mt-1 text-sm text-fg-muted">
              Jika diaktifkan, ringkasan notifikasi terakhir disimpan sementara (24 jam) agar saat
              penerima membalas, AI Asisten memahami konteks alert atau tagihan tersebut.
            </p>
          </div>

          <div className="rounded-2xl border border-line bg-ink-2 p-4">
            <label className="flex cursor-pointer items-start gap-3">
              <input
                type="checkbox"
                checked={effectiveSensitive}
                disabled={forcedSensitive}
                onChange={(e) => {
                  const next = e.target.checked;
                  setIsSensitive(next);
                  if (next) {
                    setAiFollowUpEnabled(false);
                  }
                }}
                className="mt-0.5 h-4 w-4 rounded border-line text-amber-700"
              />
              <div>
                <p className="text-sm font-semibold text-fg">
                  Pesan Sensitif (OTP / Reset Password / Kredensial)
                </p>
                <p className="mt-0.5 text-xs text-fg-muted">
                  {forcedSensitive
                    ? `Preset "${presetKey}" otomatis dikunci sebagai pesan sensitif.`
                    : "Centang jika isi pesan mengandung kode rahasia atau data sensitif yang tidak boleh dibaca AI."}
                </p>
              </div>
            </label>
          </div>

          {effectiveSensitive ? (
            <div className="flex items-start gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
              <ShieldWarning size={20} weight="fill" className="mt-0.5 shrink-0 text-amber-700" />
              <div>
                <p className="font-semibold">Tindak Lanjut AI Asisten Dikunci Nonaktif</p>
                <p className="mt-0.5 text-xs text-amber-900">
                  Demi keamanan, sistem tidak menyimpan konteks pesan sensitif ke memori AI sehingga
                  kode OTP atau tautan reset sandi tidak pernah terekspos ke prompt AI.
                </p>
              </div>
            </div>
          ) : (
            <div className="space-y-4 rounded-2xl border border-line bg-ink-2 p-5">
              <label className="flex cursor-pointer items-start gap-3">
                <input
                  type="checkbox"
                  checked={aiFollowUpEnabled}
                  onChange={(e) => setAiFollowUpEnabled(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-line text-emerald-700"
                />
                <div>
                  <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-fg">
                    <Robot size={16} className="text-accent-bright" />
                    Aktifkan Tindak Lanjut AI saat penerima membalas
                  </span>
                  <p className="mt-0.5 text-xs text-fg-muted">
                    Cocok untuk alert IoT/server, pengingat tagihan, konfirmasi invoice, dan sapaan
                    lead CRM.
                  </p>
                </div>
              </label>

              {aiFollowUpEnabled && (
                <div className="space-y-4 border-t border-line pt-4">
                  <div>
                    <label
                      htmlFor="tpl-ai-persona"
                      className="mb-1.5 block text-xs font-semibold text-fg"
                    >
                      Arahkan ke Persona AI (opsional)
                    </label>
                    <select
                      id="tpl-ai-persona"
                      value={aiPersonaId}
                      onChange={(e) => setAiPersonaId(e.target.value)}
                      className={`${inputClass} bg-surface`}
                    >
                      <option value="">Persona Default Tenant</option>
                      {personas
                        .filter((p) => p.isActive)
                        .map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                          </option>
                        ))}
                    </select>
                    {personas.filter((p) => p.isActive).length === 0 && (
                      <p className="mt-1 text-xs text-fg-faint">
                        Belum ada Persona AI aktif — AI akan memakai konfigurasi global di{" "}
                        <Link href="/bot" className="font-semibold text-accent-bright underline">
                          Auto-Reply Bot
                        </Link>
                        .
                      </p>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor="tpl-ai-context"
                      className="mb-1.5 block text-xs font-semibold text-fg"
                    >
                      Template Ringkasan Konteks untuk AI (maks 300 karakter)
                    </label>
                    <textarea
                      id="tpl-ai-context"
                      rows={3}
                      maxLength={300}
                      value={aiContextTemplate}
                      onChange={(e) => setAiContextTemplate(e.target.value)}
                      className={`${inputClass} bg-surface font-mono text-xs`}
                      placeholder="Mis. Alert IoT {{device_name}} status {{status}} di {{location}}."
                    />
                    <p className="mt-1 text-xs text-fg-faint">
                      Kosongkan jika ingin memakai 240 karakter pertama dari pesan terkirim secara
                      otomatis.
                    </p>
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="flex justify-between pt-2">
            <button
              type="button"
              onClick={() => setStep(3)}
              className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-4 py-2 text-xs font-semibold text-fg hover:bg-ink-2"
            >
              <ArrowLeft size={14} />
              Kembali
            </button>
            <button
              type="button"
              onClick={() => setStep(5)}
              className="inline-flex items-center gap-1.5 rounded-full bg-emerald-700 px-5 py-2 text-xs font-semibold text-white hover:bg-emerald-800"
            >
              Lanjut: Simpan &amp; Uji Kirim
              <ArrowRight size={14} />
            </button>
          </div>
        </section>
      )}

      {/* Step 5: Simpan, Uji Kirim & Next Step Integrasi */}
      {step === 5 && (
        <section className="space-y-6">
          {/* Save Card */}
          <div className="rounded-2xl border border-line bg-surface p-6">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="font-display text-xl font-semibold text-fg">
                  Langkah 5: Simpan, Uji Kirim &amp; Integrasi
                </h2>
                <p className="mt-1 text-sm text-fg-muted">
                  Simpan konfigurasi untuk mendapatkan Webhook URL unik, jalankan uji kirim, lalu
                  salin snippet ke sistem Anda.
                </p>
              </div>
              <button
                type="button"
                disabled={saving}
                onClick={handleSave}
                className="inline-flex min-h-11 items-center gap-2 rounded-full bg-emerald-700 px-6 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-emerald-800 disabled:opacity-50"
              >
                <FloppyDisk size={17} weight="bold" />
                {saving
                  ? "Menyimpan..."
                  : savedTemplate
                    ? "Simpan Perubahan"
                    : "Simpan & Buat Webhook URL"}
              </button>
            </div>

            {saveError && <ErrorBanner message={saveError} className="mt-4" />}

            {saveSuccess && (
              <div className="mt-4 flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
                <CheckCircle size={18} weight="fill" className="mt-0.5 shrink-0 text-emerald-700" />
                <span>{saveSuccess}</span>
              </div>
            )}

            {/* Webhook URL Display */}
            {savedTemplate && (
              <div className="mt-5 rounded-2xl border border-amber-200 bg-amber-50/80 p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold text-amber-950">
                      {fullWebhookUrl
                        ? "URL Webhook Aktif (Token Penuh Hanya Tampil Sekali)"
                        : "URL Webhook Terdaftar (Token Tersembunyi)"}
                    </p>
                    <p className="mt-0.5 text-xs text-amber-900">
                      {fullWebhookUrl
                        ? "Segera salin dan simpan di environment variable / middleware Anda. Setelah halaman ini ditutup, token tidak bisa dilihat lagi."
                        : `Prefix terdaftar: ${savedTemplate.webhookTokenPrefix}… — klik Rotasi Token jika Anda butuh URL lengkap baru.`}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={rotating}
                    onClick={() => setConfirmRotateOpen(true)}
                    className="inline-flex items-center gap-1.5 rounded-full border border-amber-300 bg-surface px-3.5 py-1.5 text-xs font-semibold text-amber-950 hover:bg-amber-100 disabled:opacity-50"
                  >
                    <ArrowClockwise size={14} className={rotating ? "animate-spin" : ""} />
                    {rotating ? "Merotasi..." : "Rotasi Token"}
                  </button>
                </div>

                <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-amber-200 bg-surface px-3.5 py-2.5">
                  <code className="min-w-0 flex-1 break-all font-mono text-xs text-fg">
                    {fullWebhookUrl ??
                      `${normalizedOrigin}/v1/hooks/${savedTemplate.webhookTokenPrefix}...`}
                  </code>
                  {fullWebhookUrl && (
                    <button
                      type="button"
                      onClick={() => copyText(fullWebhookUrl, "webhookUrl")}
                      className="inline-flex items-center gap-1.5 rounded-full bg-emerald-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800"
                    >
                      {copiedKey === "webhookUrl" ? (
                        <CheckCircle size={14} weight="bold" />
                      ) : (
                        <Copy size={14} />
                      )}
                      {copiedKey === "webhookUrl" ? "Tersalin" : "Salin URL"}
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Test Send + Checklist */}
          <div className="grid gap-6 lg:grid-cols-2">
            {/* Test Send Form */}
            <form
              onSubmit={handleTestSend}
              className="space-y-4 rounded-2xl border border-line bg-surface p-6"
            >
              <div className="flex items-center gap-2.5">
                <PaperPlaneTilt size={19} weight="bold" className="text-accent-bright" />
                <h3 className="font-display text-lg font-semibold text-fg">
                  Uji Kirim Sekarang
                </h3>
              </div>
              <p className="text-xs text-fg-muted">
                Mengirim pesan nyata menggunakan nilai contoh variabel di Langkah 2 ke WhatsApp
                tujuan.
              </p>

              <div>
                <label htmlFor="test-to" className="mb-1.5 block text-xs font-semibold text-fg">
                  {targetMode === "dynamic"
                    ? "Nomor / Grup Tujuan Uji (wajib untuk mode dinamis)"
                    : "Override Nomor / Grup Uji (opsional)"}
                </label>
                <input
                  id="test-to"
                  value={testTo}
                  onChange={(e) => setTestTo(e.target.value)}
                  required={targetMode === "dynamic"}
                  className={`${inputClass} font-mono`}
                  placeholder={
                    targetMode === "dynamic"
                      ? "6281234567890"
                      : defaultTarget || "Kosongkan untuk pakai target default"
                  }
                />
              </div>

              <button
                type="submit"
                disabled={!savedTemplate || testing}
                className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-full bg-emerald-700 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-emerald-800 disabled:opacity-50"
              >
                <PaperPlaneTilt size={16} weight="bold" />
                {testing
                  ? "Mengirim Uji Coba..."
                  : savedTemplate
                    ? "Kirim Pesan Uji"
                    : "Simpan Template Dulu untuk Uji Kirim"}
              </button>

              {testResult && (
                <div
                  className={`flex items-start gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${
                    testResult.ok
                      ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                      : "border-red-200 bg-red-50 text-red-800"
                  }`}
                >
                  {testResult.ok ? (
                    <CheckCircle size={16} weight="fill" className="mt-0.5 shrink-0 text-emerald-700" />
                  ) : (
                    <Warning size={16} weight="fill" className="mt-0.5 shrink-0 text-red-600" />
                  )}
                  <span>{testResult.message}</span>
                </div>
              )}
            </form>

            {/* 5-item Next Step Checklist */}
            <div className="rounded-2xl border border-line bg-surface p-6">
              <div className="flex items-center gap-2.5">
                <Sparkle size={19} weight="bold" className="text-accent-bright" />
                <h3 className="font-display text-lg font-semibold text-fg">
                  Checklist Next Step Integrasi
                </h3>
              </div>
              <ol className="mt-4 space-y-3 text-xs">
                <li className="flex items-start gap-2.5 rounded-xl border border-line-soft bg-ink-2 p-3">
                  <CheckCircle
                    size={16}
                    weight={readyDevices.length > 0 ? "fill" : "regular"}
                    className={`mt-0.5 shrink-0 ${
                      readyDevices.length > 0 ? "text-emerald-700" : "text-fg-faint"
                    }`}
                  />
                  <div>
                    <p className="font-semibold text-fg">
                      1. Device WhatsApp berstatus siap (ready)
                    </p>
                    <p className="mt-0.5 text-fg-muted">
                      {readyDevices.length > 0
                        ? `${readyDevices.length} device siap dipakai.`
                        : "Belum ada device ready — hubungkan di halaman "}
                      <Link href="/devices" className="font-semibold text-accent-bright underline">
                        /devices
                      </Link>
                      .
                    </p>
                  </div>
                </li>

                <li className="flex items-start gap-2.5 rounded-xl border border-line-soft bg-ink-2 p-3">
                  <CheckCircle
                    size={16}
                    weight={testResult?.ok ? "fill" : "regular"}
                    className={`mt-0.5 shrink-0 ${
                      testResult?.ok ? "text-emerald-700" : "text-fg-faint"
                    }`}
                  />
                  <div>
                    <p className="font-semibold text-fg">
                      2. Uji kirim berhasil diterima di nomor/grup tujuan
                    </p>
                    <p className="mt-0.5 text-fg-muted">
                      Pastikan format variabel dan isi pesan terbaca rapi di WhatsApp.
                    </p>
                  </div>
                </li>

                <li className="flex items-start gap-2.5 rounded-xl border border-line-soft bg-ink-2 p-3">
                  <Key size={16} className="mt-0.5 shrink-0 text-accent-bright" />
                  <div>
                    <p className="font-semibold text-fg">
                      3. Salin URL Webhook atau buat API Key REST
                    </p>
                    <p className="mt-0.5 text-fg-muted">
                      Untuk jalur REST API (<code className="font-mono">/v1/messages/send-template</code>), buat API Key di{" "}
                      <Link href="/api-keys" className="font-semibold text-accent-bright underline">
                        /api-keys
                      </Link>
                      .
                    </p>
                  </div>
                </li>

                <li className="flex items-start gap-2.5 rounded-xl border border-line-soft bg-ink-2 p-3">
                  <Sliders size={16} className="mt-0.5 shrink-0 text-accent-bright" />
                  <div>
                    <p className="font-semibold text-fg">
                      4. Pasang ke sistem warning / IoT / middleware
                    </p>
                    <p className="mt-0.5 text-fg-muted">
                      Tempel snippet di bawah ke Grafana, Uptime Kuma, n8n, atau backend aplikasi.
                    </p>
                  </div>
                </li>

                <li className="flex items-start gap-2.5 rounded-xl border border-line-soft bg-ink-2 p-3">
                  <Robot size={16} className="mt-0.5 shrink-0 text-accent-bright" />
                  <div>
                    <p className="font-semibold text-fg">
                      5. Verifikasi balasan AI Asisten dari WhatsApp
                    </p>
                    <p className="mt-0.5 text-fg-muted">
                      {aiFollowUpEnabled && !effectiveSensitive
                        ? "Balas pesan uji dari WhatsApp untuk memastikan AI membaca konteks notifikasi terakhir."
                        : "Tidak berlaku untuk template ini karena AI follow-up nonaktif / sensitif."}
                    </p>
                  </div>
                </li>
              </ol>
            </div>
          </div>

          {/* 5-Tab Integration Snippets */}
          <div className="rounded-2xl border border-line bg-surface p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <Code size={19} weight="bold" className="text-accent-bright" />
                <h3 className="font-display text-lg font-semibold text-fg">
                  Sample Kode &amp; Panduan Integrasi
                </h3>
              </div>
              <button
                type="button"
                onClick={() => copyText(snippets[activeTab], `snippet:${activeTab}`)}
                className="inline-flex items-center gap-1.5 rounded-full bg-emerald-700 px-4 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800"
              >
                {copiedKey === `snippet:${activeTab}` ? (
                  <CheckCircle size={14} weight="bold" />
                ) : (
                  <Copy size={14} />
                )}
                {copiedKey === `snippet:${activeTab}` ? "Tersalin" : "Salin Snippet"}
              </button>
            </div>

            <div className="mt-4 flex flex-wrap gap-2">
              {SNIPPET_TABS.map((tab) => {
                const active = activeTab === tab.key;
                return (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setActiveTab(tab.key)}
                    className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                      active
                        ? "bg-emerald-700 text-white"
                        : "bg-ink-2 text-fg-muted hover:bg-surface-2 hover:text-fg"
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            <pre className="mt-4 overflow-x-auto rounded-xl border border-line bg-ink-2 p-4 font-mono text-xs leading-relaxed text-fg">
              <code>{snippets[activeTab]}</code>
            </pre>

            <div className="mt-4 flex justify-between">
              <button
                type="button"
                onClick={() => setStep(4)}
                className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-4 py-2 text-xs font-semibold text-fg hover:bg-ink-2"
              >
                <ArrowLeft size={14} />
                Kembali ke AI Asisten
              </button>
              <Link
                href="/integrasi"
                className="inline-flex items-center gap-1.5 rounded-full border border-line bg-ink-2 px-4 py-2 text-xs font-semibold text-fg hover:bg-surface-2"
              >
                Selesai &amp; Lihat Daftar Integrasi
              </Link>
            </div>
          </div>
        </section>
      )}

      <ConfirmDialog
        open={confirmRotateOpen}
        onOpenChange={setConfirmRotateOpen}
        title="Rotasi webhook token?"
        description="Token lama akan langsung dinonaktifkan dan URL webhook baru hanya muncul satu kali."
        confirmLabel="Rotasi Token"
        tone="warning"
        loading={rotating}
        onConfirm={confirmRotateToken}
      />
    </div>
  );
}
