export const ALBUM_MIN_ITEMS = 2;
export const ALBUM_MAX_ITEMS = 10;

export interface AlbumMediaItem {
  type: "image" | "video";
  url: string;
  mimetype?: string;
  filename?: string;
}

export type ParseAlbumResult =
  | { ok: true; media: AlbumMediaItem[] }
  | { ok: false; error: string };

/** Validasi daftar media album WhatsApp (2–10 image/video, URL http/https). */
export function parseAlbumMedia(raw: unknown): ParseAlbumResult {
  if (!Array.isArray(raw) || raw.length < ALBUM_MIN_ITEMS || raw.length > ALBUM_MAX_ITEMS) {
    return { ok: false, error: "Album harus berisi 2–10 media." };
  }
  const media: AlbumMediaItem[] = [];
  for (let i = 0; i < raw.length; i++) {
    const n = i + 1;
    const item = raw[i];
    if (!item || typeof item !== "object") {
      return { ok: false, error: `Media ke-${n} tidak valid: harus objek.` };
    }
    const rec = item as Record<string, unknown>;
    if (rec.type !== "image" && rec.type !== "video") {
      return { ok: false, error: `Media ke-${n} tidak valid: type harus image atau video.` };
    }
    const url = typeof rec.url === "string" ? rec.url.trim() : "";
    if (!/^https?:\/\//i.test(url)) {
      return { ok: false, error: `Media ke-${n} tidak valid: URL wajib http/https.` };
    }
    const mimetype =
      typeof rec.mimetype === "string" && rec.mimetype.trim() ? rec.mimetype.trim() : undefined;
    const filename =
      typeof rec.filename === "string" && rec.filename.trim() ? rec.filename.trim() : undefined;
    media.push({
      type: rec.type,
      url,
      ...(mimetype ? { mimetype } : {}),
      ...(filename ? { filename } : {}),
    });
  }
  return { ok: true, media };
}
