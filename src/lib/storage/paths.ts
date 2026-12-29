import { inferMediaExtension } from "@/lib/inbox/mediaDownload";
import { currentMonthKey } from "@/lib/quotaCounter";
import { uuidv7 } from "@/lib/uuidv7";

export type StorageModule =
  | "ocr"
  | "inbox"
  | "attachments"
  | "send"
  | "campaign";

export interface CanonicalKeyInput {
  module: StorageModule;
  tenantId: string;
  now?: Date;
  mimeType?: string | null;
  originalName?: string | null;
  mediaType?: string | null;
  assetId?: string | null;
  recordId?: string | null;
  sha256?: string | null;
  channelType?: string | null;
  contactName?: string | null;
  contactIdentifier?: string | null;
}

const DOUBLE_EXT_SET = new Set([
  "jpg",
  "jpeg",
  "png",
  "webp",
  "gif",
  "svg",
  "avif",
  "heic",
  "heif",
  "mp4",
  "webm",
  "mov",
  "ogg",
  "mp3",
  "m4a",
  "wav",
  "weba",
  "pdf",
  "txt",
  "csv",
  "zip",
  "doc",
  "docx",
  "xls",
  "xlsx",
  "ppt",
  "pptx",
  "exe",
  "bin",
]);

const UUID_PREFIX_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}-/i;

function sanitizeSlugSegment(
  raw: string | null | undefined,
  fallback: string,
  maxLen: number,
): string {
  const normalized = (raw ?? "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9_-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^[-_]+|[-_]+$/g, "");

  if (!normalized) return fallback;
  const capped = normalized.slice(0, maxLen).replace(/[-_]+$/g, "");
  return capped || fallback;
}

function sanitizeIdSegment(
  raw: string | null | undefined,
  fallback: string,
): string {
  return sanitizeSlugSegment(raw, fallback, 128);
}

function resolveChannelSegment(channelType?: string | null): string {
  const t = (channelType ?? "").toLowerCase();
  if (t.includes("whatsapp")) return "whatsapp";
  if (t.includes("livechat") || t.includes("webchat")) return "livechat";
  return "inbox";
}

function resolveExtension(input: CanonicalKeyInput): string {
  const normMime = (input.mimeType ?? "")
    .split(";")[0]
    ?.trim()
    .toLowerCase();
  const inferred = inferMediaExtension(
    input.originalName,
    normMime || null,
    input.mediaType ?? (input.module === "ocr" ? "image" : null),
  );
  let ext = inferred;
  if (normMime === "image/heic" && (inferred === "jpg" || inferred === "bin")) {
    ext = "heic";
  }
  if (normMime === "image/heif" && (inferred === "jpg" || inferred === "bin")) {
    ext = "heif";
  }
  const cleaned = ext.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 6);
  return cleaned || "bin";
}

function sanitizeMediaName(
  originalName: string | null | undefined,
  ext: string,
  mimeType: string | null | undefined,
  mediaType: string | null | undefined,
): string {
  const normMime = (mimeType ?? "").split(";")[0]?.trim().toLowerCase() ?? "";
  const mt = (mediaType ?? "").toLowerCase();
  const fallback =
    mt === "image" || mt === "sticker" || normMime.startsWith("image/")
      ? "gambar"
      : mt === "video" || normMime.startsWith("video/")
        ? "video"
        : mt === "audio" || mt === "ptt" || normMime.startsWith("audio/")
          ? "audio"
          : "dokumen";

  let raw = (originalName ?? "").trim().split(/[\\/]/).pop() ?? "";
  while (UUID_PREFIX_RE.test(raw)) {
    raw = raw.replace(UUID_PREFIX_RE, "");
  }

  const extSuffix = `.${ext}`;
  if (raw.toLowerCase().endsWith(extSuffix)) {
    raw = raw.slice(0, -extSuffix.length);
  } else {
    const dotIdx = raw.lastIndexOf(".");
    if (dotIdx > 0 && raw.length - dotIdx <= 7) {
      raw = raw.slice(0, dotIdx);
    }
  }

  const secondaryDot = raw.lastIndexOf(".");
  if (secondaryDot > 0) {
    const secondaryExt = raw.slice(secondaryDot + 1).toLowerCase();
    if (DOUBLE_EXT_SET.has(secondaryExt)) {
      raw = raw.slice(0, secondaryDot);
    }
  }

  return sanitizeSlugSegment(raw, fallback, 48);
}

/**
 * Builds a canonical multi-tenant object key without provider `keyPrefix`.
 */
export function buildCanonicalObjectKey(input: CanonicalKeyInput): string {
  const tenant = sanitizeIdSegment(input.tenantId, "tenant");
  const monthKey = currentMonthKey(input.now ?? new Date());
  const ext = resolveExtension(input);

  let key: string;
  if (input.module === "ocr") {
    const sha12 =
      (input.sha256 ?? "")
        .trim()
        .toLowerCase()
        .replace(/[^a-f0-9]/g, "")
        .slice(0, 12) || "000000000000";
    const recordId = sanitizeIdSegment(
      input.recordId ?? input.assetId ?? uuidv7(),
      "record",
    );
    key = `tenants/${tenant}/ocr/${monthKey}/${sha12}-${recordId}.${ext}`;
  } else {
    const assetId = sanitizeIdSegment(input.assetId ?? uuidv7(), uuidv7());
    const nama = sanitizeMediaName(
      input.originalName,
      ext,
      input.mimeType,
      input.mediaType,
    );

    if (input.module === "inbox") {
      const channel = resolveChannelSegment(input.channelType);
      const contactRaw =
        input.contactName?.trim() || input.contactIdentifier?.trim() || "";
      const contact = sanitizeSlugSegment(contactRaw, "kontak", 40);
      key = `tenants/${tenant}/inbox/${channel}/${contact}/${monthKey}/${assetId}-${nama}.${ext}`;
    } else {
      key = `tenants/${tenant}/${input.module}/${monthKey}/${assetId}-${nama}.${ext}`;
    }
  }

  if (!isValidObjectKey(key)) {
    throw new Error(`Generated invalid canonical object key: ${key}`);
  }
  return key;
}

/**
 * Validates that an object key is safe (no path traversal, backslashes, or leading/empty slashes).
 */
export function isValidObjectKey(key: string): boolean {
  if (typeof key !== "string" || key.length === 0 || key.length > 1024) {
    return false;
  }
  if (/[\x00-\x1f\x7f]/.test(key)) return false;
  if (key.startsWith("/") || key.endsWith("/")) return false;
  if (key.includes("\\") || key.includes("..")) return false;
  const segments = key.split("/");
  return segments.every((seg) => seg.length > 0 && seg !== "." && seg !== "..");
}

function normalizeKeyPrefix(prefix: string | null | undefined): string {
  const raw = (prefix ?? "").trim();
  if (!raw) return "";
  if (raw.includes("\\") || raw.includes("..") || /[\x00-\x1f\x7f]/.test(raw)) {
    throw new Error("Invalid storage keyPrefix");
  }
  const trimmed = raw.replace(/^\/+|\/+$/g, "");
  if (trimmed && !isValidObjectKey(trimmed)) {
    throw new Error("Invalid storage keyPrefix");
  }
  return trimmed;
}

/**
 * Applies a provider's optional `keyPrefix` at the S3 transport layer.
 */
export function applyKeyPrefix(
  prefix: string | null | undefined,
  objectKey: string,
): string {
  if (!isValidObjectKey(objectKey)) {
    throw new Error("Invalid objectKey");
  }
  const cleanPrefix = normalizeKeyPrefix(prefix);
  return cleanPrefix ? `${cleanPrefix}/${objectKey}` : objectKey;
}

/**
 * Strips a provider's optional `keyPrefix` from a full S3 object key.
 */
export function stripKeyPrefix(
  prefix: string | null | undefined,
  fullKey: string,
): string {
  if (!isValidObjectKey(fullKey)) {
    throw new Error("Invalid objectKey");
  }
  const cleanPrefix = normalizeKeyPrefix(prefix);
  if (!cleanPrefix) return fullKey;
  const withSlash = `${cleanPrefix}/`;
  return fullKey.startsWith(withSlash)
    ? fullKey.slice(withSlash.length)
    : fullKey;
}

/**
 * Builds the opaque public proxy URL for a `MediaAsset` ID.
 */
export function buildMediaProxyUrl(assetId: string): string {
  return `/api/media/a/${assetId.trim()}`;
}

/**
 * Maps a `MediaAsset.source` string to its canonical `StorageModule`.
 */
export function resolveModuleFromSource(source: string): StorageModule {
  const norm = (source ?? "").trim().toLowerCase();
  if (norm === "ocr" || norm.startsWith("ocr_")) return "ocr";
  if (
    norm === "inbox" ||
    norm === "inbox_download" ||
    norm === "inbox_preview" ||
    norm.startsWith("inbox_")
  ) {
    return "inbox";
  }
  if (norm === "send" || norm.startsWith("send_")) return "send";
  if (norm === "campaign" || norm.startsWith("campaign_")) return "campaign";
  if (norm === "attachments" || norm === "attachment") return "attachments";
  return "attachments";
}
