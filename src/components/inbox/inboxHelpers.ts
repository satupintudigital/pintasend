import type { CannedResponseItem, PeerPresence } from "./types";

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

export function channelBadgeLabel(channelType?: string | null): string {
  if (
    channelType === "whatsapp_baileys" ||
    channelType === "whatsapp_cloud" ||
    channelType === "whatsapp"
  ) {
    return "WA";
  }
  if (channelType === "livechat") return "Livechat";
  return "Channel";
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
