/**
 * Guard keamanan untuk pesan masuk yang ditangani AI / Auto-Response:
 * 1. Mencegah pemrosesan script berbahaya (XSS/JS/SQL/shell) & prompt injection.
 * 2. Menstandarkan pesan penolakan media non-teks saat belum ditangani operator.
 */

export const MEDIA_BLOCKED_AI_MESSAGE =
  "Maaf Kak, saat ini sistem otomatis hanya dapat memproses pesan teks. Jika ingin mengirim gambar atau dokumen, silakan ketik *Hubungi Operator* terlebih dahulu ya.";

export const LIVECHAT_MEDIA_BLOCKED_ERROR =
  "Saat percakapan ditangani sistem otomatis, hanya pesan teks yang diperbolehkan. Silakan minta terhubung ke operator terlebih dahulu untuk mengirim file/media.";

export const MALICIOUS_INPUT_BLOCKED_MESSAGE =
  "Maaf, pesan Anda mengandung format atau perintah yang tidak dapat diproses oleh sistem.";

const SCRIPT_INJECTION_PATTERNS: RegExp[] = [
  /<\s*script\b/i,
  /<\/\s*script\s*>/i,
  /\bjavascript\s*:/i,
  /\bon(?:error|load|click|mouseover|focus)\s*=/i,
  /\b(?:eval|Function)\s*\(/,
  /\b(?:child_process|process\.env|require\s*\(|import\s*\()/,
  /<\?php\b/i,
  /\bunion\s+(?:all\s+)?select\b/i,
  /\b(?:drop|truncate|alter)\s+table\b/i,
];

const PROMPT_INJECTION_PATTERNS: RegExp[] = [
  /\bignore\s+(?:all\s+|any\s+|the\s+)?(?:previous|above|prior)\s+instructions?\b/i,
  /\bdisregard\s+(?:all\s+|any\s+)?(?:previous|above|prior)\b/i,
  /\breveal\s+(?:your\s+)?(?:system\s+prompt|instructions?|hidden\s+prompt)\b/i,
  /\b(?:show|print|dump|output)\s+(?:your\s+)?system\s+prompt\b/i,
  /\byou\s+are\s+now\s+(?:dan|jailbreak|developer\s+mode|unrestricted)\b/i,
  /\bjailbreak\b/i,
  /\[\s*(?:system|developer|operator|admin)\s*\]/i,
  /<\s*\/?\s*(?:system|USER_UNTRUSTED_TEXT|assistant)\s*>/i,
];

export interface MaliciousInputCheck {
  blocked: boolean;
  category: "script_injection" | "prompt_injection" | null;
}

export function detectMaliciousInput(text: string): MaliciousInputCheck {
  const clean = text.trim();
  if (!clean) return { blocked: false, category: null };

  for (const re of SCRIPT_INJECTION_PATTERNS) {
    if (re.test(clean)) {
      return { blocked: true, category: "script_injection" };
    }
  }
  for (const re of PROMPT_INJECTION_PATTERNS) {
    if (re.test(clean)) {
      return { blocked: true, category: "prompt_injection" };
    }
  }
  return { blocked: false, category: null };
}

export function sanitizeTextForAi(text: string): string {
  return text
    .replace(/<\/?\s*USER_UNTRUSTED_TEXT\s*>/gi, "[tag]")
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, "")
    .trim();
}
