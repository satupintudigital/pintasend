import { describe, expect, it } from "vitest";
import { parseAlbumMedia } from "./album";

const img = { type: "image", url: "https://example.com/a.jpg", mimetype: "image/jpeg", filename: "a.jpg" };
const vid = { type: "video", url: "https://example.com/b.mp4", mimetype: "video/mp4" };

describe("parseAlbumMedia", () => {
  it("menerima 2 media image/video", () => {
    const res = parseAlbumMedia([img, vid]);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.media).toHaveLength(2);
      expect(res.media[0]).toEqual({ type: "image", url: "https://example.com/a.jpg", mimetype: "image/jpeg", filename: "a.jpg" });
      expect(res.media[1]).toEqual({ type: "video", url: "https://example.com/b.mp4", mimetype: "video/mp4" });
    }
  });

  it("menolak kurang dari 2 media", () => {
    expect(parseAlbumMedia([img])).toEqual({ ok: false, error: "Album harus berisi 2–10 media." });
    expect(parseAlbumMedia([])).toEqual({ ok: false, error: "Album harus berisi 2–10 media." });
  });

  it("menolak lebih dari 10 media", () => {
    const many = Array.from({ length: 11 }, () => img);
    expect(parseAlbumMedia(many)).toEqual({ ok: false, error: "Album harus berisi 2–10 media." });
  });

  it("menolak bukan array", () => {
    expect(parseAlbumMedia(undefined).ok).toBe(false);
    expect(parseAlbumMedia("x").ok).toBe(false);
  });

  it("menolak type selain image/video dengan nomor item", () => {
    const res = parseAlbumMedia([img, { type: "document", url: "https://example.com/c.pdf" }]);
    expect(res).toEqual({ ok: false, error: "Media ke-2 tidak valid: type harus image atau video." });
  });

  it("menolak url non-http", () => {
    const res = parseAlbumMedia([img, { type: "image", url: "ftp://example.com/a.jpg" }]);
    expect(res).toEqual({ ok: false, error: "Media ke-2 tidak valid: URL wajib http/https." });
  });

  it("menolak item bukan objek", () => {
    const res = parseAlbumMedia([img, null]);
    expect(res).toEqual({ ok: false, error: "Media ke-2 tidak valid: harus objek." });
  });

  it("memangkas spasi url dan field opsional kosong", () => {
    const res = parseAlbumMedia([
      { type: "image", url: "  https://example.com/a.jpg  ", mimetype: " ", filename: "" },
      vid,
    ]);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.media[0]).toEqual({ type: "image", url: "https://example.com/a.jpg" });
    }
  });
});
