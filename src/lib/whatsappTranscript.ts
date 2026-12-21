// Transkrip percakapan sebagai teks WhatsApp — pure builder + pengiriman
// lewat Gateway. Dipakai Inbox (percakapan WA) dan Livechat (akhir sesi).
import { gateway, GatewayError } from "./gateway";

export interface TranscriptMessageRow {
  direction: string;
  body: string;
  type?: string | null;
  senderType?: string | null;
  senderName?: string | null;
  createdAt: string;
}

export const TRANSCRIPT_MAX_CHARS = 3500;
export const TRANSCRIPT_MAX_MESSAGES = 200;

function formatTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  try {
    return d.toLocaleString("id-ID", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "Asia/Jakarta",
    });
  } catch {
    return iso;
  }
}

function senderLabel(m: TranscriptMessageRow, contactName: string | null | undefined): string {
  if (m.senderType === "contact" || m.direction === "incoming") {
    return contactName?.trim() || "Pelanggan";
  }
  if (m.senderType === "bot") return "Auto-Reply Bot";
  return m.senderName?.trim() || "Agen";
}

function messageBlock(m: TranscriptMessageRow, contactName: string | null | undefined): string {
  const time = formatTime(m.createdAt);
  const bodyText = (m.body || "").trim() || `[${m.type || "media"}]`;
  return `[${time}] *${senderLabel(m, contactName)}*:\n${bodyText}`;
}

function splitLongText(text: string, limit: number): string[] {
  const chunks: string[] = [];
  let rest = text;
  while (rest.length > limit) {
    let cut = rest.lastIndexOf("\n", limit);
    if (cut < Math.floor(limit * 0.5)) cut = limit;
    chunks.push(rest.slice(0, cut));
    rest = rest.slice(cut).replace(/^\n+/, "");
  }
  if (rest) chunks.push(rest);
  return chunks;
}

/**
 * Susun transkrip menjadi beberapa bagian teks WhatsApp (maks `maxChars` per
 * bagian). Bila lebih dari satu bagian, tiap bagian diberi awalan `(Bagian i/n)`.
 */
export function buildWhatsappTranscriptParts(input: {
  title: string;
  contactName?: string | null;
  messages: TranscriptMessageRow[];
  maxChars?: number;
}): string[] {
  const limit = Math.max(200, Math.min(input.maxChars ?? TRANSCRIPT_MAX_CHARS, TRANSCRIPT_MAX_CHARS));
  const title = (input.title || "Percakapan").trim();
  const contact = input.contactName?.trim() || "-";
  const header = [
    "📄 *Transkrip Percakapan*",
    title,
    `Kontak: ${contact}`,
    `Jumlah pesan: ${input.messages.length}`,
  ].join("\n");

  const blocks: string[] = [header];
  if (input.messages.length === 0) {
    blocks.push("Tidak ada pesan dalam percakapan ini.");
  } else {
    for (const m of input.messages) {
      blocks.push(messageBlock(m, input.contactName));
    }
  }

  const pages: string[] = [];
  let current = "";
  const flush = () => {
    if (current) {
      pages.push(current);
      current = "";
    }
  };
  for (const block of blocks) {
    if (block.length > limit) {
      flush();
      for (const piece of splitLongText(block, limit)) pages.push(piece);
      continue;
    }
    const next = current ? `${current}\n\n${block}` : block;
    if (next.length > limit) {
      flush();
      current = block;
    } else {
      current = next;
    }
  }
  flush();

  if (pages.length <= 1) return pages;
  return pages.map((page, i) => `(Bagian ${i + 1}/${pages.length})\n${page}`);
}

export interface SendWhatsappTranscriptInput {
  sessionId: string;
  chatId: string;
  title: string;
  contactName?: string | null;
  messages: TranscriptMessageRow[];
  maxChars?: number;
}

export interface SendWhatsappTranscriptResult {
  ok: boolean;
  parts: number;
  messageIds: string[];
  error?: string;
}

/** Kirim transkrip ke chatId WhatsApp lewat device sessionId. Tidak melempar error. */
export async function sendWhatsappTranscript(
  input: SendWhatsappTranscriptInput,
): Promise<SendWhatsappTranscriptResult> {
  const parts = buildWhatsappTranscriptParts(input);
  const messageIds: string[] = [];
  try {
    for (const part of parts) {
      const res = await gateway.sendText(input.sessionId, input.chatId, part);
      const id = res?.messageId ?? res?.id;
      if (id) messageIds.push(id);
    }
    return { ok: true, parts: parts.length, messageIds };
  } catch (err) {
    console.error("sendWhatsappTranscript:", err);
    const message =
      err instanceof GatewayError
        ? err.message
        : err instanceof Error
          ? err.message
          : "Gagal mengirim transkrip";
    return { ok: false, parts: parts.length, messageIds, error: message };
  }
}
