"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { useForm, useWatch } from "react-hook-form";
import { z } from "zod";
import {
  ArrowLeft,
  Check,
  MagnifyingGlass,
  Plus,
  SpinnerGap,
  Tag,
  Trash,
  UserCircle,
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
  zodResolver,
} from "@/components/form";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { ErrorBanner } from "@/components/ui/ErrorBanner";
import { Input } from "@/components/ui/controls";
import { normalizeChatId } from "@/lib/chat";
import { formatDateTime, formatPhoneId } from "@/lib/format";
import { notify } from "@/lib/notify";

interface LabelInfo {
  id: string;
  name: string;
  color: string;
}

interface ChatEntry {
  chatId: string;
  addedAt: string;
}

interface PickerContact {
  id: string;
  chatId: string | null;
  name: string | null;
  optedOut: boolean;
}

const addChatSchema = z.object({
  chatId: z
    .string()
    .trim()
    .min(1, "Pilih kontak atau masukkan nomor / JID WhatsApp")
    .max(100, "Chat ID terlalu panjang"),
});

type AddChatValues = z.infer<typeof addChatSchema>;

const EMPTY_ADD_CHAT: AddChatValues = { chatId: "" };

function chatTypeMeta(chatId: string): {
  label: string;
  tone: "info" | "neutral" | "accent";
} {
  if (chatId.endsWith("@g.us")) return { label: "Grup", tone: "info" };
  if (chatId.endsWith("@lid")) return { label: "LID", tone: "neutral" };
  return { label: "Personal", tone: "accent" };
}

function formatChatPrimary(chatId: string): string {
  if (chatId.endsWith("@g.us")) {
    return `Grup ${chatId.replace(/@g\.us$/i, "")}`;
  }
  return formatPhoneId(chatId);
}

async function readJson<T extends Record<string, unknown>>(
  res: Response,
): Promise<Partial<T> & { error?: string }> {
  const text = await res.text();
  if (!text) return {};
  try {
    return JSON.parse(text) as Partial<T> & { error?: string };
  } catch {
    return {};
  }
}

export default function LabelDetailPage() {
  const params = useParams();
  const router = useRouter();
  const labelId = params.labelId as string;

  const [label, setLabel] = useState<LabelInfo | null>(null);
  const [chats, setChats] = useState<ChatEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);

  const [addOpen, setAddOpen] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);

  const [contactQuery, setContactQuery] = useState("");
  const [contacts, setContacts] = useState<PickerContact[]>([]);
  const [contactsLoading, setContactsLoading] = useState(false);
  const [contactsError, setContactsError] = useState<string | null>(null);

  const [removingChat, setRemovingChat] = useState<ChatEntry | null>(null);

  const form = useForm<AddChatValues>({
    resolver: zodResolver(addChatSchema),
    defaultValues: EMPTY_ADD_CHAT,
  });

  const selectedChatId = useWatch({ control: form.control, name: "chatId" }) ?? "";

  const existingChatIds = useMemo(
    () => new Set(chats.map((c) => c.chatId)),
    [chats],
  );

  const loadLabel = useCallback(async () => {
    try {
      const res = await fetch(`/api/labels/${labelId}/chats`);
      const data = await readJson<{ label: LabelInfo; chats: ChatEntry[] }>(res);
      if (!res.ok) {
        throw new Error(data.error ?? `Gagal memuat label (${res.status})`);
      }
      setLabel(data.label ?? null);
      setChats(Array.isArray(data.chats) ? data.chats : []);
      setError(null);
      setLastUpdated(new Date());
    } catch (e) {
      const message =
        e instanceof Error && e.message.trim()
          ? e.message
          : "Gagal memuat kontak label";
      setError(message);
      notify.error(message);
    } finally {
      setLoading(false);
    }
  }, [labelId]);

  useEffect(() => {
    const t = setTimeout(() => {
      void loadLabel();
    }, 0);
    return () => clearTimeout(t);
  }, [loadLabel]);

  useEffect(() => {
    if (!addOpen) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setContactsLoading(true);
      setContactsError(null);
      try {
        const qs = new URLSearchParams({ limit: "20" });
        if (contactQuery.trim()) qs.set("q", contactQuery.trim());
        const res = await fetch(`/api/campaigns/contacts?${qs.toString()}`, {
          signal: controller.signal,
        });
        const data = await readJson<{ contacts: PickerContact[] }>(res);
        if (!res.ok) {
          throw new Error(data.error ?? "Gagal memuat daftar kontak");
        }
        setContacts(
          Array.isArray(data.contacts)
            ? data.contacts.filter((c) => Boolean(c.chatId))
            : [],
        );
      } catch (e) {
        if ((e as Error).name === "AbortError") return;
        const message =
          e instanceof Error && e.message.trim()
            ? e.message
            : "Gagal memuat daftar kontak";
        setContactsError(message);
      } finally {
        if (!controller.signal.aborted) {
          setContactsLoading(false);
        }
      }
    }, contactQuery.trim() ? 250 : 0);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [addOpen, contactQuery]);

  const openAddDialog = useCallback(() => {
    setAddError(null);
    setContactQuery("");
    setContactsError(null);
    form.reset(EMPTY_ADD_CHAT);
    setAddOpen(true);
  }, [form]);

  async function handleAddSubmit(values: AddChatValues) {
    setAddError(null);
    const trimmed = values.chatId.trim();
    const resolvedChatId = normalizeChatId(trimmed) || trimmed;

    try {
      const res = await fetch(`/api/labels/${labelId}/chats`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chatId: resolvedChatId }),
      });
      const data = await readJson<{ added: boolean; reason: string }>(res);
      if (!res.ok) {
        throw new Error(data.error ?? "Gagal menambah chat ke label");
      }

      form.reset(EMPTY_ADD_CHAT);
      setAddOpen(false);
      setContactQuery("");

      if (data.added === false && data.reason === "already_added") {
        notify.info("Chat ini sudah ada di label tersebut.");
      } else {
        notify.success("Chat berhasil ditambahkan ke label.");
      }
      await loadLabel();
    } catch (e) {
      const message =
        e instanceof Error && e.message.trim()
          ? e.message
          : "Gagal menambah chat ke label";
      setAddError(message);
      notify.error(message);
    }
  }

  async function confirmRemove() {
    if (!removingChat) return;
    const target = removingChat;
    const res = await fetch(
      `/api/labels/${labelId}/chats/${encodeURIComponent(target.chatId)}`,
      { method: "DELETE" },
    );
    const data = await readJson<Record<string, unknown>>(res);
    if (!res.ok) {
      throw new Error(data.error ?? "Gagal menghapus chat dari label");
    }
    setRemovingChat(null);
    notify.success("Chat dihapus dari label.");
    await loadLabel();
  }

  const columns = useMemo<DataTableColumnDef<ChatEntry>[]>(
    () => [
      {
        id: "chatId",
        accessorKey: "chatId",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title="Kontak / Chat" />
        ),
        meta: { exportHeader: "Chat ID" },
        cell: ({ row }) => {
          const chatId = row.original.chatId;
          return (
            <div className="flex min-w-0 items-center gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-line bg-surface-2 text-fg-muted">
                <UserCircle size={18} />
              </span>
              <div className="min-w-0">
                <p className="truncate font-medium text-fg">
                  {formatChatPrimary(chatId)}
                </p>
                <p className="truncate font-mono text-[11px] text-fg-faint">
                  {chatId}
                </p>
              </div>
            </div>
          );
        },
      },
      {
        id: "type",
        accessorFn: (row) => chatTypeMeta(row.chatId).label,
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title="Tipe" />
        ),
        meta: {
          exportHeader: "Tipe",
          exportValue: (row) => chatTypeMeta(row.chatId).label,
        },
        cell: ({ row }) => {
          const meta = chatTypeMeta(row.original.chatId);
          return <Badge tone={meta.tone}>{meta.label}</Badge>;
        },
      },
      {
        id: "addedAt",
        accessorKey: "addedAt",
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title="Ditambahkan" />
        ),
        meta: {
          exportHeader: "Ditambahkan",
          exportValue: (row) => formatDateTime(row.addedAt),
        },
        cell: ({ row }) => (
          <span className="whitespace-nowrap text-xs text-fg-muted">
            {formatDateTime(row.original.addedAt)}
          </span>
        ),
      },
      {
        id: "actions",
        header: () => <span className="sr-only">Aksi</span>,
        enableSorting: false,
        enableHiding: false,
        enableGlobalFilter: false,
        meta: {
          exportable: false,
          align: "right",
          headerClassName: "w-20 text-right",
          cellClassName: "whitespace-nowrap text-right",
        },
        cell: ({ row }) => {
          const chat = row.original;
          return (
            <Button
              variant="ghost"
              size="icon"
              title="Hapus dari label"
              aria-label={`Hapus ${chat.chatId} dari label`}
              onClick={() => setRemovingChat(chat)}
              className="text-fg-faint hover:bg-rose-50 hover:text-rose-700"
            >
              <Trash size={15} />
            </Button>
          );
        },
      },
    ],
    [],
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center gap-3">
        <Button
          variant="outline"
          size="icon"
          aria-label="Kembali ke daftar label"
          onClick={() => router.push("/labels")}
        >
          <ArrowLeft size={16} />
        </Button>

        <div className="min-w-0 flex-1">
          {loading ? (
            <div className="h-7 w-40 animate-pulse rounded-lg bg-surface-2" />
          ) : label ? (
            <div className="flex items-center gap-3">
              <span
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-line"
                style={{
                  backgroundColor: `${label.color}1A`,
                  color: label.color,
                }}
              >
                <Tag size={18} weight="duotone" />
              </span>
              <div className="min-w-0">
                <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-fg-faint">
                  Label
                </p>
                <h1 className="truncate font-display text-2xl font-semibold tracking-tight text-fg md:text-3xl">
                  {label.name}
                </h1>
              </div>
            </div>
          ) : (
            <h1 className="font-display text-2xl font-semibold tracking-tight text-fg">
              Detail Label
            </h1>
          )}
        </div>

        <Button
          variant="primary"
          size="md"
          disabled={!label && !loading}
          onClick={openAddDialog}
        >
          <Plus size={15} weight="bold" />
          Tambah Chat
        </Button>
      </div>

      {/* Labeled Chats DataTable */}
      <DataTable
        tableId="label-chats"
        mode="client"
        data={chats}
        columns={columns}
        getRowId={(row) => row.chatId}
        exportFilename={label ? `label-${label.id}-chats` : "label-chats"}
        exportSheetName={label?.name ?? "Chat Label"}
        loading={loading}
        error={error}
        onRetry={() => void loadLabel()}
        onRefresh={loadLabel}
        lastUpdated={lastUpdated}
        searchPlaceholder="Cari nomor atau JID chat…"
        emptyTitle="Belum ada chat di label ini"
        emptyDescription="Pilih kontak dari daftar atau masukkan nomor / JID WhatsApp untuk menambahkannya."
        emptyAction={
          <Button variant="primary" size="sm" onClick={openAddDialog}>
            <Plus size={14} weight="bold" />
            Tambah Chat
          </Button>
        }
        renderMobileCard={(chat) => {
          const meta = chatTypeMeta(chat.chatId);
          return (
            <div className="flex items-start justify-between gap-3 rounded-2xl border border-line bg-surface p-4">
              <div className="flex min-w-0 items-start gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-line bg-surface-2 text-fg-muted">
                  <UserCircle size={18} />
                </span>
                <div className="min-w-0 space-y-1">
                  <p className="truncate font-semibold text-fg">
                    {formatChatPrimary(chat.chatId)}
                  </p>
                  <p className="truncate font-mono text-[11px] text-fg-faint">
                    {chat.chatId}
                  </p>
                  <div className="flex flex-wrap items-center gap-2 pt-0.5">
                    <Badge tone={meta.tone}>{meta.label}</Badge>
                    <span className="text-[11px] text-fg-muted">
                      {formatDateTime(chat.addedAt)}
                    </span>
                  </div>
                </div>
              </div>
              <Button
                variant="ghost"
                size="icon"
                aria-label={`Hapus ${chat.chatId} dari label`}
                onClick={() => setRemovingChat(chat)}
                className="text-fg-faint hover:bg-rose-50 hover:text-rose-700"
              >
                <Trash size={15} />
              </Button>
            </div>
          );
        }}
      />

      {/* Add Chat FormDialog with Contact Picker */}
      <FormDialog
        open={addOpen}
        onOpenChange={(next) => {
          setAddOpen(next);
          if (!next) {
            setAddError(null);
            setContactQuery("");
            form.reset(EMPTY_ADD_CHAT);
          }
        }}
        form={form}
        title={`Tambah ke ${label?.name ?? "Label"}`}
        description="Pilih kontak dari daftar di bawah atau ketik nomor / JID WhatsApp secara manual."
        size="md"
        submitLabel="Tambah Chat"
        onSubmit={handleAddSubmit}
      >
        {addError ? <ErrorBanner message={addError} /> : null}

        {/* Contact Picker */}
        <div className="space-y-2 rounded-xl border border-line bg-ink-2 p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-fg-muted">
              Pilih dari Kontak
            </span>
            {contactsLoading ? (
              <span className="inline-flex items-center gap-1 text-[11px] text-fg-faint">
                <SpinnerGap size={12} className="animate-spin text-accent" />
                Memuat…
              </span>
            ) : null}
          </div>

          <div className="relative">
            <MagnifyingGlass
              size={14}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-fg-faint"
            />
            <Input
              value={contactQuery}
              onChange={(e) => setContactQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") e.preventDefault();
              }}
              placeholder="Cari nama atau nomor kontak…"
              className="bg-surface py-2 pl-9 text-xs sm:text-xs"
            />
          </div>

          {contactsError ? (
            <ErrorBanner message={contactsError} />
          ) : !contactsLoading && contacts.length === 0 ? (
            <p className="py-4 text-center text-xs text-fg-faint">
              Kontak tidak ditemukan. Gunakan input manual di bawah.
            </p>
          ) : (
            <div className="max-h-48 space-y-1 overflow-y-auto pr-1">
              {contacts.map((c) => {
                const cid = c.chatId ?? "";
                const alreadyAdded = existingChatIds.has(cid);
                const isSelected = selectedChatId.trim() === cid;
                return (
                  <button
                    key={c.id}
                    type="button"
                    disabled={alreadyAdded}
                    onClick={() => {
                      form.setValue("chatId", cid, {
                        shouldDirty: true,
                        shouldValidate: true,
                      });
                    }}
                    className={`flex w-full items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left text-xs transition-colors ${
                      alreadyAdded
                        ? "cursor-not-allowed border-transparent bg-surface/60 opacity-60"
                        : isSelected
                          ? "border-emerald-300 bg-emerald-50 text-emerald-950"
                          : "border-transparent bg-surface hover:border-line hover:bg-surface-2"
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="truncate font-medium text-fg">
                        {c.name?.trim() || formatPhoneId(cid)}
                      </p>
                      <p className="truncate font-mono text-[11px] text-fg-faint">
                        {formatPhoneId(cid)}
                        {c.name?.trim() ? ` · ${cid}` : ""}
                      </p>
                    </div>
                    <div className="shrink-0">
                      {alreadyAdded ? (
                        <Badge tone="neutral">Sudah ada</Badge>
                      ) : isSelected ? (
                        <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-emerald-600 text-white">
                          <Check size={12} weight="bold" />
                        </span>
                      ) : c.optedOut ? (
                        <Badge tone="warning">Opt-out</Badge>
                      ) : null}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Manual fallback */}
        <FormField
          name="chatId"
          label="Nomor WhatsApp / Chat JID (Manual)"
          htmlFor="chat-id"
          required
          hint="Mendukung format 0812…, 62812…, atau JID lengkap seperti 6281234567890@c.us."
        >
          <FormInput
            id="chat-id"
            name="chatId"
            placeholder="081234567890 atau 6281234567890@c.us"
            className="font-mono"
          />
        </FormField>
      </FormDialog>

      {/* Remove Confirmation */}
      <ConfirmDialog
        open={removingChat !== null}
        onOpenChange={(next) => {
          if (!next) setRemovingChat(null);
        }}
        title="Hapus chat dari label?"
        description={
          removingChat ? (
            <>
              Hapus{" "}
              <span className="font-mono font-semibold text-fg">
                {formatChatPrimary(removingChat.chatId)}
              </span>{" "}
              dari label <span className="font-semibold text-fg">{label?.name ?? "ini"}</span>?
            </>
          ) : (
            ""
          )
        }
        confirmLabel="Hapus dari Label"
        tone="danger"
        onConfirm={confirmRemove}
      />
    </div>
  );
}
