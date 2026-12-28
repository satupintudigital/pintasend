export const ALLOWED_OCR_MIMETYPES: ReadonlySet<string> = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "image/heic",
  "image/heif",
]);

export const MAX_OCR_IMAGE_BYTES = 5 * 1024 * 1024;
const DEFAULT_FETCH_TIMEOUT_MS = 8000;

const HEIF_BRANDS = new Set(["heic", "heix", "hevc", "hevx", "mif1", "msf1", "heis"]);

export function normalizeMimetype(mimetype: string | null | undefined): string {
  return (mimetype ?? "").split(";")[0]?.trim().toLowerCase() ?? "";
}

export function isAllowedOcrMimetype(mimetype: string | null | undefined): boolean {
  const norm = normalizeMimetype(mimetype);
  if (!norm) return false;
  return ALLOWED_OCR_MIMETYPES.has(norm);
}

export function detectImageMimeFromBytes(bytes: Uint8Array): string | null {
  if (bytes.byteLength < 4) return null;

  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes.byteLength >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return "image/png";
  }

  // WebP: RIFF....WEBP
  if (
    bytes.byteLength >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return "image/webp";
  }

  // HEIC / HEIF: ....ftyp<brand>
  if (
    bytes.byteLength >= 12 &&
    bytes[4] === 0x66 &&
    bytes[5] === 0x74 &&
    bytes[6] === 0x79 &&
    bytes[7] === 0x70
  ) {
    const brand = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]).toLowerCase();
    if (HEIF_BRANDS.has(brand)) return "image/heic";
  }

  return null;
}

function isPrivateIpv4(host: string): boolean {
  const m = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 192 && b === 168) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  return false;
}

export function isSafeExternalImageUrl(rawUrl: string): boolean {
  try {
    const url = new URL(rawUrl.trim());
    if (url.protocol !== "https:") return false;
    const host = url.hostname.toLowerCase();
    if (!host) return false;
    if (
      host === "localhost" ||
      host === "metadata.google.internal" ||
      host.endsWith(".local") ||
      host.endsWith(".internal")
    ) {
      return false;
    }
    if (host.startsWith("[") && host.endsWith("]")) {
      const inner = host.slice(1, -1);
      if (
        inner === "::1" ||
        inner === "::" ||
        inner.startsWith("fc") ||
        inner.startsWith("fd") ||
        inner.startsWith("fe80:")
      ) {
        return false;
      }
    }
    if (isPrivateIpv4(host)) return false;
    return true;
  } catch {
    return false;
  }
}

export async function readResponseBytesLimited(
  res: Response,
  maxBytes = MAX_OCR_IMAGE_BYTES,
): Promise<Uint8Array> {
  const declaredLen = Number(res.headers.get("content-length") ?? "");
  if (Number.isFinite(declaredLen) && declaredLen > maxBytes) {
    throw new Error("image_too_large");
  }

  if (!res.body) {
    const buf = new Uint8Array(await res.arrayBuffer());
    if (buf.byteLength > maxBytes) throw new Error("image_too_large");
    return buf;
  }

  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new Error("image_too_large");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return merged;
}

export async function fetchSafeExternalImage(
  rawUrl: string,
  opts?: { timeoutMs?: number; maxBytes?: number; fetchImpl?: typeof fetch },
): Promise<{ bytes: Uint8Array; contentType: string }> {
  if (!isSafeExternalImageUrl(rawUrl)) {
    throw new Error("unsupported_media");
  }
  const fetchFn = opts?.fetchImpl ?? fetch;
  const timeoutMs = opts?.timeoutMs ?? DEFAULT_FETCH_TIMEOUT_MS;
  const maxBytes = opts?.maxBytes ?? MAX_OCR_IMAGE_BYTES;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error("fetch_timeout")), timeoutMs);

  try {
    const res = await fetchFn(rawUrl.trim(), {
      method: "GET",
      redirect: "error",
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`media_fetch_http_${res.status}`);
    }
    const headerMime = normalizeMimetype(res.headers.get("content-type"));
    if (headerMime && headerMime !== "application/octet-stream" && !isAllowedOcrMimetype(headerMime)) {
      throw new Error("unsupported_media");
    }
    const bytes = await readResponseBytesLimited(res, maxBytes);
    const detectedMime = detectImageMimeFromBytes(bytes);
    if (!detectedMime) {
      throw new Error("unsupported_media");
    }
    return { bytes, contentType: detectedMime };
  } finally {
    clearTimeout(timer);
  }
}
