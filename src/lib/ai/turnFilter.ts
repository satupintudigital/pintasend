// ─── Pure Turn Filter & History Grouping (0-Token Optimizations) ─────────────
// Menangani:
// 1. Bot-echo / copy-paste template bot oleh user (balasan sopan 0-token).
// 2. Ack / closing chatter berulang (maks 1 balasan penutup hangat per 10 menit).
// 3. Pengelompokan bubble beruntun dari pengirim yang sama agar konteks LLM rapi.

export const CLOSING_ACK_REPLY =
  "Sama-sama, Kak! Terima kasih sudah menghubungi kami. Jika nanti ada pertanyaan lagi, silakan chat kembali ya.";

export const BOT_ECHO_REPLY =
  "Sepertinya pesan tadi merupakan salinan pesan sebelumnya dari kami. Silakan tuliskan pertanyaan atau data yang ingin Kakak sampaikan ya.";

const TEN_MIN_MS = 10 * 60_000;

export type TurnFilterDecision =
  | { action: "proceed" }
  | { action: "skip"; reason: "filler_ack" | "duplicate_closing" }
  | { action: "reply_static"; reply: string; reason: "bot_echo" | "closing_ack" };

function normalize(text: string): string {
  return text.trim().replace(/\s+/g, " ").toLowerCase();
}

function isBotEcho(incoming: string, recentBotBodies: string[]): boolean {
  const normIn = normalize(incoming);
  if (normIn.length < 40) return false;
  return recentBotBodies.some((botBody) => {
    const normBot = normalize(botBody);
    if (normBot.length < 40) return false;
    if (normIn === normBot) return true;
    const prefixLen = Math.min(normIn.length, normBot.length, 60);
    if (normIn.slice(0, prefixLen) === normBot.slice(0, prefixLen)) return true;
    const shorter = Math.min(normIn.length, normBot.length);
    if (shorter >= 40 && (normBot.includes(normIn) || normIn.includes(normBot))) return true;
    return false;
  });
}

// Kata-kata afirmatif/negatif yang WAJIB tetap masuk ke AI (alur lead/eskalasi).
const DECISION_RESPONSE_RE =
  /^(ya|iya|iy|iye|boleh|mau|bersedia|setuju|tidak|nggak|enggak|ga|gak|belum|blm)\b/i;

// Baris penutup / terima kasih / doa (bukan pertanyaan).
const CLOSING_LINE_RE =
  /^(baik\s*(kak(?:ak)?|min|buk|pak)?[,.!\s]*(kira\s*kira\s*)?(pertanyaan|pertnyaan|tanya)?\s*(saya|sy)?\s*cukup.*|(?:ok(?:e|ey+)?|ya|baik)?[,.!\s]*(?:terima\s*kasih|terimakasih|makasih|makasi|mksh|tq|thanks|thx)\b.*|cukup\b.*|selesai\b.*|sudah\s+jelas\b.*|semoga\b.*|a+m+i+n+\b.*|berharap\s+banget\b.*|sama[\s-]*sama\b.*|sampai\s+jumpa\b.*|wassalam.*|salam\b.*)$/i;

// Baris ack/filler murni (tidak butuh jawaban baru dari LLM).
const FILLER_ACK_LINE_RE =
  /^(?:ok+|oke+|okey+|okay+|sip+|siap+|noted+|baik+|seb(?:e)?ntar(?:\s+ya)?|tunggu(?:\s+ya|\s+seb(?:e)?ntar)?|bentar(?:\s+ya)?)(?:\s+(?:ya|kak(?:ak)?|min|buk|pak))*[.!\s]*$/i;

const HAS_CLOSING_SIGNAL_RE =
  /\b(terima\s*kasih|terimakasih|makasih|makasi|mksh|thanks|thx|cukup|selesai|semoga|a+m+i+n+|berharap|sampai\s+jumpa|wassalam)\b/i;

export function isBenignClosingOrAckLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed || trimmed.includes("?")) return false;
  if (DECISION_RESPONSE_RE.test(trimmed)) return false;
  return FILLER_ACK_LINE_RE.test(trimmed) || CLOSING_LINE_RE.test(trimmed);
}

export function evaluateTurnFilter(input: {
  incomingText: string;
  recentBotMessages: Array<{ body: string; createdAt?: string | Date | null }>;
  nowMs?: number;
}): TurnFilterDecision {
  const nowMs = input.nowMs ?? Date.now();
  const trimmed = input.incomingText.trim();
  if (!trimmed) return { action: "skip", reason: "filler_ack" };

  // 1. Guard bot-echo / copy-paste template bot oleh user
  if (
    isBotEcho(
      trimmed,
      input.recentBotMessages.slice(0, 5).map((m) => m.body),
    )
  ) {
    return { action: "reply_static", reply: BOT_ECHO_REPLY, reason: "bot_echo" };
  }

  // Jangan pernah tahan pesan yang berisi tanda tanya atau terlalu panjang
  if (trimmed.includes("?") || trimmed.length > 220) {
    return { action: "proceed" };
  }

  const lines = trimmed
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return { action: "skip", reason: "filler_ack" };

  // Pastikan bot memang baru saja merespons (dalam 10 menit terakhir) agar
  // percakapan baru tetap mendapat sambutan AI.
  const recentWithin10m = input.recentBotMessages.filter((m) => {
    const ts = m.createdAt ? new Date(m.createdAt).getTime() : 0;
    return ts > 0 && nowMs - ts <= TEN_MIN_MS;
  });
  if (recentWithin10m.length === 0) {
    return { action: "proceed" };
  }

  // Jika ada satu baris pun yang bukan benign ack/closing (mis. "ya", "boleh", atau pertanyaan), lanjut ke AI.
  if (!lines.every(isBenignClosingOrAckLine)) {
    return { action: "proceed" };
  }

  const normClosing = normalize(CLOSING_ACK_REPLY);
  const alreadySentClosing = recentWithin10m.some((m) => normalize(m.body) === normClosing);
  const hasClosing = lines.some((l) => HAS_CLOSING_SIGNAL_RE.test(l));

  if (hasClosing) {
    if (alreadySentClosing) {
      return { action: "skip", reason: "duplicate_closing" };
    }
    return { action: "reply_static", reply: CLOSING_ACK_REPLY, reason: "closing_ack" };
  }

  return { action: "skip", reason: "filler_ack" };
}

export function groupHistoryBySender(
  rows: Array<{ direction: string; body: string }>,
): string {
  const blocks: Array<{ label: string; lines: string[] }> = [];
  for (const row of rows) {
    const body = row.body.trim();
    if (!body) continue;
    const label = row.direction === "incoming" ? "Pelanggan" : "Asisten";
    const last = blocks[blocks.length - 1];
    if (last && last.label === label) {
      last.lines.push(body);
    } else {
      blocks.push({ label, lines: [body] });
    }
  }
  return blocks
    .map((b) => (b.lines.length === 1 ? `${b.label}: ${b.lines[0]}` : `${b.label}:\n${b.lines.join("\n")}`))
    .join("\n");
}
