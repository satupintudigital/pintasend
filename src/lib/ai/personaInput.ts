import { sanitizeFallbackButtons } from "./buttonFallback";
import { normalizeKeywordList } from "./personaRouting";
import type { PersonaInput } from "./personaStore";

interface ParseOptions {
  requireCore: boolean;
  validCategories: Set<string>;
  validEntryIds: Set<string>;
}

function stringArray(raw: unknown): string[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  return raw.filter((x): x is string => typeof x === "string");
}

export function parsePersonaPayload(
  raw: unknown,
  opts: ParseOptions,
): { ok: true; data: PersonaInput } | { ok: false; error: string } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, error: "Body harus berupa JSON" };
  }
  const obj = raw as Record<string, unknown>;
  const data: PersonaInput = {};

  if (obj.name !== undefined) {
    if (typeof obj.name !== "string" || !obj.name.trim())
      return { ok: false, error: "Nama persona wajib diisi" };
    data.name = obj.name.trim().slice(0, 80);
  } else if (opts.requireCore) {
    return { ok: false, error: "Nama persona wajib diisi" };
  }

  if (obj.systemPrompt !== undefined) {
    if (typeof obj.systemPrompt !== "string" || !obj.systemPrompt.trim())
      return { ok: false, error: "System prompt wajib diisi" };
    data.systemPrompt = obj.systemPrompt.trim().slice(0, 8000);
  } else if (opts.requireCore) {
    return { ok: false, error: "System prompt wajib diisi" };
  }

  if (obj.escalationMessage !== undefined) {
    if (typeof obj.escalationMessage !== "string")
      return { ok: false, error: "Pesan eskalasi tidak valid" };
    data.escalationMessage = obj.escalationMessage.trim().slice(0, 1000);
  }
  if (obj.escalationKeywords !== undefined) {
    const arr = stringArray(obj.escalationKeywords);
    if (!arr) return { ok: false, error: "Kata kunci eskalasi tidak valid" };
    data.escalationKeywords = normalizeKeywordList(arr);
  }
  if (obj.triggerKeywords !== undefined) {
    const arr = stringArray(obj.triggerKeywords);
    if (!arr) return { ok: false, error: "Kata kunci pemicu tidak valid" };
    data.triggerKeywords = normalizeKeywordList(arr);
  }
  if (obj.kbCategories !== undefined) {
    const arr = stringArray(obj.kbCategories);
    if (!arr) return { ok: false, error: "Kategori KB tidak valid" };
    const cats = arr.map((c) => c.trim()).filter(Boolean);
    if (cats.some((c) => !opts.validCategories.has(c))) {
      return { ok: false, error: "Kategori KB tidak ditemukan pada tenant ini" };
    }
    data.kbCategories = Array.from(new Set(cats));
  }
  if (obj.kbEntryIds !== undefined) {
    const arr = stringArray(obj.kbEntryIds);
    if (!arr) return { ok: false, error: "Entri KB tidak valid" };
    const ids = arr.map((id) => id.trim()).filter(Boolean);
    if (ids.some((id) => !opts.validEntryIds.has(id))) {
      return { ok: false, error: "Entri KB tidak ditemukan pada tenant ini" };
    }
    data.kbEntryIds = Array.from(new Set(ids));
  }
  if (obj.fallbackMenuEnabled !== undefined) {
    if (typeof obj.fallbackMenuEnabled !== "boolean")
      return { ok: false, error: "Menu fallback tidak valid" };
    data.fallbackMenuEnabled = obj.fallbackMenuEnabled;
  }
  if (obj.fallbackMenuGreeting !== undefined) {
    if (typeof obj.fallbackMenuGreeting !== "string")
      return { ok: false, error: "Sapaan fallback tidak valid" };
    data.fallbackMenuGreeting = obj.fallbackMenuGreeting.trim().slice(0, 500);
  }
  if (obj.fallbackMenuMediaUrl !== undefined) {
    if (obj.fallbackMenuMediaUrl !== null && typeof obj.fallbackMenuMediaUrl !== "string")
      return { ok: false, error: "Media fallback tidak valid" };
    data.fallbackMenuMediaUrl = obj.fallbackMenuMediaUrl;
  }
  if (obj.fallbackMenuMediaType !== undefined) {
    if (obj.fallbackMenuMediaType === null) data.fallbackMenuMediaType = null;
    else if (obj.fallbackMenuMediaType === "image" || obj.fallbackMenuMediaType === "video" || obj.fallbackMenuMediaType === "document") {
      data.fallbackMenuMediaType = obj.fallbackMenuMediaType;
    } else return { ok: false, error: "Tipe media fallback tidak valid" };
  }
  if (obj.fallbackButtons !== undefined) {
    if (!Array.isArray(obj.fallbackButtons)) return { ok: false, error: "Tombol fallback tidak valid" };
    data.fallbackButtons = sanitizeFallbackButtons(obj.fallbackButtons);
  }
  if (obj.fallbackWhatsappMode !== undefined) {
    if (obj.fallbackWhatsappMode !== "poll" && obj.fallbackWhatsappMode !== "text_menu")
      return { ok: false, error: "Mode WhatsApp fallback tidak valid" };
    data.fallbackWhatsappMode = obj.fallbackWhatsappMode;
  }
  if (obj.isActive !== undefined) {
    if (typeof obj.isActive !== "boolean") return { ok: false, error: "Status aktif tidak valid" };
    data.isActive = obj.isActive;
  }
  return { ok: true, data };
}
