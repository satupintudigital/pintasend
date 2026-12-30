"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { z } from "zod";
import {
  CalendarCheck,
  ChartBar,
  DownloadSimple,
  PaperPlaneTilt,
  PencilSimple,
  Plus,
  SpinnerGap,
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
  FormSwitch,
  FormTextarea,
  zodResolver,
} from "@/components/form";
import { Badge, StatusBadge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Dialog } from "@/components/ui/Dialog";
import { ErrorBanner } from "@/components/ui/ErrorBanner";
import { formatDateTime, formatNumber, formatPhoneId } from "@/lib/format";
import { notify } from "@/lib/notify";

interface PollTemplateItem {
  id: string;
  title: string;
  question: string;
  options: string[];
  allowMultipleAnswers: boolean;
  isActive: boolean;
  autoSendOnResolve: boolean;
  autoSendDelayMin: number;
  scheduledAt: string | null;
  scheduleTargetGroupId: string | null;
  scheduleStatus: string;
  sentCount?: number;
  voterCount?: number;
  responseRate?: number;
}

interface PollVoterRow {
  id: string;
  voterId: string;
  chatId: string;
  selectedOptions: string[];
  votedAt: string;
}

interface PollDetailResult {
  template: PollTemplateItem;
  tally: {
    sentCount: number;
    voterCount: number;
    responseRate: number;
    options: Array<{ option: string; count: number; percent: number }>;
  };
  voters: PollVoterRow[];
}

interface ContactGroupOption {
  id: string;
  name: string;
  memberCount?: number;
}

interface PollDispatchSummary {
  pollTitle: string;
  queued: number;
  skippedByGate: number;
  summary: {
    processed: number;
    sent: number;
    failed: number;
    skipped: number;
  } | null;
}

type ModeFilter = "all" | "auto" | "manual";
type ActiveFilter = "all" | "active" | "inactive";

function parsePollOptions(raw: string): string[] {
  return raw
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
}

const delayFieldSchema = z
  .string()
  .trim()
  .refine(
    (val) => {
      if (val === "") return true;
      const num = Number(val);
      return Number.isInteger(num) && num >= 0 && num <= 10080;
    },
    { message: "Delay harus berupa bilangan bulat 0–10.080 menit" },
  );

const optionsTextSchema = z
  .string()
  .refine((val) => parsePollOptions(val).length >= 2, {
    message: "Minimal 2 opsi pilihan (1 baris per opsi)",
  })
  .refine((val) => parsePollOptions(val).length <= 12, {
    message: "Maksimal 12 opsi pilihan",
  })
  .refine((val) => parsePollOptions(val).every((opt) => opt.length <= 100), {
    message: "Setiap opsi maksimal 100 karakter",
  });

const createPollSchema = z.object({
  title: z.string().trim().min(1, "Nama template wajib diisi").max(120, "Maksimal 120 karakter"),
  question: z
    .string()
    .trim()
    .min(1, "Pertanyaan poll wajib diisi")
    .max(255, "Maksimal 255 karakter"),
  optionsText: optionsTextSchema,
  allowMultipleAnswers: z.boolean(),
  autoSendOnResolve: z.boolean(),
  autoSendDelayMin: delayFieldSchema,
});

type CreatePollValues = z.infer<typeof createPollSchema>;

const editPollSchema = z.object({
  title: z.string().trim().min(1, "Nama template wajib diisi").max(120, "Maksimal 120 karakter"),
  question: z
    .string()
    .trim()
    .min(1, "Pertanyaan poll wajib diisi")
    .max(255, "Maksimal 255 karakter"),
  optionsText: optionsTextSchema,
  isActive: z.boolean(),
  autoSendOnResolve: z.boolean(),
  autoSendDelayMin: delayFieldSchema,
});

type EditPollValues = z.infer<typeof editPollSchema>;

const scheduleSchema = z
  .object({
    groupId: z.string().trim().min(1, "Pilih tag kontak target"),
    sendNow: z.boolean(),
    scheduledAt: z.string(),
  })
  .refine((val) => val.sendNow || Boolean(val.scheduledAt.trim()), {
    path: ["scheduledAt"],
    message: "Jadwal kirim wajib diisi jika tidak dikirim sekarang",
  });

type ScheduleValues = z.infer<typeof scheduleSchema>;

const DEFAULT_OPTIONS_TEXT = "Sangat Puas\nPuas\nKurang Puas";

export function PollsPanel() {
  const [polls, setPolls] = useState<PollTemplateItem[]>([]);
  const [groups, setGroups] = useState<ContactGroupOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);

  // Filters
  const [modeFilter, setModeFilter] = useState<ModeFilter>("all");
  const [activeFilter, setActiveFilter] = useState<ActiveFilter>("all");

  // Toggle busy tracker
  const [togglingId, setTogglingId] = useState<string | null>(null);

  // Create dialog
  const [createOpen, setCreateOpen] = useState(false);

  // Edit dialog
  const [editTarget, setEditTarget] = useState<PollTemplateItem | null>(null);

  // Schedule dialog
  const [scheduleTarget, setScheduleTarget] = useState<PollTemplateItem | null>(null);
  const [lastDispatchSummary, setLastDispatchSummary] = useState<PollDispatchSummary | null>(null);

  // Delete confirm dialogs
  const [deleteTarget, setDeleteTarget] = useState<PollTemplateItem | null>(null);
  const [bulkDeleteTargets, setBulkDeleteTargets] = useState<PollTemplateItem[] | null>(null);
  const [bulkClearFn, setBulkClearFn] = useState<(() => void) | null>(null);

  // Results dialog
  const [resultsOpen, setResultsOpen] = useState(false);
  const [detail, setDetail] = useState<PollDetailResult | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [activeDetailId, setActiveDetailId] = useState<string | null>(null);

  const createForm = useForm<CreatePollValues>({
    resolver: zodResolver(createPollSchema),
    defaultValues: {
      title: "",
      question: "",
      optionsText: DEFAULT_OPTIONS_TEXT,
      allowMultipleAnswers: false,
      autoSendOnResolve: false,
      autoSendDelayMin: "0",
    },
  });

  const editForm = useForm<EditPollValues>({
    resolver: zodResolver(editPollSchema),
    defaultValues: {
      title: "",
      question: "",
      optionsText: DEFAULT_OPTIONS_TEXT,
      isActive: true,
      autoSendOnResolve: false,
      autoSendDelayMin: "0",
    },
  });

  const scheduleForm = useForm<ScheduleValues>({
    resolver: zodResolver(scheduleSchema),
    defaultValues: {
      groupId: "",
      sendNow: true,
      scheduledAt: "",
    },
  });

  const createAutoResolve = useWatch({
    control: createForm.control,
    name: "autoSendOnResolve",
  });
  const editAutoResolve = useWatch({
    control: editForm.control,
    name: "autoSendOnResolve",
  });
  const scheduleSendNow = useWatch({
    control: scheduleForm.control,
    name: "sendNow",
  });

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [pollResp, grpResp] = await Promise.all([
        fetch("/api/polls"),
        fetch("/api/campaigns/contacts?tab=tags").catch(() => null),
      ]);

      const pollJson = (await pollResp.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
        data?: PollTemplateItem[];
      } | null;

      if (!pollResp.ok || !pollJson?.ok || !Array.isArray(pollJson.data)) {
        const message = pollJson?.error ?? "Gagal memuat daftar polling";
        setError(message);
        notify.error(message);
        return;
      }

      setPolls(pollJson.data);
      setLastUpdated(new Date());

      if (grpResp) {
        const grpJson = (await grpResp.json().catch(() => null)) as {
          ok?: boolean;
          error?: string;
          data?: ContactGroupOption[];
          groups?: ContactGroupOption[];
        } | null;
        if (grpResp.ok && grpJson?.ok && Array.isArray(grpJson.data)) {
          setGroups(grpJson.data);
        } else if (grpResp.ok && Array.isArray(grpJson?.groups)) {
          setGroups(grpJson.groups);
        } else if (!grpResp.ok) {
          notify.warning(grpJson?.error ?? "Daftar tag kontak belum dapat dimuat.");
        }
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : "Gagal memuat daftar polling";
      setError(message);
      notify.error(message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  const filteredPolls = useMemo(() => {
    return polls.filter((p) => {
      if (modeFilter === "auto" && !p.autoSendOnResolve) return false;
      if (modeFilter === "manual" && p.autoSendOnResolve) return false;
      if (activeFilter === "active" && !p.isActive) return false;
      if (activeFilter === "inactive" && p.isActive) return false;
      return true;
    });
  }, [polls, modeFilter, activeFilter]);

  const hasActiveFilters = modeFilter !== "all" || activeFilter !== "all";

  const openCreateDialog = useCallback(() => {
    createForm.reset({
      title: "",
      question: "",
      optionsText: DEFAULT_OPTIONS_TEXT,
      allowMultipleAnswers: false,
      autoSendOnResolve: false,
      autoSendDelayMin: "0",
    });
    setCreateOpen(true);
  }, [createForm]);

  const openEditDialog = useCallback(
    (poll: PollTemplateItem) => {
      editForm.reset({
        title: poll.title,
        question: poll.question,
        optionsText: poll.options.join("\n"),
        isActive: poll.isActive,
        autoSendOnResolve: poll.autoSendOnResolve,
        autoSendDelayMin: String(poll.autoSendDelayMin ?? 0),
      });
      setEditTarget(poll);
    },
    [editForm],
  );

  const openScheduleDialog = useCallback(
    (poll: PollTemplateItem) => {
      scheduleForm.reset({
        groupId: groups[0]?.id ?? "",
        sendNow: true,
        scheduledAt: "",
      });
      setScheduleTarget(poll);
    },
    [groups, scheduleForm],
  );

  const openResults = useCallback(async (id: string) => {
    setActiveDetailId(id);
    setResultsOpen(true);
    setLoadingDetail(true);
    setDetailError(null);
    setDetail(null);
    try {
      const res = await fetch(`/api/polls/${encodeURIComponent(id)}`);
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
        data?: PollDetailResult;
      } | null;
      if (!res.ok || !json?.ok || !json.data) {
        const message = json?.error ?? "Gagal memuat rekapan polling";
        setDetailError(message);
        notify.error(message);
        return;
      }
      setDetail(json.data);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Gagal memuat rekapan polling";
      setDetailError(message);
      notify.error(message);
    } finally {
      setLoadingDetail(false);
    }
  }, []);

  const handleCreateSubmit = async (values: CreatePollValues) => {
    createForm.clearErrors("root.serverError");
    try {
      const options = parsePollOptions(values.optionsText);
      const res = await fetch("/api/polls", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: values.title,
          question: values.question,
          options,
          allowMultipleAnswers: values.allowMultipleAnswers,
          autoSendOnResolve: values.autoSendOnResolve,
          autoSendDelayMin: Number(values.autoSendDelayMin) || 0,
        }),
      });
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
      } | null;
      if (!res.ok || !json?.ok) {
        const message = json?.error ?? "Gagal membuat template polling";
        createForm.setError("root.serverError", { message });
        notify.error(message);
        return;
      }
      notify.success("Template polling berhasil disimpan.");
      setCreateOpen(false);
      await load();
    } catch (err) {
      const message = err instanceof Error ? err.message : "Gagal membuat template polling";
      createForm.setError("root.serverError", { message });
      notify.error(message);
    }
  };

  const handleEditSubmit = async (values: EditPollValues) => {
    if (!editTarget) return;
    editForm.clearErrors("root.serverError");
    try {
      const options = parsePollOptions(values.optionsText);
      const res = await fetch(`/api/polls/${encodeURIComponent(editTarget.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: values.title,
          question: values.question,
          options,
          isActive: values.isActive,
          autoSendOnResolve: values.autoSendOnResolve,
          autoSendDelayMin: Math.max(0, Math.min(10080, Math.trunc(Number(values.autoSendDelayMin) || 0))),
        }),
      });
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
        data?: PollTemplateItem;
      } | null;
      if (!res.ok || !json?.ok) {
        const message = json?.error ?? "Gagal memperbarui polling";
        editForm.setError("root.serverError", { message });
        notify.error(message);
        return;
      }
      notify.success(`Polling "${values.title}" berhasil diperbarui.`);
      setEditTarget(null);
      await load();
    } catch (err) {
      const message = err instanceof Error ? err.message : "Gagal memperbarui polling";
      editForm.setError("root.serverError", { message });
      notify.error(message);
    }
  };

  const handleScheduleSubmit = async (values: ScheduleValues) => {
    if (!scheduleTarget) return;
    scheduleForm.clearErrors("root.serverError");
    try {
      const res = await fetch(`/api/polls/${encodeURIComponent(scheduleTarget.id)}/dispatch`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          groupId: values.groupId,
          scheduledAt: values.sendNow ? null : values.scheduledAt || null,
          sendNow: values.sendNow,
        }),
      });
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
        data?: {
          queued?: number;
          skippedByGate?: number;
          dispatchSummary?: {
            processed: number;
            sent: number;
            failed: number;
            skipped: number;
          } | null;
        };
      } | null;
      if (!res.ok || !json?.ok) {
        const message = json?.error ?? "Gagal menjadwalkan polling";
        scheduleForm.setError("root.serverError", { message });
        notify.error(message);
        return;
      }
      const queued = Number(json.data?.queued ?? 0);
      const skippedByGate = Number(json.data?.skippedByGate ?? 0);
      const dispatchSummary = json.data?.dispatchSummary ?? null;
      const skipText =
        skippedByGate > 0
          ? ` (${formatNumber(skippedByGate)} dilewati gate tanpa respons)`
          : "";
      const summaryDesc = dispatchSummary
        ? `Diproses ${formatNumber(dispatchSummary.processed)} · Terkirim ${formatNumber(dispatchSummary.sent)} · Gagal ${formatNumber(dispatchSummary.failed)} · Dilewati ${formatNumber(dispatchSummary.skipped)}`
        : undefined;
      notify.success(`Berhasil menjadwalkan ${formatNumber(queued)} penerima${skipText}.`, summaryDesc);
      if (dispatchSummary || skippedByGate > 0) {
        setLastDispatchSummary({
          pollTitle: scheduleTarget.title,
          queued,
          skippedByGate,
          summary: dispatchSummary,
        });
      }
      setScheduleTarget(null);
      await load();
    } catch (err) {
      const message = err instanceof Error ? err.message : "Gagal menjadwalkan polling";
      scheduleForm.setError("root.serverError", { message });
      notify.error(message);
    }
  };

  const toggleAutoResolve = useCallback(async (poll: PollTemplateItem) => {
    const nextValue = !poll.autoSendOnResolve;
    setTogglingId(poll.id);
    setPolls((prev) =>
      prev.map((item) =>
        item.id === poll.id ? { ...item, autoSendOnResolve: nextValue } : item,
      ),
    );
    try {
      const res = await fetch(`/api/polls/${encodeURIComponent(poll.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ autoSendOnResolve: nextValue }),
      });
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
      } | null;
      if (!res.ok || !json?.ok) {
        throw new Error(json?.error ?? "Gagal mengubah mode Auto-Resolve");
      }
      notify.success(
        nextValue
          ? `Auto-Resolve diaktifkan untuk "${poll.title}".`
          : `Auto-Resolve dinonaktifkan untuk "${poll.title}".`,
      );
    } catch (err) {
      // Roll back optimistic update on failure
      setPolls((prev) =>
        prev.map((item) =>
          item.id === poll.id ? { ...item, autoSendOnResolve: poll.autoSendOnResolve } : item,
        ),
      );
      notify.error(
        err instanceof Error ? err.message : "Gagal mengubah mode Auto-Resolve",
      );
    } finally {
      setTogglingId(null);
    }
  }, []);

  const handleConfirmDelete = useCallback(async () => {
    if (!deleteTarget) return;
    const target = deleteTarget;
    try {
      const res = await fetch(`/api/polls/${encodeURIComponent(target.id)}`, {
        method: "DELETE",
      });
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
      } | null;
      if (!res.ok || !json?.ok) {
        notify.error(json?.error ?? `Gagal menghapus polling "${target.title}".`);
        return;
      }
      notify.success(`Polling "${target.title}" dihapus.`);
      setDeleteTarget(null);
      setPolls((prev) => prev.filter((item) => item.id !== target.id));
    } catch (err) {
      notify.error(
        err instanceof Error ? err.message : `Gagal menghapus polling "${target.title}".`,
      );
    }
  }, [deleteTarget]);

  const handleConfirmBulkDelete = useCallback(async () => {
    if (!bulkDeleteTargets || bulkDeleteTargets.length === 0) return;
    const targets = bulkDeleteTargets;
    try {
      const results = await Promise.allSettled(
        targets.map(async (poll) => {
          const res = await fetch(`/api/polls/${encodeURIComponent(poll.id)}`, {
            method: "DELETE",
          });
          const json = (await res.json().catch(() => null)) as {
            ok?: boolean;
            error?: string;
          } | null;
          if (!res.ok || !json?.ok) {
            throw new Error(json?.error ?? `Gagal menghapus "${poll.title}"`);
          }
          return poll.id;
        }),
      );

      const succeededIds = new Set<string>();
      const failedCount = results.filter((r) => {
        if (r.status === "fulfilled") {
          succeededIds.add(r.value);
          return false;
        }
        return true;
      }).length;

      if (succeededIds.size > 0) {
        setPolls((prev) => prev.filter((item) => !succeededIds.has(item.id)));
        notify.success(`${formatNumber(succeededIds.size)} polling berhasil dihapus.`);
      }
      if (failedCount > 0) {
        notify.error(`${formatNumber(failedCount)} polling gagal dihapus.`);
      }
      bulkClearFn?.();
      setBulkDeleteTargets(null);
      setBulkClearFn(null);
    } catch (err) {
      notify.error(err instanceof Error ? err.message : "Gagal menghapus polling terpilih.");
    }
  }, [bulkDeleteTargets, bulkClearFn]);

  const pollColumns = useMemo<DataTableColumnDef<PollTemplateItem>[]>(
    () => [
      {
        accessorKey: "title",
        header: ({ column }) => <DataTableColumnHeader column={column} title="Template & Pertanyaan" />,
        meta: {
          exportHeader: "Nama Template",
          exportValue: (row) => row.title,
          headerClassName: "min-w-[240px]",
        },
        cell: ({ row }) => {
          const item = row.original;
          return (
            <div className="max-w-sm space-y-0.5">
              <div className="font-display font-semibold text-fg">{item.title}</div>
              <div className="line-clamp-2 text-xs text-fg-muted">{item.question}</div>
            </div>
          );
        },
      },
      {
        accessorKey: "question",
        header: "Pertanyaan",
        enableSorting: false,
        enableHiding: true,
        meta: {
          exportHeader: "Pertanyaan",
          exportValue: (row) => row.question,
          headerClassName: "hidden",
          cellClassName: "hidden",
        },
        cell: ({ row }) => <span className="text-xs text-fg-muted">{row.original.question}</span>,
      },
      {
        id: "options",
        accessorFn: (row) => row.options.join(" | "),
        header: "Opsi",
        enableSorting: false,
        meta: {
          exportHeader: "Opsi Pilihan",
          exportValue: (row) => row.options.join(", "),
        },
        cell: ({ row }) => {
          const opts = row.original.options;
          return (
            <div className="flex max-w-[220px] flex-wrap gap-1">
              {opts.slice(0, 3).map((opt, idx) => (
                <span
                  key={`${row.original.id}-opt-${idx}`}
                  className="rounded-full border border-line bg-ink-2 px-2 py-0.5 text-[11px] text-fg"
                >
                  {idx + 1}. {opt}
                </span>
              ))}
              {opts.length > 3 && (
                <Badge tone="neutral">+{opts.length - 3} opsi</Badge>
              )}
            </div>
          );
        },
      },
      {
        id: "isActive",
        accessorFn: (row) => (row.isActive ? "active" : "archived"),
        header: ({ column }) => <DataTableColumnHeader column={column} title="Status" />,
        meta: {
          exportHeader: "Status",
          exportValue: (row) => (row.isActive ? "Aktif" : "Nonaktif"),
        },
        cell: ({ row }) => (
          <StatusBadge
            domain="tenantStatus"
            value={row.original.isActive ? "active" : "archived"}
            label={row.original.isActive ? "Aktif" : "Nonaktif"}
          />
        ),
      },
      {
        id: "autoSendOnResolve",
        accessorFn: (row) => (row.autoSendOnResolve ? 1 : 0),
        header: ({ column }) => <DataTableColumnHeader column={column} title="Pengiriman" />,
        meta: {
          exportHeader: "Mode Pengiriman",
          exportValue: (row) =>
            row.autoSendOnResolve
              ? `Auto-Resolve (${row.autoSendDelayMin}m)`
              : "Manual / Schedule",
        },
        cell: ({ row }) => {
          const item = row.original;
          const busy = togglingId === item.id;
          return (
            <button
              type="button"
              disabled={busy}
              onClick={() => void toggleAutoResolve(item)}
              title="Klik untuk mengaktifkan / menonaktifkan Auto-Resolve"
              className="inline-flex items-center gap-1 rounded-full transition hover:opacity-85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 disabled:opacity-50"
            >
              {busy ? (
                <SpinnerGap size={12} className="animate-spin text-accent" aria-hidden="true" />
              ) : null}
              <Badge tone={item.autoSendOnResolve ? "success" : "neutral"}>
                {item.autoSendOnResolve
                  ? `Auto-Resolve (${item.autoSendDelayMin}m)`
                  : "Manual / Schedule"}
              </Badge>
            </button>
          );
        },
      },
      {
        id: "sentCount",
        accessorFn: (row) => row.sentCount ?? 0,
        header: ({ column }) => <DataTableColumnHeader column={column} title="Terkirim" />,
        meta: {
          numeric: true,
          align: "right",
          exportHeader: "Terkirim",
          exportValue: (row) => row.sentCount ?? 0,
        },
        cell: ({ row }) => (
          <span className="font-mono text-sm font-semibold text-fg tabular-nums">
            {formatNumber(row.original.sentCount ?? 0)}
          </span>
        ),
      },
      {
        id: "voterCount",
        accessorFn: (row) => row.voterCount ?? 0,
        header: ({ column }) => <DataTableColumnHeader column={column} title="Pemilih" />,
        meta: {
          numeric: true,
          align: "right",
          exportHeader: "Pemilih",
          exportValue: (row) => row.voterCount ?? 0,
        },
        cell: ({ row }) => (
          <span className="font-mono text-sm font-semibold text-fg tabular-nums">
            {formatNumber(row.original.voterCount ?? 0)}
          </span>
        ),
      },
      {
        id: "responseRate",
        accessorFn: (row) => row.responseRate ?? 0,
        header: ({ column }) => <DataTableColumnHeader column={column} title="Response Rate" />,
        meta: {
          numeric: true,
          align: "right",
          exportHeader: "Response Rate (%)",
          exportValue: (row) => row.responseRate ?? 0,
        },
        cell: ({ row }) => (
          <span className="font-mono text-sm font-semibold text-emerald-700 tabular-nums">
            {row.original.responseRate ?? 0}%
          </span>
        ),
      },
      {
        id: "actions",
        header: "Aksi",
        enableSorting: false,
        enableHiding: false,
        meta: {
          exportable: false,
          align: "right",
        },
        cell: ({ row }) => {
          const item = row.original;
          return (
            <div className="flex items-center justify-end gap-1">
              <Button
                variant="outline"
                size="sm"
                onClick={() => void openResults(item.id)}
                title="Lihat rekapan suara"
              >
                <ChartBar size={13} aria-hidden="true" />
                Rekapan
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => openScheduleDialog(item)}
                title="Jadwalkan atau kirim ke tag kontak"
              >
                <CalendarCheck size={13} aria-hidden="true" />
                Kirim
              </Button>
              <Button
                variant="ghost"
                size="icon"
                onClick={() => openEditDialog(item)}
                aria-label={`Edit polling ${item.title}`}
                title="Edit polling"
              >
                <PencilSimple size={15} aria-hidden="true" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                onClick={() => setDeleteTarget(item)}
                aria-label={`Hapus polling ${item.title}`}
                title="Hapus polling"
                className="text-rose-600 hover:bg-rose-50 hover:text-rose-700"
              >
                <Trash size={15} aria-hidden="true" />
              </Button>
            </div>
          );
        },
      },
    ],
    [openEditDialog, openResults, openScheduleDialog, toggleAutoResolve, togglingId],
  );

  const voterColumns = useMemo<DataTableColumnDef<PollVoterRow>[]>(
    () => [
      {
        id: "voterId",
        accessorFn: (row) => `${formatPhoneId(row.voterId)} ${row.voterId}`,
        header: ({ column }) => <DataTableColumnHeader column={column} title="Pemilih" />,
        meta: {
          exportHeader: "Pemilih",
          exportValue: (row) => formatPhoneId(row.voterId),
        },
        cell: ({ row }) => (
          <span className="font-mono text-xs text-fg">{formatPhoneId(row.original.voterId)}</span>
        ),
      },
      {
        id: "selectedOptions",
        accessorFn: (row) => row.selectedOptions.join(", ") || "— (Dibatalkan)",
        header: ({ column }) => <DataTableColumnHeader column={column} title="Pilihan" />,
        meta: {
          exportHeader: "Pilihan",
          exportValue: (row) => row.selectedOptions.join(", ") || "— (Dibatalkan)",
        },
        cell: ({ row }) => (
          <span className="text-xs text-fg">
            {row.original.selectedOptions.join(", ") || "— (Dibatalkan)"}
          </span>
        ),
      },
      {
        id: "votedAt",
        accessorFn: (row) => (row.votedAt ? new Date(row.votedAt).getTime() : 0),
        header: ({ column }) => <DataTableColumnHeader column={column} title="Waktu" />,
        meta: {
          exportHeader: "Waktu Vote",
          exportValue: (row) => (row.votedAt ? formatDateTime(row.votedAt) : "-"),
        },
        cell: ({ row }) => (
          <span className="font-mono text-xs text-fg-muted">
            {row.original.votedAt ? formatDateTime(row.original.votedAt) : "-"}
          </span>
        ),
      },
    ],
    [],
  );

  const exportSlug = detail
    ? detail.template.title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "") || "polling"
    : "polling";

  const createServerError = createForm.formState.errors.root?.serverError?.message;
  const editServerError = editForm.formState.errors.root?.serverError?.message;
  const scheduleServerError = scheduleForm.formState.errors.root?.serverError?.message;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-fg">
            Polling Terpusat &amp; Rekapan
          </h1>
          <p className="mt-1 text-sm text-fg-muted">
            Buat template polling sekali, kirim cepat dari Inbox atau jadwalkan otomatis, dan pantau rekapan suara pelanggan.
          </p>
        </div>
        <Button size="sm" onClick={openCreateDialog}>
          <Plus size={14} weight="bold" aria-hidden="true" />
          Buat Polling Baru
        </Button>
      </div>

      {lastDispatchSummary ? (
        <section
          aria-label="Ringkasan pengiriman polling terakhir"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-surface px-4 py-3 text-xs"
        >
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-fg">
              Ringkasan &ldquo;{lastDispatchSummary.pollTitle}&rdquo;:
            </span>
            <Badge tone="info">
              Dijadwalkan {formatNumber(lastDispatchSummary.queued)}
            </Badge>
            {lastDispatchSummary.skippedByGate > 0 ? (
              <Badge tone="warning">
                Dilewati gate {formatNumber(lastDispatchSummary.skippedByGate)}
              </Badge>
            ) : null}
            {lastDispatchSummary.summary ? (
              <>
                <Badge tone="neutral">
                  Diproses {formatNumber(lastDispatchSummary.summary.processed)}
                </Badge>
                <Badge tone="success">
                  Terkirim {formatNumber(lastDispatchSummary.summary.sent)}
                </Badge>
                <Badge tone={lastDispatchSummary.summary.failed > 0 ? "danger" : "neutral"}>
                  Gagal {formatNumber(lastDispatchSummary.summary.failed)}
                </Badge>
                <Badge tone={lastDispatchSummary.summary.skipped > 0 ? "warning" : "neutral"}>
                  Dilewati {formatNumber(lastDispatchSummary.summary.skipped)}
                </Badge>
              </>
            ) : null}
          </div>
          <button
            type="button"
            onClick={() => setLastDispatchSummary(null)}
            aria-label="Tutup ringkasan pengiriman polling"
            className="rounded-lg p-1 text-fg-faint transition hover:bg-surface-2 hover:text-fg"
          >
            <X size={14} aria-hidden="true" />
          </button>
        </section>
      ) : null}

      <DataTable<PollTemplateItem>
        tableId="polls"
        mode="client"
        data={filteredPolls}
        columns={pollColumns}
        getRowId={(row) => row.id}
        exportFilename="daftar-polling"
        exportSheetName="Polling"
        loading={loading}
        error={error}
        onRetry={() => void load()}
        onRefresh={load}
        lastUpdated={lastUpdated}
        searchPlaceholder="Cari nama template atau pertanyaan..."
        pageSizeOptions={[10, 20, 50, 100]}
        hasActiveFilters={hasActiveFilters}
        onResetFilters={() => {
          setModeFilter("all");
          setActiveFilter("all");
        }}
        filterControls={
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filter mode pengiriman"
              value={modeFilter}
              onChange={(e) => setModeFilter(e.target.value as ModeFilter)}
              className="h-9 rounded-full border border-line bg-surface px-3 text-xs font-medium text-fg focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/30"
            >
              <option value="all">Semua Mode</option>
              <option value="auto">Auto-Resolve</option>
              <option value="manual">Manual / Schedule</option>
            </select>
            <select
              aria-label="Filter status polling"
              value={activeFilter}
              onChange={(e) => setActiveFilter(e.target.value as ActiveFilter)}
              className="h-9 rounded-full border border-line bg-surface px-3 text-xs font-medium text-fg focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/30"
            >
              <option value="all">Semua Status</option>
              <option value="active">Aktif</option>
              <option value="inactive">Nonaktif</option>
            </select>
          </div>
        }
        bulkActions={({ selectedRows, clearSelection }) => (
          <Button
            variant="danger"
            size="sm"
            onClick={() => {
              setBulkDeleteTargets(selectedRows);
              setBulkClearFn(() => clearSelection);
            }}
          >
            <Trash size={13} aria-hidden="true" />
            Hapus Terpilih ({selectedRows.length})
          </Button>
        )}
        renderMobileCard={(item, meta) => (
          <div className="space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 space-y-1">
                <label className="flex items-start gap-2">
                  <input
                    type="checkbox"
                    checked={meta.selected}
                    onChange={meta.toggle}
                    aria-label={`Pilih ${item.title}`}
                    className="mt-1 h-4 w-4 rounded border-line accent-accent"
                  />
                  <div className="min-w-0">
                    <div className="font-display text-sm font-semibold text-fg">{item.title}</div>
                    <p className="mt-0.5 text-xs text-fg-muted">{item.question}</p>
                  </div>
                </label>
              </div>
              <StatusBadge
                domain="tenantStatus"
                value={item.isActive ? "active" : "archived"}
                label={item.isActive ? "Aktif" : "Nonaktif"}
              />
            </div>

            <div className="flex flex-wrap gap-1">
              {item.options.slice(0, 4).map((opt, idx) => (
                <span
                  key={`${item.id}-mopt-${idx}`}
                  className="rounded-full border border-line bg-ink-2 px-2 py-0.5 text-[11px] text-fg"
                >
                  {idx + 1}. {opt}
                </span>
              ))}
              {item.options.length > 4 && (
                <Badge tone="neutral">+{item.options.length - 4}</Badge>
              )}
            </div>

            <div className="grid grid-cols-3 gap-2 rounded-xl bg-ink-2 p-2.5 text-center">
              <div>
                <div className="font-mono text-sm font-bold text-fg tabular-nums">
                  {formatNumber(item.sentCount ?? 0)}
                </div>
                <div className="text-[10px] text-fg-faint">Terkirim</div>
              </div>
              <div>
                <div className="font-mono text-sm font-bold text-fg tabular-nums">
                  {formatNumber(item.voterCount ?? 0)}
                </div>
                <div className="text-[10px] text-fg-faint">Pemilih</div>
              </div>
              <div>
                <div className="font-mono text-sm font-bold text-emerald-700 tabular-nums">
                  {item.responseRate ?? 0}%
                </div>
                <div className="text-[10px] text-fg-faint">Rate</div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                disabled={togglingId === item.id}
                onClick={() => void toggleAutoResolve(item)}
                className="inline-flex items-center gap-1 rounded-full disabled:opacity-50"
              >
                <Badge tone={item.autoSendOnResolve ? "success" : "neutral"}>
                  {item.autoSendOnResolve
                    ? `Auto-Resolve (${item.autoSendDelayMin}m)`
                    : "Manual / Schedule"}
                </Badge>
              </button>
              <div className="flex items-center gap-1">
                <Button variant="outline" size="sm" onClick={() => void openResults(item.id)}>
                  <ChartBar size={13} aria-hidden="true" />
                  Rekapan
                </Button>
                <Button variant="outline" size="sm" onClick={() => openScheduleDialog(item)}>
                  <CalendarCheck size={13} aria-hidden="true" />
                  Kirim
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => openEditDialog(item)}
                  aria-label={`Edit polling ${item.title}`}
                >
                  <PencilSimple size={15} aria-hidden="true" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => setDeleteTarget(item)}
                  aria-label={`Hapus polling ${item.title}`}
                  className="text-rose-600 hover:bg-rose-50 hover:text-rose-700"
                >
                  <Trash size={15} aria-hidden="true" />
                </Button>
              </div>
            </div>
          </div>
        )}
        emptyTitle="Belum ada template polling"
        emptyDescription="Buat template polling pertama untuk mulai mengumpulkan suara dan kepuasan pelanggan."
        emptyAction={
          <Button size="sm" onClick={openCreateDialog}>
            <Plus size={14} weight="bold" aria-hidden="true" />
            Buat Polling Baru
          </Button>
        }
      />

      {/* Create Poll FormDialog */}
      <FormDialog<CreatePollValues>
        open={createOpen}
        onOpenChange={setCreateOpen}
        form={createForm}
        title="Template Polling Baru"
        description="Buat pertanyaan polling WhatsApp yang bisa dikirim manual, terjadwal, atau otomatis saat percakapan di-resolve."
        size="lg"
        submitLabel="Simpan Polling"
        onSubmit={handleCreateSubmit}
      >
        {createServerError ? <ErrorBanner message={createServerError} /> : null}

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <FormField name="title" label="Nama Template (Internal)" required htmlFor="create-poll-title">
            <FormInput
              id="create-poll-title"
              name="title"
              placeholder="mis. Survei Kepuasan Layanan"
            />
          </FormField>
          <FormField
            name="question"
            label="Pertanyaan Poll (Tampil di WhatsApp)"
            required
            htmlFor="create-poll-question"
          >
            <FormInput
              id="create-poll-question"
              name="question"
              placeholder="Bagaimana pengalaman Anda bersama kami?"
            />
          </FormField>
        </div>

        <FormField
          name="optionsText"
          label="Opsi Pilihan (1 baris per opsi, 2–12 opsi)"
          required
          htmlFor="create-poll-options"
        >
          <FormTextarea id="create-poll-options" name="optionsText" rows={4} />
        </FormField>

        <div className="space-y-3 rounded-xl border border-line bg-ink-2 p-4">
          <FormSwitch
            name="allowMultipleAnswers"
            label="Izinkan pilih lebih dari 1 opsi"
            size="sm"
          />
          <FormSwitch
            name="autoSendOnResolve"
            label="Kirim otomatis saat percakapan di-Resolve"
            size="sm"
          />
          {createAutoResolve ? (
            <FormField
              name="autoSendDelayMin"
              label="Delay Pengiriman (menit)"
              hint="0 = kirim langsung saat di-Resolve (maks. 10.080 menit / 7 hari)"
              htmlFor="create-poll-delay"
            >
              <FormInput
                id="create-poll-delay"
                name="autoSendDelayMin"
                type="number"
                min={0}
                max={10080}
                className="w-36 font-mono"
              />
            </FormField>
          ) : null}
        </div>
      </FormDialog>

      {/* Edit Poll FormDialog */}
      <FormDialog<EditPollValues>
        open={Boolean(editTarget)}
        onOpenChange={(open) => {
          if (!open) setEditTarget(null);
        }}
        form={editForm}
        title={editTarget ? `Edit Polling: ${editTarget.title}` : "Edit Polling"}
        description="Perbarui judul, pertanyaan, opsi pilihan, status aktif, serta aturan Auto-Resolve."
        size="lg"
        submitLabel="Simpan Perubahan"
        onSubmit={handleEditSubmit}
      >
        {editServerError ? <ErrorBanner message={editServerError} /> : null}

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <FormField name="title" label="Nama Template (Internal)" required htmlFor="edit-poll-title">
            <FormInput id="edit-poll-title" name="title" />
          </FormField>
          <FormField
            name="question"
            label="Pertanyaan Poll (Tampil di WhatsApp)"
            required
            htmlFor="edit-poll-question"
          >
            <FormInput id="edit-poll-question" name="question" />
          </FormField>
        </div>

        <FormField
          name="optionsText"
          label="Opsi Pilihan (1 baris per opsi, 2–12 opsi)"
          required
          htmlFor="edit-poll-options"
        >
          <FormTextarea id="edit-poll-options" name="optionsText" rows={4} />
        </FormField>

        <div className="space-y-3 rounded-xl border border-line bg-ink-2 p-4">
          <FormSwitch name="isActive" label="Template polling aktif" size="sm" />
          <FormSwitch
            name="autoSendOnResolve"
            label="Kirim otomatis saat percakapan di-Resolve"
            size="sm"
          />
          {editAutoResolve ? (
            <FormField
              name="autoSendDelayMin"
              label="Delay Pengiriman (menit)"
              hint="0 = kirim langsung saat di-Resolve (maks. 10.080 menit / 7 hari)"
              htmlFor="edit-poll-delay"
            >
              <FormInput
                id="edit-poll-delay"
                name="autoSendDelayMin"
                type="number"
                min={0}
                max={10080}
                className="w-36 font-mono"
              />
            </FormField>
          ) : null}
        </div>
      </FormDialog>

      {/* Schedule Group Dispatch FormDialog */}
      <FormDialog<ScheduleValues>
        open={Boolean(scheduleTarget)}
        onOpenChange={(open) => {
          if (!open) setScheduleTarget(null);
        }}
        form={scheduleForm}
        title={scheduleTarget ? `Jadwalkan Polling: ${scheduleTarget.title}` : "Jadwalkan Polling"}
        description="Pilih tag kontak target untuk mengirim polling sekarang atau menjadwalkannya di waktu tertentu."
        size="sm"
        submitLabel={scheduleSendNow ? "Kirim ke Tag" : "Simpan Jadwal"}
        onSubmit={handleScheduleSubmit}
      >
        {scheduleServerError ? <ErrorBanner message={scheduleServerError} /> : null}

        <FormField name="groupId" label="Tag Kontak Target" required htmlFor="schedule-group-id">
          <FormSelect id="schedule-group-id" name="groupId">
            <option value="">-- Pilih Tag Kontak --</option>
            {groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name} ({formatNumber(g.memberCount ?? 0)})
              </option>
            ))}
          </FormSelect>
        </FormField>

        {groups.length === 0 ? (
          <div className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
            Belum ada tag kontak. Tandai kontak dengan tag terlebih dahulu di halaman Kontak.
          </div>
        ) : null}

        <FormSwitch
          name="sendNow"
          label="Kirim sekarang juga (tanpa menunggu jadwal)"
          size="sm"
        />

        {!scheduleSendNow ? (
          <FormField name="scheduledAt" label="Jadwal Kirim" required htmlFor="schedule-datetime">
            <FormInput id="schedule-datetime" name="scheduledAt" type="datetime-local" />
          </FormField>
        ) : null}

        <div className="flex items-center gap-1.5 text-xs text-fg-muted">
          <PaperPlaneTilt size={13} weight="fill" aria-hidden="true" />
          {scheduleSendNow
            ? "Pesan polling akan langsung masuk antrean pengiriman."
            : "Polling akan dikirim otomatis sesuai jadwal."}
        </div>
      </FormDialog>

      {/* Single Delete ConfirmDialog */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        title="Hapus Polling?"
        description={
          deleteTarget
            ? `Hapus polling "${deleteTarget.title}" beserta seluruh rekapannya? Tindakan ini tidak dapat dibatalkan.`
            : ""
        }
        confirmLabel="Hapus Polling"
        tone="danger"
        onConfirm={handleConfirmDelete}
      />

      {/* Bulk Delete ConfirmDialog */}
      <ConfirmDialog
        open={Boolean(bulkDeleteTargets && bulkDeleteTargets.length > 0)}
        onOpenChange={(open) => {
          if (!open) {
            setBulkDeleteTargets(null);
            setBulkClearFn(null);
          }
        }}
        title={`Hapus ${bulkDeleteTargets?.length ?? 0} Polling Terpilih?`}
        description="Seluruh template polling yang dipilih beserta rekapannya akan dihapus secara permanen."
        confirmLabel="Hapus Semua"
        tone="danger"
        onConfirm={handleConfirmBulkDelete}
      />

      {/* Results & Voters Dialog */}
      <Dialog
        open={resultsOpen}
        onOpenChange={(open) => {
          setResultsOpen(open);
          if (!open) {
            setDetail(null);
            setDetailError(null);
            setActiveDetailId(null);
          }
        }}
        title={detail ? detail.template.title : "Rekapan Polling"}
        description={detail ? detail.template.question : undefined}
        size="xl"
        footer={
          detail ? (
            <>
              <a
                href={`/api/polls/${encodeURIComponent(detail.template.id)}/export`}
                className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-line bg-surface px-3 py-1.5 text-xs font-semibold text-fg transition hover:bg-surface-2"
              >
                <DownloadSimple size={13} aria-hidden="true" />
                Export CSV (Server)
              </a>
              <Button variant="outline" size="sm" onClick={() => setResultsOpen(false)}>
                Tutup
              </Button>
            </>
          ) : null
        }
      >
        {detailError ? (
          <ErrorBanner
            message={detailError}
            onRetry={activeDetailId ? () => void openResults(activeDetailId) : undefined}
          />
        ) : loadingDetail || !detail ? (
          <div className="flex items-center justify-center gap-2 py-12 text-xs text-fg-muted">
            <SpinnerGap size={16} className="animate-spin text-accent" aria-hidden="true" />
            Memuat rekapan...
          </div>
        ) : (
          <div className="space-y-5">
            <div className="grid grid-cols-3 gap-3 rounded-xl border border-line bg-ink-2 p-3 text-center">
              <div>
                <div className="font-mono text-lg font-bold text-fg tabular-nums">
                  {formatNumber(detail.tally.sentCount)}
                </div>
                <div className="text-[11px] text-fg-muted">Total Penerima</div>
              </div>
              <div>
                <div className="font-mono text-lg font-bold text-fg tabular-nums">
                  {formatNumber(detail.tally.voterCount)}
                </div>
                <div className="text-[11px] text-fg-muted">Total Memilih</div>
              </div>
              <div>
                <div className="font-mono text-lg font-bold text-emerald-700 tabular-nums">
                  {detail.tally.responseRate}%
                </div>
                <div className="text-[11px] text-fg-muted">Response Rate</div>
              </div>
            </div>

            <div className="space-y-2.5">
              {detail.tally.options.map((opt) => (
                <div key={opt.option} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-fg">{opt.option}</span>
                    <span className="font-mono text-fg-muted tabular-nums">
                      {formatNumber(opt.count)} suara ({opt.percent}%)
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-surface-2">
                    <div
                      className="h-full rounded-full bg-accent transition-all"
                      style={{ width: `${opt.percent}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>

            <div className="border-t border-line pt-4">
              <p className="mb-3 text-xs font-semibold text-fg">
                Responden ({formatNumber(detail.voters.length)})
              </p>
              <DataTable<PollVoterRow>
                tableId="poll-voters"
                mode="client"
                data={detail.voters}
                columns={voterColumns}
                getRowId={(row) => row.id}
                exportFilename={`responden-${exportSlug}`}
                exportSheetName="Responden"
                searchPlaceholder="Cari nomor pemilih atau pilihan..."
                pageSizeOptions={[10, 20, 50, 100]}
                onRefresh={() => void openResults(detail.template.id)}
                emptyTitle="Belum ada suara yang masuk"
                emptyDescription="Responden yang menjawab polling ini akan muncul di tabel ini."
                renderMobileCard={(voter, meta) => (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <label className="flex items-center gap-2 font-mono text-xs font-semibold text-fg">
                        <input
                          type="checkbox"
                          checked={meta.selected}
                          onChange={meta.toggle}
                          aria-label={`Pilih responden ${formatPhoneId(voter.voterId)}`}
                          className="h-4 w-4 rounded border-line accent-accent"
                        />
                        {formatPhoneId(voter.voterId)}
                      </label>
                      <span className="font-mono text-[11px] text-fg-muted">
                        {voter.votedAt ? formatDateTime(voter.votedAt) : "-"}
                      </span>
                    </div>
                    <p className="pl-6 text-xs text-fg">
                      {voter.selectedOptions.join(", ") || "— (Dibatalkan)"}
                    </p>
                  </div>
                )}
              />
            </div>
          </div>
        )}
      </Dialog>
    </div>
  );
}
