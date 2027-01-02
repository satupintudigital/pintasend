"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useForm, useWatch } from "react-hook-form";
import { z } from "zod";
import {
  ArrowUpRight,
  BookOpen,
  ChatCircleDots,
  Check,
  CheckCircle,
  DownloadSimple,
  Image as ImageIcon,
  Lightning,
  PaperPlaneTilt,
  PencilSimple,
  Plus,
  Robot,
  SlidersHorizontal,
  Sparkle,
  SpinnerGap,
  Trash,
  UploadSimple,
  UsersFour,
  WarningCircle,
  X,
} from "@phosphor-icons/react";
import { BotRulePanel } from "@/components/dashboard/BotRulePanel";
import {
  DataTable,
  DataTableColumnHeader,
  DataTableRowActions,
  type DataTableColumnDef,
} from "@/components/data-table";
import {
  FormDialog,
  FormField,
  FormInput,
  FormSelect,
  FormSwitch,
  FormTextarea,
  zodResolver,
} from "@/components/form";
import { Badge, StatusBadge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { HoldToDeleteButton } from "@/components/ui/HoldToDeleteButton";
import { Tooltip } from "@/components/ui/Tooltip";
import { evaluateDirectReplySuitability } from "@/lib/ai/directReplyCheck";
import {
  MAX_KB_MEDIA_ITEMS,
  isAllowedKnowledgeMediaUrl,
  type KnowledgeMediaItem,
} from "@/lib/ai/knowledgeMedia";
import { notify } from "@/lib/notify";
import {
  KnowledgeImportModal,
  type KnowledgeImportQuota,
} from "./KnowledgeImportModal";
import type {
  FallbackButtonAction,
  FallbackButtonItem,
  FallbackMediaType,
  FallbackWhatsappMode,
} from "@/lib/ai/buttonFallback";
import type { BotRule } from "@/lib/botRules";

interface AiConfigState {
  isActive: boolean;
  personaName: string;
  systemPrompt: string;
  escalationMessage: string;
  escalationKeywords: string[];
  channels: string[];
  fallbackMenuEnabled: boolean;
  fallbackMenuGreeting: string;
  fallbackMenuMediaUrl: string | null;
  fallbackMenuMediaType: FallbackMediaType | null;
  fallbackButtons: FallbackButtonItem[];
  fallbackWhatsappMode: FallbackWhatsappMode;
  primaryModelId: string | null;
  fallbackModelId: string | null;
  mediaReplyEnabled?: boolean;
  maxMediaPerReply?: number;
}

interface KnowledgeEntry {
  id: string;
  title: string;
  category: string;
  content: string;
  keywords: string;
  isActive: boolean;
  directReplyEnabled?: boolean;
  sampleQuestions?: string;
  mediaUrls?: KnowledgeMediaItem[];
}

interface MarketingLeadItem {
  id: string;
  channelType: string;
  externalThreadId: string;
  name: string | null;
  phone: string | null;
  email: string | null;
  company: string | null;
  need: string | null;
  rawReply?: string;
  status: string;
  updatedAt: string;
}

const knowledgeFormSchema = z.object({
  title: z.string().trim().min(1, "Judul wajib diisi").max(200, "Judul maksimal 200 karakter"),
  category: z.string().trim().min(1, "Kategori wajib diisi").max(80, "Kategori maksimal 80 karakter"),
  keywords: z.string().trim().max(500, "Kata kunci maksimal 500 karakter"),
  content: z
    .string()
    .trim()
    .min(1, "Konten wajib diisi")
    .max(10000, "Konten maksimal 10.000 karakter"),
  isActive: z.boolean(),
  directReplyEnabled: z.boolean(),
  sampleQuestions: z.string().trim().max(2000, "Variasi pertanyaan maksimal 2.000 karakter"),
});

type KnowledgeFormValues = z.infer<typeof knowledgeFormSchema>;

const EMPTY_KB_FORM: KnowledgeFormValues = {
  title: "",
  category: "Umum",
  keywords: "",
  content: "",
  isActive: true,
  directReplyEnabled: false,
  sampleQuestions: "",
};

const leadFormSchema = z.object({
  name: z.string().trim().min(1, "Nama lead wajib diisi").max(120, "Nama maksimal 120 karakter"),
  phone: z.string().trim().max(40, "Nomor telepon maksimal 40 karakter"),
  email: z
    .string()
    .trim()
    .max(160, "Email maksimal 160 karakter")
    .refine((v) => v === "" || z.string().email().safeParse(v).success, "Format email tidak valid"),
  company: z.string().trim().max(120, "Nama usaha maksimal 120 karakter"),
  need: z.string().trim().max(500, "Kebutuhan maksimal 500 karakter"),
  rawReply: z.string().trim().max(1000, "Catatan maksimal 1000 karakter"),
  status: z.enum(["new", "contacted", "qualified", "closed"]),
});

type LeadFormValues = z.infer<typeof leadFormSchema>;

const EMPTY_LEAD_FORM: LeadFormValues = {
  name: "",
  phone: "",
  email: "",
  company: "",
  need: "",
  rawReply: "",
  status: "new",
};

const inputClass =
  "w-full rounded-xl border border-line bg-ink-2 px-3.5 py-2.5 text-sm text-fg transition-colors placeholder:text-fg-faint focus:border-accent focus:bg-surface focus:outline-none focus:ring-4 focus:ring-accent/10 disabled:cursor-not-allowed disabled:opacity-60";

const compactInputClass =
  "rounded-xl border border-line bg-ink-2 px-3 py-2 text-xs text-fg transition-colors placeholder:text-fg-faint focus:border-accent focus:bg-surface focus:outline-none focus:ring-4 focus:ring-accent/10 disabled:cursor-not-allowed disabled:opacity-60";

const labelClass = "mb-1.5 block text-xs font-semibold text-fg-muted";
const sectionClass = "rounded-2xl border border-line bg-surface p-5 sm:p-6";

const btnPrimary =
  "inline-flex items-center justify-center gap-2 rounded-full bg-accent px-5 py-2.5 text-sm font-semibold text-accent-ink shadow-[0_10px_24px_-14px_rgba(16,185,129,0.9)] transition-all hover:bg-accent-bright active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50";

const btnSecondary =
  "inline-flex items-center justify-center gap-1.5 rounded-full border border-line bg-surface px-4 py-2 text-xs font-semibold text-fg transition-colors hover:border-accent/50 hover:text-accent-bright disabled:cursor-not-allowed disabled:opacity-50";

// Label kanal internal -> nama yang dikenal pelanggan.
function channelLabel(type: string): string {
  if (type === "whatsapp_baileys") return "WhatsApp";
  if (type === "livechat") return "Livechat";
  if (type === "manual") return "Manual";
  return type;
}

const LEAD_STATUS_LABEL: Record<string, string> = {
  new: "Baru",
  contacted: "Dihubungi",
  qualified: "Potensial",
  closed: "Selesai",
};

// Jangan tampilkan nama vendor/model AI ke tenant (whitelabel).
const VENDOR_TERM_RE = /\b(gemini|google|openai|chatgpt|gpt|llm|api[_\s-]?key)\b/i;

function friendlyAiError(raw: unknown, fallback: string): string {
  const message = typeof raw === "string" ? raw.trim() : "";
  if (!message) return fallback;
  if (VENDOR_TERM_RE.test(message)) {
    return "Layanan AI belum dapat dihubungi. Coba lagi beberapa saat lagi.";
  }
  return message;
}

function ToggleSwitch({
  checked,
  onChange,
  disabled,
  label,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  label: string;
}) {
  return (
    <label
      className={`inline-flex shrink-0 cursor-pointer items-center gap-2.5 rounded-full border border-line bg-ink-2 py-1.5 pl-3.5 pr-2 text-xs font-semibold text-fg transition-colors hover:border-accent/40 ${
        disabled ? "cursor-not-allowed opacity-60" : ""
      }`}
    >
      <span>{label}</span>
      <input
        type="checkbox"
        disabled={disabled}
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="peer sr-only"
      />
      <span
        aria-hidden
        className={`relative h-5 w-9 rounded-full transition-colors duration-200 ${
          checked ? "bg-accent" : "bg-fg-faint/35"
        } peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent`}
      >
        <span
          className={`absolute left-0.5 top-0.5 h-4 w-4 rounded-full bg-white shadow-sm transition-transform duration-200 ${
            checked ? "translate-x-4" : "translate-x-0"
          }`}
        />
      </span>
    </label>
  );
}

export function AiKnowledgePanel({ initialRules }: { initialRules: BotRule[] }) {
  const [tab, setTab] = useState<"ai" | "kb" | "leads" | "rules">("ai");
  const [leads, setLeads] = useState<MarketingLeadItem[]>([]);
  const [canManage, setCanManage] = useState(true);
  const [loading, setLoading] = useState(true);
  const [savingConfig, setSavingConfig] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [tenantName, setTenantName] = useState("");
  const [showGenerator, setShowGenerator] = useState(false);
  const [genBusinessName, setGenBusinessName] = useState("");
  const [genBusinessType, setGenBusinessType] = useState("");
  const [genTone, setGenTone] = useState<"ramah" | "profesional" | "singkat">("ramah");
  const [genBusinessHours, setGenBusinessHours] = useState("");
  const [generatingPrompt, setGeneratingPrompt] = useState(false);
  const [genError, setGenError] = useState("");

  const [config, setConfig] = useState<AiConfigState>({
    isActive: false,
    personaName: "Asisten AI",
    systemPrompt: "",
    escalationMessage: "",
    escalationKeywords: ["cs", "admin", "operator", "manusia", "komplain"],
    channels: ["whatsapp_baileys", "livechat"],
    fallbackMenuEnabled: false,
    fallbackMenuGreeting: "Halo! Silakan pilih menu layanan di bawah ini:",
    fallbackMenuMediaUrl: null,
    fallbackMenuMediaType: null,
    fallbackButtons: [],
    fallbackWhatsappMode: "text_menu",
    primaryModelId: null,
    fallbackModelId: null,
    mediaReplyEnabled: true,
    maxMediaPerReply: 2,
  });
  const [hasMediaAddon, setHasMediaAddon] = useState(false);
  const [aiModels, setAiModels] = useState<
    Array<{ id: string; displayName: string; isDefault: boolean }>
  >([]);
  const [uploadingMediaTarget, setUploadingMediaTarget] = useState<string | null>(null);
  const [keywordsText, setKeywordsText] = useState("cs, admin, operator, manusia, komplain");

  const [entries, setEntries] = useState<KnowledgeEntry[]>([]);
  const [kbQuota, setKbQuota] = useState<KnowledgeImportQuota | null>(null);
  const [showImportModal, setShowImportModal] = useState(false);
  const [kbError, setKbError] = useState<string | null>(null);
  const [leadsError, setLeadsError] = useState<string | null>(null);
  const [kbLastUpdated, setKbLastUpdated] = useState<Date | null>(null);
  const [leadsLastUpdated, setLeadsLastUpdated] = useState<Date | null>(null);
  const [refreshingKb, setRefreshingKb] = useState(false);
  const [refreshingLeads, setRefreshingLeads] = useState(false);

  const [kbDialogOpen, setKbDialogOpen] = useState(false);
  const [editingKb, setEditingKb] = useState<KnowledgeEntry | null>(null);
  const [togglingKbId, setTogglingKbId] = useState<string | null>(null);
  const [kbMediaItems, setKbMediaItems] = useState<KnowledgeMediaItem[]>([]);
  const [kbMediaUrlInput, setKbMediaUrlInput] = useState("");
  const [kbMediaUploading, setKbMediaUploading] = useState(false);
  const [kbMediaError, setKbMediaError] = useState("");

  const [leadDialogOpen, setLeadDialogOpen] = useState(false);
  const [editingLead, setEditingLead] = useState<MarketingLeadItem | null>(null);
  const [updatingLeadStatusId, setUpdatingLeadStatusId] = useState<string | null>(null);

  const kbForm = useForm<KnowledgeFormValues>({
    resolver: zodResolver(knowledgeFormSchema),
    defaultValues: EMPTY_KB_FORM,
  });

  const leadForm = useForm<LeadFormValues>({
    resolver: zodResolver(leadFormSchema),
    defaultValues: EMPTY_LEAD_FORM,
  });

  const watchedKbActive = useWatch({ control: kbForm.control, name: "isActive" });
  const watchedKbDirect = useWatch({ control: kbForm.control, name: "directReplyEnabled" });
  const watchedKbTitle = useWatch({ control: kbForm.control, name: "title" });
  const watchedKbCategory = useWatch({ control: kbForm.control, name: "category" });
  const watchedKbContent = useWatch({ control: kbForm.control, name: "content" });
  const watchedKbSamples = useWatch({ control: kbForm.control, name: "sampleQuestions" });

  // Evaluasi kelayakan Jawab Instan (0 Kredit) per FAQ & real-time di modal
  const directReplyCount = useMemo(
    () => entries.filter((e) => e.isActive && e.directReplyEnabled).length,
    [entries],
  );
  const activeEntryCount = useMemo(
    () => entries.filter((e) => e.isActive).length,
    [entries],
  );
  const kbSuitabilityMap = useMemo(() => {
    const map = new Map<string, ReturnType<typeof evaluateDirectReplySuitability>>();
    for (const item of entries) {
      map.set(
        item.id,
        evaluateDirectReplySuitability({
          title: item.title,
          category: item.category,
          content: item.content,
          sampleQuestions: item.sampleQuestions,
          existingTotalEntries: activeEntryCount,
          existingDirectReplyCount: directReplyCount,
          currentlyEnabled: Boolean(item.directReplyEnabled),
        }),
      );
    }
    return map;
  }, [entries, activeEntryCount, directReplyCount]);

  const recommendedInactiveEntries = useMemo(
    () =>
      entries.filter(
        (e) =>
          e.isActive &&
          !e.directReplyEnabled &&
          kbSuitabilityMap.get(e.id)?.level === "recommended",
      ),
    [entries, kbSuitabilityMap],
  );

  const modalDirectEval = useMemo(
    () =>
      evaluateDirectReplySuitability({
        title: watchedKbTitle,
        category: watchedKbCategory,
        content: watchedKbContent ?? "",
        sampleQuestions: watchedKbSamples,
        existingTotalEntries: activeEntryCount,
        existingDirectReplyCount: directReplyCount,
        currentlyEnabled: Boolean(editingKb?.directReplyEnabled),
      }),
    [
      watchedKbTitle,
      watchedKbCategory,
      watchedKbContent,
      watchedKbSamples,
      activeEntryCount,
      directReplyCount,
      editingKb,
    ],
  );

  // Otomatis nonaktifkan toggle bila isi FAQ berubah menjadi tidak valid (blocked)
  useEffect(() => {
    if (kbDialogOpen && watchedKbDirect && !modalDirectEval.canEnable) {
      kbForm.setValue("directReplyEnabled", false, { shouldDirty: true });
    }
  }, [kbDialogOpen, watchedKbDirect, modalDirectEval.canEnable, kbForm]);

  // Dismissible tooltip banner saat belum ada satupun FAQ Jawab Instan
  const DIRECT_TIP_KEY = "pintasend:kb-direct-reply-tip-dismissed";
  const [directTipDismissed, setDirectTipDismissed] = useState(true);
  const [enablingDirectId, setEnablingDirectId] = useState<string | null>(null);

  useEffect(() => {
    try {
      setDirectTipDismissed(window.localStorage.getItem(DIRECT_TIP_KEY) === "1");
    } catch {
      setDirectTipDismissed(false);
    }
  }, []);

  const dismissDirectTip = useCallback(() => {
    setDirectTipDismissed(true);
    try {
      window.localStorage.setItem(DIRECT_TIP_KEY, "1");
    } catch {
      // ignore
    }
  }, []);

  // Status indeks vektor D1+KV (FAQ Instan 0 Kredit)
  const [ragStatus, setRagStatus] = useState<{
    indexed: number;
    pending: number;
    failed: number;
    totalActive: number;
  } | null>(null);
  const [reindexing, setReindexing] = useState(false);

  const loadRagStatus = useCallback(async () => {
    try {
      const res = await fetch("/api/bot/knowledge/reindex");
      if (!res.ok) return;
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        data?: { indexed: number; pending: number; failed: number; totalActive: number };
      };
      if (json.ok && json.data) setRagStatus(json.data);
    } catch {
      // ignore silently
    }
  }, []);

  useEffect(() => {
    void loadRagStatus();
  }, [loadRagStatus]);

  const quickEnableDirectReply = useCallback(
    async (item: KnowledgeEntry) => {
      if (enablingDirectId) return;
      setEnablingDirectId(item.id);
      try {
        const res = await fetch(`/api/bot/knowledge/${item.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ directReplyEnabled: true }),
        });
        const json = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          data?: KnowledgeEntry;
          error?: string;
        };
        if (!res.ok || !json.ok || !json.data) {
          notify.error(json.error ?? "Gagal mengaktifkan Jawab Instan.");
          return;
        }
        setEntries((prev) => prev.map((e) => (e.id === item.id ? json.data! : e)));
        notify.success(`"${item.title}" diaktifkan sebagai Jawab Instan (0 Kredit).`);
        void loadRagStatus();
      } catch {
        notify.error("Gagal mengaktifkan Jawab Instan.");
      } finally {
        setEnablingDirectId(null);
      }
    },
    [enablingDirectId, loadRagStatus],
  );

  async function handleReindexKb() {
    if (reindexing) return;
    setReindexing(true);
    try {
      const res = await fetch("/api/bot/knowledge/reindex", { method: "POST" });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        data?: {
          enqueued: number;
          status?: { indexed: number; pending: number; failed: number };
          totalActive?: number;
        };
      };
      if (!res.ok || !json.ok || !json.data) {
        notify.error(json.error ?? "Gagal menjadwalkan re-index FAQ.");
        return;
      }
      if (json.data.status) {
        setRagStatus({
          indexed: json.data.status.indexed,
          pending: json.data.status.pending,
          failed: json.data.status.failed,
          totalActive: json.data.totalActive ?? entries.filter((e) => e.isActive).length,
        });
      }
      notify.success(`Re-index dijadwalkan untuk ${json.data.enqueued} FAQ aktif.`);
    } catch {
      notify.error("Gagal menjadwalkan re-index FAQ.");
    } finally {
      setReindexing(false);
    }
  }

  // Playground
  const [testQuestion, setTestQuestion] = useState("");
  const [lastTestQuestion, setLastTestQuestion] = useState("");
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{
    reply: string;
    shouldEscalate: boolean;
    usedEntries: Array<{ id: string; title: string }>;
    answerSource?: "faq_instant_exact" | "faq_instant_semantic" | "rag_llm" | "keyword_llm";
    faqScore?: number;
    guardReason?: string | null;
    creditsUsed?: number;
  } | null>(null);

  const applyKbResponse = useCallback(
    (kbRes: {
      ok?: boolean;
      data?: KnowledgeEntry[];
      quota?: { used?: number; max?: number | null };
    }) => {
      if (kbRes.ok && Array.isArray(kbRes.data)) {
        setEntries(kbRes.data);
        if (
          kbRes.quota &&
          typeof kbRes.quota.used === "number" &&
          (kbRes.quota.max === null || typeof kbRes.quota.max === "number")
        ) {
          setKbQuota({
            used: kbRes.quota.used,
            max: kbRes.quota.max,
          });
        }
        setKbLastUpdated(new Date());
      }
    },
    [],
  );

  const loadInitialData = useCallback(async () => {
    setLoading(true);
    setErr("");
    setKbError(null);
    setLeadsError(null);
    try {
      const [cfgResult, kbResult, leadsResult, modelsResult] = await Promise.allSettled([
        fetch("/api/bot/ai-config").then(async (r) => ({
          ok: r.ok,
          status: r.status,
          json: (await r.json().catch(() => ({}))) as {
            ok?: boolean;
            data?: AiConfigState;
            canManage?: boolean;
            tenantName?: string;
            hasMediaAddon?: boolean;
            error?: string;
          },
        })),
        fetch("/api/bot/knowledge").then(async (r) => ({
          ok: r.ok,
          status: r.status,
          json: (await r.json().catch(() => ({}))) as {
            ok?: boolean;
            data?: KnowledgeEntry[];
            quota?: { used?: number; max?: number | null };
            error?: string;
          },
        })),
        fetch("/api/inbox/leads").then(async (r) => ({
          ok: r.ok,
          status: r.status,
          json: (await r.json().catch(() => ({}))) as {
            ok?: boolean;
            data?: MarketingLeadItem[];
            error?: string;
          },
        })),
        fetch("/api/bot/ai-models").then(async (r) => ({
          ok: r.ok,
          status: r.status,
          json: (await r.json().catch(() => ({}))) as {
            ok?: boolean;
            models?: Array<{ id: string; displayName: string; isDefault: boolean }>;
            error?: string;
          },
        })),
      ]);

      const loadErrors: string[] = [];

      if (cfgResult.status === "fulfilled" && cfgResult.value.ok && cfgResult.value.json?.ok && cfgResult.value.json.data) {
        const cfgJson = cfgResult.value.json;
        const cfgData = cfgJson.data!;
        setConfig({
          ...cfgData,
          primaryModelId: cfgData.primaryModelId ?? null,
          fallbackModelId: cfgData.fallbackModelId ?? null,
          mediaReplyEnabled: cfgData.mediaReplyEnabled ?? true,
          maxMediaPerReply: cfgData.maxMediaPerReply ?? 2,
        });
        setHasMediaAddon(Boolean(cfgJson.hasMediaAddon));
        setKeywordsText((cfgData.escalationKeywords ?? []).join(", "));
        if (typeof cfgJson.canManage === "boolean") setCanManage(cfgJson.canManage);
        if (typeof cfgJson.tenantName === "string" && cfgJson.tenantName) {
          setTenantName(cfgJson.tenantName);
          setGenBusinessName((prev) => prev || cfgJson.tenantName!);
        }
      } else {
        const msgText =
          cfgResult.status === "fulfilled"
            ? cfgResult.value.json?.error ?? "Gagal memuat pengaturan AI."
            : "Gagal memuat pengaturan AI.";
        loadErrors.push(msgText);
      }

      if (modelsResult.status === "fulfilled" && modelsResult.value.ok && modelsResult.value.json?.ok && Array.isArray(modelsResult.value.json.models)) {
        setAiModels(modelsResult.value.json.models);
      } else if (modelsResult.status === "rejected" || (modelsResult.status === "fulfilled" && !modelsResult.value.ok)) {
        const modelErr =
          modelsResult.status === "fulfilled"
            ? modelsResult.value.json?.error ?? "Gagal memuat daftar model AI."
            : "Gagal memuat daftar model AI.";
        loadErrors.push(modelErr);
      }

      if (kbResult.status === "fulfilled" && kbResult.value.ok && kbResult.value.json?.ok) {
        applyKbResponse(kbResult.value.json);
      } else {
        const msgText =
          kbResult.status === "fulfilled"
            ? kbResult.value.json?.error ?? "Gagal memuat Knowledge Base."
            : "Gagal memuat Knowledge Base.";
        setKbError(msgText);
        loadErrors.push(msgText);
      }

      if (leadsResult.status === "fulfilled" && leadsResult.value.ok && leadsResult.value.json?.ok && Array.isArray(leadsResult.value.json.data)) {
        setLeads(leadsResult.value.json.data);
        setLeadsLastUpdated(new Date());
      } else {
        const msgText =
          leadsResult.status === "fulfilled"
            ? leadsResult.value.json?.error ?? "Gagal memuat daftar leads."
            : "Gagal memuat daftar leads.";
        setLeadsError(msgText);
        if (!(leadsResult.status === "fulfilled" && leadsResult.value.status === 403)) {
          loadErrors.push(msgText);
        }
      }

      if (loadErrors.length > 0) {
        const combined = loadErrors[0];
        setErr(combined);
        notify.error(combined, loadErrors.length > 1 ? loadErrors.slice(1).join(" · ") : undefined);
      }
    } finally {
      setLoading(false);
    }
  }, [applyKbResponse]);

  useEffect(() => {
    const t = setTimeout(() => {
      void loadInitialData();
    }, 0);
    return () => clearTimeout(t);
  }, [loadInitialData]);

  const refreshKb = useCallback(async () => {
    setRefreshingKb(true);
    setKbError(null);
    try {
      const res = await fetch("/api/bot/knowledge");
      const kbRes = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        data?: KnowledgeEntry[];
        quota?: { used?: number; max?: number | null };
        error?: string;
      };
      if (!res.ok || !kbRes.ok) {
        throw new Error(kbRes.error ?? "Gagal memuat ulang Knowledge Base.");
      }
      applyKbResponse(kbRes);
    } catch (e) {
      const message = e instanceof Error ? e.message : "Gagal memuat ulang Knowledge Base.";
      setKbError(message);
      notify.error(message);
    } finally {
      setRefreshingKb(false);
    }
  }, [applyKbResponse]);

  const refreshLeads = useCallback(async () => {
    setRefreshingLeads(true);
    setLeadsError(null);
    try {
      const res = await fetch("/api/inbox/leads");
      const leadsRes = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        data?: MarketingLeadItem[];
        error?: string;
      };
      if (!res.ok || !leadsRes.ok || !Array.isArray(leadsRes.data)) {
        throw new Error(leadsRes.error ?? "Gagal memuat ulang daftar leads.");
      }
      setLeads(leadsRes.data);
      setLeadsLastUpdated(new Date());
    } catch (e) {
      const message = e instanceof Error ? e.message : "Gagal memuat ulang daftar leads.";
      setLeadsError(message);
      notify.error(message);
    } finally {
      setRefreshingLeads(false);
    }
  }, []);

  async function saveConfig(e: React.FormEvent) {
    e.preventDefault();
    if (!canManage || savingConfig) return;
    setSavingConfig(true);
    setMsg("");
    setErr("");
    try {
      const res = await fetch("/api/bot/ai-config", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...config,
          escalationKeywords: keywordsText
            .split(",")
            .map((k) => k.trim())
            .filter(Boolean),
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) throw new Error(json.error ?? "Gagal menyimpan pengaturan AI");
      const successText = "Pengaturan AI & Auto-Reply Tombol berhasil disimpan.";
      setMsg(successText);
      notify.success(successText);
    } catch (e: unknown) {
      const message = friendlyAiError(
        e instanceof Error ? e.message : "",
        "Gagal menyimpan pengaturan AI",
      );
      setErr(message);
      notify.error(message);
    } finally {
      setSavingConfig(false);
    }
  }

  async function uploadFallbackMedia(file: File, target: "greeting" | number) {
    if (!canManage) return;
    const key = String(target);
    setUploadingMediaTarget(key);
    setErr("");
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch("/api/inbox/attachments", { method: "POST", body: fd });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        data?: { url: string; type: string };
      };
      if (!res.ok || !json.ok || !json.data) {
        throw new Error(json.error ?? "Gagal mengunggah media");
      }
      const mType: FallbackMediaType =
        json.data.type === "video"
          ? "video"
          : json.data.type === "image"
            ? "image"
            : "document";
      if (target === "greeting") {
        setConfig((p) => ({
          ...p,
          fallbackMenuMediaUrl: json.data!.url,
          fallbackMenuMediaType: mType,
        }));
      } else {
        setConfig((p) => ({
          ...p,
          fallbackButtons: p.fallbackButtons.map((b, i) =>
            i === target ? { ...b, mediaUrl: json.data!.url, mediaType: mType } : b,
          ),
        }));
      }
      notify.success("Media berhasil diunggah.");
    } catch (e: unknown) {
      const message = e instanceof Error ? e.message : "Gagal mengunggah media";
      setErr(message);
      notify.error(message);
    } finally {
      setUploadingMediaTarget(null);
    }
  }

  async function generateSystemPrompt() {
    if (!canManage || generatingPrompt) return;
    if (!genBusinessType.trim()) {
      setGenError("Isi jenis usaha / layanan / produk dulu.");
      return;
    }
    setGeneratingPrompt(true);
    setGenError("");
    setMsg("");
    try {
      const res = await fetch("/api/bot/ai-config/generate-prompt", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          businessName: genBusinessName.trim(),
          businessType: genBusinessType.trim(),
          tone: genTone,
          businessHours: genBusinessHours.trim(),
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        data?: { personaName?: string; systemPrompt?: string };
      };
      if (!res.ok || !json.ok) {
        throw new Error(json.error ?? "Gagal membuat System Prompt dengan AI");
      }
      setConfig((p) => ({
        ...p,
        personaName:
          typeof json.data?.personaName === "string" ? json.data.personaName : p.personaName,
        systemPrompt:
          typeof json.data?.systemPrompt === "string" ? json.data.systemPrompt : p.systemPrompt,
      }));
      setShowGenerator(false);
      const successText =
        "System Prompt berhasil dibuat AI. Periksa dan edit dulu bila perlu, lalu klik Simpan Pengaturan.";
      setMsg(successText);
      notify.success("System Prompt berhasil dibuat AI.");
    } catch (e: unknown) {
      const message = friendlyAiError(
        e instanceof Error ? e.message : "",
        "Gagal membuat System Prompt dengan AI",
      );
      setGenError(message);
      notify.error(message);
    } finally {
      setGeneratingPrompt(false);
    }
  }

  const openCreateKb = useCallback(() => {
    setEditingKb(null);
    kbForm.reset(EMPTY_KB_FORM);
    setKbMediaItems([]);
    setKbMediaUrlInput("");
    setKbMediaError("");
    setKbDialogOpen(true);
  }, [kbForm]);

  const openEditKb = useCallback(
    (item: KnowledgeEntry) => {
      setEditingKb(item);
      kbForm.reset({
        title: item.title,
        category: item.category || "Umum",
        keywords: item.keywords ?? "",
        content: item.content,
        isActive: Boolean(item.isActive),
        directReplyEnabled: Boolean(item.directReplyEnabled),
        sampleQuestions: item.sampleQuestions ?? "",
      });
      setKbMediaItems(Array.isArray(item.mediaUrls) ? item.mediaUrls : []);
      setKbMediaUrlInput("");
      setKbMediaError("");
      setKbDialogOpen(true);
    },
    [kbForm],
  );

  const handleUploadKbMedia = useCallback(
    async (file: File) => {
      if (kbMediaItems.length >= MAX_KB_MEDIA_ITEMS) {
        setKbMediaError(`Maksimal ${MAX_KB_MEDIA_ITEMS} gambar per entri.`);
        return;
      }
      const allowedTypes = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);
      if (!allowedTypes.has(file.type)) {
        setKbMediaError("Format gambar harus JPG, PNG, WebP, atau GIF.");
        return;
      }
      if (file.size > 5 * 1024 * 1024) {
        setKbMediaError("Ukuran gambar maksimal 5 MB.");
        return;
      }

      setKbMediaUploading(true);
      setKbMediaError("");
      try {
        const fd = new FormData();
        fd.append("file", file);
        const res = await fetch("/api/bot/knowledge/media", { method: "POST", body: fd });
        const json = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          url?: string;
          error?: string;
        };
        if (!res.ok || !json.ok || !json.url) {
          const msgText = json.error ?? "Gagal mengunggah gambar.";
          setKbMediaError(msgText);
          notify.error(msgText);
          return;
        }
        setKbMediaItems((prev) => {
          if (prev.length >= MAX_KB_MEDIA_ITEMS || prev.some((m) => m.url === json.url)) {
            return prev;
          }
          return [...prev, { url: json.url! }];
        });
      } catch (e) {
        const msgText = e instanceof Error ? e.message : "Gagal mengunggah gambar.";
        setKbMediaError(msgText);
        notify.error(msgText);
      } finally {
        setKbMediaUploading(false);
      }
    },
    [kbMediaItems.length],
  );

  const handleAddKbMediaUrl = useCallback(() => {
    const trimmed = kbMediaUrlInput.trim();
    if (!trimmed) return;
    if (kbMediaItems.length >= MAX_KB_MEDIA_ITEMS) {
      setKbMediaError(`Maksimal ${MAX_KB_MEDIA_ITEMS} gambar per entri.`);
      return;
    }
    if (!isAllowedKnowledgeMediaUrl(trimmed)) {
      setKbMediaError("URL harus diawali https:// atau /api/media/ tanpa spasi.");
      return;
    }
    if (kbMediaItems.some((m) => m.url === trimmed)) {
      setKbMediaError("URL gambar sudah ditambahkan.");
      return;
    }
    setKbMediaItems((prev) => [...prev, { url: trimmed }]);
    setKbMediaUrlInput("");
    setKbMediaError("");
  }, [kbMediaItems, kbMediaUrlInput]);

  const handleUpdateKbMediaCaption = useCallback((index: number, caption: string) => {
    const trimmed = caption.slice(0, 200);
    setKbMediaItems((prev) =>
      prev.map((item, idx) => (idx === index ? { ...item, caption: trimmed } : item)),
    );
  }, []);

  const handleRemoveKbMedia = useCallback((index: number) => {
    setKbMediaItems((prev) => prev.filter((_, idx) => idx !== index));
    setKbMediaError("");
  }, []);

  async function submitKb(values: KnowledgeFormValues) {
    try {
      const url = editingKb ? `/api/bot/knowledge/${editingKb.id}` : "/api/bot/knowledge";
      const method = editingKb ? "PATCH" : "POST";
      const sanitizedMediaPayload = kbMediaItems.map((item) => {
        const caption = item.caption?.trim().slice(0, 200);
        return caption ? { url: item.url, caption } : { url: item.url };
      });
      const body = editingKb
        ? {
            title: values.title.trim(),
            category: values.category.trim(),
            keywords: values.keywords.trim(),
            content: values.content.trim(),
            isActive: values.isActive,
            directReplyEnabled: values.directReplyEnabled,
            sampleQuestions: values.sampleQuestions.trim(),
            mediaUrls: sanitizedMediaPayload,
          }
        : {
            title: values.title.trim(),
            category: values.category.trim(),
            keywords: values.keywords.trim(),
            content: values.content.trim(),
            directReplyEnabled: values.directReplyEnabled,
            sampleQuestions: values.sampleQuestions.trim(),
            mediaUrls: sanitizedMediaPayload,
          };
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        data?: KnowledgeEntry;
        error?: string;
      };
      if (!res.ok || !json.ok || !json.data) {
        const msgText =
          json.error ??
          (editingKb ? "Gagal memperbarui Knowledge Base." : "Gagal menambah Knowledge Base.");
        if (res.status === 409) {
          kbForm.setError("title", { message: msgText });
        }
        notify.error(msgText);
        return;
      }

      if (editingKb) {
        setEntries((prev) => prev.map((item) => (item.id === editingKb.id ? json.data! : item)));
        notify.success("Entri Knowledge Base diperbarui.");
      } else {
        setEntries((prev) => [json.data!, ...prev]);
        setKbQuota((prev) => (prev ? { ...prev, used: prev.used + 1 } : prev));
        notify.success("Entri Knowledge Base berhasil ditambahkan.");
      }
      setKbDialogOpen(false);
      setEditingKb(null);
      setKbMediaItems([]);
      setKbMediaUrlInput("");
      setKbMediaError("");
      kbForm.reset(EMPTY_KB_FORM);
    } catch (e) {
      notify.error(e instanceof Error ? e.message : "Gagal menyimpan Knowledge Base.");
    }
  }

  const toggleKbActive = useCallback(async (item: KnowledgeEntry) => {
    setTogglingKbId(item.id);
    try {
      const res = await fetch(`/api/bot/knowledge/${item.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isActive: !item.isActive }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        data?: KnowledgeEntry;
        error?: string;
      };
      if (!res.ok || !json.ok) {
        throw new Error(json.error ?? "Gagal mengubah status Knowledge Base.");
      }
      setEntries((prev) =>
        prev.map((entry) =>
          entry.id === item.id ? (json.data ?? { ...entry, isActive: !item.isActive }) : entry,
        ),
      );
      notify.success(item.isActive ? "Entri dinonaktifkan." : "Entri diaktifkan.");
    } catch (e) {
      notify.error(e instanceof Error ? e.message : "Gagal mengubah status Knowledge Base.");
    } finally {
      setTogglingKbId(null);
    }
  }, []);

  async function deleteKb(target: KnowledgeEntry) {
    const res = await fetch(`/api/bot/knowledge/${target.id}`, { method: "DELETE" });
    const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
    if (!res.ok || !json.ok) {
      throw new Error(json.error ?? "Gagal menghapus Knowledge Base.");
    }
    setEntries((prev) => prev.filter((item) => item.id !== target.id));
    setKbQuota((prev) => (prev ? { ...prev, used: Math.max(0, prev.used - 1) } : prev));
    notify.success("Entri Knowledge Base berhasil dihapus.");
  }

  const openCreateLead = useCallback(() => {
    setEditingLead(null);
    leadForm.reset(EMPTY_LEAD_FORM);
    setLeadDialogOpen(true);
  }, [leadForm]);

  const openEditLead = useCallback(
    (lead: MarketingLeadItem) => {
      setEditingLead(lead);
      leadForm.reset({
        name: lead.name ?? "",
        phone: lead.phone ?? "",
        email: lead.email ?? "",
        company: lead.company ?? "",
        need: lead.need ?? "",
        rawReply: lead.rawReply ?? "",
        status:
          lead.status === "contacted" || lead.status === "qualified" || lead.status === "closed"
            ? lead.status
            : "new",
      });
      setLeadDialogOpen(true);
    },
    [leadForm],
  );

  async function submitLead(values: LeadFormValues) {
    if (!editingLead && !values.phone.trim()) {
      leadForm.setError("phone", { message: "Nomor telepon wajib diisi" });
      return;
    }
    try {
      const url = editingLead ? `/api/inbox/leads/${editingLead.id}` : "/api/inbox/leads";
      const method = editingLead ? "PATCH" : "POST";
      const payload = {
        name: values.name.trim(),
        phone: values.phone.trim() || null,
        email: values.email.trim() || null,
        company: values.company.trim() || null,
        need: values.need.trim() || null,
        rawReply: values.rawReply.trim(),
        status: values.status,
      };
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        data?: MarketingLeadItem;
        error?: string;
      };
      if (!res.ok || !json.ok || !json.data) {
        notify.error(
          json.error ?? (editingLead ? "Gagal memperbarui lead." : "Gagal menambahkan lead."),
        );
        return;
      }
      if (editingLead) {
        setLeads((prev) => prev.map((item) => (item.id === editingLead.id ? json.data! : item)));
        notify.success("Lead berhasil diperbarui.");
      } else {
        setLeads((prev) => [json.data!, ...prev]);
        notify.success("Lead berhasil ditambahkan.");
      }
      setLeadDialogOpen(false);
      setEditingLead(null);
      leadForm.reset(EMPTY_LEAD_FORM);
    } catch (e) {
      notify.error(e instanceof Error ? e.message : "Gagal menyimpan data lead.");
    }
  }

  const updateLeadStatus = useCallback(async (lead: MarketingLeadItem, nextStatus: string) => {
    const previousStatus = lead.status;
    setUpdatingLeadStatusId(lead.id);
    setLeads((prev) => prev.map((x) => (x.id === lead.id ? { ...x, status: nextStatus } : x)));
    try {
      const res = await fetch(`/api/inbox/leads/${lead.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: nextStatus }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        data?: MarketingLeadItem;
        error?: string;
      };
      if (!res.ok || !json.ok) {
        throw new Error(json.error ?? "Gagal memperbarui status lead.");
      }
      if (json.data) {
        setLeads((prev) => prev.map((x) => (x.id === lead.id ? json.data! : x)));
      }
      notify.success("Status lead diperbarui.");
    } catch (e) {
      setLeads((prev) =>
        prev.map((x) => (x.id === lead.id ? { ...x, status: previousStatus } : x)),
      );
      notify.error(e instanceof Error ? e.message : "Gagal memperbarui status lead.");
    } finally {
      setUpdatingLeadStatusId(null);
    }
  }, []);

  async function deleteLead(target: MarketingLeadItem) {
    const res = await fetch(`/api/inbox/leads/${target.id}`, { method: "DELETE" });
    const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
    if (!res.ok || !json.ok) {
      throw new Error(json.error ?? "Gagal menghapus lead.");
    }
    setLeads((prev) => prev.filter((item) => item.id !== target.id));
    notify.success("Lead berhasil dihapus.");
  }

  async function runPlayground(e: React.FormEvent) {
    e.preventDefault();
    if (!testQuestion.trim() || testing) return;
    const question = testQuestion.trim();
    setTesting(true);
    setErr("");
    setTestResult(null);
    setLastTestQuestion(question);
    try {
      const res = await fetch("/api/bot/ai-test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        data?: {
          reply: string;
          shouldEscalate: boolean;
          usedEntries: Array<{ id: string; title: string }>;
          answerSource?: "faq_instant_exact" | "faq_instant_semantic" | "rag_llm" | "keyword_llm";
          faqScore?: number;
          guardReason?: string | null;
          creditsUsed?: number;
        };
      };
      if (!res.ok || !json.ok || !json.data) {
        throw new Error(json.error ?? "Gagal menjalankan simulasi AI");
      }
      setTestResult(json.data);
    } catch (e: unknown) {
      const message = friendlyAiError(
        e instanceof Error ? e.message : "",
        "Gagal menjalankan simulasi AI",
      );
      setErr(message);
      notify.error(message);
    } finally {
      setTesting(false);
    }
  }

  const kbColumns = useMemo<DataTableColumnDef<KnowledgeEntry>[]>(
    () => [
      {
        id: "title",
        accessorKey: "title",
        header: ({ column }) => <DataTableColumnHeader column={column} title="Judul" />,
        meta: { exportHeader: "Judul" },
        cell: ({ row }) => (
          <div className="flex flex-wrap items-center gap-1.5 max-w-xs">
            <p className="font-semibold text-fg">{row.original.title}</p>
            {row.original.directReplyEnabled ? (
              <Tooltip
                side="right"
                content="Dijawab langsung dari FAQ resmi (0 kredit AI) saat kecocokan sangat tinggi."
              >
                <span>
                  <Badge tone="success">0 Kredit</Badge>
                </span>
              </Tooltip>
            ) : canManage &&
              row.original.isActive &&
              kbSuitabilityMap.get(row.original.id)?.level === "recommended" ? (
              <Tooltip
                side="right"
                content={
                  kbSuitabilityMap.get(row.original.id)?.reasons[0] ??
                  "Cocok untuk Jawab Instan (0 kredit AI). Klik untuk mengaktifkan."
                }
              >
                <button
                  type="button"
                  disabled={enablingDirectId === row.original.id}
                  onClick={() => void quickEnableDirectReply(row.original)}
                  className="inline-flex items-center gap-1 rounded-full border border-emerald-300 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 transition-colors hover:bg-emerald-100 disabled:opacity-60"
                >
                  <Sparkle size={10} weight="fill" aria-hidden="true" />
                  {enablingDirectId === row.original.id ? "Menyimpan..." : "Saran: 0 Kredit"}
                </button>
              </Tooltip>
            ) : null}
            {(row.original.mediaUrls?.length ?? 0) > 0 ? (
              <Badge tone="neutral" className="gap-1">
                <ImageIcon size={11} aria-hidden="true" />
                {row.original.mediaUrls!.length} gambar
              </Badge>
            ) : null}
          </div>
        ),
      },
      {
        id: "category",
        accessorKey: "category",
        header: ({ column }) => <DataTableColumnHeader column={column} title="Kategori" />,
        meta: { exportHeader: "Kategori" },
        cell: ({ row }) => <Badge tone="neutral">{row.original.category}</Badge>,
      },
      {
        id: "keywords",
        accessorKey: "keywords",
        header: "Kata Kunci",
        enableSorting: false,
        meta: { exportHeader: "Kata Kunci" },
        cell: ({ row }) =>
          row.original.keywords ? (
            <span
              className="block max-w-[180px] truncate font-mono text-[11px] text-fg-muted"
              title={row.original.keywords}
            >
              {row.original.keywords}
            </span>
          ) : (
            <span className="text-xs text-fg-faint">—</span>
          ),
      },
      {
        id: "content",
        accessorKey: "content",
        header: "Isi Pengetahuan",
        enableSorting: false,
        meta: { exportHeader: "Isi Pengetahuan" },
        cell: ({ row }) => (
          <p
            className="line-clamp-2 max-w-md whitespace-pre-wrap text-xs leading-relaxed text-fg-muted"
            title={row.original.content}
          >
            {row.original.content}
          </p>
        ),
      },
      {
        id: "isActive",
        accessorKey: "isActive",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title="Status" align="center" />
        ),
        meta: {
          align: "center",
          exportHeader: "Status",
          exportValue: (row) => (row.isActive ? "Aktif" : "Nonaktif"),
        },
        cell: ({ row }) => {
          const item = row.original;
          const busy = togglingKbId === item.id;
          if (!canManage) {
            return (
              <Badge tone={item.isActive ? "success" : "neutral"}>
                {item.isActive ? "Aktif" : "Nonaktif"}
              </Badge>
            );
          }
          return (
            <button
              type="button"
              disabled={busy}
              onClick={() => void toggleKbActive(item)}
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors disabled:opacity-50 ${
                item.isActive
                  ? "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                  : "border-line bg-surface-2 text-fg-muted hover:bg-line/70"
              }`}
              title="Klik untuk ubah status aktif/nonaktif"
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  item.isActive ? "bg-emerald-600" : "bg-fg-faint"
                }`}
              />
              {item.isActive ? "Aktif" : "Nonaktif"}
            </button>
          );
        },
      },
      {
        id: "actions",
        header: "Aksi",
        enableSorting: false,
        enableHiding: false,
        meta: {
          align: "right",
          exportable: false,
        },
        cell: ({ row }) => {
          if (!canManage) return null;
          const item = row.original;
          return (
            <DataTableRowActions
              actions={[
                {
                  label: "Edit",
                  ariaLabel: `Edit ${item.title}`,
                  icon: <PencilSimple size={15} aria-hidden="true" />,
                  onClick: () => openEditKb(item),
                },
                {
                  label: "Hapus",
                  ariaLabel: `Hapus ${item.title}`,
                  icon: <Trash size={15} aria-hidden="true" />,
                  tone: "danger",
                  holdToConfirm: true,
                  overflowOnly: true,
                  onClick: () => deleteKb(item),
                },
              ]}
            />
          );
        },
      },
    ],
    [
      canManage,
      enablingDirectId,
      kbSuitabilityMap,
      openEditKb,
      quickEnableDirectReply,
      toggleKbActive,
      togglingKbId,
    ],
  );

  const leadColumns = useMemo<DataTableColumnDef<MarketingLeadItem>[]>(
    () => [
      {
        id: "name",
        accessorKey: "name",
        header: ({ column }) => <DataTableColumnHeader column={column} title="Nama" />,
        meta: {
          exportHeader: "Nama",
          exportValue: (row) => row.name || "",
        },
        cell: ({ row }) => {
          const lead = row.original;
          return (
            <div className="max-w-[200px] space-y-0.5">
              <p className="font-semibold text-fg">{lead.name || "—"}</p>
              {lead.rawReply ? (
                <p className="line-clamp-1 text-[11px] text-fg-faint" title={lead.rawReply}>
                  {lead.rawReply}
                </p>
              ) : null}
            </div>
          );
        },
      },
      {
        id: "phone",
        accessorFn: (row) => [row.phone, row.email].filter(Boolean).join(" "),
        header: "No. HP / Email",
        meta: {
          exportHeader: "No. HP",
          exportValue: (row) => [row.phone, row.email].filter(Boolean).join(" / "),
        },
        cell: ({ row }) => {
          const lead = row.original;
          return (
            <div className="text-xs text-fg-muted">
              <div>{lead.phone || "—"}</div>
              {lead.email ? <div className="font-mono text-[11px]">{lead.email}</div> : null}
            </div>
          );
        },
      },
      {
        id: "company",
        accessorFn: (row) => [row.company, row.need].filter(Boolean).join(" "),
        header: "Usaha / Kebutuhan",
        meta: {
          exportHeader: "Usaha / Kebutuhan",
          exportValue: (row) => [row.company, row.need].filter(Boolean).join(" — "),
        },
        cell: ({ row }) => {
          const lead = row.original;
          return (
            <div className="max-w-xs text-xs text-fg-muted">
              <div className="font-medium text-fg">{lead.company || "—"}</div>
              {lead.need ? <div className="line-clamp-2 text-[11px]">{lead.need}</div> : null}
            </div>
          );
        },
      },
      {
        id: "channelType",
        accessorKey: "channelType",
        header: ({ column }) => <DataTableColumnHeader column={column} title="Kanal" />,
        meta: {
          exportHeader: "Kanal",
          exportValue: (row) => channelLabel(row.channelType),
        },
        cell: ({ row }) => <Badge tone="neutral">{channelLabel(row.original.channelType)}</Badge>,
      },
      {
        id: "status",
        accessorKey: "status",
        header: ({ column }) => <DataTableColumnHeader column={column} title="Status" />,
        meta: {
          exportHeader: "Status",
          exportValue: (row) => LEAD_STATUS_LABEL[row.status] ?? row.status,
        },
        cell: ({ row }) => {
          const lead = row.original;
          return (
            <div className="flex items-center gap-2">
              <StatusBadge
                domain="leadStatus"
                value={lead.status}
                label={LEAD_STATUS_LABEL[lead.status] ?? lead.status}
              />
              <select
                aria-label={`Ubah status ${lead.name || "lead"}`}
                disabled={updatingLeadStatusId === lead.id}
                value={lead.status}
                onChange={(e) => void updateLeadStatus(lead, e.target.value)}
                className="rounded-lg border border-line bg-ink-2 px-2 py-1 text-[11px] font-medium text-fg transition-colors focus:border-accent focus:bg-surface focus:outline-none focus:ring-2 focus:ring-accent/20 disabled:opacity-50"
              >
                {Object.entries(LEAD_STATUS_LABEL).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
          );
        },
      },
      {
        id: "actions",
        header: "Aksi",
        enableSorting: false,
        enableHiding: false,
        meta: {
          align: "right",
          exportable: false,
        },
        cell: ({ row }) => {
          const lead = row.original;
          return (
            <DataTableRowActions
              actions={[
                {
                  label: "Edit",
                  ariaLabel: `Edit lead ${lead.name || lead.id}`,
                  icon: <PencilSimple size={15} aria-hidden="true" />,
                  onClick: () => openEditLead(lead),
                },
                {
                  label: "Hapus",
                  ariaLabel: `Hapus lead ${lead.name || lead.id}`,
                  icon: <Trash size={15} aria-hidden="true" />,
                  tone: "danger",
                  holdToConfirm: true,
                  overflowOnly: true,
                  onClick: () => deleteLead(lead),
                },
              ]}
            />
          );
        },
      },
    ],
    [openEditLead, updateLeadStatus, updatingLeadStatusId],
  );

  function toggleChannel(ch: string) {
    setConfig((prev) => {
      const exists = prev.channels.includes(ch);
      return {
        ...prev,
        channels: exists ? prev.channels.filter((c) => c !== ch) : [...prev.channels, ch],
      };
    });
  }

  const activeKbCount = entries.filter((e) => e.isActive).length;
  const tabs: Array<{
    id: "ai" | "kb" | "leads" | "rules";
    label: string;
    icon: typeof Sparkle;
    count: number | null;
  }> = [
    { id: "ai", label: "Pengaturan AI", icon: Sparkle, count: null },
    { id: "kb", label: "Knowledge Base", icon: BookOpen, count: entries.length },
    { id: "leads", label: "Leads Marketing", icon: UsersFour, count: leads.length },
    { id: "rules", label: "Rule Keyword", icon: Robot, count: initialRules.length },
  ];

  return (
    <div className="space-y-5" aria-busy={loading}>
      {/* Ringkasan metrik */}
      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-line bg-line lg:grid-cols-4">
        <div className="bg-surface p-4 sm:p-5">
          <div className="flex items-center gap-2 text-fg-faint">
            <BookOpen size={15} className="text-accent-bright" />
            <span className="text-[11px] font-semibold uppercase tracking-wide">
              Knowledge Base Aktif
            </span>
          </div>
          <p className="bk-tabular mt-3 font-display text-2xl font-semibold tracking-tight text-fg">
            {loading ? "—" : activeKbCount}
          </p>
        </div>
        <div className="bg-surface p-4 sm:p-5">
          <div className="flex items-center gap-2 text-fg-faint">
            <UsersFour size={15} className="text-accent-bright" />
            <span className="text-[11px] font-semibold uppercase tracking-wide">
              Leads Marketing
            </span>
          </div>
          <p className="bk-tabular mt-3 font-display text-2xl font-semibold tracking-tight text-fg">
            {loading ? "—" : leads.length}
          </p>
        </div>
        <div className="bg-surface p-4 sm:p-5">
          <div className="flex items-center gap-2 text-fg-faint">
            <SlidersHorizontal size={15} className="text-accent-bright" />
            <span className="text-[11px] font-semibold uppercase tracking-wide">
              Rule Keyword
            </span>
          </div>
          <p className="bk-tabular mt-3 font-display text-2xl font-semibold tracking-tight text-fg">
            {initialRules.length}
          </p>
        </div>
        <Link
          href="/ai-usage"
          className="group flex flex-col justify-between bg-accent/5 p-4 transition-colors hover:bg-accent/10 sm:p-5"
        >
          <div className="flex items-center justify-between gap-2 text-accent-bright">
            <span className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wide">
              <Lightning size={15} />
              Pemakaian AI
            </span>
            <ArrowUpRight
              size={15}
              weight="bold"
              className="transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5"
            />
          </div>
          <p className="mt-3 text-xs font-semibold text-fg">Histori &amp; biaya AI</p>
        </Link>
      </div>

      {/* Tabs */}
      <div
        role="tablist"
        aria-label="Bagian Auto-Reply Bot"
        className="flex gap-1 overflow-x-auto rounded-2xl border border-line bg-surface p-1.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {tabs.map((t) => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setTab(t.id)}
              className={`inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-xl px-4 py-2.5 text-xs font-semibold transition-all ${
                active
                  ? "bg-accent text-accent-ink shadow-[0_10px_22px_-14px_rgba(16,185,129,0.95)]"
                  : "text-fg-muted hover:bg-surface-2 hover:text-fg"
              }`}
            >
              <Icon size={15} weight={active ? "fill" : "regular"} />
              {t.label}
              {t.count !== null && (
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold leading-none ${
                    active ? "bg-white/20 text-accent-ink" : "bg-surface-2 text-fg-faint"
                  }`}
                >
                  {t.count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {err && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700"
        >
          <WarningCircle size={18} weight="fill" className="mt-0.5 shrink-0" />
          <span>{err}</span>
        </div>
      )}
      {msg && (
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-2xl border border-accent/30 bg-accent/5 px-4 py-3 text-sm text-fg"
        >
          <CheckCircle size={18} weight="fill" className="mt-0.5 shrink-0 text-accent-bright" />
          <span>{msg}</span>
        </div>
      )}

      <div key={tab} role="tabpanel" className="bk-panel-in">
        {tab === "ai" && (
          <form onSubmit={(e) => void saveConfig(e)} className="space-y-5">
            {/* Status, persona, channel, eskalasi */}
            <section className={sectionClass}>
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="font-display text-lg font-semibold tracking-tight text-fg">
                      Asisten AI Otomatis
                    </h2>
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${
                        config.isActive
                          ? "bg-accent/10 text-accent-bright"
                          : "bg-surface-2 text-fg-faint"
                      }`}
                    >
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${
                          config.isActive ? "bg-accent-bright" : "bg-fg-faint"
                        }`}
                      />
                      {config.isActive ? "Aktif" : "Nonaktif"}
                    </span>
                  </div>
                  <p className="mt-1 max-w-2xl text-xs leading-relaxed text-fg-muted">
                    Membalas chat otomatis saat belum di-assign ke operator, dilepas
                    (unassigned), atau setelah percakapan selesai.
                  </p>
                </div>
                <ToggleSwitch
                  checked={config.isActive}
                  disabled={!canManage || loading}
                  onChange={(next) => setConfig((p) => ({ ...p, isActive: next }))}
                  label={config.isActive ? "AI Aktif" : "AI Nonaktif"}
                />
              </div>

              <div className="mt-5 grid gap-4 border-t border-line-soft pt-5 md:grid-cols-2">
                <div>
                  <label htmlFor="ai-persona-name" className={labelClass}>
                    Nama Persona AI
                  </label>
                  <input
                    id="ai-persona-name"
                    type="text"
                    disabled={!canManage}
                    value={config.personaName}
                    onChange={(e) => setConfig((p) => ({ ...p, personaName: e.target.value }))}
                    className={inputClass}
                    placeholder="Contoh: Asisten Toko"
                  />
                </div>

                <div>
                  <span className={labelClass}>Channel yang Ditangani AI</span>
                  <div className="flex flex-wrap gap-2 pt-0.5">
                    {[
                      { id: "whatsapp_baileys", label: "WhatsApp" },
                      { id: "livechat", label: "Livechat Widget" },
                    ].map((ch) => {
                      const checked = config.channels.includes(ch.id);
                      return (
                        <label
                          key={ch.id}
                          className={`inline-flex cursor-pointer items-center gap-2 rounded-full border px-3.5 py-2 text-xs font-semibold transition-colors focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-accent ${
                            checked
                              ? "border-accent/50 bg-accent/10 text-accent-bright"
                              : "border-line bg-ink-2 text-fg-muted hover:border-accent/40 hover:text-fg"
                          } ${!canManage ? "cursor-not-allowed opacity-60" : ""}`}
                        >
                          <input
                            type="checkbox"
                            disabled={!canManage}
                            checked={checked}
                            onChange={() => toggleChannel(ch.id)}
                            className="sr-only"
                          />
                          <ChatCircleDots size={15} weight={checked ? "fill" : "regular"} />
                          {ch.label}
                        </label>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="mt-5 grid gap-4 border-t border-line-soft pt-5 md:grid-cols-2">
                <div>
                  <label htmlFor="ai-escalation-keywords" className={labelClass}>
                    Kata Kunci Eskalasi ke Operator (pisahkan koma)
                  </label>
                  <input
                    id="ai-escalation-keywords"
                    type="text"
                    disabled={!canManage}
                    value={keywordsText}
                    onChange={(e) => setKeywordsText(e.target.value)}
                    className={inputClass}
                    placeholder="cs, admin, operator, manusia, komplain"
                  />
                </div>
                <div>
                  <label htmlFor="ai-escalation-message" className={labelClass}>
                    Pesan Saat Diteruskan ke Operator
                  </label>
                  <input
                    id="ai-escalation-message"
                    type="text"
                    disabled={!canManage}
                    value={config.escalationMessage}
                    onChange={(e) =>
                      setConfig((p) => ({ ...p, escalationMessage: e.target.value }))
                    }
                    className={inputClass}
                    placeholder="Baik, permintaan Anda akan diteruskan ke tim kami."
                  />
                </div>
              </div>
            </section>

            {/* Model Asisten AI */}
            {aiModels.length > 0 && (() => {
              const defaultModel = aiModels.find((m) => m.isDefault) ?? aiModels[0];
              const effectivePrimaryId = config.primaryModelId || defaultModel?.id || "";
              const fallbackCandidates = aiModels.filter((m) => m.id !== effectivePrimaryId);
              return (
                <section className={sectionClass}>
                  <div>
                    <h2 className="font-display text-lg font-semibold tracking-tight text-fg">
                      Model Asisten AI
                    </h2>
                    <p className="mt-1 max-w-2xl text-xs leading-relaxed text-fg-muted">
                      Pilih model utama dan model cadangan (fallback) untuk asisten chat dan
                      seluruh generator AI.
                    </p>
                  </div>
                  <div className="mt-5 grid gap-4 border-t border-line-soft pt-5 md:grid-cols-2">
                    <div>
                      <label htmlFor="ai-primary-model" className={labelClass}>
                        Model Utama
                      </label>
                      <select
                        id="ai-primary-model"
                        disabled={!canManage}
                        value={config.primaryModelId ?? ""}
                        onChange={(e) => {
                          const nextPrimary = e.target.value || null;
                          const nextEffective = nextPrimary || defaultModel?.id || "";
                          setConfig((p) => ({
                            ...p,
                            primaryModelId: nextPrimary,
                            fallbackModelId:
                              p.fallbackModelId === nextEffective ? null : p.fallbackModelId,
                          }));
                        }}
                        className={inputClass}
                      >
                        <option value="">
                          Ikuti Default Platform
                          {defaultModel ? ` (${defaultModel.displayName})` : ""}
                        </option>
                        {aiModels.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.displayName}
                            {m.isDefault ? " (Default)" : ""}
                          </option>
                        ))}
                      </select>
                    </div>
                    {aiModels.length >= 2 && (
                      <div>
                        <label htmlFor="ai-fallback-model" className={labelClass}>
                          Model Fallback (Cadangan)
                        </label>
                        <select
                          id="ai-fallback-model"
                          disabled={!canManage}
                          value={config.fallbackModelId ?? ""}
                          onChange={(e) =>
                            setConfig((p) => ({
                              ...p,
                              fallbackModelId: e.target.value || null,
                            }))
                          }
                          className={inputClass}
                        >
                          <option value="">Ikuti Default / Tanpa Fallback Khusus</option>
                          {fallbackCandidates.map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.displayName}
                            </option>
                          ))}
                        </select>
                        <p className="mt-1.5 text-[11px] leading-relaxed text-fg-faint">
                          Otomatis beralih ke model cadangan bila model utama mengalami gangguan,
                          timeout, atau limit.
                        </p>
                      </div>
                    )}
                  </div>
                </section>
              );
            })()}

            {/* System Prompt & Generator */}
            <section className={sectionClass}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="font-display text-lg font-semibold tracking-tight text-fg">
                    System Prompt &amp; Gaya Bahasa
                  </h2>
                  <p className="mt-1 max-w-2xl text-xs leading-relaxed text-fg-muted">
                    Atur identitas, gaya bicara, dan batasan jawaban asisten AI untuk pelanggan
                    Anda.
                  </p>
                </div>
                {canManage && (
                  <button
                    type="button"
                    onClick={() => {
                      setGenError("");
                      if (!genBusinessName.trim()) setGenBusinessName(tenantName);
                      setShowGenerator((v) => !v);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-full border border-accent/40 bg-accent/10 px-3.5 py-1.5 text-[11px] font-semibold text-accent-bright transition hover:border-accent hover:bg-accent/15"
                  >
                    <Sparkle size={12} weight="fill" />
                    {showGenerator ? "Tutup Form AI" : "Buat dengan AI"}
                  </button>
                )}
              </div>

              {showGenerator && (
                <div className="mt-4 space-y-3 rounded-xl border border-accent/30 bg-accent/[0.04] p-4">
                  <p className="text-xs leading-relaxed text-fg-muted">
                    Isi profil singkat usaha. AI akan membaca Knowledge Base yang aktif dan
                    menyusun Nama Persona + System Prompt. Hasilnya masuk ke kolom di bawah untuk
                    Anda periksa dulu sebelum disimpan.
                  </p>
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    <div>
                      <label htmlFor="gen-business-name" className="mb-1 block text-[11px] font-semibold text-fg-muted">
                        Nama Usaha
                      </label>
                      <input
                        id="gen-business-name"
                        type="text"
                        disabled={!canManage || generatingPrompt}
                        value={genBusinessName}
                        onChange={(e) => setGenBusinessName(e.target.value)}
                        placeholder="Contoh: Toko Kopi Nusantara"
                        className={`${compactInputClass} w-full`}
                      />
                    </div>
                    <div>
                      <label htmlFor="gen-tone" className="mb-1 block text-[11px] font-semibold text-fg-muted">
                        Gaya Bahasa
                      </label>
                      <select
                        id="gen-tone"
                        disabled={!canManage || generatingPrompt}
                        value={genTone}
                        onChange={(e) =>
                          setGenTone(e.target.value as "ramah" | "profesional" | "singkat")
                        }
                        className={`${compactInputClass} w-full`}
                      >
                        <option value="ramah">Ramah &amp; hangat</option>
                        <option value="profesional">Profesional &amp; formal</option>
                        <option value="singkat">Singkat &amp; langsung</option>
                      </select>
                    </div>
                  </div>
                  <div>
                    <label htmlFor="gen-business-type" className="mb-1 block text-[11px] font-semibold text-fg-muted">
                      Jenis Usaha / Layanan / Produk
                    </label>
                    <textarea
                      id="gen-business-type"
                      rows={2}
                      disabled={!canManage || generatingPrompt}
                      value={genBusinessType}
                      onChange={(e) => setGenBusinessType(e.target.value)}
                      placeholder="Contoh: Kedai kopi & pastry, melayani dine-in, take away, dan pesanan katering kantor."
                      className={`${compactInputClass} w-full`}
                    />
                  </div>
                  <div>
                    <label htmlFor="gen-business-hours" className="mb-1 block text-[11px] font-semibold text-fg-muted">
                      Jam Operasional (opsional)
                    </label>
                    <input
                      id="gen-business-hours"
                      type="text"
                      disabled={!canManage || generatingPrompt}
                      value={genBusinessHours}
                      onChange={(e) => setGenBusinessHours(e.target.value)}
                      placeholder="Contoh: Senin–Sabtu 08.00–20.00 WIB"
                      className={`${compactInputClass} w-full`}
                    />
                  </div>
                  {genError && (
                    <p role="alert" className="text-xs text-rose-600">
                      {genError}
                    </p>
                  )}
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={!canManage || generatingPrompt}
                      onClick={() => void generateSystemPrompt()}
                      className="inline-flex items-center gap-1.5 rounded-full bg-accent px-4 py-2 text-xs font-semibold text-accent-ink transition hover:bg-accent-bright disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {generatingPrompt ? (
                        <SpinnerGap size={13} className="animate-spin" />
                      ) : (
                        <Sparkle size={13} weight="fill" />
                      )}
                      {generatingPrompt ? "Menyusun System Prompt..." : "Generate System Prompt"}
                    </button>
                    <button
                      type="button"
                      disabled={generatingPrompt}
                      onClick={() => setShowGenerator(false)}
                      className="rounded-full border border-line bg-surface px-4 py-2 text-xs font-semibold text-fg-muted transition-colors hover:border-accent/40 hover:text-fg disabled:opacity-50"
                    >
                      Batal
                    </button>
                  </div>
                </div>
              )}

              <textarea
                aria-label="System Prompt atau SOP gaya bahasa"
                rows={9}
                disabled={!canManage}
                value={config.systemPrompt}
                onChange={(e) => setConfig((p) => ({ ...p, systemPrompt: e.target.value }))}
                placeholder="Tulis instruksi untuk asisten AI: identitas, gaya bicara, layanan, jam operasional, dan hal yang tidak boleh dijanjikan."
                className={`${inputClass} mt-4 min-h-[220px] resize-y leading-relaxed`}
              />
              <p className="mt-2 text-[11px] text-fg-faint">
                Tips: sebutkan nama usaha, layanan utama, jam operasional, dan batasan yang jelas
                agar jawaban AI tetap konsisten.
              </p>
            </section>

            {/* AI Media Reply (Gambar) */}
            <section className={sectionClass}>
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="font-display text-lg font-semibold tracking-tight text-fg">
                      Balasan AI Bergambar (AI Media Reply)
                    </h2>
                    <Badge tone={hasMediaAddon ? "success" : "warning"}>
                      {hasMediaAddon ? "Add-on Aktif" : "Perlu Add-on"}
                    </Badge>
                  </div>
                  <p className="mt-1 max-w-2xl text-xs leading-relaxed text-fg-muted">
                    Izinkan AI menyertakan banner promo, foto kamar, atau katalog dari Knowledge Base
                    secara otomatis. Hanya gambar yang berhasil terkirim yang dihitung biaya &amp;
                    kredit tambahan.
                  </p>
                </div>
                <ToggleSwitch
                  checked={Boolean(config.mediaReplyEnabled)}
                  disabled={!canManage || !hasMediaAddon}
                  onChange={(next) => setConfig((p) => ({ ...p, mediaReplyEnabled: next }))}
                  label="Aktifkan Gambar AI"
                />
              </div>

              {!hasMediaAddon ? (
                <div className="mt-4 rounded-xl border border-line bg-ink-2 p-3.5 text-xs text-fg-muted">
                  Fitur ini membutuhkan add-on <strong className="text-fg">AI Media Reply</strong>{" "}
                  (Rp 149.000/bulan). Hubungi admin platform atau aktifkan melalui menu Billing
                  untuk membuka pengiriman gambar otomatis.
                </div>
              ) : (
                <div className="mt-4 flex flex-wrap items-center justify-between gap-4 border-t border-line-soft pt-4">
                  <div className="min-w-0">
                    <label htmlFor="max-media-per-reply" className={labelClass}>
                      Maksimal Gambar per Balasan
                    </label>
                    <p className="text-[11px] text-fg-faint">
                      Setiap gambar terkirim memotong 1 kuota pesan WhatsApp &amp; biaya media sesuai
                      tarif akun Anda.
                    </p>
                  </div>
                  <select
                    id="max-media-per-reply"
                    disabled={!canManage || !config.mediaReplyEnabled}
                    value={String(config.maxMediaPerReply ?? 2)}
                    onChange={(e) =>
                      setConfig((p) => ({
                        ...p,
                        maxMediaPerReply: Number(e.target.value),
                      }))
                    }
                    className={`${inputClass} w-auto min-w-[160px]`}
                  >
                    <option value="0">0 gambar (Teks saja)</option>
                    <option value="1">Maks 1 gambar</option>
                    <option value="2">Maks 2 gambar</option>
                  </select>
                </div>
              )}
            </section>

            {/* Fallback Multimedia & Button Menu */}
            <section className={sectionClass}>
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="min-w-0">
                  <h2 className="font-display text-lg font-semibold tracking-tight text-fg">
                    Auto-Reply Tombol &amp; Multimedia
                  </h2>
                  <p className="mt-1 max-w-2xl text-xs leading-relaxed text-fg-muted">
                    Tetap membalas pelanggan saat AI nonaktif, tanpa memakai kuota AI. Mendukung
                    tombol di Livechat serta menu angka atau Poll di WhatsApp.
                  </p>
                </div>
                <ToggleSwitch
                  checked={config.fallbackMenuEnabled}
                  disabled={!canManage}
                  onChange={(next) => setConfig((p) => ({ ...p, fallbackMenuEnabled: next }))}
                  label="Aktifkan Menu Tombol"
                />
              </div>

              {config.fallbackMenuEnabled && (
                <div className="mt-5 space-y-5 border-t border-line-soft pt-5">
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                    <div className="md:col-span-2">
                      <label htmlFor="fallback-greeting" className={labelClass}>
                        Pesan Pembuka Menu
                      </label>
                      <textarea
                        id="fallback-greeting"
                        rows={2}
                        disabled={!canManage}
                        value={config.fallbackMenuGreeting}
                        onChange={(e) =>
                          setConfig((p) => ({ ...p, fallbackMenuGreeting: e.target.value }))
                        }
                        placeholder="Halo! Saat ini asisten AI sedang nonaktif. Silakan pilih menu di bawah:"
                        className={inputClass}
                      />
                    </div>
                    <div>
                      <label htmlFor="fallback-wa-mode" className={labelClass}>
                        Mode Tombol WhatsApp
                      </label>
                      <select
                        id="fallback-wa-mode"
                        disabled={!canManage}
                        value={config.fallbackWhatsappMode}
                        onChange={(e) =>
                          setConfig((p) => ({
                            ...p,
                            fallbackWhatsappMode:
                              e.target.value === "poll" ? "poll" : "text_menu",
                          }))
                        }
                        className={inputClass}
                      >
                        <option value="text_menu">Menu Angka Teks (Universal)</option>
                        <option value="poll">WhatsApp Poll Interaktif</option>
                      </select>
                    </div>
                  </div>

                  {/* Multimedia Pembuka */}
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-ink-2 p-3.5">
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-surface text-accent-bright">
                        <ImageIcon size={17} />
                      </span>
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-fg">
                          Multimedia Pembuka (Opsional)
                        </p>
                        <p className="mt-0.5 text-[11px] text-fg-muted">
                          Gambar, video, atau PDF yang dikirim sebelum menu.
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <label
                        className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-line bg-surface px-3 py-1.5 text-[11px] font-semibold text-fg transition-colors hover:border-accent/50 hover:text-accent-bright ${
                          !canManage || uploadingMediaTarget !== null
                            ? "cursor-not-allowed opacity-60"
                            : ""
                        }`}
                      >
                        {uploadingMediaTarget === "greeting" ? (
                          <SpinnerGap size={13} className="animate-spin" />
                        ) : (
                          <UploadSimple size={13} />
                        )}
                        Upload Media
                        <input
                          type="file"
                          className="hidden"
                          disabled={!canManage || uploadingMediaTarget !== null}
                          accept="image/*,video/*,application/pdf"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) void uploadFallbackMedia(f, "greeting");
                            e.target.value = "";
                          }}
                        />
                      </label>
                      {config.fallbackMenuMediaUrl && (
                        <button
                          type="button"
                          onClick={() =>
                            setConfig((p) => ({
                              ...p,
                              fallbackMenuMediaUrl: null,
                              fallbackMenuMediaType: null,
                            }))
                          }
                          className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-3 py-1.5 text-[11px] font-semibold text-rose-700 transition-colors hover:border-rose-300"
                        >
                          <X size={11} /> Hapus
                        </button>
                      )}
                    </div>
                  </div>
                  {config.fallbackMenuMediaUrl && (
                    <p className="-mt-3 truncate font-mono text-[11px] text-fg-muted">
                      [{config.fallbackMenuMediaType ?? "image"}] {config.fallbackMenuMediaUrl}
                    </p>
                  )}

                  {/* Daftar Tombol */}
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-semibold text-fg">Daftar Tombol</h3>
                        <p className="text-[11px] text-fg-muted">
                          {config.fallbackButtons.length} dari 5 tombol
                        </p>
                      </div>
                      {config.fallbackButtons.length < 5 && canManage && (
                        <button
                          type="button"
                          onClick={() =>
                            setConfig((p) => ({
                              ...p,
                              fallbackButtons: [
                                ...p.fallbackButtons,
                                {
                                  id: `btn_${Date.now().toString(36)}`,
                                  label: `Pilihan ${p.fallbackButtons.length + 1}`,
                                  action: "reply",
                                  replyText: "",
                                },
                              ],
                            }))
                          }
                          className="inline-flex items-center gap-1 rounded-full border border-line bg-surface px-3 py-1.5 text-xs font-semibold text-fg transition-colors hover:border-accent/50 hover:text-accent-bright"
                        >
                          <Plus size={12} weight="bold" /> Tambah Tombol
                        </button>
                      )}
                    </div>

                    {config.fallbackButtons.length === 0 ? (
                      <p className="rounded-xl border border-dashed border-line px-4 py-6 text-center text-xs text-fg-muted">
                        Belum ada tombol menu. Tambahkan hingga 5 pilihan agar pelanggan mudah
                        memilih layanan saat AI nonaktif.
                      </p>
                    ) : (
                      <div className="space-y-4">
                        {config.fallbackButtons.map((btn, idx) => (
                          <div
                            key={btn.id}
                            className="space-y-2.5 border-t border-line-soft pt-4 first:border-t-0 first:pt-0"
                          >
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-surface-2 font-mono text-[10px] font-semibold text-fg-faint">
                                {idx + 1}
                              </span>
                              <input
                                type="text"
                                aria-label={`Label tombol ${idx + 1}`}
                                disabled={!canManage}
                                value={btn.label}
                                onChange={(e) =>
                                  setConfig((p) => ({
                                    ...p,
                                    fallbackButtons: p.fallbackButtons.map((x, i) =>
                                      i === idx ? { ...x, label: e.target.value } : x,
                                    ),
                                  }))
                                }
                                placeholder="Label Tombol (mis. Info Harga)"
                                className={`${compactInputClass} min-w-[160px] flex-1`}
                              />
                              <select
                                aria-label={`Aksi tombol ${idx + 1}`}
                                disabled={!canManage}
                                value={btn.action}
                                onChange={(e) =>
                                  setConfig((p) => ({
                                    ...p,
                                    fallbackButtons: p.fallbackButtons.map((x, i) =>
                                      i === idx
                                        ? { ...x, action: e.target.value as FallbackButtonAction }
                                        : x,
                                    ),
                                  }))
                                }
                                className={compactInputClass}
                              >
                                <option value="reply">Balas Teks / Media</option>
                                <option value="escalate_operator">Hubungkan ke Operator</option>
                                <option value="open_url">Kirim Tautan URL</option>
                              </select>
                              {canManage && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setConfig((p) => ({
                                      ...p,
                                      fallbackButtons: p.fallbackButtons.filter(
                                        (_, i) => i !== idx,
                                      ),
                                    }))
                                  }
                                  aria-label="Hapus tombol"
                                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-rose-600 transition-colors hover:bg-rose-50"
                                >
                                  <Trash size={14} />
                                </button>
                              )}
                            </div>

                            {btn.action === "open_url" && (
                              <input
                                type="url"
                                aria-label={`URL tombol ${idx + 1}`}
                                disabled={!canManage}
                                value={btn.url ?? ""}
                                onChange={(e) =>
                                  setConfig((p) => ({
                                    ...p,
                                    fallbackButtons: p.fallbackButtons.map((x, i) =>
                                      i === idx ? { ...x, url: e.target.value } : x,
                                    ),
                                  }))
                                }
                                placeholder="https://..."
                                className={`${compactInputClass} w-full`}
                              />
                            )}

                            <div className="flex flex-wrap items-center gap-2">
                              <input
                                type="text"
                                aria-label={`Isi balasan tombol ${idx + 1}`}
                                disabled={!canManage}
                                value={btn.replyText ?? ""}
                                onChange={(e) =>
                                  setConfig((p) => ({
                                    ...p,
                                    fallbackButtons: p.fallbackButtons.map((x, i) =>
                                      i === idx ? { ...x, replyText: e.target.value } : x,
                                    ),
                                  }))
                                }
                                placeholder={
                                  btn.action === "escalate_operator"
                                    ? "Pesan konfirmasi antrean operator (opsional)"
                                    : "Isi balasan saat tombol dipilih..."
                                }
                                className={`${compactInputClass} min-w-[200px] flex-1`}
                              />
                              {btn.action !== "escalate_operator" && (
                                <label
                                  className={`inline-flex cursor-pointer items-center gap-1 rounded-full border border-line bg-surface px-3 py-2 text-[11px] font-semibold text-fg transition-colors hover:border-accent/50 hover:text-accent-bright ${
                                    !canManage || uploadingMediaTarget !== null
                                      ? "cursor-not-allowed opacity-60"
                                      : ""
                                  }`}
                                >
                                  {uploadingMediaTarget === String(idx) ? (
                                    <SpinnerGap size={12} className="animate-spin" />
                                  ) : (
                                    <UploadSimple size={12} />
                                  )}
                                  {btn.mediaUrl ? "Ganti Media" : "+ Media"}
                                  <input
                                    type="file"
                                    className="hidden"
                                    disabled={!canManage || uploadingMediaTarget !== null}
                                    accept="image/*,video/*,application/pdf"
                                    onChange={(e) => {
                                      const f = e.target.files?.[0];
                                      if (f) void uploadFallbackMedia(f, idx);
                                      e.target.value = "";
                                    }}
                                  />
                                </label>
                              )}
                            </div>
                            {btn.mediaUrl && (
                              <div className="flex items-center justify-between gap-2 rounded-xl bg-surface-2 px-3 py-1.5 font-mono text-[10px] text-fg-muted">
                                <span className="truncate">
                                  [{btn.mediaType ?? "image"}] {btn.mediaUrl}
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setConfig((p) => ({
                                      ...p,
                                      fallbackButtons: p.fallbackButtons.map((x, i) =>
                                        i === idx
                                          ? { ...x, mediaUrl: null, mediaType: null }
                                          : x,
                                      ),
                                    }))
                                  }
                                  className="shrink-0 font-sans text-[11px] font-semibold text-rose-600 hover:underline"
                                >
                                  Hapus
                                </button>
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </section>

            <div className="flex flex-col-reverse items-stretch gap-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-xs text-fg-faint">
                Perubahan berlaku setelah Anda menyimpan pengaturan.
              </p>
              <button
                type="submit"
                disabled={!canManage || savingConfig}
                className={btnPrimary}
              >
                {savingConfig ? (
                  <SpinnerGap size={16} className="animate-spin" />
                ) : (
                  <Check size={16} weight="bold" />
                )}
                Simpan Pengaturan AI
              </button>
            </div>
          </form>
        )}

        {tab === "kb" && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-surface p-5">
              <div>
                <h2 className="font-display text-base font-semibold tracking-tight text-fg">
                  Daftar Pengetahuan (Knowledge Base)
                </h2>
                <p className="mt-0.5 text-xs text-fg-muted">
                  {activeKbCount} aktif dari {entries.length} entri
                  {kbQuota?.max !== null && kbQuota?.max !== undefined
                    ? ` · ${kbQuota.used}/${kbQuota.max} kuota`
                    : ""}
                  {ragStatus ? (
                    <>
                      {" · "}
                      <Tooltip
                        side="bottom"
                        content="Daftar isi vektor pintar agar AI dapat menemukan FAQ paling relevan & menjalankan Jawab Instan (0 Kredit)."
                      >
                        <span className="cursor-help underline decoration-dotted underline-offset-2">
                          Indeks AI: {ragStatus.indexed}/{ragStatus.totalActive}
                          {ragStatus.pending > 0 ? ` (${ragStatus.pending} proses)` : ""}
                          {ragStatus.failed > 0 ? ` (${ragStatus.failed} gagal)` : ""}
                        </span>
                      </Tooltip>
                    </>
                  ) : null}
                </p>
              </div>
              {canManage ? (
                <div className="flex flex-wrap items-center gap-2">
                  {ragStatus &&
                  (ragStatus.indexed < ragStatus.totalActive ||
                    ragStatus.pending > 0 ||
                    ragStatus.failed > 0) ? (
                    <Tooltip
                      side="bottom"
                      content="Sinkronkan ulang vektor FAQ yang belum terindeks atau gagal. FAQ yang tidak berubah otomatis dilewati."
                    >
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => void handleReindexKb()}
                        disabled={reindexing}
                      >
                        {reindexing ? (
                          <SpinnerGap size={14} className="animate-spin" aria-hidden="true" />
                        ) : (
                          <Lightning size={14} weight="bold" aria-hidden="true" />
                        )}
                        {reindexing ? "Mengindeks..." : "Re-index AI"}
                      </Button>
                    </Tooltip>
                  ) : null}
                  <Button variant="outline" size="sm" onClick={() => setShowImportModal(true)}>
                    <UploadSimple size={14} weight="bold" aria-hidden="true" />
                    Import Excel / CSV
                  </Button>
                  <Button variant="primary" size="sm" onClick={openCreateKb}>
                    <Plus size={14} weight="bold" aria-hidden="true" />
                    Tambah Pengetahuan
                  </Button>
                </div>
              ) : null}
            </div>

            {canManage &&
            !directTipDismissed &&
            directReplyCount === 0 &&
            recommendedInactiveEntries.length > 0 ? (
              <div className="mb-3 flex flex-wrap items-start justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50/80 px-4 py-3 text-xs text-emerald-900">
                <div className="flex items-start gap-2.5 min-w-0">
                  <Sparkle size={16} weight="fill" className="mt-0.5 shrink-0 text-emerald-600" aria-hidden="true" />
                  <p className="leading-relaxed">
                    Ada <strong>{recommendedInactiveEntries.length} FAQ</strong> yang cocok diaktifkan sebagai{" "}
                    <strong>Jawab Instan (0 kredit AI)</strong> — misalnya alamat, jam buka, kontak, atau rekening.
                    Klik badge <strong>Saran: 0 Kredit</strong> pada tabel untuk mengaktifkannya (tidak semua FAQ disarankan dicentang).
                  </p>
                </div>
                <button
                  type="button"
                  onClick={dismissDirectTip}
                  className="shrink-0 rounded-lg border border-emerald-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100"
                >
                  Mengerti
                </button>
              </div>
            ) : null}

            <DataTable
              tableId="bot-knowledge"
              mode="client"
              data={entries}
              columns={kbColumns}
              getRowId={(row) => row.id}
              exportFilename="knowledge-base"
              exportSheetName="Knowledge Base"
              loading={loading || refreshingKb}
              error={kbError}
              onRetry={() => void refreshKb()}
              onRefresh={refreshKb}
              lastUpdated={kbLastUpdated}
              searchPlaceholder="Cari judul, kategori, kata kunci, atau isi..."
              emptyTitle="Belum ada Knowledge Base"
              emptyDescription="Tambahkan FAQ atau SOP bisnis agar asisten AI bisa menjawab dengan akurat."
              emptyAction={
                canManage ? (
                  <Button variant="outline" size="sm" onClick={openCreateKb}>
                    <Plus size={14} weight="bold" aria-hidden="true" />
                    Tambah Pengetahuan
                  </Button>
                ) : undefined
              }
              renderMobileCard={(item) => (
                <div className="space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-semibold text-fg">{item.title}</p>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5">
                        <Badge tone="neutral">{item.category}</Badge>
                        <Badge tone={item.isActive ? "success" : "neutral"}>
                          {item.isActive ? "Aktif" : "Nonaktif"}
                        </Badge>
                      </div>
                    </div>
                  </div>
                  <p className="line-clamp-3 whitespace-pre-wrap text-xs leading-relaxed text-fg-muted">
                    {item.content}
                  </p>
                  {item.keywords ? (
                    <p className="font-mono text-[10px] text-fg-faint">
                      Kata kunci: {item.keywords}
                    </p>
                  ) : null}
                  {canManage ? (
                    <div className="flex flex-wrap items-center justify-end gap-1.5 pt-1">
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={togglingKbId === item.id}
                        onClick={() => void toggleKbActive(item)}
                      >
                        {item.isActive ? "Nonaktifkan" : "Aktifkan"}
                      </Button>
                      <Button variant="outline" size="sm" onClick={() => openEditKb(item)}>
                        <PencilSimple size={13} aria-hidden="true" />
                        Edit
                      </Button>
                      <HoldToDeleteButton
                        variant="ghost"
                        size="sm"
                        label={`Hapus ${item.title}`}
                        onDelete={() => deleteKb(item)}
                      >
                        <Trash size={13} className="text-rose-600" aria-hidden="true" />
                        <span className="text-rose-600">Hapus</span>
                      </HoldToDeleteButton>
                    </div>
                  ) : null}
                </div>
              )}
            />

            {/* Playground */}
            <div className={`${sectionClass} space-y-4`}>
              <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-start">
                <div className="space-y-4 lg:col-span-5">
                  <div className="flex items-start gap-3">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-accent/25 bg-accent/10 text-accent-bright">
                      <Lightning size={18} weight="fill" aria-hidden="true" />
                    </span>
                    <div>
                      <h2 className="font-display text-base font-semibold tracking-tight text-fg">
                        Simulasi AI
                      </h2>
                      <p className="mt-0.5 text-xs leading-relaxed text-fg-muted">
                        Uji bagaimana asisten AI menjawab pertanyaan pelanggan berdasarkan Knowledge
                        Base Anda.
                      </p>
                    </div>
                  </div>

                  <form onSubmit={(e) => void runPlayground(e)} className="flex gap-2">
                    <input
                      type="text"
                      aria-label="Pertanyaan simulasi"
                      value={testQuestion}
                      onChange={(e) => setTestQuestion(e.target.value)}
                      placeholder="Tanya sesuatu seperti pelanggan..."
                      className={`${compactInputClass} min-w-0 flex-1`}
                    />
                    <button
                      type="submit"
                      disabled={!testQuestion.trim() || testing}
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-accent px-4 py-2 text-xs font-semibold text-accent-ink transition hover:bg-accent-bright disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {testing ? (
                        <SpinnerGap size={14} className="animate-spin" aria-hidden="true" />
                      ) : (
                        <PaperPlaneTilt size={14} weight="fill" aria-hidden="true" />
                      )}
                      Uji
                    </button>
                  </form>
                </div>

                <div className="lg:col-span-7">
                  {testing ? (
                    <div className="flex items-center gap-2.5 rounded-2xl border border-line bg-ink-2 px-4 py-3 text-xs text-fg-muted">
                      <SpinnerGap size={15} className="animate-spin text-accent-bright" aria-hidden="true" />
                      Asisten AI sedang menyusun jawaban...
                    </div>
                  ) : testResult ? (
                    <div className="space-y-3 rounded-2xl border border-line bg-ink-2 p-4">
                      {lastTestQuestion ? (
                        <p className="ml-auto w-fit max-w-[88%] rounded-2xl rounded-br-md bg-accent px-3.5 py-2 text-xs font-medium leading-relaxed text-accent-ink">
                          {lastTestQuestion}
                        </p>
                      ) : null}
                      <div className="flex gap-2.5">
                        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-surface text-accent-bright">
                          <Robot size={15} weight="fill" aria-hidden="true" />
                        </span>
                        <div className="min-w-0 flex-1 space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-[11px] font-semibold text-fg-muted">
                              {config.personaName || "Asisten AI"}
                            </span>
                            <div className="flex flex-wrap items-center gap-1.5">
                              {testResult.answerSource === "faq_instant_exact" ||
                              testResult.answerSource === "faq_instant_semantic" ? (
                                <Badge tone="success">
                                  FAQ Instan · 0 Kredit
                                  {typeof testResult.faqScore === "number" && testResult.faqScore < 1
                                    ? ` (${(testResult.faqScore * 100).toFixed(0)}%)`
                                    : ""}
                                </Badge>
                              ) : testResult.answerSource === "rag_llm" ? (
                                <Badge tone="neutral">
                                  Semantic RAG + LLM
                                  {typeof testResult.faqScore === "number"
                                    ? ` (${(testResult.faqScore * 100).toFixed(0)}%)`
                                    : ""}
                                </Badge>
                              ) : null}
                              {testResult.shouldEscalate ? (
                                <Badge tone="warning">Eskalasi ke operator</Badge>
                              ) : null}
                            </div>
                          </div>
                          {testResult.guardReason &&
                          testResult.guardReason !== "direct_reply_disabled" &&
                          testResult.guardReason !== "no_vectors" &&
                          testResult.guardReason !== "below_instant_threshold" ? (
                            <p className="text-[10px] text-fg-faint">
                              Dialihkan ke LLM: {testResult.guardReason}
                            </p>
                          ) : null}
                          <p className="whitespace-pre-wrap rounded-2xl rounded-tl-md border border-line bg-surface px-3.5 py-2.5 text-sm leading-relaxed text-fg">
                            {testResult.reply}
                          </p>
                          {testResult.usedEntries.length > 0 ? (
                            <div className="border-t border-line-soft pt-2.5">
                              <p className="text-[10px] font-semibold uppercase tracking-wide text-fg-faint">
                                Referensi Knowledge Base
                              </p>
                              <div className="mt-1.5 flex flex-wrap gap-1.5">
                                {testResult.usedEntries.map((u) => (
                                  <span
                                    key={u.id}
                                    className="rounded-full border border-line bg-surface px-2.5 py-0.5 text-[10px] font-medium text-fg-muted"
                                  >
                                    {u.title}
                                  </span>
                                ))}
                              </div>
                            </div>
                          ) : null}
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="rounded-2xl border border-dashed border-line px-4 py-8 text-center">
                      <ChatCircleDots size={22} className="mx-auto text-fg-faint" aria-hidden="true" />
                      <p className="mt-2 text-xs leading-relaxed text-fg-muted">
                        Tulis pertanyaan seperti yang dikirim pelanggan. Hasilnya meniru balasan
                        asisten AI dengan Knowledge Base saat ini.
                      </p>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {tab === "leads" && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3 rounded-2xl border border-line bg-surface p-5">
              <div>
                <h2 className="font-display text-base font-semibold tracking-tight text-fg">
                  Calon Pelanggan (Leads Marketing)
                </h2>
                <p className="mt-0.5 text-xs text-fg-muted">
                  Data calon pelanggan yang otomatis tersimpan saat pelanggan mengisi format
                  penawaran marketing atau ditambahkan manual.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <a href="/api/inbox/export?type=leads" className={btnSecondary}>
                  <DownloadSimple size={14} aria-hidden="true" /> Export CSV Server
                </a>
                <Button variant="primary" size="sm" onClick={openCreateLead}>
                  <Plus size={14} weight="bold" aria-hidden="true" />
                  Tambah Lead
                </Button>
              </div>
            </div>

            {canManage &&
            !directTipDismissed &&
            directReplyCount === 0 &&
            recommendedInactiveEntries.length > 0 ? (
              <div className="mb-3 flex flex-wrap items-start justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50/80 px-4 py-3 text-xs text-emerald-900">
                <div className="flex items-start gap-2.5 min-w-0">
                  <Sparkle size={16} weight="fill" className="mt-0.5 shrink-0 text-emerald-600" aria-hidden="true" />
                  <p className="leading-relaxed">
                    Ada <strong>{recommendedInactiveEntries.length} FAQ</strong> yang cocok diaktifkan sebagai{" "}
                    <strong>Jawab Instan (0 kredit AI)</strong> — misalnya alamat, jam buka, kontak, atau rekening.
                    Klik badge <strong>Saran: 0 Kredit</strong> pada tabel untuk mengaktifkannya (tidak semua FAQ disarankan dicentang).
                  </p>
                </div>
                <button
                  type="button"
                  onClick={dismissDirectTip}
                  className="shrink-0 rounded-lg border border-emerald-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100"
                >
                  Mengerti
                </button>
              </div>
            ) : null}

            <DataTable
              tableId="bot-leads"
              mode="client"
              data={leads}
              columns={leadColumns}
              getRowId={(row) => row.id}
              exportFilename="leads-marketing"
              exportSheetName="Leads"
              loading={loading || refreshingLeads}
              error={leadsError}
              onRetry={() => void refreshLeads()}
              onRefresh={refreshLeads}
              lastUpdated={leadsLastUpdated}
              searchPlaceholder="Cari nama, telepon, email, usaha, atau kebutuhan..."
              emptyTitle="Belum ada leads masuk"
              emptyDescription="Saat pelanggan tertarik dengan harga atau paket, AI akan mengirimkan form dan menyimpannya di sini."
              emptyAction={
                <Button variant="outline" size="sm" onClick={openCreateLead}>
                  <Plus size={14} weight="bold" aria-hidden="true" />
                  Tambah Lead Manual
                </Button>
              }
              renderMobileCard={(lead) => (
                <div className="space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-semibold text-fg">{lead.name || "—"}</p>
                      <p className="text-xs text-fg-muted">
                        {lead.phone || "—"}
                        {lead.email ? ` · ${lead.email}` : ""}
                      </p>
                    </div>
                    <Badge tone="neutral">{channelLabel(lead.channelType)}</Badge>
                  </div>
                  {(lead.company || lead.need) ? (
                    <div className="text-xs text-fg-muted">
                      {lead.company ? <span className="font-medium text-fg">{lead.company}</span> : null}
                      {lead.need ? <p className="mt-0.5 line-clamp-2">{lead.need}</p> : null}
                    </div>
                  ) : null}
                  {lead.rawReply ? (
                    <p className="line-clamp-2 text-[11px] text-fg-faint">{lead.rawReply}</p>
                  ) : null}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <select
                      aria-label={`Ubah status ${lead.name || "lead"}`}
                      disabled={updatingLeadStatusId === lead.id}
                      value={lead.status}
                      onChange={(e) => void updateLeadStatus(lead, e.target.value)}
                      className="rounded-lg border border-line bg-ink-2 px-2.5 py-1.5 text-xs font-medium text-fg focus:border-accent focus:outline-none"
                    >
                      {Object.entries(LEAD_STATUS_LABEL).map(([value, label]) => (
                        <option key={value} value={value}>
                          {label}
                        </option>
                      ))}
                    </select>
                    <div className="flex items-center gap-1.5">
                      <Button variant="outline" size="sm" onClick={() => openEditLead(lead)}>
                        <PencilSimple size={13} aria-hidden="true" />
                        Edit
                      </Button>
                      <HoldToDeleteButton
                        variant="ghost"
                        size="sm"
                        label={`Hapus lead ${lead.name || lead.id}`}
                        onDelete={() => deleteLead(lead)}
                      >
                        <Trash size={13} className="text-rose-600" aria-hidden="true" />
                        <span className="text-rose-600">Hapus</span>
                      </HoldToDeleteButton>
                    </div>
                  </div>
                </div>
              )}
            />
          </div>
        )}

        {tab === "rules" && <BotRulePanel initialRules={initialRules} />}
      </div>

      <KnowledgeImportModal
        open={showImportModal}
        onClose={() => setShowImportModal(false)}
        existingTitles={entries.map((e) => e.title)}
        quota={kbQuota}
        onImported={(inserted, nextQuota) => {
          if (inserted.length > 0) {
            setEntries((prev) => [...inserted, ...prev]);
            setErr("");
            const msgText = `${inserted.length} entri Knowledge Base berhasil diimpor.`;
            setMsg(msgText);
            notify.success(msgText);
          }
          if (nextQuota) setKbQuota(nextQuota);
        }}
      />

      <FormDialog
        open={kbDialogOpen}
        onOpenChange={(open) => {
          setKbDialogOpen(open);
          if (!open) {
            setEditingKb(null);
            setKbMediaItems([]);
            setKbMediaUrlInput("");
            setKbMediaError("");
          }
        }}
        form={kbForm}
        title={editingKb ? "Edit Pengetahuan" : "Tambah Pengetahuan Baru"}
        description="Simpan FAQ, SOP, atau detail produk agar asisten AI menjawab lebih akurat."
        size="lg"
        submitLabel={editingKb ? "Simpan Perubahan" : "Tambah"}
        onSubmit={submitKb}
      >
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <FormField
            name="title"
            label="Judul"
            required
            htmlFor="kb-form-title"
            className="sm:col-span-2"
          >
            <FormInput id="kb-form-title" name="title" placeholder="Contoh: Harga Paket" />
          </FormField>
          <FormField name="category" label="Kategori" required htmlFor="kb-form-category">
            <FormInput id="kb-form-category" name="category" placeholder="Umum" />
          </FormField>
        </div>

        <FormField
          name="keywords"
          label="Kata Kunci"
          htmlFor="kb-form-keywords"
          hint="Opsional, pisahkan dengan koma (mis. harga, biaya, langganan)."
        >
          <FormInput
            id="kb-form-keywords"
            name="keywords"
            placeholder="harga, biaya, langganan"
          />
        </FormField>

        <FormField name="content" label="Isi Pengetahuan" required htmlFor="kb-form-content">
          <FormTextarea
            id="kb-form-content"
            name="content"
            rows={5}
            placeholder="Tulis informasi FAQ, SOP, atau detail produk..."
          />
        </FormField>

        <div
          className={`rounded-xl border p-3.5 space-y-3 ${
            !modalDirectEval.canEnable
              ? "border-rose-200 bg-rose-50/60"
              : modalDirectEval.level === "recommended"
                ? "border-emerald-200 bg-emerald-50/50"
                : "border-amber-200 bg-amber-50/50"
          }`}
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-sm font-medium text-fg">
                Jawab Instan (0 Kredit AI)
              </p>
              <p className="mt-0.5 text-xs text-fg-muted">
                Khusus FAQ pasti &amp; statis (alamat, jam buka, link daftar, rekening). Pertanyaan yang sangat mirip langsung dijawab tanpa memotong kuota AI.
              </p>
            </div>
            <FormSwitch
              name="directReplyEnabled"
              label="Aktifkan Jawab Instan 0 Kredit"
              size="sm"
              disabled={!modalDirectEval.canEnable}
            />
          </div>
          {watchedKbContent && watchedKbContent.trim().length > 0 ? (
            <p
              className={`text-xs leading-relaxed ${
                !modalDirectEval.canEnable
                  ? "font-medium text-rose-700"
                  : modalDirectEval.level === "recommended"
                    ? "text-emerald-800"
                    : "text-amber-800"
              }`}
            >
              {!modalDirectEval.canEnable
                ? `Tidak diizinkan: ${modalDirectEval.summary}`
                : modalDirectEval.level === "recommended"
                  ? `Cocok: ${modalDirectEval.reasons[0]}`
                  : `Perlu hati-hati: ${modalDirectEval.summary}`}
            </p>
          ) : null}
          {watchedKbDirect && modalDirectEval.canEnable ? (
            <FormField
              name="sampleQuestions"
              label="Variasi Pertanyaan (opsional)"
              htmlFor="kb-form-sample-questions"
              hint="Tulis 1 pertanyaan per baris agar akurasi pencocokan FAQ Instan semakin tinggi."
            >
              <FormTextarea
                id="kb-form-sample-questions"
                name="sampleQuestions"
                rows={3}
                placeholder={"alamat kampus dimana\nlokasi kantor\nshare loc kampus"}
              />
            </FormField>
          ) : null}
        </div>

        <div className="rounded-xl border border-line bg-surface-2/40 p-3.5 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-sm font-medium text-fg">Lampiran Gambar (Opsional)</p>
              <p className="mt-0.5 text-xs text-fg-muted">
                AI dapat mengirim gambar relevan bersama jawaban. Maks. {MAX_KB_MEDIA_ITEMS} gambar (JPG, PNG, WebP, GIF, maks. 5 MB) atau URL https:// / /api/media/.
              </p>
            </div>
            <span className="shrink-0 rounded-full border border-line bg-surface px-2 py-0.5 text-[11px] font-medium text-fg-muted">
              {kbMediaItems.length}/{MAX_KB_MEDIA_ITEMS}
            </span>
          </div>

          {kbMediaItems.length < MAX_KB_MEDIA_ITEMS ? (
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <label
                className={`inline-flex shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-2 text-xs font-semibold text-fg transition-colors hover:border-accent/50 hover:text-accent-bright ${
                  kbMediaUploading ? "cursor-not-allowed opacity-60" : ""
                }`}
              >
                {kbMediaUploading ? (
                  <SpinnerGap size={13} className="animate-spin" aria-hidden="true" />
                ) : (
                  <UploadSimple size={13} aria-hidden="true" />
                )}
                {kbMediaUploading ? "Mengunggah..." : "Unggah Gambar"}
                <input
                  type="file"
                  className="hidden"
                  disabled={kbMediaUploading}
                  accept="image/jpeg,image/png,image/webp,image/gif"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) void handleUploadKbMedia(file);
                    e.target.value = "";
                  }}
                />
              </label>

              <div className="flex flex-1 items-center gap-2">
                <input
                  type="text"
                  value={kbMediaUrlInput}
                  onChange={(e) => {
                    setKbMediaUrlInput(e.target.value);
                    if (kbMediaError) setKbMediaError("");
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      handleAddKbMediaUrl();
                    }
                  }}
                  placeholder="Atau tempel URL https:// atau /api/media/..."
                  className="w-full min-w-0 rounded-lg border border-line bg-surface px-3 py-2 text-xs text-fg placeholder:text-fg-faint focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/10"
                />
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={handleAddKbMediaUrl}
                  disabled={!kbMediaUrlInput.trim() || kbMediaUploading}
                >
                  Tambah
                </Button>
              </div>
            </div>
          ) : null}

          {kbMediaError ? (
            <p className="text-xs font-medium text-rose-600">{kbMediaError}</p>
          ) : null}

          {kbMediaItems.length > 0 ? (
            <div className="space-y-2">
              {kbMediaItems.map((item, idx) => (
                <div
                  key={item.url}
                  className="flex items-center gap-2.5 rounded-lg border border-line bg-surface p-2"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={item.url}
                    alt={item.caption || `Lampiran gambar ${idx + 1}`}
                    className="h-12 w-12 shrink-0 rounded-md border border-line bg-surface-2 object-cover"
                  />
                  <div className="min-w-0 flex-1 space-y-1">
                    <input
                      type="text"
                      value={item.caption ?? ""}
                      onChange={(e) => handleUpdateKbMediaCaption(idx, e.target.value)}
                      maxLength={200}
                      placeholder="Keterangan singkat gambar (opsional)"
                      className="w-full rounded-md border border-line bg-ink-2 px-2.5 py-1 text-xs text-fg placeholder:text-fg-faint focus:border-accent focus:bg-surface focus:outline-none"
                    />
                    <p className="truncate font-mono text-[10px] text-fg-faint" title={item.url}>
                      {item.url}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleRemoveKbMedia(idx)}
                    aria-label="Hapus lampiran gambar"
                    className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-fg-muted transition-colors hover:bg-rose-50 hover:text-rose-600"
                  >
                    <Trash size={14} aria-hidden="true" />
                  </button>
                </div>
              ))}
            </div>
          ) : null}
        </div>

        {editingKb ? (
          <div className="flex items-center gap-3 pt-1">
            <FormSwitch name="isActive" label="Aktifkan entri pengetahuan" size="sm" />
            <span className="text-sm font-medium text-fg">
              {watchedKbActive ? "Entri aktif" : "Entri nonaktif"}
            </span>
          </div>
        ) : null}
      </FormDialog>

      <FormDialog
        open={leadDialogOpen}
        onOpenChange={(open) => {
          setLeadDialogOpen(open);
          if (!open) setEditingLead(null);
        }}
        form={leadForm}
        title={editingLead ? "Edit Lead" : "Tambah Lead Baru"}
        description="Catat atau perbarui informasi calon pelanggan marketing."
        size="lg"
        submitLabel={editingLead ? "Simpan Perubahan" : "Tambah Lead"}
        onSubmit={submitLead}
      >
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FormField name="name" label="Nama Lengkap" required htmlFor="lead-form-name">
            <FormInput id="lead-form-name" name="name" placeholder="Contoh: Budi Santoso" />
          </FormField>
          <FormField
            name="phone"
            label="No. HP / WhatsApp"
            required={!editingLead}
            htmlFor="lead-form-phone"
          >
            <FormInput id="lead-form-phone" name="phone" placeholder="081234567890" />
          </FormField>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FormField name="email" label="Email" htmlFor="lead-form-email">
            <FormInput id="lead-form-email" name="email" type="email" placeholder="nama@usaha.com" />
          </FormField>
          <FormField name="company" label="Nama Usaha" htmlFor="lead-form-company">
            <FormInput id="lead-form-company" name="company" placeholder="Contoh: Toko Kopi Nusantara" />
          </FormField>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FormField name="need" label="Kebutuhan" htmlFor="lead-form-need">
            <FormInput id="lead-form-need" name="need" placeholder="Paket Bisnis, demo, dsb." />
          </FormField>
          <FormField name="status" label="Status" htmlFor="lead-form-status">
            <FormSelect
              id="lead-form-status"
              name="status"
              options={[
                { value: "new", label: "Baru" },
                { value: "contacted", label: "Dihubungi" },
                { value: "qualified", label: "Potensial" },
                { value: "closed", label: "Selesai" },
              ]}
            />
          </FormField>
        </div>

        <FormField
          name="rawReply"
          label="Catatan / Balasan Asli"
          htmlFor="lead-form-raw-reply"
          hint="Opsional, catatan tindak lanjut atau isi pesan asli dari pelanggan."
        >
          <FormTextarea
            id="lead-form-raw-reply"
            name="rawReply"
            rows={3}
            placeholder="Catatan singkat mengenai lead ini..."
          />
        </FormField>
      </FormDialog>

    </div>
  );
}
