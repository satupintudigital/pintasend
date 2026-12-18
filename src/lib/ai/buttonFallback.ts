/**
 * Auto-reply berbasis tombol interaktif & multimedia ketika AI Reply dinonaktifkan.
 * Berjalan dengan 0 token LLM pada jalur inbound WhatsApp & Livechat.
 */

export type FallbackButtonAction = "reply" | "escalate_operator" | "open_url";
export type FallbackMediaType = "image" | "video" | "document";
export type FallbackWhatsappMode = "text_menu" | "poll";

export interface FallbackButtonItem {
  id: string;
  label: string;
  action: FallbackButtonAction;
  replyText?: string;
  url?: string;
  mediaUrl?: string | null;
  mediaType?: FallbackMediaType | null;
}

const VALID_ACTIONS = new Set<FallbackButtonAction>(["reply", "escalate_operator", "open_url"]);
const VALID_MEDIA_TYPES = new Set<FallbackMediaType>(["image", "video", "document"]);
export const MAX_FALLBACK_BUTTONS = 5;

export function normalizeFallbackMediaType(raw: unknown): FallbackMediaType | null {
  if (typeof raw !== "string") return null;
  const v = raw.trim().toLowerCase() as FallbackMediaType;
  return VALID_MEDIA_TYPES.has(v) ? v : null;
}

export function sanitizeFallbackButtons(input: unknown): FallbackButtonItem[] {
  if (!Array.isArray(input)) return [];
  const out: FallbackButtonItem[] = [];
  for (let i = 0; i < input.length && out.length < MAX_FALLBACK_BUTTONS; i++) {
    const raw = input[i];
    if (!raw || typeof raw !== "object") continue;
    const obj = raw as Record<string, unknown>;
    const label = typeof obj.label === "string" ? obj.label.trim().slice(0, 60) : "";
    if (!label) continue;
    const rawAction = typeof obj.action === "string" ? (obj.action.trim() as FallbackButtonAction) : "reply";
    const action: FallbackButtonAction = VALID_ACTIONS.has(rawAction) ? rawAction : "reply";
    const id =
      typeof obj.id === "string" && obj.id.trim()
        ? obj.id.trim().slice(0, 40)
        : `btn_${out.length + 1}`;
    const replyText = typeof obj.replyText === "string" ? obj.replyText.trim().slice(0, 1500) : "";
    const url = typeof obj.url === "string" ? obj.url.trim().slice(0, 500) : "";
    const mediaUrl = typeof obj.mediaUrl === "string" && obj.mediaUrl.trim() ? obj.mediaUrl.trim().slice(0, 600) : null;
    const mediaType = mediaUrl ? normalizeFallbackMediaType(obj.mediaType) ?? "image" : null;

    out.push({
      id,
      label,
      action,
      ...(replyText ? { replyText } : {}),
      ...(url ? { url } : {}),
      ...(mediaUrl ? { mediaUrl, mediaType } : {}),
    });
  }
  return out;
}

export function parseFallbackButtons(rawJson: string | null | undefined): FallbackButtonItem[] {
  if (!rawJson) return [];
  try {
    return sanitizeFallbackButtons(JSON.parse(rawJson));
  } catch {
    return [];
  }
}

export function matchFallbackButton(
  buttons: FallbackButtonItem[],
  incomingText: string,
): FallbackButtonItem | null {
  const clean = incomingText.trim();
  if (!clean || buttons.length === 0) return null;

  // Cocokkan angka menu: "1", "1.", "1)"
  const numMatch = /^(\d{1,2})[.)]?$/.exec(clean);
  if (numMatch) {
    const idx = Number(numMatch[1]) - 1;
    if (idx >= 0 && idx < buttons.length) {
      return buttons[idx];
    }
  }

  const lower = clean.toLowerCase();
  for (const btn of buttons) {
    if (btn.id.toLowerCase() === lower || btn.label.toLowerCase() === lower) {
      return btn;
    }
  }
  return null;
}

export function formatWhatsappNumberedMenu(
  greeting: string,
  buttons: FallbackButtonItem[],
): string {
  const header = greeting.trim() || "Halo! Silakan pilih layanan yang Anda butuhkan:";
  if (buttons.length === 0) return header;
  const lines = buttons.map((b, i) => `${i + 1}. ${b.label}`);
  return `${header}\n\n${lines.join("\n")}\n\nBalas angka (1–${buttons.length}) atau ketik nama pilihan di atas.`;
}

export function buildButtonActionReplyText(btn: FallbackButtonItem): string {
  if (btn.action === "open_url") {
    const base = btn.replyText?.trim() || `Berikut tautan untuk *${btn.label}*:`;
    return btn.url ? `${base}\n${btn.url}` : base;
  }
  if (btn.action === "escalate_operator") {
    return (
      btn.replyText?.trim() ||
      "Baik Kak, permintaan Anda sudah masuk daftar tunggu operator kami. Mohon tunggu sebentar ya."
    );
  }
  return btn.replyText?.trim() || `Anda memilih: ${btn.label}`;
}

export function detectLivechatButtonsForBotMessage(
  body: string | null | undefined,
  buttons: FallbackButtonItem[],
): Array<{ id: string; label: string }> {
  if (!body || buttons.length === 0) return [];
  const hasAllLabels = buttons.every((b, idx) => body.includes(`${idx + 1}. ${b.label}`));
  if (!hasAllLabels) return [];
  return buttons.map((b) => ({ id: b.id, label: b.label }));
}
