export const MAX_KB_MEDIA_ITEMS = 5;
export const MAX_AI_REPLY_MEDIA_ITEMS = 2;

const MAX_MEDIA_URL_LENGTH = 1000;
const MAX_MEDIA_CAPTION_LENGTH = 200;
const MEDIA_PROXY_PREFIX = "/api/media/";

export interface KnowledgeMediaItem {
  url: string;
  caption?: string;
}

export function isAllowedKnowledgeMediaUrl(raw: string): boolean {
  if (typeof raw !== "string") return false;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_MEDIA_URL_LENGTH) return false;
  if (/\s/.test(trimmed)) return false;

  if (trimmed.startsWith(MEDIA_PROXY_PREFIX)) {
    if (trimmed.length <= MEDIA_PROXY_PREFIX.length) return false;
    if (trimmed.includes("..") || trimmed.includes("\\")) return false;
    return true;
  }

  if (!trimmed.startsWith("https://")) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "https:" && parsed.hostname.length > 0;
  } catch {
    return false;
  }
}

export function sanitizeKnowledgeMediaItems(raw: unknown): KnowledgeMediaItem[] {
  if (!Array.isArray(raw)) return [];

  const result: KnowledgeMediaItem[] = [];
  const seen = new Set<string>();

  for (const entry of raw) {
    let rawUrl: unknown;
    let rawCaption: unknown;

    if (typeof entry === "string") {
      rawUrl = entry;
    } else if (entry && typeof entry === "object") {
      const obj = entry as { url?: unknown; caption?: unknown };
      rawUrl = obj.url;
      rawCaption = obj.caption;
    } else {
      continue;
    }

    if (typeof rawUrl !== "string") continue;
    const url = rawUrl.trim();
    if (!isAllowedKnowledgeMediaUrl(url) || seen.has(url)) continue;

    seen.add(url);
    const caption =
      typeof rawCaption === "string"
        ? rawCaption.trim().slice(0, MAX_MEDIA_CAPTION_LENGTH)
        : "";

    result.push(caption ? { url, caption } : { url });
    if (result.length >= MAX_KB_MEDIA_ITEMS) break;
  }

  return result;
}

export function parseKnowledgeMediaJson(
  raw: string | null | undefined,
): KnowledgeMediaItem[] {
  if (!raw || typeof raw !== "string") return [];
  try {
    return sanitizeKnowledgeMediaItems(JSON.parse(raw));
  } catch {
    return [];
  }
}

export function selectValidatedMediaItems(
  llmUrls: unknown,
  allowedEntries: Array<{ mediaUrls?: KnowledgeMediaItem[] }>,
  maxItems = MAX_AI_REPLY_MEDIA_ITEMS,
): KnowledgeMediaItem[] {
  if (!Array.isArray(llmUrls) || maxItems <= 0) return [];

  const allowedMap = new Map<string, string | undefined>();
  for (const entry of allowedEntries) {
    if (!Array.isArray(entry.mediaUrls)) continue;
    for (const item of entry.mediaUrls) {
      if (!item || typeof item.url !== "string") continue;
      const url = item.url.trim();
      if (!isAllowedKnowledgeMediaUrl(url)) continue;

      const caption =
        typeof item.caption === "string"
          ? item.caption.trim().slice(0, MAX_MEDIA_CAPTION_LENGTH)
          : "";
      const existingCaption = allowedMap.get(url);
      if (!allowedMap.has(url) || (!existingCaption && caption)) {
        allowedMap.set(url, caption || undefined);
      }
    }
  }

  const result: KnowledgeMediaItem[] = [];
  const seen = new Set<string>();

  for (const candidate of llmUrls) {
    if (typeof candidate !== "string") continue;
    const url = candidate.trim();
    if (!allowedMap.has(url) || seen.has(url)) continue;

    seen.add(url);
    const caption = allowedMap.get(url);
    result.push(caption ? { url, caption } : { url });
    if (result.length >= maxItems) break;
  }

  return result;
}
