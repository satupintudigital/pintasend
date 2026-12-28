"use client";

import { useEffect, useMemo, useState } from "react";
import {
  ChatCircleDots,
  Check,
  Copy,
  FloppyDisk,
  Globe,
  Palette,
  Power,
  SpinnerGap,
} from "@phosphor-icons/react";
import { StatusBadge } from "@/components/ui/Badge";
import { ErrorBanner } from "@/components/ui/ErrorBanner";
import { notify } from "@/lib/notify";

interface LivechatFormState {
  widgetKey: string;
  name: string;
  isActive: boolean;
  primaryColor: string;
  title: string;
  greeting: string;
  position: "right" | "left";
  preChatEnabled: boolean;
  preChatFields: string[];
  offlineMessage: string;
  allowedDomainsText: string;
  aiPersonaId: string;
  availablePersonas: { id: string; name: string }[];
}

const DEFAULT_STATE: LivechatFormState = {
  widgetKey: "",
  name: "Livechat Website",
  isActive: true,
  primaryColor: "#10b981",
  title: "Chat dengan Kami",
  greeting: "Halo! Ada yang bisa kami bantu?",
  position: "right",
  preChatEnabled: true,
  preChatFields: ["name", "phone"],
  offlineMessage: "Tim kami sedang offline. Tinggalkan pesan Anda.",
  allowedDomainsText: "",
  aiPersonaId: "",
  availablePersonas: [] as { id: string; name: string }[],
};

const AVAILABLE_FIELDS = [
  { id: "name", label: "Nama" },
  { id: "phone", label: "Nomor HP / WhatsApp" },
  { id: "email", label: "Email" },
];

export default function LivechatChannelPage() {
  const [form, setForm] = useState<LivechatFormState>(DEFAULT_STATE);
  const [loading, setLoading] = useState(true);
  const [canEdit, setCanEdit] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [personaError, setPersonaError] = useState("");
  const [savedMsg, setSavedMsg] = useState("");
  const [copied, setCopied] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [origin, setOrigin] = useState("https://pintasend.id");

  useEffect(() => {
    async function load() {
      try {
        // Load livechat config
        const configRes = await fetch("/api/channels/livechat");
        if (!configRes.ok) throw new Error("Gagal memuat konfigurasi livechat");
        const config = await configRes.json();

        // Load available personas
        let personas = [] as { id: string; name: string }[];
        try {
          const personaRes = await fetch("/api/inbox/personas");
          if (!personaRes.ok) {
            const pErr = await personaRes.json().catch(() => ({}));
            throw new Error(pErr?.error ?? "Gagal memuat daftar persona AI");
          }
          const p = await personaRes.json();
          personas = Array.isArray(p.data) ? p.data : [];
          setPersonaError("");
        } catch (pe: unknown) {
          const msg = pe instanceof Error ? pe.message : "Gagal memuat daftar persona AI";
          setPersonaError(msg);
          notify.error(msg);
        }

        if (typeof window !== "undefined" && window.location.origin) {
          setOrigin(window.location.origin);
        }
        if (!config.ok || !config.data) {
          throw new Error(config.error ?? "Gagal memuat konfigurasi livechat");
        }
        if (typeof config.canEdit === "boolean") {
          setCanEdit(config.canEdit);
        }
        const d = config.data;
        setForm({
          widgetKey: typeof d.widgetKey === "string" ? d.widgetKey : "",
          name: typeof d.name === "string" && d.name ? d.name : "Livechat Website",
          isActive: Boolean(d.isActive),
          primaryColor:
            typeof d.theme?.primaryColor === "string" && d.theme.primaryColor
              ? d.theme.primaryColor
              : "#10b981",
          title:
            typeof d.theme?.title === "string" && d.theme.title ? d.theme.title : "Chat dengan Kami",
          greeting:
            typeof d.theme?.greeting === "string" && d.theme.greeting
              ? d.theme.greeting
              : "Halo! Ada yang bisa kami bantu?",
          position: d.theme?.position === "left" ? "left" : "right",
          preChatEnabled: typeof d.preChatForm?.enabled === "boolean" ? d.preChatForm.enabled : true,
          preChatFields: Array.isArray(d.preChatForm?.fields)
            ? (d.preChatForm.fields as unknown[]).filter((x): x is string => typeof x === "string")
            : ["name", "phone"],
          offlineMessage: typeof d.offlineMessage === "string" ? d.offlineMessage : DEFAULT_STATE.offlineMessage,
          allowedDomainsText: Array.isArray(d.allowedDomains)
            ? d.allowedDomains.join("\n")
            : "",
          aiPersonaId: typeof d.aiPersonaId === "string" ? d.aiPersonaId : "",
          availablePersonas: personas,
        });
      } catch (e: unknown) {
        const msg = e instanceof Error ? e.message : "Gagal memuat konfigurasi livechat";
        setError(msg);
        notify.error(msg);
      }
      finally {
        setLoading(false);
      }
    }
    load();
  }, []);

  const embedSnippet = useMemo(() => {
    if (!form.widgetKey) return "";
    return `<script src="${origin}/widget/v1.js" data-widget-key="${form.widgetKey}" async></script>`;
  }, [origin, form.widgetKey]);

  const standaloneUrl = useMemo(() => {
    if (!form.widgetKey) return "";
    return `${origin}/chat/${form.widgetKey}`;
  }, [origin, form.widgetKey]);

  function togglePreChatField(fieldId: string) {
    setForm((prev) => {
      const exists = prev.preChatFields.includes(fieldId);
      const next = exists
        ? prev.preChatFields.filter((f) => f !== fieldId)
        : [...prev.preChatFields, fieldId];
      return { ...prev, preChatFields: next };
    });
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setError("");
    setSavedMsg("");

    const allowedDomains = form.allowedDomainsText
      .split(/[\n,]+/)
      .map((s) => s.trim())
      .filter(Boolean);

    try {
      const res = await fetch("/api/channels/livechat", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: form.name.trim() || "Livechat Website",
          isActive: form.isActive,
          allowedDomains,
          theme: {
            primaryColor: form.primaryColor,
            title: form.title.trim() || "Chat dengan Kami",
            greeting: form.greeting.trim() || "Halo! Ada yang bisa kami bantu?",
            position: form.position,
          },
          preChatForm: {
            enabled: form.preChatEnabled,
            fields: form.preChatFields,
          },
                    offlineMessage: form.offlineMessage.trim(),
          aiPersonaId: form.aiPersonaId || null,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.ok) {
        throw new Error(json?.error ?? "Gagal menyimpan konfigurasi livechat");
      }
      setForm((prev) => ({
        ...prev,
                widgetKey: json.data?.widgetKey ?? prev.widgetKey,
        aiPersonaId: typeof json.data?.aiPersonaId === "string" ? json.data.aiPersonaId : "",
      }));
      const msg = "Konfigurasi livechat tersimpan dan disinkronkan ke edge.";
      setSavedMsg(msg);
      notify.success(msg);
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : "Gagal menyimpan konfigurasi livechat";
      setError(msg);
      notify.error(msg);
    } finally {
      setSaving(false);
    }
  }

  async function handleCopy() {
    if (!embedSnippet) return;
    try {
      await navigator.clipboard.writeText(embedSnippet);
      setCopied(true);
      notify.success("Snippet embed berhasil disalin.");
      setTimeout(() => setCopied(false), 2000);
    } catch {
      const msg = "Gagal menyalin snippet ke clipboard";
      setError(msg);
      notify.error(msg);
    }
  }

  async function handleCopyLink() {
    if (!standaloneUrl) return;
    try {
      await navigator.clipboard.writeText(standaloneUrl);
      setCopiedLink(true);
      notify.success("Link webchat berhasil disalin.");
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      const msg = "Gagal menyalin link webchat";
      setError(msg);
      notify.error(msg);
    }
  }

  if (loading) {
    return (
      <div className="flex items-center gap-3 py-12 text-fg-muted">
        <SpinnerGap size={20} className="animate-spin text-accent" />
        <span className="text-sm">Memuat konfigurator livechat…</span>
      </div>
    );
  }

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <p className="font-mono text-xs uppercase tracking-[0.2em] text-accent-bright">
              Omnichannel · Web Widget
            </p>
            <StatusBadge domain="channelType" value="livechat" />
          </div>
          <h1 className="mt-2 font-display text-3xl font-semibold leading-tight tracking-tight md:text-4xl">
            Livechat Widget
          </h1>
          <p className="mt-2 text-sm text-fg-muted">
            Pasang widget chat Shadow DOM di website Anda dan terima pesan langsung di Inbox.
          </p>
        </div>
      </div>

      {!canEdit && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Mode lihat saja: hanya <strong>Owner</strong> atau <strong>Admin Tenant</strong> yang dapat menyimpan perubahan konfigurasi widget.
        </div>
      )}

      {error && <ErrorBanner message={error} className="mt-6" />}

      {personaError && (
        <ErrorBanner
          message={`Daftar Persona AI tidak dapat dimuat: ${personaError}`}
          className="mt-4"
        />
      )}

      {savedMsg && (
        <p className="mt-6 flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
          <Check size={16} className="mt-0.5 shrink-0 text-emerald-700" weight="bold" />
          {savedMsg}
        </p>
      )}

      <div className="mt-8 grid gap-6 lg:grid-cols-12">
        {/* Form Konfigurasi */}
        <form
          onSubmit={handleSave}
          className="space-y-6 rounded-2xl border border-line bg-surface p-6 lg:col-span-7"
        >
          <div className="flex items-center justify-between border-b border-line pb-4">
            <div className="flex items-center gap-2.5">
              <Power size={18} className="text-accent-bright" />
              <div>
                <p className="text-sm font-medium text-fg">Status Widget</p>
                <p className="text-xs text-fg-muted">
                  Nonaktifkan sementara tanpa menghapus script embed.
                </p>
              </div>
            </div>
            <label className="inline-flex cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                checked={form.isActive}
                onChange={(e) => setForm((p) => ({ ...p, isActive: e.target.checked }))}
                className="h-4 w-4 accent-emerald-500"
              />
              <span className="text-sm font-medium text-fg">
                {form.isActive ? "Aktif" : "Nonaktif"}
              </span>
            </label>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-sm font-medium text-fg">Nama Channel</label>
              <input
                type="text"
                value={form.name}
                onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                className="w-full rounded-xl border border-line bg-ink-2 px-3.5 py-2.5 text-sm text-fg focus:border-accent focus:outline-none"
                placeholder="Livechat Website"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-sm font-medium text-fg">Posisi Launcher</label>
              <select
                value={form.position}
                onChange={(e) =>
                  setForm((p) => ({
                    ...p,
                    position: e.target.value === "left" ? "left" : "right",
                  }))
                }
                className="w-full rounded-xl border border-line bg-ink-2 px-3.5 py-2.5 text-sm text-fg focus:border-accent focus:outline-none"
              >
                <option value="right">Kanan Bawah</option>
                <option value="left">Kiri Bawah</option>
              </select>
            </div>
            <div>
              <label className="mb-1.5 block text-sm font-medium text-fg">Persona AI</label>
              <select
                value={form.aiPersonaId}
                onChange={(e) => setForm((p) => ({ ...p, aiPersonaId: e.target.value || "" }))}
                disabled={!canEdit}
                className="w-full rounded-xl border border-line bg-ink-2 px-3.5 py-2.5 text-sm text-fg focus:border-accent focus:outline-none"
              >
                <option value="">Tanpa persona (global)</option>
                {form.availablePersonas.length > 0 && form.availablePersonas.map((p: { id: string; name: string }) => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </select>
              <p className="text-xs text-fg-muted mt-1">
                Kosongkan untuk menggunakan persona global (semua KB aktif).
              </p>
            </div>
          </div>

          <div className="space-y-4 border-t border-line pt-5">
            <div className="flex items-center gap-2 text-sm font-semibold text-fg">
              <Palette size={17} className="text-accent-bright" />
              Tampilan & Sambutan
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-sm font-medium text-fg">Judul Header</label>
                <input
                  type="text"
                  value={form.title}
                  onChange={(e) => setForm((p) => ({ ...p, title: e.target.value }))}
                  className="w-full rounded-xl border border-line bg-ink-2 px-3.5 py-2.5 text-sm text-fg focus:border-accent focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-sm font-medium text-fg">Warna Utama</label>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={form.primaryColor}
                    onChange={(e) => setForm((p) => ({ ...p, primaryColor: e.target.value }))}
                    className="h-10 w-12 cursor-pointer rounded-lg border border-line bg-ink-2 p-1"
                  />
                  <input
                    type="text"
                    value={form.primaryColor}
                    onChange={(e) => setForm((p) => ({ ...p, primaryColor: e.target.value }))}
                    className="w-full rounded-xl border border-line bg-ink-2 px-3.5 py-2.5 font-mono text-sm text-fg focus:border-accent focus:outline-none"
                  />
                </div>
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-sm font-medium text-fg">Pesan Sambutan</label>
              <input
                type="text"
                value={form.greeting}
                onChange={(e) => setForm((p) => ({ ...p, greeting: e.target.value }))}
                className="w-full rounded-xl border border-line bg-ink-2 px-3.5 py-2.5 text-sm text-fg focus:border-accent focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-sm font-medium text-fg">Pesan Offline</label>
              <textarea
                rows={2}
                value={form.offlineMessage}
                onChange={(e) => setForm((p) => ({ ...p, offlineMessage: e.target.value }))}
                className="w-full rounded-xl border border-line bg-ink-2 px-3.5 py-2.5 text-sm text-fg focus:border-accent focus:outline-none"
              />
            </div>
          </div>

          <div className="space-y-3 border-t border-line pt-5">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm font-semibold text-fg">Pre-Chat Form</p>
                <p className="text-xs text-fg-muted">
                  Minta identitas visitor sebelum percakapan dimulai.
                </p>
              </div>
              <input
                type="checkbox"
                checked={form.preChatEnabled}
                onChange={(e) => setForm((p) => ({ ...p, preChatEnabled: e.target.checked }))}
                className="h-4 w-4 accent-emerald-500"
              />
            </div>

            {form.preChatEnabled && (
              <div className="flex flex-wrap gap-4 pt-1">
                {AVAILABLE_FIELDS.map((f) => (
                  <label key={f.id} className="inline-flex cursor-pointer items-center gap-2 text-sm text-fg">
                    <input
                      type="checkbox"
                      checked={form.preChatFields.includes(f.id)}
                      onChange={() => togglePreChatField(f.id)}
                      className="h-4 w-4 accent-emerald-500"
                    />
                    {f.label}
                  </label>
                ))}
              </div>
            )}
          </div>

          <div className="space-y-2 border-t border-line pt-5">
            <div className="flex items-center gap-2 text-sm font-semibold text-fg">
              <Globe size={17} className="text-accent-bright" />
              Allowed Domains (CORS)
            </div>
            <p className="text-xs text-fg-muted">
              Satu domain per baris (mis. <code className="text-fg">https://toko.id</code>). Kosongkan untuk mengizinkan semua domain.
            </p>
            <textarea
              rows={3}
              value={form.allowedDomainsText}
              onChange={(e) => setForm((p) => ({ ...p, allowedDomainsText: e.target.value }))}
              placeholder={"https://toko.id\nhttps://app.toko.id"}
              className="w-full rounded-xl border border-line bg-ink-2 px-3.5 py-2.5 font-mono text-xs text-fg focus:border-accent focus:outline-none"
            />
          </div>

          <div className="flex justify-end pt-2">
            <button
              type="submit"
              disabled={saving || !canEdit}
              className="inline-flex h-11 items-center gap-2 rounded-full bg-accent px-6 text-sm font-semibold text-accent-ink shadow-[0_0_28px_-10px_rgba(16,185,129,0.9)] transition-all hover:bg-accent-bright disabled:opacity-60"
            >
              {saving ? (
                <SpinnerGap size={16} className="animate-spin" />
              ) : (
                <FloppyDisk size={16} weight="bold" />
              )}
              {saving ? "Menyimpan…" : "Simpan Konfigurasi"}
            </button>
          </div>
        </form>

        {/* Live Preview & Embed Snippet */}
        <div className="space-y-6 lg:col-span-5">
          <div className="rounded-2xl border border-line bg-surface p-6">
            <h2 className="font-display text-lg font-semibold text-fg">Link Standalone Webchat</h2>
            <p className="mt-1 text-xs text-fg-muted">
              Bagikan tautan ini langsung ke pelanggan (WhatsApp bio, Instagram, atau email) tanpa perlu embed script di website.
            </p>

            {standaloneUrl ? (
              <div className="mt-4 space-y-3">
                <div className="overflow-x-auto rounded-xl border border-line bg-ink-2 px-3.5 py-2.5 font-mono text-xs text-fg">
                  {standaloneUrl}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleCopyLink}
                    className="inline-flex items-center gap-2 rounded-xl border border-line bg-ink-2 px-4 py-2 text-xs font-medium text-fg transition-colors hover:border-accent"
                  >
                    {copiedLink ? (
                      <>
                        <Check size={14} className="text-emerald-500" weight="bold" />
                        Link Tersalin!
                      </>
                    ) : (
                      <>
                        <Copy size={14} />
                        Salin Link
                      </>
                    )}
                  </button>
                  <a
                    href={`/chat/${form.widgetKey}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-xl bg-accent px-4 py-2 text-xs font-semibold text-accent-ink transition-opacity hover:opacity-90"
                  >
                    Buka Webchat ↗
                  </a>
                </div>
              </div>
            ) : (
              <p className="mt-4 rounded-xl border border-dashed border-line bg-ink-2 px-4 py-4 text-xs text-fg-muted">
                Klik <strong>Simpan Konfigurasi</strong> untuk membuat link webchat.
              </p>
            )}
          </div>

          <div className="rounded-2xl border border-line bg-surface p-6">
            <h2 className="font-display text-lg font-semibold text-fg">Embed Snippet</h2>
            <p className="mt-1 text-xs text-fg-muted">
              Tempelkan tag script ini sebelum tag penutup <code className="text-fg">&lt;/body&gt;</code> di website Anda.
            </p>

            {embedSnippet ? (
              <div className="mt-4 space-y-3">
                <pre className="overflow-x-auto rounded-xl border border-line bg-ink-2 p-3.5 font-mono text-xs text-emerald-800">
                  {embedSnippet}
                </pre>
                <button
                  type="button"
                  onClick={handleCopy}
                  className="inline-flex items-center gap-2 rounded-xl border border-line bg-ink-2 px-4 py-2 text-xs font-medium text-fg transition-colors hover:border-accent"
                >
                  {copied ? (
                    <>
                      <Check size={14} className="text-emerald-700" weight="bold" />
                      Tersalin!
                    </>
                  ) : (
                    <>
                      <Copy size={14} />
                      Salin Snippet
                    </>
                  )}
                </button>
              </div>
            ) : (
              <p className="mt-4 rounded-xl border border-dashed border-line bg-ink-2 px-4 py-4 text-xs text-fg-muted">
                Klik <strong>Simpan Konfigurasi</strong> untuk membuat <code className="text-fg">widgetKey</code> dan menampilkan snippet embed.
              </p>
            )}
          </div>

          <div className="rounded-2xl border border-line bg-surface p-6">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="font-display text-lg font-semibold text-fg">Live Preview</h2>
              <span className="rounded-full border border-line bg-ink-2 px-2.5 py-0.5 font-mono text-[11px] text-fg-muted">
                {form.position === "left" ? "Kiri" : "Kanan"} · {form.isActive ? "Aktif" : "Nonaktif"}
              </span>
            </div>

            <div className="relative flex min-h-[380px] flex-col justify-end rounded-2xl border border-line bg-ink-2 p-4">
              <div
                className={`flex flex-col ${
                  form.position === "left" ? "items-start" : "items-end"
                } gap-3`}
              >
                <div className="w-full max-w-[290px] overflow-hidden rounded-2xl border border-line bg-surface shadow-xl">
                  <div
                    className="px-4 py-3 text-white"
                    style={{ backgroundColor: form.primaryColor }}
                  >
                    <p className="text-sm font-semibold">{form.title || "Chat dengan Kami"}</p>
                    <p className="mt-0.5 text-xs opacity-90">
                      {form.greeting || form.offlineMessage}
                    </p>
                  </div>

                  <div className="space-y-2.5 p-3.5 text-xs">
                    {form.preChatEnabled ? (
                      <div className="space-y-2">
                        <p className="text-fg-muted">
                          Silakan isi data singkat sebelum memulai chat:
                        </p>
                        {form.preChatFields.map((f) => (
                          <div
                            key={f}
                            className="rounded-lg border border-line bg-ink-2 px-3 py-2 text-fg-muted"
                          >
                            {f === "name"
                              ? "Nama Anda"
                              : f === "phone"
                                ? "Nomor WhatsApp / HP"
                                : "Alamat Email"}
                          </div>
                        ))}
                        <div
                          className="rounded-lg py-2 text-center font-semibold text-white"
                          style={{ backgroundColor: form.primaryColor }}
                        >
                          Mulai Chat
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-2">
                        <div className="max-w-[85%] rounded-xl rounded-bl-sm border border-line bg-ink-2 px-3 py-2 text-fg">
                          {form.greeting || "Halo! Ada yang bisa kami bantu?"}
                        </div>
                        <div
                          className="ml-auto max-w-[80%] rounded-xl rounded-br-sm px-3 py-2 text-white"
                          style={{ backgroundColor: form.primaryColor }}
                        >
                          Halo, saya mau tanya produk.
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="border-t border-line px-3 py-2 text-center text-[10px] text-fg-muted">
                    via PintaSend
                  </div>
                </div>

                <div
                  className="flex h-12 w-12 items-center justify-center rounded-full text-white shadow-lg"
                  style={{ backgroundColor: form.primaryColor }}
                >
                  <ChatCircleDots size={24} weight="fill" />
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
