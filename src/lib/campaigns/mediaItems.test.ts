import { describe, expect, it } from "vitest";
import { resolveCampaignMedia } from "./mediaItems";

const img = { type: "image", url: "https://example.com/a.jpg", mimetype: "image/jpeg" };
const vid = { type: "video", url: "https://example.com/b.mp4", mimetype: "video/mp4" };

describe("resolveCampaignMedia", () => {
  it("tanpa media → mode none", () => {
    expect(resolveCampaignMedia({})).toEqual({ ok: true, value: { mode: "none" } });
  });

  it("media tunggal tetap didukung", () => {
    expect(
      resolveCampaignMedia({ mediaType: "image", mediaUrl: "https://example.com/a.jpg", filename: "a.jpg" }),
    ).toEqual({
      ok: true,
      value: { mode: "single", mediaType: "image", mediaUrl: "https://example.com/a.jpg", filename: "a.jpg" },
    });
  });

  it("media tunggal invalid → pesan lama", () => {
    expect(resolveCampaignMedia({ mediaType: "pdf", mediaUrl: "https://example.com/a.pdf" })).toEqual({
      ok: false,
      error: '"mediaType" harus image|video|audio|document',
    });
    expect(resolveCampaignMedia({ mediaType: "image", mediaUrl: "file://a.jpg" })).toEqual({
      ok: false,
      error: '"mediaUrl" wajib URL http(s) yang dapat diakses publik',
    });
  });

  it("album valid → mode album", () => {
    expect(resolveCampaignMedia({ mediaItems: [img, vid] })).toEqual({
      ok: true,
      value: { mode: "album", items: [img, vid] },
    });
  });

  it("album menang atas mediaType/mediaUrl", () => {
    const res = resolveCampaignMedia({
      mediaType: "image",
      mediaUrl: "https://example.com/old.jpg",
      mediaItems: [img, vid],
    });
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.value.mode).toBe("album");
  });

  it("album invalid → error dari parseAlbumMedia", () => {
    expect(resolveCampaignMedia({ mediaItems: [img] })).toEqual({
      ok: false,
      error: "Album harus berisi 2–10 media.",
    });
  });
});
