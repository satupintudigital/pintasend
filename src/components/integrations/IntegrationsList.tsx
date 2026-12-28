"use client";

import { useState } from "react";
import Link from "next/link";
import {
  ArrowClockwise,
  CheckCircle,
  Copy,
  Lightning,
  PencilSimple,
  PlugsConnected,
  Plus,
  Robot,
  ShieldWarning,
  Trash,
  Warning,
  X,
} from "@phosphor-icons/react";
import {
  NOTIFICATION_PRESETS,
  type NotificationCategory,
  type NotificationTargetMode,
} from "@/lib/notifications/presets";
import type { NotificationTemplateRecord } from "@/lib/notifications/store";
import { Badge } from "@/components/ui/Badge";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { ErrorBanner } from "@/components/ui/ErrorBanner";
import { RefreshButton } from "@/components/ui/RefreshButton";
import { formatDateTime, formatNumber } from "@/lib/format";
import { notify } from "@/lib/notify";

interface IntegrationsListProps {
  initialTemplates: NotificationTemplateRecord[];
  webhookOrigin: string;
}

const CATEGORY_LABELS: Record<NotificationCategory, string> = {
  alert: "Alert",
  transactional: "Transaksional",
  security: "Keamanan",
  crm: "CRM",
};

const TARGET_MODE_LABELS: Record<NotificationTargetMode, string> = {
  number: "Nomor Tetap",
  group: "Grup WA",
  dynamic: "Dinamis",
};

function formatLastTriggered(iso: string | null): string {
  if (!iso) return "Belum pernah dipicu";
  const formatted = formatDateTime(iso);
  return formatted === "-" ? iso : formatted;
}

export function IntegrationsList({ initialTemplates, webhookOrigin }: IntegrationsListProps) {
  const [templates, setTemplates] = useState<NotificationTemplateRecord[]>(initialTemplates);
  const [prevInitialTemplates, setPrevInitialTemplates] = useState(initialTemplates);
  if (prevInitialTemplates !== initialTemplates) {
    setPrevInitialTemplates(initialTemplates);
    setTemplates(initialTemplates);
  }
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [rotatedBanner, setRotatedBanner] = useState<{
    name: string;
    webhookUrl: string;
  } | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [confirmAction, setConfirmAction] = useState<{
    type: "rotate" | "delete";
    template: NotificationTemplateRecord;
  } | null>(null);

  const normalizedOrigin = webhookOrigin.replace(/\/+$/, "");

  async function handleToggleActive(tpl: NotificationTemplateRecord) {
    if (busyId) return;
    setBusyId(tpl.id);
    setError("");
    try {
      const res = await fetch(`/api/integrations/notifications/${tpl.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isActive: !tpl.isActive }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Gagal mengubah status template");
      setTemplates((prev) => prev.map((t) => (t.id === tpl.id ? data.template : t)));
      notify.success(
        tpl.isActive
          ? `Template "${tpl.name}" dinonaktifkan.`
          : `Template "${tpl.name}" diaktifkan.`,
      );
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Gagal mengubah status template";
      setError(msg);
      notify.error(msg);
    } finally {
      setBusyId(null);
    }
  }

  async function confirmRotateToken(tpl: NotificationTemplateRecord) {
    setBusyId(tpl.id);
    setError("");
    try {
      const res = await fetch(`/api/integrations/notifications/${tpl.id}/rotate-token`, {
        method: "POST",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Gagal merotasi webhook token");
      setTemplates((prev) => prev.map((t) => (t.id === tpl.id ? data.template : t)));
      setRotatedBanner({
        name: tpl.name,
        webhookUrl: `${normalizedOrigin}/v1/hooks/${data.webhookToken}`,
      });
      notify.success(`Token webhook untuk "${tpl.name}" berhasil dirotasi.`);
      setConfirmAction(null);
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Gagal merotasi webhook token";
      setError(msg);
      throw new Error(msg);
    } finally {
      setBusyId(null);
    }
  }

  async function confirmDelete(tpl: NotificationTemplateRecord) {
    setBusyId(tpl.id);
    setError("");
    try {
      const res = await fetch(`/api/integrations/notifications/${tpl.id}`, {
        method: "DELETE",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Gagal menghapus template");
      setTemplates((prev) => prev.filter((t) => t.id !== tpl.id));
      notify.success(`Template "${tpl.name}" berhasil dihapus.`);
      setConfirmAction(null);
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Gagal menghapus template";
      setError(msg);
      throw new Error(msg);
    } finally {
      setBusyId(null);
    }
  }

  async function copyWebhookUrl(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedUrl(true);
      notify.success("URL webhook berhasil disalin.");
      setTimeout(() => setCopiedUrl(false), 2000);
    } catch {
      notify.error("Gagal menyalin URL webhook ke clipboard.");
    }
  }

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="font-mono text-xs uppercase tracking-[0.2em] text-accent-bright">
            Pengaturan · Integrasi
          </p>
          <h1 className="mt-2 font-display text-3xl font-semibold leading-tight tracking-tight text-fg md:text-4xl">
            Template Notifikasi &amp; Webhook
          </h1>
          <p className="mt-2 max-w-2xl text-sm text-fg-muted">
            Siapkan notifikasi otomatis untuk alert IoT, monitoring server, OTP, invoice, dan
            middleware (n8n, Grafana, Uptime Kuma) lewat Inbound Webhook atau{" "}
            <code className="font-mono text-accent-bright">POST /v1/messages/send-template</code>.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <RefreshButton size="sm" />
          <Link
            href="/integrasi/wizard"
            className="inline-flex min-h-11 items-center gap-2 rounded-full bg-emerald-700 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-emerald-800"
          >
            <Plus size={17} weight="bold" />
            Buat Template Baru
          </Link>
        </div>
      </div>

      {error && <ErrorBanner message={error} />}

      {/* Banner satu-kali setelah rotasi token */}
      {rotatedBanner && (
        <div className="rounded-2xl border border-amber-300 bg-amber-50 p-5">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <Warning size={20} weight="fill" className="mt-0.5 shrink-0 text-amber-700" />
              <div>
                <p className="text-sm font-semibold text-amber-950">
                  URL Webhook Baru untuk &ldquo;{rotatedBanner.name}&rdquo;
                </p>
                <p className="mt-0.5 text-xs text-amber-900">
                  Simpan URL ini sekarang. Token penuh hanya ditampilkan satu kali demi keamanan.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setRotatedBanner(null)}
              aria-label="Tutup banner token"
              className="rounded-lg p-1 text-amber-800 hover:bg-amber-100"
            >
              <X size={16} />
            </button>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-amber-200 bg-surface px-3.5 py-2.5">
            <code className="min-w-0 flex-1 break-all font-mono text-xs text-fg">
              {rotatedBanner.webhookUrl}
            </code>
            <button
              type="button"
              onClick={() => copyWebhookUrl(rotatedBanner.webhookUrl)}
              className="inline-flex items-center gap-1.5 rounded-full bg-emerald-700 px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-emerald-800"
            >
              {copiedUrl ? <CheckCircle size={14} weight="bold" /> : <Copy size={14} />}
              {copiedUrl ? "Tersalin" : "Salin URL"}
            </button>
          </div>
        </div>
      )}

      {/* Daftar Template atau Empty State */}
      {templates.length === 0 ? (
        <div className="rounded-2xl border border-line bg-surface p-8 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-emerald-200 bg-emerald-50 text-emerald-700">
            <PlugsConnected size={24} weight="bold" />
          </div>
          <h2 className="mt-4 font-display text-xl font-semibold text-fg">
            Belum ada template notifikasi
          </h2>
          <p className="mx-auto mt-1.5 max-w-md text-sm text-fg-muted">
            Mulai dari salah satu preset siap pakai di bawah atau buka wizard untuk merakit
            notifikasi WhatsApp pertama Anda.
          </p>
          <div className="mt-6">
            <Link
              href="/integrasi/wizard"
              className="inline-flex min-h-11 items-center gap-2 rounded-full bg-emerald-700 px-6 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-emerald-800"
            >
              <Lightning size={17} weight="fill" />
              Buka Wizard Integrasi
            </Link>
          </div>
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {templates.map((tpl) => {
            const isBusy = busyId === tpl.id;
            return (
              <div
                key={tpl.id}
                className="flex flex-col justify-between rounded-2xl border border-line bg-surface p-5 shadow-xs transition-colors hover:border-slate-300"
              >
                <div>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="truncate font-display text-lg font-semibold text-fg">
                          {tpl.name}
                        </h2>
                        <Badge tone={tpl.isActive ? "success" : "neutral"}>
                          {tpl.isActive ? "Aktif" : "Nonaktif"}
                        </Badge>
                      </div>
                      <p className="mt-1 font-mono text-xs text-fg-muted">{tpl.slug}</p>
                    </div>

                    <Badge tone="neutral">
                      {CATEGORY_LABELS[tpl.category] ?? tpl.category}
                    </Badge>
                  </div>

                  {/* Metadata ringkas */}
                  <div className="mt-4 grid grid-cols-2 gap-2.5 rounded-xl border border-line-soft bg-ink-2 p-3 text-xs">
                    <div>
                      <p className="text-fg-faint">Token Prefix</p>
                      <p className="mt-0.5 font-mono font-medium text-fg">
                        {tpl.webhookTokenPrefix}…
                      </p>
                    </div>
                    <div>
                      <p className="text-fg-faint">Mode Target</p>
                      <p className="mt-0.5 font-medium text-fg">
                        {TARGET_MODE_LABELS[tpl.targetMode]}
                        {tpl.defaultTarget ? ` · ${tpl.defaultTarget}` : ""}
                      </p>
                    </div>
                    <div>
                      <p className="text-fg-faint">Total Terkirim</p>
                      <p className="mt-0.5 font-medium text-fg bk-tabular">
                        {formatNumber(tpl.triggerCount)} kali
                      </p>
                    </div>
                    <div>
                      <p className="text-fg-faint">Terakhir Dipicu</p>
                      <p className="mt-0.5 truncate font-medium text-fg">
                        {formatLastTriggered(tpl.lastTriggeredAt)}
                      </p>
                    </div>
                  </div>

                  {/* Badge AI / Sensitif */}
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    {tpl.isSensitive ? (
                      <Badge tone="warning" className="gap-1.5">
                        <ShieldWarning size={13} weight="fill" />
                        Sensitif · AI Off
                      </Badge>
                    ) : tpl.aiFollowUpEnabled ? (
                      <Badge tone="success" className="gap-1.5">
                        <Robot size={13} weight="fill" />
                        AI Follow-up Aktif
                      </Badge>
                    ) : (
                      <Badge tone="neutral" className="gap-1.5">
                        <Robot size={13} />
                        AI Follow-up Nonaktif
                      </Badge>
                    )}
                    <span className="text-[11px] text-fg-faint">
                      {tpl.variables.length} variabel
                    </span>
                  </div>
                </div>

                {/* Aksi */}
                <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-line-soft pt-3.5">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => handleToggleActive(tpl)}
                    className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors disabled:opacity-50 ${
                      tpl.isActive
                        ? "border border-line bg-ink-2 text-fg hover:bg-surface-2"
                        : "bg-emerald-700 text-white hover:bg-emerald-800"
                    }`}
                  >
                    {tpl.isActive ? "Nonaktifkan" : "Aktifkan"}
                  </button>

                  <Link
                    href={`/integrasi/wizard?edit=${tpl.id}`}
                    className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-3.5 py-1.5 text-xs font-semibold text-fg transition-colors hover:bg-ink-2"
                  >
                    <PencilSimple size={14} />
                    Edit &amp; Snippet
                  </Link>

                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => setConfirmAction({ type: "rotate", template: tpl })}
                    className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-3.5 py-1.5 text-xs font-semibold text-fg-muted transition-colors hover:bg-ink-2 hover:text-fg disabled:opacity-50"
                  >
                    <ArrowClockwise size={14} />
                    Rotasi Token
                  </button>

                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => setConfirmAction({ type: "delete", template: tpl })}
                    className="ml-auto inline-flex items-center gap-1 rounded-full border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-700 transition-colors hover:bg-red-100 disabled:opacity-50"
                  >
                    <Trash size={14} />
                    Hapus
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Preset Shortcuts Grid */}
      <section className="rounded-2xl border border-line bg-surface p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-lg font-semibold text-fg">
              Mulai Cepat dari Preset Use Case
            </h2>
            <p className="mt-0.5 text-xs text-fg-muted">
              Pilih skenario yang paling dekat dengan alur sistem Anda — isi pesan &amp; variabel
              otomatis terisi.
            </p>
          </div>
          <Link
            href="/integrasi/wizard"
            className="text-xs font-semibold text-accent-bright hover:underline"
          >
            Lihat semua di wizard →
          </Link>
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {NOTIFICATION_PRESETS.map((preset) => (
            <Link
              key={preset.key}
              href={`/integrasi/wizard?preset=${preset.key}`}
              className="group rounded-xl border border-line bg-ink-2 p-3.5 transition-colors hover:border-emerald-400 hover:bg-surface"
            >
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-semibold text-fg group-hover:text-accent-bright">
                  {preset.title}
                </p>
                {preset.isSensitive && (
                  <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-900">
                    Sensitif
                  </span>
                )}
              </div>
              <p className="mt-1 line-clamp-2 text-xs text-fg-muted">{preset.description}</p>
            </Link>
          ))}
        </div>
      </section>

      <ConfirmDialog
        open={confirmAction !== null}
        onOpenChange={(open) => {
          if (!open) setConfirmAction(null);
        }}
        title={
          confirmAction?.type === "delete"
            ? "Hapus template notifikasi?"
            : "Rotasi webhook token?"
        }
        description={
          confirmAction?.type === "delete"
            ? `Hapus template "${confirmAction.template.name}" (${confirmAction.template.slug})? Semua integrasi webhook dan API dengan template ini akan berhenti.`
            : confirmAction
              ? `Rotasi webhook token untuk "${confirmAction.template.name}"? URL webhook lama akan langsung berhenti bekerja.`
              : ""
        }
        confirmLabel={confirmAction?.type === "delete" ? "Hapus Template" : "Rotasi Token"}
        tone={confirmAction?.type === "delete" ? "danger" : "warning"}
        loading={Boolean(confirmAction && busyId === confirmAction.template.id)}
        onConfirm={async () => {
          if (!confirmAction) return;
          if (confirmAction.type === "delete") {
            await confirmDelete(confirmAction.template);
          } else {
            await confirmRotateToken(confirmAction.template);
          }
        }}
      />
    </div>
  );
}
