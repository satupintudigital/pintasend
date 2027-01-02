export const MAX_KB_MEDIA_ITEMS = 5;
export const MAX_AI_REPLY_MEDIA_ITEMS = 2;

const MAX_MEDIA_URL_LENGTH = 1000;
const MAX_MEDIA_CAPTION_LENGTH = 200;
const MEDIA_PROXY_PREFIX = "/api/media/";

export interface KnowledgeMediaItem {
  url: string;
  caption?: string;
}

export interface KnowledgeMediaAliasEntry {
  alias: string;
  url: string;
  title: string;
  caption?: string;
}

export interface KnowledgeMediaAliasMap {
  aliases: KnowledgeMediaAliasEntry[];
  aliasToUrl: Map<string, string>;
  promptLines: string[];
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

export function buildKnowledgeMediaAliasMap(
  entries: Array<{ title: string; mediaUrls?: KnowledgeMediaItem[] }>,
  maxPerPrompt = 16,
): KnowledgeMediaAliasMap {
  const aliases: KnowledgeMediaAliasEntry[] = [];
  const aliasToUrl = new Map<string, string>();
  const promptLines: string[] = [];
  if (!Array.isArray(entries) || maxPerPrompt <= 0) {
    return { aliases, aliasToUrl, promptLines };
  }

  const seenUrls = new Set<string>();
  let seq = 1;
  for (const entry of entries) {
    if (!Array.isArray(entry.mediaUrls) || entry.mediaUrls.length === 0) continue;
    const safeTitle = (entry.title || "Info").replace(/\s+/g, " ").trim();
    const validated = selectValidatedMediaItems(
      entry.mediaUrls.map((m) => m.url),
      [entry],
      entry.mediaUrls.length,
    );
    for (const item of validated) {
      if (seenUrls.has(item.url)) continue;
      seenUrls.add(item.url);
      const alias = `M${seq++}`;
      const safeCaption = item.caption?.replace(/\s+/g, " ").trim() ?? "";
      aliasToUrl.set(alias.toLowerCase(), item.url);
      aliases.push(
        safeCaption
          ? { alias, url: item.url, title: safeTitle, caption: safeCaption }
          : { alias, url: item.url, title: safeTitle },
      );
      promptLines.push(safeCaption ? `- ${alias}: ${safeTitle} | ${safeCaption}` : `- ${alias}: ${safeTitle}`);
      if (aliases.length >= maxPerPrompt) {
        return { aliases, aliasToUrl, promptLines };
      }
    }
  }

  return { aliases, aliasToUrl, promptLines };
}

export function resolveMediaAliasesAndUrls(
  llmSelections: unknown,
  aliasToUrl: Map<string, string>,
  allowedEntries: Array<{ mediaUrls?: KnowledgeMediaItem[] }>,
  maxItems = MAX_AI_REPLY_MEDIA_ITEMS,
): KnowledgeMediaItem[] {
  if (!Array.isArray(llmSelections) || maxItems <= 0) return [];
  const expanded: string[] = [];
  for (const raw of llmSelections) {
    if (typeof raw !== "string") continue;
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const mapped = aliasToUrl.get(trimmed.toLowerCase());
    if (mapped) {
      expanded.push(mapped);
    } else {
      expanded.push(trimmed);
    }
  }
  return selectValidatedMediaItems(expanded, allowedEntries, maxItems);
}
