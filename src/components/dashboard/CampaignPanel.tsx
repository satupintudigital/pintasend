"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useForm, type FieldNamesMarkedBoolean } from "react-hook-form";
import { z } from "zod";
import {
  Eye,
  FloppyDisk,
  Megaphone,
  Pause,
  PencilSimple,
  Play,
  Plus,
  ShieldCheck,
  Sparkle,
  SpinnerGap,
  Stop,
  Trash,
  X,
} from "@phosphor-icons/react";
import {
  DataTable,
  DataTableColumnHeader,
  type DataTableColumnDef,
} from "@/components/data-table";
import {
  FormDialog,
  FormField,
  FormInput,
  FormSelect,
  FormTextarea,
  zodResolver,
} from "@/components/form";
import { StatusBadge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Dialog } from "@/components/ui/Dialog";
import { ErrorBanner } from "@/components/ui/ErrorBanner";
import { RefreshButton } from "@/components/ui/RefreshButton";
import { Select, Switch } from "@/components/ui/controls";
import { formatDateTime, formatNumber } from "@/lib/format";
import { notify } from "@/lib/notify";

export interface CampaignView {
  id: string;
  name: string;
  status: string;
  deviceLabel: string | null;
  totalRecipients: number;
  sentCount: number;
  failedCount: number;
  skippedCount: number;
  scheduledAt: string | null;
  createdAt: string;
}

interface RecipientView {
  id: string;
  chatId: string;
  name: string | null;
  status: string;
  error: string | null;
  sentAt?: string | null;
}

interface CampaignDetail extends CampaignView {
  messageBody: string;
  mediaType: string | null;
  mediaUrl: string | null;
  filename?: string | null;
  audienceTag?: string | null;
  minDelaySec?: number;
  maxDelaySec?: number;
  failReason: string | null;
  recipients: RecipientView[];
}

interface DeviceLite {
  id: string;
  label: string;
  status: string;
}

interface CampaignAlbumItem {
  url: string;
  type: string;
  filename: string;
  mimetype: string;
  size: number;
}

interface OutreachGateSettings {
  enabled: boolean;
  maxNoResponse: number;
  cooldownDays: number;
  minGapHours: number;
}

interface OutreachGateDraft {
  enabled: boolean;
  maxNoResponse: string;
  cooldownDays: string;
  minGapHours: string;
}

function toOutreachDraft(settings: OutreachGateSettings): OutreachGateDraft {
  return {
    enabled: settings.enabled,
    maxNoResponse: String(settings.maxNoResponse),
    cooldownDays: String(settings.cooldownDays),
    minGapHours: String(settings.minGapHours),
  };
}

function parseStrictIntInRange(raw: string, min: number, max: number): number | null {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const num = Number(trimmed);
  if (!Number.isSafeInteger(num) || num < min || num > max) return null;
  return num;
}

const fieldClass =
  "min-h-11 w-full rounded-xl border border-line bg-ink-2 px-3.5 py-2.5 text-sm text-fg placeholder:text-fg-faint transition-colors focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/30";
const btnPrimary =
  "inline-flex items-center justify-center gap-2 rounded-xl bg-accent px-4 py-2.5 text-sm font-semibold text-accent-ink transition-opacity hover:opacity-90 disabled:opacity-50";
const btnGhost =
  "inline-flex items-center justify-center gap-2 rounded-xl border border-line px-3 py-2 text-xs text-fg-muted transition-colors hover:bg-surface-2 hover:text-fg disabled:opacity-50";

const STATUS_FILTERS = [
  { value: "all", label: "Semua status" },
  { value: "draft", label: "Draf" },
  { value: "scheduled", label: "Terjadwal" },
  { value: "running", label: "Berjalan" },
  { value: "paused", label: "Dijeda" },
  { value: "completed", label: "Selesai" },
  { value: "failed", label: "Gagal" },
  { value: "cancelled", label: "Dibatalkan" },
] as const;

const MEDIA_TYPE_OPTIONS = [
  { value: "", label: "Tanpa media" },
  { value: "image", label: "Gambar" },
  { value: "video", label: "Video" },
  { value: "audio", label: "Audio" },
  { value: "document", label: "Dokumen" },
] as const;

const editCampaignSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, "Nama campaign wajib diisi")
      .max(100, "Nama maksimal 100 karakter"),
    messageBody: z
      .string()
      .min(1, "Isi pesan wajib diisi")
      .max(4096, "Isi pesan maksimal 4096 karakter")
      .refine((v) => v.trim().length > 0, "Isi pesan wajib diisi"),
    mediaType: z.enum(["", "image", "video", "audio", "document"]),
    mediaUrl: z.string().trim().max(2048, "URL media terlalu panjang"),
    filename: z.string().trim().max(200, "Nama file maksimal 200 karakter"),
    audienceTag: z.string().trim().max(100, "Tag audiens maksimal 100 karakter"),
    minDelaySec: z
      .number({ message: "Jeda minimum harus berupa angka" })
      .finite("Jeda minimum tidak valid")
      .min(3, "Jeda minimum minimal 3 detik")
      .max(60, "Jeda minimum maksimal 60 detik"),
    maxDelaySec: z
      .number({ message: "Jeda maksimum harus berupa angka" })
      .finite("Jeda maksimum tidak valid")
      .min(3, "Jeda maksimum minimal 3 detik")
      .max(60, "Jeda maksimum maksimal 60 detik"),
    scheduledAt: z.string().trim(),
  })
  .refine((v) => v.maxDelaySec >= v.minDelaySec, {
    message: "Jeda maksimum harus lebih besar atau sama dengan jeda minimum",
    path: ["maxDelaySec"],
  })
  .refine((v) => !(v.mediaType && !v.mediaUrl.trim()), {
    message: "URL media wajib diisi jika tipe media dipilih",
    path: ["mediaUrl"],
  })
  .refine((v) => !(v.mediaUrl.trim() && !v.mediaType), {
    message: "Pilih tipe media terlebih dahulu",
    path: ["mediaType"],
  });

type EditCampaignFormValues = z.infer<typeof editCampaignSchema>;

const DEFAULT_EDIT_VALUES: EditCampaignFormValues = {
  name: "",
  messageBody: "",
  mediaType: "",
  mediaUrl: "",
  filename: "",
  audienceTag: "",
  minDelaySec: 5,
  maxDelaySec: 15,
  scheduledAt: "",
};

function toDateTimeLocalValue(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function progressPct(c: CampaignView): number {
  const done = c.sentCount + c.failedCount + c.skippedCount;
  if (!c.totalRecipients) return 0;
  return Math.min(100, Math.round((done / c.totalRecipients) * 100));
}

function canCancelOrDelete(status: string): boolean {
  return status === "draft" || status === "scheduled" || status === "running" || status === "paused";
}

function buildEditPatchPayload(
  values: EditCampaignFormValues,
  dirty: Partial<Readonly<FieldNamesMarkedBoolean<EditCampaignFormValues>>>,
  loadedDetail: CampaignDetail | null,
): Record<string, unknown> {
  const payload: Record<string, unknown> = {};
  const includeAll = !loadedDetail;

  if (includeAll || dirty.name) {
    payload.name = values.name.trim();
  }
  if (includeAll || dirty.messageBody) {
    payload.messageBody = values.messageBody;
  }
  if (includeAll || dirty.mediaType || dirty.mediaUrl) {
    payload.mediaType = values.mediaType ? values.mediaType : null;
    payload.mediaUrl = values.mediaUrl.trim() ? values.mediaUrl.trim() : null;
  }
  if (includeAll || dirty.filename) {
    payload.filename = values.filename.trim() ? values.filename.trim() : null;
  }
  if (includeAll || dirty.audienceTag) {
    payload.audienceTag = values.audienceTag.trim() ? values.audienceTag.trim() : null;
  }
  if (includeAll || dirty.minDelaySec || dirty.maxDelaySec) {
    payload.minDelaySec = values.minDelaySec;
    payload.maxDelaySec = values.maxDelaySec;
  }
  if (includeAll || dirty.scheduledAt) {
    payload.scheduledAt = values.scheduledAt.trim()
      ? new Date(values.scheduledAt).toISOString()
      : null;
  }

  return payload;
}

export function CampaignPanel({ hasAddon }: { hasAddon: boolean }) {
  const [campaigns, setCampaigns] = useState<CampaignView[]>([]);
  const [addonActive, setAddonActive] = useState(hasAddon);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [devices, setDevices] = useState<DeviceLite[]>([]);

  // Filter status di toolbar DataTable
  const [statusFilter, setStatusFilter] = useState<string>("all");

  // Form buat campaign
  const [showCreate, setShowCreate] = useState(false);
  const [saving, setSaving] = useState(false);
  const [name, setName] = useState("");
  const [deviceId, setDeviceId] = useState("");
  const [audienceTag, setAudienceTag] = useState("");
  const [messageBody, setMessageBody] = useState("Hai {{nama}}, ada promo spesial untukmu!");
  const [mediaType, setMediaType] = useState("");
  const [mediaUrl, setMediaUrl] = useState("");
  const [mediaMode, setMediaMode] = useState<"none" | "single" | "album">("none");
  const [albumItems, setAlbumItems] = useState<CampaignAlbumItem[]>([]);
  const [albumUploading, setAlbumUploading] = useState(false);
  const [minDelaySec, setMinDelaySec] = useState(5);
  const [maxDelaySec, setMaxDelaySec] = useState(15);
  const [scheduledAt, setScheduledAt] = useState("");

  // Asisten template AI
  const [aiPrompt, setAiPrompt] = useState("");
  const [aiBusy, setAiBusy] = useState(false);

  // Detail modal + penerima DataTable
  const [detailId, setDetailId] = useState<string | null>(null);
  const [detail, setDetail] = useState<CampaignDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [detailLastUpdated, setDetailLastUpdated] = useState<Date | null>(null);
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);

  // Edit draft FormDialog
  const [editingTarget, setEditingTarget] = useState<CampaignView | null>(null);
  const [editingDetail, setEditingDetail] = useState<CampaignDetail | null>(null);
  const [editOpen, setEditOpen] = useState(false);
  const [editLoading, setEditLoading] = useState(false);

  const editForm = useForm<EditCampaignFormValues>({
    resolver: zodResolver(editCampaignSchema),
    defaultValues: DEFAULT_EDIT_VALUES,
  });

  // ConfirmDialog hapus draft / batalkan campaign
  const [confirmTarget, setConfirmTarget] = useState<CampaignView | null>(null);
  const [bulkConfirm, setBulkConfirm] = useState<{
    rows: CampaignView[];
    clearSelection: () => void;
  } | null>(null);

  // Aturan Gate Tanpa Respons
  const [outreachSettings, setOutreachSettings] = useState<OutreachGateDraft>({
    enabled: true,
    maxNoResponse: "2",
    cooldownDays: "30",
    minGapHours: "24",
  });
  const [outreachBaseline, setOutreachBaseline] = useState<OutreachGateDraft | null>(null);
  const [outreachLoading, setOutreachLoading] = useState(true);
  const [outreachSaving, setOutreachSaving] = useState(false);
  const [outreachError, setOutreachError] = useState<string | null>(null);

  const loadOutreachSettings = useCallback(async () => {
    setOutreachLoading(true);
    setOutreachError(null);
    try {
      const res = await fetch("/api/campaigns/outreach-settings");
      const data = (await res.json().catch(() => ({}))) as Partial<OutreachGateSettings> & {
        ok?: boolean;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        throw new Error(data.error ?? "Gagal memuat aturan gate tanpa respons");
      }
      const next = toOutreachDraft({
        enabled: Boolean(data.enabled),
        maxNoResponse: Number(data.maxNoResponse ?? 2),
        cooldownDays: Number(data.cooldownDays ?? 30),
        minGapHours: Number(data.minGapHours ?? 24),
      });
      setOutreachSettings(next);
      setOutreachBaseline(next);
    } catch (e) {
      setOutreachError(e instanceof Error ? e.message : "Gagal memuat aturan gate tanpa respons");
    } finally {
      setOutreachLoading(false);
    }
  }, []);

  const saveOutreachSettings = useCallback(async () => {
    const maxNoResponse = parseStrictIntInRange(outreachSettings.maxNoResponse, 1, 10);
    if (maxNoResponse === null) {
      const msg = "Batas tanpa respons harus bilangan bulat antara 1–10 (tidak boleh kosong atau desimal).";
      setOutreachError(msg);
      notify.error(msg);
      return;
    }
    const cooldownDays = parseStrictIntInRange(outreachSettings.cooldownDays, 1, 365);
    if (cooldownDays === null) {
      const msg = "Cooldown harus bilangan bulat antara 1–365 hari (tidak boleh kosong atau desimal).";
      setOutreachError(msg);
      notify.error(msg);
      return;
    }
    const minGapHours = parseStrictIntInRange(outreachSettings.minGapHours, 0, 168);
    if (minGapHours === null) {
      const msg = "Jeda minimal harus bilangan bulat antara 0–168 jam (tidak boleh kosong atau desimal).";
      setOutreachError(msg);
      notify.error(msg);
      return;
    }
    setOutreachSaving(true);
    setOutreachError(null);
    try {
      const res = await fetch("/api/campaigns/outreach-settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          enabled: outreachSettings.enabled,
          maxNoResponse,
          cooldownDays,
          minGapHours,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as Partial<OutreachGateSettings> & {
        ok?: boolean;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        throw new Error(data.error ?? "Gagal menyimpan aturan gate tanpa respons");
      }
      const saved = toOutreachDraft({
        enabled: Boolean(data.enabled),
        maxNoResponse: Number(data.maxNoResponse ?? maxNoResponse),
        cooldownDays: Number(data.cooldownDays ?? cooldownDays),
        minGapHours: Number(data.minGapHours ?? minGapHours),
      });
      setOutreachSettings(saved);
      setOutreachBaseline(saved);
      notify.success("Aturan gate tanpa respons disimpan.");
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Gagal menyimpan aturan gate tanpa respons";
      setOutreachError(msg);
      notify.error(msg);
    } finally {
      setOutreachSaving(false);
    }
  }, [outreachSettings]);

  const outreachDirty =
    outreachBaseline !== null &&
    (outreachSettings.enabled !== outreachBaseline.enabled ||
      outreachSettings.maxNoResponse.trim() !== outreachBaseline.maxNoResponse.trim() ||
      outreachSettings.cooldownDays.trim() !== outreachBaseline.cooldownDays.trim() ||
      outreachSettings.minGapHours.trim() !== outreachBaseline.minGapHours.trim());

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/campaigns");
      const data = (await res.json().catch(() => ({}))) as {
        campaigns?: CampaignView[];
        addonActive?: boolean;
        error?: string;
      };
      if (!res.ok) throw new Error(data.error ?? "Gagal memuat campaign");
      setCampaigns(data.campaigns ?? []);
      setAddonActive(Boolean(data.addonActive));
      setLastUpdated(new Date());
    } catch (e) {
      const message = e instanceof Error ? e.message : "Gagal memuat campaign";
      setError(message);
      notify.error(message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => {
      void load();
      void loadOutreachSettings();
      void fetch("/api/devices")
        .then(async (r) => {
          const d = (await r.json().catch(() => ({}))) as {
            devices?: DeviceLite[];
            error?: string;
          };
          if (!r.ok) {
            throw new Error(d.error ?? "Gagal memuat daftar device");
          }
          setDevices((d.devices ?? []).filter((x) => x.status === "ready"));
        })
        .catch((err) => {
          notify.error(err instanceof Error ? err.message : "Gagal memuat daftar device");
        });
    }, 0);
    return () => clearTimeout(t);
  }, [load, loadOutreachSettings]);

  const fetchDetail = useCallback(async (id: string, showSpinner = false) => {
    if (showSpinner) setDetailLoading(true);
    setDetailError(null);
    try {
      const res = await fetch(`/api/campaigns/${id}`);
      const data = (await res.json().catch(() => ({}))) as {
        campaign?: CampaignDetail;
        error?: string;
      };
      if (!res.ok || !data.campaign) {
        throw new Error(data.error ?? "Gagal memuat detail campaign");
      }
      setDetail(data.campaign);
      setDetailLastUpdated(new Date());
    } catch (e) {
      const message = e instanceof Error ? e.message : "Gagal memuat detail campaign";
      setDetailError(message);
      if (showSpinner) notify.error(message);
    } finally {
      if (showSpinner) setDetailLoading(false);
    }
  }, []);

  // Polling detail saat dialog terbuka.
  useEffect(() => {
    if (!detailId) return;
    let stop = false;
    async function poll() {
      try {
        const res = await fetch(`/api/campaigns/${detailId}`);
        const data = (await res.json().catch(() => ({}))) as {
          campaign?: CampaignDetail;
          error?: string;
        };
        if (stop) return;
        if (!res.ok || !data.campaign) {
          setDetailError(data.error ?? "Gagal memperbarui detail campaign");
          return;
        }
        setDetail(data.campaign);
        setDetailError(null);
        setDetailLastUpdated(new Date());
      } catch (e) {
        if (!stop) {
          setDetailError(e instanceof Error ? e.message : "Gagal memperbarui detail campaign");
        }
      } finally {
        if (!stop) setDetailLoading(false);
      }
    }
    void poll();
    const t = setInterval(poll, 5000);
    return () => {
      stop = true;
      clearInterval(t);
    };
  }, [detailId]);

  const openDetail = useCallback((id: string) => {
    setDetailId(id);
    setDetail(null);
    setDetailError(null);
    setDetailLoading(true);
  }, []);

  const openEditDraft = useCallback(
    async (campaign: CampaignView) => {
      setEditingTarget(campaign);
      setEditingDetail(null);
      setEditOpen(true);
      setEditLoading(true);
      editForm.reset({
        ...DEFAULT_EDIT_VALUES,
        name: campaign.name,
        scheduledAt: toDateTimeLocalValue(campaign.scheduledAt),
      });

      try {
        const res = await fetch(`/api/campaigns/${campaign.id}`);
        const data = (await res.json().catch(() => ({}))) as {
          campaign?: CampaignDetail;
          error?: string;
        };
        if (!res.ok || !data.campaign) {
          throw new Error(data.error ?? "Gagal memuat data draf campaign");
        }
        const c = data.campaign;
        setEditingDetail(c);
        editForm.reset({
          name: c.name ?? "",
          messageBody: c.messageBody ?? "",
          mediaType:
            c.mediaType === "image" ||
            c.mediaType === "video" ||
            c.mediaType === "audio" ||
            c.mediaType === "document"
              ? c.mediaType
              : "",
          mediaUrl: c.mediaUrl ?? "",
          filename: c.filename ?? "",
          audienceTag: c.audienceTag ?? "",
          minDelaySec: typeof c.minDelaySec === "number" ? c.minDelaySec : 5,
          maxDelaySec: typeof c.maxDelaySec === "number" ? c.maxDelaySec : 15,
          scheduledAt: toDateTimeLocalValue(c.scheduledAt),
        });
      } catch (e) {
        const message = e instanceof Error ? e.message : "Gagal memuat data draf campaign";
        notify.error(message);
        setEditOpen(false);
        setEditingTarget(null);
      } finally {
        setEditLoading(false);
      }
    },
    [editForm],
  );

  async function handleSaveEditDraft(values: EditCampaignFormValues) {
    if (!editingTarget) return;
    const payload = buildEditPatchPayload(values, editForm.formState.dirtyFields, editingDetail);
    if (Object.keys(payload).length === 0) {
      notify.info("Tidak ada perubahan untuk disimpan");
      setEditOpen(false);
      setEditingTarget(null);
      setEditingDetail(null);
      return;
    }

    try {
      const res = await fetch(`/api/campaigns/${editingTarget.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        const msg = data.error ?? "Gagal memperbarui draf campaign";
        notify.error(msg);
        editForm.setError("root.serverError", { type: "server", message: msg });
        return;
      }

      notify.success(`Draf "${values.name.trim()}" diperbarui`);
      setEditOpen(false);
      const editedId = editingTarget.id;
      setEditingTarget(null);
      setEditingDetail(null);
      editForm.reset(DEFAULT_EDIT_VALUES);
      await load();
      if (detailId === editedId) {
        void fetchDetail(editedId, false);
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Gagal memperbarui draf campaign";
      notify.error(msg);
      editForm.setError("root.serverError", { type: "server", message: msg });
    }
  }

  async function handleConfirmDeleteOrCancel() {
    if (!confirmTarget) return;
    const target = confirmTarget;
    const res = await fetch(`/api/campaigns/${target.id}`, { method: "DELETE" });
    const data = (await res.json().catch(() => ({}))) as {
      mode?: "deleted" | "cancelled";
      error?: string;
    };
    if (!res.ok) {
      throw new Error(
        data.error ??
          (target.status === "draft" ? "Gagal menghapus draf campaign" : "Gagal membatalkan campaign"),
      );
    }
    if (data.mode === "deleted" || target.status === "draft") {
      notify.success(`Draf "${target.name}" dihapus permanen`);
    } else {
      notify.success(`Campaign "${target.name}" dibatalkan`);
    }
    setConfirmTarget(null);
    if (detailId === target.id) {
      setDetailId(null);
      setDetail(null);
    }
    await load();
  }

  async function handleConfirmBulkDeleteOrCancel() {
    if (!bulkConfirm) return;
    const { rows, clearSelection } = bulkConfirm;
    const eligible = rows.filter((r) => canCancelOrDelete(r.status));
    if (eligible.length === 0) {
      setBulkConfirm(null);
      clearSelection();
      notify.info("Tidak ada campaign yang dapat dihapus atau dibatalkan");
      return;
    }

    const results = await Promise.allSettled(
      eligible.map(async (row) => {
        const res = await fetch(`/api/campaigns/${row.id}`, { method: "DELETE" });
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        if (!res.ok) throw new Error(data.error ?? `${row.name}: gagal`);
        return row.id;
      }),
    );

    const succeeded = results.filter((r) => r.status === "fulfilled").length;
    const failed = results.filter((r) => r.status === "rejected").length;

    if (succeeded > 0) {
      notify.success(`${formatNumber(succeeded)} campaign berhasil diproses`);
    }
    if (failed > 0) {
      const firstErr = results.find((r): r is PromiseRejectedResult => r.status === "rejected");
      const reason = firstErr?.reason instanceof Error ? firstErr.reason.message : undefined;
      notify.error(`${formatNumber(failed)} campaign gagal diproses`, reason);
    }

    setBulkConfirm(null);
    clearSelection();
    if (detailId && eligible.some((r) => r.id === detailId)) {
      setDetailId(null);
      setDetail(null);
    }
    await load();
  }

  async function handleAlbumFiles(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    e.target.value = "";
    if (files.length === 0) return;
    const remaining = 10 - albumItems.length;
    if (remaining <= 0) {
      notify.error("Maksimal 10 file album.");
      return;
    }
    const accepted = files.slice(0, remaining);
    let warning = files.length > remaining ? "Maksimal 10 file album. File berlebih diabaikan." : "";
    setAlbumUploading(true);
    const uploaded: CampaignAlbumItem[] = [];
    for (const file of accepted) {
      if (file.size > 10 * 1024 * 1024) {
        warning = `Ukuran file ${file.name} lebih dari 10 MB`;
        continue;
      }
      if (!file.type.startsWith("image/") && !file.type.startsWith("video/")) {
        warning = `File ${file.name} bukan gambar/video`;
        continue;
      }
      try {
        const fd = new FormData();
        fd.append("file", file);
        const res = await fetch("/api/inbox/attachments", { method: "POST", body: fd });
        const json = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          data?: CampaignAlbumItem;
          error?: string;
        };
        if (!res.ok || !json.ok || !json.data) throw new Error(json.error ?? "Gagal mengunggah file");
        uploaded.push(json.data);
      } catch (err) {
        warning = err instanceof Error ? err.message : "Gagal mengunggah file";
      }
    }
    if (uploaded.length > 0) {
      setAlbumItems((prev) => [...prev, ...uploaded].slice(0, 10));
      notify.success(`${formatNumber(uploaded.length)} file album diunggah`);
    }
    if (warning) notify.error(warning);
    setAlbumUploading(false);
  }

  async function createCampaign() {
    setSaving(true);
    setError(null);
    const trimmedName = name.trim();
    try {
      const res = await fetch("/api/campaigns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: trimmedName,
          messageBody,
          ...(deviceId ? { deviceId } : {}),
          ...(audienceTag.trim() ? { audienceTag: audienceTag.trim() } : {}),
          ...(mediaMode === "single" && mediaType && mediaUrl ? { mediaType, mediaUrl } : {}),
          ...(mediaMode === "album" && albumItems.length >= 2
            ? {
                mediaItems: albumItems.map((m) => ({
                  type: m.type,
                  url: m.url,
                  mimetype: m.mimetype,
                  filename: m.filename,
                })),
              }
            : {}),
          minDelaySec,
          maxDelaySec,
          ...(scheduledAt ? { scheduledAt: new Date(scheduledAt).toISOString() } : {}),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error ?? "Gagal membuat campaign");
      setShowCreate(false);
      setName("");
      setScheduledAt("");
      setMediaType("");
      setMediaUrl("");
      setMediaMode("none");
      setAlbumItems([]);
      setAudienceTag("");
      notify.success(`Draf "${trimmedName}" dibuat`, "Tekan Mulai untuk menjalankannya.");
      await load();
    } catch (e) {
      const message = e instanceof Error ? e.message : "Gagal membuat campaign";
      notify.error(message);
    } finally {
      setSaving(false);
    }
  }

  async function generateWithAI() {
    const prompt = aiPrompt.trim();
    if (!prompt || aiBusy) return;
    setAiBusy(true);
    try {
      const res = await fetch("/api/campaigns/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt, audience: audienceTag.trim() || undefined }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        data?: { name?: string; messageBody?: string };
        error?: string;
      };
      if (!res.ok || !data.ok || !data.data?.messageBody) {
        throw new Error(data.error ?? "Gagal membuat template dengan AI");
      }
      if (data.data.messageBody) setMessageBody(data.data.messageBody);
      if (!name.trim() && data.data.name) setName(data.data.name);
      notify.success("Template AI berhasil dibuat");
    } catch (e) {
      notify.error(e instanceof Error ? e.message : "Gagal membuat template dengan AI");
    } finally {
      setAiBusy(false);
    }
  }

  const doAction = useCallback(
    async (id: string, action: "start" | "pause" | "resume" | "cancel") => {
      setActionBusyId(id);
      try {
        const res = await fetch(`/api/campaigns/${id}/${action}`, { method: "POST" });
        const data = (await res.json().catch(() => ({}))) as {
          error?: string;
          skippedByGate?: number;
        };
        if (!res.ok) throw new Error(data.error ?? "Aksi gagal");
        if (action === "start") {
          const skippedByGate = Number(data.skippedByGate ?? 0);
          notify.success(
            skippedByGate > 0
              ? `Campaign dimulai (${formatNumber(skippedByGate)} kontak dilewati gate tanpa respons).`
              : "Campaign dimulai — dispatcher mengirim batch tiap menit.",
          );
        } else {
          notify.success(
            `Campaign ${action === "pause" ? "dijeda" : action === "resume" ? "dilanjutkan" : "dibatalkan"}.`,
          );
        }
        await load();
        if (detailId === id) {
          void fetchDetail(id, false);
        }
      } catch (e) {
        notify.error(e instanceof Error ? e.message : "Aksi gagal");
      } finally {
        setActionBusyId(null);
      }
    },
    [detailId, fetchDetail, load],
  );

  const filteredCampaigns = useMemo(() => {
    if (statusFilter === "all") return campaigns;
    return campaigns.filter((c) => c.status === statusFilter);
  }, [campaigns, statusFilter]);

  const campaignColumns = useMemo<DataTableColumnDef<CampaignView>[]>(
    () => [
      {
        id: "name",
        accessorFn: (row) => `${row.name} ${row.deviceLabel ?? ""}`.trim(),
        header: ({ column }) => <DataTableColumnHeader column={column} title="Campaign" />,
        meta: { exportHeader: "Nama Campaign", exportValue: (r) => r.name },
        cell: ({ row }) => {
          const c = row.original;
          return (
            <div className="min-w-[200px]">
              <p className="truncate font-medium text-fg">{c.name}</p>
              <p className="mt-0.5 truncate text-xs text-fg-faint">
                {c.deviceLabel ?? "tanpa device"}
              </p>
            </div>
          );
        },
      },
      {
        accessorKey: "status",
        header: ({ column }) => <DataTableColumnHeader column={column} title="Status" />,
        meta: { exportHeader: "Status", exportValue: (r) => r.status },
        cell: ({ row }) => <StatusBadge domain="campaign" value={row.original.status} />,
      },
      {
        id: "progress",
        accessorFn: (row) => progressPct(row),
        header: ({ column }) => <DataTableColumnHeader column={column} title="Progres" />,
        meta: {
          exportHeader: "Terkirim / Total",
          exportValue: (r) => `${r.sentCount}/${r.totalRecipients} (${progressPct(r)}%)`,
        },
        cell: ({ row }) => {
          const c = row.original;
          const pct = progressPct(c);
          return (
            <div className="min-w-[140px] space-y-1.5">
              <div className="flex items-center justify-between gap-2 font-mono text-[11px] text-fg-muted">
                <span>
                  {formatNumber(c.sentCount)}/{formatNumber(c.totalRecipients)}
                </span>
                <span>{pct}%</span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-ink-2">
                <div
                  className={`h-full rounded-full transition-all ${
                    c.status === "failed"
                      ? "bg-rose-500"
                      : c.status === "completed"
                        ? "bg-emerald-500"
                        : "bg-accent"
                  }`}
                  style={{ width: `${pct}%` }}
                />
              </div>
            </div>
          );
        },
      },
      {
        accessorKey: "failedCount",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title="Gagal" align="right" />
        ),
        meta: { numeric: true, align: "right", exportHeader: "Gagal" },
        cell: ({ row }) => (
          <span className="font-mono text-xs tabular-nums text-fg-muted">
            {formatNumber(row.original.failedCount)}
          </span>
        ),
      },
      {
        accessorKey: "skippedCount",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title="Dilewati" align="right" />
        ),
        meta: { numeric: true, align: "right", exportHeader: "Dilewati" },
        cell: ({ row }) => (
          <span className="font-mono text-xs tabular-nums text-fg-muted">
            {formatNumber(row.original.skippedCount)}
          </span>
        ),
      },
      {
        accessorKey: "scheduledAt",
        header: ({ column }) => <DataTableColumnHeader column={column} title="Jadwal" />,
        meta: {
          exportHeader: "Jadwal",
          exportValue: (r) => (r.scheduledAt ? formatDateTime(r.scheduledAt) : "-"),
        },
        cell: ({ row }) => (
          <span className="whitespace-nowrap text-xs text-fg-muted">
            {row.original.scheduledAt ? formatDateTime(row.original.scheduledAt) : "-"}
          </span>
        ),
      },
      {
        accessorKey: "createdAt",
        header: ({ column }) => <DataTableColumnHeader column={column} title="Dibuat" />,
        meta: {
          exportHeader: "Dibuat",
          exportValue: (r) => formatDateTime(r.createdAt),
        },
        cell: ({ row }) => (
          <span className="whitespace-nowrap text-xs text-fg-muted">
            {formatDateTime(row.original.createdAt)}
          </span>
        ),
      },
      {
        id: "actions",
        enableSorting: false,
        enableHiding: false,
        header: () => <span className="sr-only">Aksi</span>,
        meta: { exportable: false, align: "right", cellClassName: "whitespace-nowrap" },
        cell: ({ row }) => {
          const c = row.original;
          const busy = actionBusyId === c.id;
          return (
            <div className="flex items-center justify-end gap-1">
              {(c.status === "draft" || c.status === "paused") && (
                <Button
                  variant="outline"
                  size="sm"
                  loading={busy}
                  disabled={busy}
                  onClick={() => void doAction(c.id, c.status === "paused" ? "resume" : "start")}
                  title={c.status === "paused" ? "Lanjutkan campaign" : "Mulai campaign"}
                >
                  <Play size={13} /> {c.status === "paused" ? "Lanjut" : "Mulai"}
                </Button>
              )}
              {(c.status === "running" || c.status === "scheduled") && (
                <Button
                  variant="outline"
                  size="sm"
                  loading={busy}
                  disabled={busy}
                  onClick={() => void doAction(c.id, "pause")}
                  title="Jeda campaign"
                >
                  <Pause size={13} /> Jeda
                </Button>
              )}
              {c.status === "draft" && (
                <Button
                  variant="ghost"
                  size="icon"
                  disabled={busy}
                  onClick={() => void openEditDraft(c)}
                  aria-label={`Sunting draf ${c.name}`}
                  title="Sunting draf"
                >
                  <PencilSimple size={15} />
                </Button>
              )}
              {canCancelOrDelete(c.status) && (
                <Button
                  variant="ghost"
                  size="icon"
                  disabled={busy}
                  onClick={() => setConfirmTarget(c)}
                  aria-label={c.status === "draft" ? `Hapus draf ${c.name}` : `Batalkan ${c.name}`}
                  title={c.status === "draft" ? "Hapus draf" : "Batalkan campaign"}
                  className={
                    c.status === "draft"
                      ? "text-rose-700 hover:bg-rose-50 hover:text-rose-800"
                      : "text-amber-800 hover:bg-amber-50 hover:text-amber-900"
                  }
                >
                  {c.status === "draft" ? <Trash size={15} /> : <Stop size={15} />}
                </Button>
              )}
              <Button
                variant="ghost"
                size="icon"
                onClick={() => openDetail(c.id)}
                aria-label={`Lihat detail ${c.name}`}
                title="Lihat detail & penerima"
              >
                <Eye size={15} />
              </Button>
            </div>
          );
        },
      },
    ],
    [actionBusyId, doAction, openDetail, openEditDraft],
  );

  const recipientColumns = useMemo<DataTableColumnDef<RecipientView>[]>(
    () => [
      {
        accessorKey: "name",
        header: ({ column }) => <DataTableColumnHeader column={column} title="Nama" />,
        meta: { exportHeader: "Nama", exportValue: (r) => r.name ?? "-" },
        cell: ({ row }) => (
          <span className="font-medium text-fg">{row.original.name || "-"}</span>
        ),
      },
      {
        accessorKey: "chatId",
        header: ({ column }) => <DataTableColumnHeader column={column} title="Tujuan" />,
        meta: { exportHeader: "Chat ID / Nomor" },
        cell: ({ row }) => (
          <span className="font-mono text-xs text-fg-muted">{row.original.chatId}</span>
        ),
      },
      {
        accessorKey: "status",
        header: ({ column }) => <DataTableColumnHeader column={column} title="Status" />,
        meta: { exportHeader: "Status" },
        cell: ({ row }) => <StatusBadge domain="campaignRecipient" value={row.original.status} />,
      },
      {
        accessorKey: "sentAt",
        header: ({ column }) => <DataTableColumnHeader column={column} title="Waktu Kirim" />,
        meta: {
          exportHeader: "Waktu Kirim",
          exportValue: (r) => (r.sentAt ? formatDateTime(r.sentAt) : "-"),
        },
        cell: ({ row }) => (
          <span className="whitespace-nowrap text-xs text-fg-muted">
            {row.original.sentAt ? formatDateTime(row.original.sentAt) : "-"}
          </span>
        ),
      },
      {
        accessorKey: "error",
        header: ({ column }) => <DataTableColumnHeader column={column} title="Keterangan" />,
        meta: { exportHeader: "Error", exportValue: (r) => r.error ?? "-" },
        cell: ({ row }) => {
          const { status, error: reason } = row.original;
          if (!reason) return <span className="text-xs text-fg-muted">-</span>;
          const toneCls =
            status === "skipped"
              ? "text-amber-800"
              : status === "failed"
                ? "text-rose-700"
                : "text-fg-muted";
          return <span className={`text-xs ${toneCls}`}>{reason}</span>;
        },
      },
    ],
    [],
  );

  const confirmIsDraft = confirmTarget?.status === "draft";
  const bulkEligibleCount = bulkConfirm
    ? bulkConfirm.rows.filter((r) => canCancelOrDelete(r.status)).length
    : 0;

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 font-display text-xl font-semibold text-fg">
            <Megaphone size={20} className="text-accent-bright" /> Campaign
          </h1>
          <p className="mt-1 text-sm text-fg-muted">
            Blast pesan massal bertahap — jeda acak antar pesan, hormati opt-out.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <RefreshButton size="sm" loading={loading} onRefresh={() => void load()} />
          <button className={btnPrimary} onClick={() => setShowCreate((v) => !v)} disabled={!addonActive}>
            <Plus size={16} /> Campaign Baru
          </button>
        </div>
      </header>

      {!addonActive && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Modul Campaign belum aktif untuk tenant ini. Hubungi admin platform untuk mengaktifkan addon.
        </div>
      )}

      {showCreate && (
        <section className="rounded-2xl border border-line bg-surface p-5">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-fg">Buat Campaign</h2>
            <button onClick={() => setShowCreate(false)} aria-label="Tutup" className="text-fg-faint hover:text-fg">
              <X size={16} />
            </button>
          </div>
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <input className={fieldClass} placeholder="Nama campaign" value={name} onChange={(e) => setName(e.target.value)} />
              <select className={fieldClass} value={deviceId} onChange={(e) => setDeviceId(e.target.value)}>
                <option value="">Device otomatis (ready pertama)</option>
                {devices.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid gap-3 sm:grid-cols-[1fr_180px_180px]">
              <input className={fieldClass} placeholder="Tag audiens (kosong = semua kontak)" value={audienceTag} onChange={(e) => setAudienceTag(e.target.value)} />
              <label className="flex items-center gap-2 rounded-xl border border-line bg-ink-2 px-3 text-xs text-fg-faint">
                Jeda min
                <input type="number" min={3} max={60} className="w-full bg-transparent text-right text-sm text-fg outline-none" value={minDelaySec} onChange={(e) => setMinDelaySec(Number(e.target.value))} />
              </label>
              <label className="flex items-center gap-2 rounded-xl border border-line bg-ink-2 px-3 text-xs text-fg-faint">
                Jeda maks
                <input type="number" min={3} max={60} className="w-full bg-transparent text-right text-sm text-fg outline-none" value={maxDelaySec} onChange={(e) => setMaxDelaySec(Number(e.target.value))} />
              </label>
            </div>
            <div className="rounded-xl border border-line-soft bg-ink-2/60 p-3">
              <p className="flex items-center gap-1.5 text-xs font-semibold text-fg">
                <Sparkle size={14} weight="fill" className="text-accent-bright" /> Buat template dengan AI
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <input
                  className={`${fieldClass} min-w-[220px] flex-1`}
                  placeholder="Contoh: promo Ramadan diskon 20% untuk pelanggan lama, batas akhir besok"
                  value={aiPrompt}
                  onChange={(e) => setAiPrompt(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      void generateWithAI();
                    }
                  }}
                  disabled={aiBusy}
                />
                <button
                  type="button"
                  onClick={() => void generateWithAI()}
                  disabled={aiBusy || !aiPrompt.trim()}
                  className={btnGhost}
                >
                  {aiBusy ? <SpinnerGap size={14} className="animate-spin" /> : <Sparkle size={14} />}
                  {aiBusy ? "Menulis..." : "Buat dengan AI"}
                </button>
              </div>
              <p className="mt-1.5 text-[11px] text-fg-faint">
                Isi pesan akan terisi otomatis — silakan edit sebelum menyimpan draf.
              </p>
            </div>
            <textarea
              className={`${fieldClass} min-h-28`}
              placeholder="Isi pesan — gunakan {{nama}} dan {{nomor}} untuk personalisasi"
              value={messageBody}
              onChange={(e) => setMessageBody(e.target.value)}
            />
            <p className="-mt-2 font-mono text-[11px] text-fg-faint">
              Variabel tersedia: {"{{nama}}"}, {"{{nomor}}"}, {"{{tanggal}}"}
            </p>
            <div className="grid gap-3 sm:grid-cols-[180px_1fr_220px]">
              <select
                className={fieldClass}
                value={mediaMode}
                onChange={(e) => setMediaMode(e.target.value as "none" | "single" | "album")}
              >
                <option value="none">Tanpa media</option>
                <option value="single">Media tunggal (URL)</option>
                <option value="album">Album (2–10 file)</option>
              </select>
              {mediaMode === "single" ? (
                <div className="grid grid-cols-[110px_1fr] gap-2">
                  <select className={fieldClass} value={mediaType} onChange={(e) => setMediaType(e.target.value)}>
                    <option value="">Tipe</option>
                    <option value="image">Gambar</option>
                    <option value="video">Video</option>
                    <option value="audio">Audio</option>
                    <option value="document">Dokumen</option>
                  </select>
                  <input
                    className={fieldClass}
                    placeholder="URL media publik (https://…)"
                    value={mediaUrl}
                    onChange={(e) => setMediaUrl(e.target.value)}
                    disabled={!mediaType}
                  />
                </div>
              ) : mediaMode === "album" ? (
                <div className="space-y-1.5">
                  <input
                    type="file"
                    multiple
                    accept="image/*,video/*"
                    disabled={albumUploading || albumItems.length >= 10}
                    onChange={(e) => void handleAlbumFiles(e)}
                    className="w-full rounded-xl border border-line bg-ink-2 px-3 py-2 text-xs text-fg file:mr-2 file:rounded-lg file:border-0 file:bg-surface-2 file:px-2 file:py-1 file:text-xs file:text-fg disabled:opacity-60"
                  />
                  {albumUploading && <p className="text-xs text-fg-faint">Mengunggah…</p>}
                  {albumItems.length > 0 && (
                    <ul className="max-h-32 space-y-1 overflow-y-auto">
                      {albumItems.map((item, idx) => (
                        <li
                          key={`${item.url}-${idx}`}
                          className="flex items-center gap-2 rounded-lg border border-line-soft bg-ink-2 px-2 py-1 text-[11px] text-fg"
                        >
                          <span className="truncate">{item.filename}</span>
                          <button
                            type="button"
                            onClick={() => setAlbumItems((prev) => prev.filter((_, i) => i !== idx))}
                            aria-label={`Hapus ${item.filename}`}
                            className="ml-auto shrink-0 text-fg-faint hover:text-fg"
                          >
                            <X size={12} />
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                  {albumItems.length > 0 && albumItems.length < 2 && (
                    <p className="rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1 text-[11px] text-amber-900">
                      Album butuh minimal 2 file.
                    </p>
                  )}
                </div>
              ) : (
                <div />
              )}
              <label className="flex items-center gap-2 rounded-xl border border-line bg-ink-2 px-3 text-xs text-fg-faint">
                Jadwal
                <input
                  type="datetime-local"
                  className="w-full bg-transparent text-sm text-fg outline-none"
                  value={scheduledAt}
                  onChange={(e) => setScheduledAt(e.target.value)}
                />
              </label>
            </div>
            <div className="flex justify-end">
              <button
                className={btnPrimary}
                onClick={() => void createCampaign()}
                disabled={
                  saving ||
                  !name.trim() ||
                  !messageBody.trim() ||
                  (mediaMode === "album" && (albumUploading || albumItems.length < 2))
                }
              >
                {saving ? "Menyimpan…" : "Simpan Draf"}
              </button>
            </div>
          </div>
        </section>
      )}

      {/* Aturan Gate Tanpa Respons */}
      <section className="rounded-2xl border border-line bg-surface p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <ShieldCheck size={18} weight="duotone" className="shrink-0 text-accent-bright" aria-hidden="true" />
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-fg">Aturan Gate Tanpa Respons</h2>
              <p className="text-xs text-fg-muted">
                Otomatis lewati kontak yang belum merespons broadcast &amp; polling berulang kali.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-fg-muted">
              <span>{outreachSettings.enabled ? "Aktif" : "Nonaktif"}</span>
              <Switch
                checked={outreachSettings.enabled}
                disabled={outreachLoading || outreachSaving}
                label="Aktifkan aturan gate tanpa respons"
                size="sm"
                onChange={(next) =>
                  setOutreachSettings((prev) => ({ ...prev, enabled: next }))
                }
              />
            </label>
            <Button
              variant="outline"
              size="sm"
              loading={outreachSaving}
              disabled={outreachLoading || outreachSaving || !outreachDirty}
              onClick={() => void saveOutreachSettings()}
            >
              <FloppyDisk size={13} aria-hidden="true" />
              Simpan
            </Button>
          </div>
        </div>
        {outreachError ? (
          <p className="mt-2.5 text-xs text-rose-700" role="alert">
            {outreachError}
          </p>
        ) : null}
        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <label className="flex items-center justify-between gap-2 rounded-xl border border-line bg-ink-2 px-3 py-2 text-xs text-fg-muted">
            <span>Batas tanpa respons</span>
            <input
              type="number"
              min={1}
              max={10}
              step={1}
              disabled={outreachLoading || outreachSaving}
              value={outreachSettings.maxNoResponse}
              onChange={(e) =>
                setOutreachSettings((prev) => ({
                  ...prev,
                  maxNoResponse: e.target.value,
                }))
              }
              className="bk-tabular w-16 bg-transparent text-right font-mono text-sm font-semibold text-fg outline-none disabled:opacity-50"
            />
          </label>
          <label className="flex items-center justify-between gap-2 rounded-xl border border-line bg-ink-2 px-3 py-2 text-xs text-fg-muted">
            <span>Cooldown (hari)</span>
            <input
              type="number"
              min={1}
              max={365}
              step={1}
              disabled={outreachLoading || outreachSaving}
              value={outreachSettings.cooldownDays}
              onChange={(e) =>
                setOutreachSettings((prev) => ({
                  ...prev,
                  cooldownDays: e.target.value,
                }))
              }
              className="bk-tabular w-16 bg-transparent text-right font-mono text-sm font-semibold text-fg outline-none disabled:opacity-50"
            />
          </label>
          <label className="flex items-center justify-between gap-2 rounded-xl border border-line bg-ink-2 px-3 py-2 text-xs text-fg-muted">
            <span>Jeda minimal (jam)</span>
            <input
              type="number"
              min={0}
              max={168}
              step={1}
              disabled={outreachLoading || outreachSaving}
              value={outreachSettings.minGapHours}
              onChange={(e) =>
                setOutreachSettings((prev) => ({
                  ...prev,
                  minGapHours: e.target.value,
                }))
              }
              className="bk-tabular w-16 bg-transparent text-right font-mono text-sm font-semibold text-fg outline-none disabled:opacity-50"
            />
          </label>
        </div>
      </section>

      <DataTable<CampaignView>
        tableId="campaigns"
        mode="client"
        data={filteredCampaigns}
        columns={campaignColumns}
        getRowId={(row) => row.id}
        loading={loading}
        error={error}
        onRetry={() => void load()}
        onRefresh={() => void load()}
        lastUpdated={lastUpdated}
        searchPlaceholder="Cari nama campaign atau device..."
        pageSizeOptions={[10, 20, 50, 100]}
        exportFilename="campaigns"
        exportSheetName="Campaign"
        hasActiveFilters={statusFilter !== "all"}
        onResetFilters={() => setStatusFilter("all")}
        filterControls={
          <Select
            aria-label="Filter status campaign"
            value={statusFilter}
            onChange={(e) => {
              const next = e.target.value;
              if (next === statusFilter) return;
              setStatusFilter(next);
            }}
            className="min-h-9 w-auto min-w-[150px] text-xs"
          >
            {STATUS_FILTERS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </Select>
        }
        bulkActions={({ selectedRows, clearSelection }) => {
          const eligible = selectedRows.filter((r) => canCancelOrDelete(r.status));
          if (eligible.length === 0) return null;
          return (
            <Button
              variant="danger"
              size="sm"
              onClick={() => setBulkConfirm({ rows: eligible, clearSelection })}
            >
              <Trash size={13} /> Hapus / Batalkan ({formatNumber(eligible.length)})
            </Button>
          );
        }}
        renderMobileCard={(c) => {
          const pct = progressPct(c);
          const busy = actionBusyId === c.id;
          return (
            <div className="space-y-3 rounded-xl border border-line bg-surface p-4">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-fg">{c.name}</p>
                  <p className="mt-0.5 text-xs text-fg-faint">
                    {c.deviceLabel ?? "tanpa device"} · {formatDateTime(c.createdAt)}
                  </p>
                </div>
                <StatusBadge domain="campaign" value={c.status} />
              </div>
              <div className="space-y-1">
                <div className="flex items-center justify-between font-mono text-[11px] text-fg-muted">
                  <span>
                    {formatNumber(c.sentCount)}/{formatNumber(c.totalRecipients)} terkirim
                  </span>
                  <span>{pct}%</span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-ink-2">
                  <div
                    className={`h-full rounded-full transition-all ${
                      c.status === "failed"
                        ? "bg-rose-500"
                        : c.status === "completed"
                          ? "bg-emerald-500"
                          : "bg-accent"
                    }`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {(c.status === "draft" || c.status === "paused") && (
                  <Button
                    variant="outline"
                    size="sm"
                    loading={busy}
                    onClick={() => void doAction(c.id, c.status === "paused" ? "resume" : "start")}
                  >
                    <Play size={13} /> {c.status === "paused" ? "Lanjut" : "Mulai"}
                  </Button>
                )}
                {(c.status === "running" || c.status === "scheduled") && (
                  <Button
                    variant="outline"
                    size="sm"
                    loading={busy}
                    onClick={() => void doAction(c.id, "pause")}
                  >
                    <Pause size={13} /> Jeda
                  </Button>
                )}
                {c.status === "draft" && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => void openEditDraft(c)}
                  >
                    <PencilSimple size={13} /> Edit
                  </Button>
                )}
                {canCancelOrDelete(c.status) && (
                  <Button
                    variant={c.status === "draft" ? "danger" : "outline"}
                    size="sm"
                    onClick={() => setConfirmTarget(c)}
                  >
                    {c.status === "draft" ? <Trash size={13} /> : <Stop size={13} />}
                    {c.status === "draft" ? "Hapus" : "Batal"}
                  </Button>
                )}
                <Button variant="ghost" size="sm" onClick={() => openDetail(c.id)}>
                  <Eye size={13} /> Detail
                </Button>
              </div>
            </div>
          );
        }}
        emptyTitle="Belum ada campaign"
        emptyDescription="Buat campaign pertama Anda untuk mengirim pesan massal secara bertahap."
        emptyAction={
          addonActive ? (
            <Button size="sm" onClick={() => setShowCreate(true)}>
              <Plus size={14} /> Campaign Baru
            </Button>
          ) : undefined
        }
      />

      {/* Detail campaign & penerima */}
      <Dialog
        open={detailId !== null}
        onOpenChange={(open) => {
          if (!open) {
            setDetailId(null);
            setDetail(null);
            setDetailError(null);
          }
        }}
        title={
          <div className="flex flex-wrap items-center gap-2">
            <span className="truncate">{detail?.name ?? "Detail Campaign"}</span>
            {detail ? <StatusBadge domain="campaign" value={detail.status} /> : null}
          </div>
        }
        description={
          detail
            ? `${detail.deviceLabel ?? "tanpa device"} · Dibuat ${formatDateTime(detail.createdAt)}`
            : "Memuat detail campaign..."
        }
        size="xl"
        footer={
          detail ? (
            <>
              {detail.status === "draft" && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    const current = detail;
                    setDetailId(null);
                    void openEditDraft(current);
                  }}
                >
                  <PencilSimple size={13} /> Edit Draf
                </Button>
              )}
              <Button variant="outline" size="sm" onClick={() => setDetailId(null)}>
                Tutup
              </Button>
            </>
          ) : undefined
        }
      >
        <div className="space-y-4">
          {detailError ? (
            <ErrorBanner
              message={detailError}
              onRetry={detailId ? () => void fetchDetail(detailId, true) : undefined}
            />
          ) : null}

          {detail?.failReason ? (
            <div className="rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
              {detail.failReason}
            </div>
          ) : null}

          {detail ? (
            <div className="rounded-xl border border-line bg-ink-2 p-4">
              <p className="text-[11px] font-medium uppercase tracking-wide text-fg-faint">
                Isi Pesan
              </p>
              <p className="mt-1.5 whitespace-pre-wrap text-sm text-fg">{detail.messageBody}</p>
            </div>
          ) : null}

          <DataTable<RecipientView>
            tableId="campaign-recipients"
            mode="client"
            data={detail?.recipients ?? []}
            columns={recipientColumns}
            getRowId={(row) => row.id}
            loading={detailLoading && !detail}
            onRefresh={detailId ? () => void fetchDetail(detailId, true) : undefined}
            lastUpdated={detailLastUpdated}
            searchPlaceholder="Cari nama, nomor, atau status..."
            pageSizeOptions={[10, 20, 50, 100]}
            exportFilename={`campaign-${detailId ?? "detail"}-penerima`}
            exportSheetName="Penerima"
            emptyTitle="Belum ada penerima"
            emptyDescription="Daftar penerima akan dibuat saat campaign dijalankan."
          />
        </div>
      </Dialog>

      {/* Edit Draf FormDialog */}
      <FormDialog<EditCampaignFormValues>
        open={editOpen}
        onOpenChange={(open) => {
          setEditOpen(open);
          if (!open) {
            setEditingTarget(null);
            setEditingDetail(null);
            editForm.reset(DEFAULT_EDIT_VALUES);
          }
        }}
        form={editForm}
        title="Edit Draf Campaign"
        description="Perubahan hanya berlaku selama campaign masih berstatus draf."
        size="lg"
        submitLabel="Simpan Perubahan"
        onSubmit={handleSaveEditDraft}
      >
        {editLoading ? (
          <div className="flex items-center justify-center gap-2 py-8 text-sm text-fg-muted">
            <SpinnerGap size={16} className="animate-spin" /> Memuat data draf...
          </div>
        ) : (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <FormField name="name" label="Nama Campaign" htmlFor="edit-campaign-name" required>
                <FormInput
                  id="edit-campaign-name"
                  name="name"
                  placeholder="Contoh: Promo Akhir Tahun"
                />
              </FormField>
              <FormField
                name="audienceTag"
                label="Tag Audiens"
                htmlFor="edit-campaign-tag"
                hint="Kosongkan untuk semua kontak."
              >
                <FormInput
                  id="edit-campaign-tag"
                  name="audienceTag"
                  placeholder="Contoh: vip"
                />
              </FormField>
            </div>

            <FormField
              name="messageBody"
              label="Isi Pesan"
              htmlFor="edit-campaign-body"
              required
              hint="Variabel tersedia: {{nama}}, {{nomor}}, {{tanggal}}"
            >
              <FormTextarea
                id="edit-campaign-body"
                name="messageBody"
                rows={4}
                placeholder="Hai {{nama}}, ada promo spesial untukmu!"
              />
            </FormField>

            <div className="grid gap-3 sm:grid-cols-3">
              <FormField name="mediaType" label="Tipe Media" htmlFor="edit-campaign-media-type">
                <FormSelect
                  id="edit-campaign-media-type"
                  name="mediaType"
                  options={MEDIA_TYPE_OPTIONS}
                />
              </FormField>
              <FormField
                name="mediaUrl"
                label="URL Media"
                htmlFor="edit-campaign-media-url"
                className="sm:col-span-2"
              >
                <FormInput
                  id="edit-campaign-media-url"
                  name="mediaUrl"
                  placeholder="https://..."
                />
              </FormField>
            </div>

            <FormField
              name="filename"
              label="Nama File (opsional)"
              htmlFor="edit-campaign-filename"
            >
              <FormInput
                id="edit-campaign-filename"
                name="filename"
                placeholder="katalog-promo.pdf"
              />
            </FormField>

            <div className="grid gap-3 sm:grid-cols-3">
              <FormField
                name="minDelaySec"
                label="Jeda Minimum (detik)"
                htmlFor="edit-campaign-min-delay"
              >
                <FormInput
                  id="edit-campaign-min-delay"
                  name="minDelaySec"
                  type="number"
                  min={3}
                  max={60}
                  rules={{ valueAsNumber: true }}
                />
              </FormField>
              <FormField
                name="maxDelaySec"
                label="Jeda Maksimum (detik)"
                htmlFor="edit-campaign-max-delay"
              >
                <FormInput
                  id="edit-campaign-max-delay"
                  name="maxDelaySec"
                  type="number"
                  min={3}
                  max={60}
                  rules={{ valueAsNumber: true }}
                />
              </FormField>
              <FormField
                name="scheduledAt"
                label="Jadwal Kirim"
                htmlFor="edit-campaign-scheduled"
                hint="Kosongkan untuk manual."
              >
                <FormInput
                  id="edit-campaign-scheduled"
                  name="scheduledAt"
                  type="datetime-local"
                />
              </FormField>
            </div>
          </div>
        )}
      </FormDialog>

      {/* ConfirmDialog hapus draf / batalkan campaign */}
      <ConfirmDialog
        open={confirmTarget !== null}
        onOpenChange={(open) => {
          if (!open) setConfirmTarget(null);
        }}
        title={confirmIsDraft ? "Hapus Draf" : "Batalkan Campaign"}
        description={
          confirmTarget ? (
            confirmIsDraft ? (
              <>
                Draf campaign <strong>{confirmTarget.name}</strong> akan dihapus permanen dan
                tidak dapat dikembalikan.
              </>
            ) : (
              <>
                Campaign <strong>{confirmTarget.name}</strong> akan dibatalkan (soft-cancel).
                Riwayat penerima yang sudah tercatat akan tetap disimpan.
              </>
            )
          ) : null
        }
        confirmLabel={confirmIsDraft ? "Hapus Draf" : "Batalkan Campaign"}
        tone={confirmIsDraft ? "danger" : "warning"}
        onConfirm={handleConfirmDeleteOrCancel}
      />

      {/* ConfirmDialog bulk hapus / batalkan */}
      <ConfirmDialog
        open={bulkConfirm !== null}
        onOpenChange={(open) => {
          if (!open) setBulkConfirm(null);
        }}
        title="Hapus / Batalkan Campaign Terpilih"
        description={
          <>
            {formatNumber(bulkEligibleCount)} campaign terpilih akan diproses. Draf akan dihapus
            permanen, sedangkan campaign terjadwal/berjalan/dijeda akan dibatalkan (soft-cancel)
            dengan tetap menyimpan riwayat penerima.
          </>
        }
        confirmLabel="Ya, Proses Sekarang"
        tone="warning"
        onConfirm={handleConfirmBulkDeleteOrCancel}
      />
    </div>
  );
}
