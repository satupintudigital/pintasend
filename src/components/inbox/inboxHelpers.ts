import type { CannedResponseItem, ConversationItem, InboxMessageItem, PeerPresence } from "./types";

/**
 * Menyusun URL WebSocket untuk agent inbox ke worker `realtime-hub`.
 * Mengembalikan `null` jika `wsBaseUrl` kosong/belum dikonfigurasi.
 */
export function buildAgentWsUrl(
  wsBaseUrl: string | null | undefined,
  tenantId: string,
  token: string,
  userId: string,
): string | null {
  const base = (wsBaseUrl ?? "").trim().replace(/\/+$/, "");
  if (!base || !tenantId || !token) return null;
  const qs = new URLSearchParams({ tenantId, token, userId });
  return `${base}/ws/agent?${qs.toString()}`;
}

/**
 * Mengekstrak query setelah `/` di awal komposer untuk autocomplete canned response.
 * Mengembalikan `null` jika teks tidak sedang mengetik `/shortcut`.
 */
export function extractSlashQuery(text: string): string | null {
  if (!text.startsWith("/")) return null;
  const afterSlash = text.slice(1);
  if (/\s/.test(afterSlash)) return null;
  return afterSlash;
}

export function filterCannedResponses(
  items: CannedResponseItem[],
  query: string,
): CannedResponseItem[] {
  const q = query.trim().toLowerCase();
  if (!q) return items;
  return items.filter(
    (item) =>
      item.shortcut.toLowerCase().includes(q) ||
      item.title.toLowerCase().includes(q),
  );
}

/**
 * Menyaring daftar presence agen lain pada percakapan aktif yang belum kedaluwarsa.
 */
export function filterActivePeerPresence(
  peers: PeerPresence[],
  conversationId: string,
  currentUserId: string,
  now: number,
  ttlMs = 10_000,
): PeerPresence[] {
  return peers.filter(
    (p) =>
      p.conversationId === conversationId &&
      p.userId !== currentUserId &&
      now - p.updatedAt <= ttlMs,
  );
}

/**
 * Cek apakah event realtime `message.created` sudah ada di daftar pesan lokal.
 * Cocokkan id baris MessageLog lokal (payload.id) dan messageId kanal eksternal.
 */
export function isDuplicateRealtimeMessage(
  messages: ReadonlyArray<Pick<InboxMessageItem, "id" | "messageId">>,
  payload: Record<string, unknown>,
): boolean {
  const localId = payload.id ? String(payload.id) : "";
  const externalId = payload.messageId ? String(payload.messageId) : "";
  if (localId && messages.some((m) => m.id === localId)) return true;
  if (
    externalId &&
    messages.some((m) => m.messageId === externalId || m.id === externalId)
  ) {
    return true;
  }
  return false;
}

/**
 * Bentuk item pesan dari payload realtime `message.created`/`message.note`.
 * `payload.id` = id baris MessageLog lokal (dipakai URL proxy media),
 * `payload.messageId` = id pesan kanal eksternal.
 */
export function buildRealtimeMessageItem(
  payload: Record<string, unknown>,
  fallbackId?: string,
): InboxMessageItem {
  const localId = payload.id ? String(payload.id) : "";
  const externalId = payload.messageId ? String(payload.messageId) : "";
  return {
    id: localId || fallbackId || `ws_${Date.now()}`,
    messageId: externalId || null,
    direction:
      payload.direction === "incoming" || payload.senderType === "contact"
        ? "incoming"
        : "outgoing",
    body: String(payload.body ?? ""),
    type: String(payload.type ?? "text"),
    mediaUrl: payload.mediaUrl ? String(payload.mediaUrl) : null,
    mimetype: payload.mimetype ? String(payload.mimetype) : null,
    status: payload.senderType === "contact" ? null : "sent",
    senderType: payload.senderType ? String(payload.senderType) : null,
    senderUserId: payload.senderUserId ? String(payload.senderUserId) : null,
    isInternalNote: Boolean(payload.isInternalNote),
    createdAt: String(payload.createdAt ?? new Date().toISOString()),
  };
}

export function channelBadgeLabel(channelType?: string | null): string {
  if (
    channelType === "whatsapp_baileys" ||
    channelType === "whatsapp_cloud" ||
    channelType === "whatsapp"
  ) {
    return "WA";
  }
  if (channelType === "livechat") return "Livechat";
  return "Kanal";
}

export function channelLabel(channelType?: string | null): string {
  if (
    channelType === "whatsapp_baileys" ||
    channelType === "whatsapp_cloud" ||
    channelType === "whatsapp"
  ) {
    return "WhatsApp";
  }
  switch (channelType) {
    case "livechat":
      return "Livechat";
    case "instagram":
      return "Instagram";
    case "facebook":
      return "Facebook";
    case "telegram":
      return "Telegram";
    case "email":
      return "Email";
    default:
      return "Kanal";
  }
}

export function statusLabel(status?: string | null): string {
  switch ((status ?? "").toLowerCase()) {
    case "open":
      return "Buka";
    case "pending":
      return "Menunggu";
    case "resolved":
      return "Selesai";
    case "snoozed":
      return "Ditunda";
    default:
      return status || "—";
  }
}

export function priorityLabel(priority?: string | null): string {
  switch ((priority ?? "").toLowerCase()) {
    case "low":
      return "Rendah";
    case "high":
      return "Tinggi";
    case "urgent":
      return "Mendesak";
    case "normal":
      return "Normal";
    default:
      return priority || "Normal";
  }
}

export function isUuidLike(raw?: string | null): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test((raw ?? "").trim());
}

export function formatRelativeTime(iso: string | null | undefined): string {
  if (!iso) return "";
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return "";
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return "baru saja";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}j`;
  return new Date(ts).toLocaleDateString("id-ID", { day: "numeric", month: "short" });
}

export function formatThreadIdentifier(raw: string | null | undefined): string {
  const val = (raw ?? "").trim();
  if (!val) return "Kontak";
  if (val.endsWith("@c.us") || val.endsWith("@s.whatsapp.net")) {
    const digits = val.replace(/@(c\.us|s\.whatsapp\.net)$/i, "");
    return digits.startsWith("+") ? digits : `+${digits}`;
  }
  if (val.endsWith("@lid")) {
    const idPart = val.replace(/@lid$/i, "");
    const tail = idPart.length > 6 ? idPart.slice(-6) : idPart;
    return `WhatsApp LID (…${tail})`;
  }
  if (isUuidLike(val)) return "Pengunjung webchat";
  if (/^\d{8,15}$/.test(val)) return `+${val}`;
  return val;
}

export function formatContactTitle(
  name: string | null | undefined,
  chatId: string | null | undefined,
  externalThreadId: string | null | undefined,
): string {
  const cleanName = (name ?? "").trim();
  if (cleanName && cleanName !== ".") return cleanName;
  return formatThreadIdentifier(chatId || externalThreadId);
}

/**
 * Mengekstrak nama variabel unik dengan format `{{variabel}}` dari isi template.
 */
export function extractTemplateVariables(body: string): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  const regex = /\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(body)) !== null) {
    const key = match[1];
    if (!seen.has(key)) {
      seen.add(key);
      result.push(key);
    }
  }
  return result;
}

/**
 * Mengisi placeholder `{{variabel}}` pada template. Variabel yang belum diisi
 * dibiarkan tetap tampil sebagai `{{variabel}}` agar mudah terlihat di preview.
 */
export function renderTemplatePreview(
  body: string,
  values: Record<string, string>,
): string {
  return body.replace(/\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g, (full, key: string) => {
    const val = values[key];
    return typeof val === "string" && val.trim() ? val : full;
  });
}

/**
 * Cermin sisi klien dari gate operator kirim pesan (server tetap otoritatif):
 * balasan keluar hanya untuk agen yang ditugaskan pada percakapan, atau balasan
 * pertama atas permintaan user di waiting list (percakapan belum di-assign).
 */
export function canReplyInConversation(
  currentUser: { id: string },
  conversation: Pick<ConversationItem, "assignedAgentId" | "status" | "waitingStatus"> | null,
): boolean {
  if (!conversation) return false;
  if (conversation.status === "resolved") return false;
  if (conversation.assignedAgentId === currentUser.id) return true;
  const openRequest =
    conversation.status === "pending" || conversation.waitingStatus === "waiting";
  return conversation.assignedAgentId === null && openRequest;
}
