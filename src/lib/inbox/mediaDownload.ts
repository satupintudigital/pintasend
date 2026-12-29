/**
 * Helper untuk penamaan dan penyimpanan media yang diunduh ke storage user
 * dengan format terstruktur rapi:
 * - Browser download: PintaSend_<Channel>_<Kontak>_<YYYYMMDD-HHmmss>_<NamaFile>.<ext>
 * - File System Access API (opsional di browser desktop):
 *   PintaSend/<Channel>/<Kontak>/<YYYY-MM>/<YYYYMMDD-HHmmss>_<NamaFile>.<ext>
 */

export interface StructuredMediaMeta {
  url: string;
  saveToStorageUrl?: string | null;
  channelType?: string | null;
  contactName?: string | null;
  contactIdentifier?: string | null;
  createdAt?: string | null;
  originalName?: string | null;
  mimetype?: string | null;
  mediaType?: string | null;
}

const MIME_TO_EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/svg+xml": "svg",
  "image/avif": "avif",
  "video/mp4": "mp4",
  "video/webm": "webm",
  "video/quicktime": "mov",
  "audio/ogg": "ogg",
  "audio/mpeg": "mp3",
  "audio/mp4": "m4a",
  "audio/wav": "wav",
  "audio/webm": "weba",
  "application/pdf": "pdf",
  "text/plain": "txt",
  "text/csv": "csv",
  "application/zip": "zip",
  "application/msword": "doc",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  "application/vnd.ms-excel": "xls",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
  "application/vnd.ms-powerpoint": "ppt",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": "pptx",
};

function sanitizeSegment(raw: string, fallback: string, maxLen = 40): string {
  const cleaned = raw
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, " ")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^[.-]+|[.-]+$/g, "");
  if (!cleaned) return fallback;
  return cleaned.slice(0, maxLen).replace(/-+$/g, "") || fallback;
}

function stripUuidPrefix(name: string): string {
  return name.replace(
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}-/i,
    "",
  );
}

function formatTimestampParts(iso?: string | null): { compact: string; yearMonth: string } {
  const d = iso ? new Date(iso) : new Date();
  const safe = Number.isNaN(d.getTime()) ? new Date() : d;
  const pad = (n: number) => String(n).padStart(2, "0");
  const yyyy = safe.getFullYear();
  const mm = pad(safe.getMonth() + 1);
  const dd = pad(safe.getDate());
  const hh = pad(safe.getHours());
  const mi = pad(safe.getMinutes());
  const ss = pad(safe.getSeconds());
  return {
    compact: `${yyyy}${mm}${dd}-${hh}${mi}${ss}`,
    yearMonth: `${yyyy}-${mm}`,
  };
}

export function formatChannelFolder(channelType?: string | null): string {
  const t = (channelType ?? "").toLowerCase();
  if (t.includes("whatsapp")) return "WhatsApp";
  if (t.includes("livechat") || t.includes("webchat")) return "Livechat";
  return "Inbox";
}

export function inferMediaExtension(
  originalName?: string | null,
  mimetype?: string | null,
  mediaType?: string | null,
  url?: string | null,
): string {
  const mime = (mimetype ?? "").split(";")[0].trim().toLowerCase();
  if (mime && MIME_TO_EXT[mime]) return MIME_TO_EXT[mime];

  const candidates = [originalName, url].filter((v): v is string => Boolean(v));
  for (const candidate of candidates) {
    const cleanPath = candidate.split("?")[0].split("#")[0];
    const lastSeg = cleanPath.split("/").pop() ?? "";
    const dotIdx = lastSeg.lastIndexOf(".");
    if (dotIdx > 0 && dotIdx < lastSeg.length - 1) {
      const ext = lastSeg.slice(dotIdx + 1).toLowerCase().replace(/[^a-z0-9]/g, "");
      if (ext && ext.length <= 6 && ext !== "media") return ext;
    }
  }

  const t = (mediaType ?? "").toLowerCase();
  if (t === "image" || t === "sticker") return "jpg";
  if (t === "video") return "mp4";
  if (t === "audio" || t === "ptt") return "ogg";
  return "bin";
}

function extractCleanBaseName(meta: StructuredMediaMeta, ext: string): string {
  let raw = (meta.originalName ?? "").trim();
  if (!raw && meta.url) {
    const pathOnly = meta.url.split("?")[0].split("#")[0];
    const last = pathOnly.split("/").pop() ?? "";
    if (last && last !== "media") {
      try {
        raw = decodeURIComponent(last);
      } catch {
        raw = last;
      }
    }
  }
  raw = stripUuidPrefix(raw);
  const extSuffix = `.${ext}`;
  if (raw.toLowerCase().endsWith(extSuffix)) {
    raw = raw.slice(0, -extSuffix.length);
  } else {
    const dotIdx = raw.lastIndexOf(".");
    if (dotIdx > 0 && raw.length - dotIdx <= 6) {
      raw = raw.slice(0, dotIdx);
    }
  }
  const fallback =
    meta.mediaType === "image" || meta.mediaType === "sticker"
      ? "gambar"
      : meta.mediaType === "video"
        ? "video"
        : meta.mediaType === "audio" || meta.mediaType === "ptt"
          ? "audio"
          : "dokumen";
  return sanitizeSegment(raw, fallback, 48);
}

export function buildStructuredMediaFilename(meta: StructuredMediaMeta): string {
  const channel = formatChannelFolder(meta.channelType);
  const contactRaw = meta.contactName?.trim() || meta.contactIdentifier?.trim() || "Kontak";
  const contact = sanitizeSegment(contactRaw, "Kontak", 32);
  const { compact } = formatTimestampParts(meta.createdAt);
  const ext = inferMediaExtension(meta.originalName, meta.mimetype, meta.mediaType, meta.url);
  const base = extractCleanBaseName(meta, ext);
  return `PintaSend_${channel}_${contact}_${compact}_${base}.${ext}`;
}

export function buildStructuredFolderPath(meta: StructuredMediaMeta): {
  segments: string[];
  leafFilename: string;
  displayPath: string;
} {
  const channel = formatChannelFolder(meta.channelType);
  const contactRaw = meta.contactName?.trim() || meta.contactIdentifier?.trim() || "Kontak";
  const contact = sanitizeSegment(contactRaw, "Kontak", 40);
  const { compact, yearMonth } = formatTimestampParts(meta.createdAt);
  const ext = inferMediaExtension(meta.originalName, meta.mimetype, meta.mediaType, meta.url);
  const base = extractCleanBaseName(meta, ext);
  const leafFilename = `${compact}_${base}.${ext}`;
  const segments = ["PintaSend", channel, contact, yearMonth];
  return {
    segments,
    leafFilename,
    displayPath: `${segments.join("/")}/${leafFilename}`,
  };
}

export function buildServerDownloadUrl(rawUrl: string, structuredFilename: string): string {
  try {
    const base = typeof window !== "undefined" ? window.location.origin : "https://pintasend.local";
    const parsed = new URL(rawUrl, base);
    if (parsed.pathname.startsWith("/api/")) {
      parsed.searchParams.set("download", "1");
      parsed.searchParams.set("filename", structuredFilename);
      return parsed.origin === base
        ? `${parsed.pathname}${parsed.search}`
        : parsed.toString();
    }
    return rawUrl;
  } catch {
    return rawUrl;
  }
}

export interface DirectoryPickerWindow extends Window {
  showDirectoryPicker?: (options?: {
    id?: string;
    mode?: "read" | "readwrite";
    startIn?: "downloads" | "documents" | "pictures" | "desktop";
  }) => Promise<FileSystemDirectoryHandle>;
}

export function supportsDirectoryPicker(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof (window as DirectoryPickerWindow).showDirectoryPicker === "function"
  );
}

export interface DownloadMediaResult {
  ok: boolean;
  mode: "filesystem" | "browser";
  filename: string;
  displayPath: string;
  accountStoragePath?: string | null;
  error?: string;
}

export interface SaveMediaToAccountResult {
  ok: boolean;
  skipped?: boolean;
  reason?: string;
  alreadySaved?: boolean;
  assetId?: string;
  mediaUrl?: string;
  displayPath?: string;
  error?: string;
}

export async function saveMediaToAccountStorage(
  saveToStorageUrl: string,
  opts?: { auto?: boolean },
): Promise<SaveMediaToAccountResult> {
  try {
    const auto = Boolean(opts?.auto);
    const res = await fetch(saveToStorageUrl, {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ auto }),
    });
    const json = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      skipped?: boolean;
      reason?: string;
      alreadySaved?: boolean;
      error?: string;
      data?: {
        assetId?: string;
        mediaUrl?: string;
        displayPath?: string;
      };
    };
    if (!res.ok || !json.ok) {
      return { ok: false, error: json.error || `HTTP ${res.status}` };
    }
    if (json.skipped) {
      return {
        ok: true,
        skipped: true,
        reason: json.reason,
      };
    }
    return {
      ok: true,
      alreadySaved: Boolean(json.alreadySaved),
      assetId: json.data?.assetId,
      mediaUrl: json.data?.mediaUrl,
      displayPath: json.data?.displayPath,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Gagal menyimpan ke storage",
    };
  }
}

export async function downloadMediaToUserStorage(
  meta: StructuredMediaMeta,
  options?: { directoryHandle?: FileSystemDirectoryHandle | null },
): Promise<DownloadMediaResult> {
  const filename = buildStructuredMediaFilename(meta);
  const folder = buildStructuredFolderPath(meta);

  try {
    const archivePromise = meta.saveToStorageUrl
      ? saveMediaToAccountStorage(meta.saveToStorageUrl).catch(() => null)
      : Promise.resolve(null);

    const targetUrl = buildServerDownloadUrl(meta.url, filename);
    const res = await fetch(targetUrl, { credentials: "same-origin" });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const blob = await res.blob();
    const archiveRes = await archivePromise;
    const accountStoragePath = archiveRes?.ok ? (archiveRes.displayPath ?? null) : null;

    if (options?.directoryHandle) {
      let currentDir = options.directoryHandle;
      for (const seg of folder.segments) {
        currentDir = await currentDir.getDirectoryHandle(seg, { create: true });
      }
      const fileHandle = await currentDir.getFileHandle(folder.leafFilename, { create: true });
      const writable = await fileHandle.createWritable();
      await writable.write(blob);
      await writable.close();
      return {
        ok: true,
        mode: "filesystem",
        filename: folder.leafFilename,
        displayPath: folder.displayPath,
        accountStoragePath,
      };
    }

    const objectUrl = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = objectUrl;
    a.download = filename;
    a.rel = "noopener noreferrer";
    a.style.display = "none";
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000);

    return {
      ok: true,
      mode: "browser",
      filename,
      displayPath: filename,
      accountStoragePath,
    };
  } catch (err) {
    return {
      ok: false,
      mode: options?.directoryHandle ? "filesystem" : "browser",
      filename,
      displayPath: folder.displayPath,
      error: err instanceof Error ? err.message : "Gagal mengunduh media",
    };
  }
}
