import { parseAlbumMedia, type AlbumMediaItem } from "@/lib/inbox/album";

export const CAMPAIGN_MEDIA_TYPES = ["image", "video", "audio", "document"] as const;

export type CampaignMediaMode =
  | { mode: "none" }
  | { mode: "single"; mediaType: string; mediaUrl: string; filename: string | null }
  | { mode: "album"; items: AlbumMediaItem[] };

export type ResolveCampaignMediaResult =
  | { ok: true; value: CampaignMediaMode }
  | { ok: false; error: string };

/** Tentukan mode media campaign: album (mediaItems) menang atas media tunggal. */
export function resolveCampaignMedia(input: {
  mediaType?: unknown;
  mediaUrl?: unknown;
  filename?: unknown;
  mediaItems?: unknown;
}): ResolveCampaignMediaResult {
  if (input.mediaItems !== undefined) {
    const parsed = parseAlbumMedia(input.mediaItems);
    if (!parsed.ok) return { ok: false, error: parsed.error };
    return { ok: true, value: { mode: "album", items: parsed.media } };
  }
  if (input.mediaType !== undefined || input.mediaUrl !== undefined) {
    if (!CAMPAIGN_MEDIA_TYPES.includes(input.mediaType as (typeof CAMPAIGN_MEDIA_TYPES)[number])) {
      return { ok: false, error: '"mediaType" harus image|video|audio|document' };
    }
    const mediaUrl = typeof input.mediaUrl === "string" ? input.mediaUrl.trim() : "";
    if (!/^https?:\/\//i.test(mediaUrl)) {
      return { ok: false, error: '"mediaUrl" wajib URL http(s) yang dapat diakses publik' };
    }
    const filename =
      typeof input.filename === "string" && input.filename.trim()
        ? input.filename.trim().slice(0, 200)
        : null;
    return {
      ok: true,
      value: { mode: "single", mediaType: input.mediaType as string, mediaUrl, filename },
    };
  }
  return { ok: true, value: { mode: "none" } };
}
