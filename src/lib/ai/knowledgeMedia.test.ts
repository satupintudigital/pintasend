import { describe, expect, it } from "vitest";
import {
  MAX_AI_REPLY_MEDIA_ITEMS,
  MAX_KB_MEDIA_ITEMS,
  buildKnowledgeMediaAliasMap,
  isAllowedKnowledgeMediaUrl,
  parseKnowledgeMediaJson,
  resolveMediaAliasesAndUrls,
  sanitizeKnowledgeMediaItems,
  selectValidatedMediaItems,
} from "./knowledgeMedia";

describe("knowledgeMedia", () => {
  it("exports expected caps", () => {
    expect(MAX_KB_MEDIA_ITEMS).toBe(5);
    expect(MAX_AI_REPLY_MEDIA_ITEMS).toBe(2);
  });

  describe("isAllowedKnowledgeMediaUrl", () => {
    it("accepts valid https:// URLs and /api/media/ paths", () => {
      expect(isAllowedKnowledgeMediaUrl("https://cdn.example.com/photo.jpg")).toBe(true);
      expect(isAllowedKnowledgeMediaUrl("  https://cdn.example.com/img.png?v=1#top  ")).toBe(true);
      expect(isAllowedKnowledgeMediaUrl("/api/media/a/0195f000-0000-7000-8000-000000000001")).toBe(
        true,
      );
      expect(isAllowedKnowledgeMediaUrl("/api/media/kb/tenant-1/banner.webp")).toBe(true);
    });

    it("rejects disallowed protocols, traversal, whitespace, empty, and overlong URLs", () => {
      expect(isAllowedKnowledgeMediaUrl("")).toBe(false);
      expect(isAllowedKnowledgeMediaUrl("   ")).toBe(false);
      expect(isAllowedKnowledgeMediaUrl("http://cdn.example.com/photo.jpg")).toBe(false);
      expect(isAllowedKnowledgeMediaUrl("javascript:alert(1)")).toBe(false);
      expect(isAllowedKnowledgeMediaUrl("data:image/png;base64,abc")).toBe(false);
      expect(isAllowedKnowledgeMediaUrl("ftp://cdn.example.com/a.png")).toBe(false);
      expect(isAllowedKnowledgeMediaUrl("//cdn.example.com/a.png")).toBe(false);
      expect(isAllowedKnowledgeMediaUrl("/uploads/a.png")).toBe(false);
      expect(isAllowedKnowledgeMediaUrl("/api/media/")).toBe(false);
      expect(isAllowedKnowledgeMediaUrl("/api/media/../secret")).toBe(false);
      expect(isAllowedKnowledgeMediaUrl("/api/media/a\\b.png")).toBe(false);
      expect(isAllowedKnowledgeMediaUrl("/api/media/has space.png")).toBe(false);
      expect(isAllowedKnowledgeMediaUrl("https://")).toBe(false);
      expect(isAllowedKnowledgeMediaUrl("https://example.com/has space.png")).toBe(false);
      expect(
        isAllowedKnowledgeMediaUrl(`https://example.com/${"a".repeat(1000)}`),
      ).toBe(false);
    });
  });

  describe("sanitizeKnowledgeMediaItems", () => {
    it("accepts objects and strings, trims captions, omits empty captions, and rejects invalid URLs", () => {
      const longCaption = `  ${"x".repeat(240)}  `;
      const items = sanitizeKnowledgeMediaItems([
        "  https://cdn.example.com/1.jpg  ",
        { url: "/api/media/a/id-2", caption: "  Kamar Deluxe  " },
        { url: "https://cdn.example.com/3.webp", caption: "   " },
        { url: "https://cdn.example.com/4.png", caption: longCaption },
        { url: "http://insecure.example.com/5.jpg", caption: "Bad" },
        { url: "javascript:alert(1)" },
        "data:image/svg+xml,<svg/>",
        null,
        42,
        {},
      ]);

      expect(items).toEqual([
        { url: "https://cdn.example.com/1.jpg" },
        { url: "/api/media/a/id-2", caption: "Kamar Deluxe" },
        { url: "https://cdn.example.com/3.webp" },
        { url: "https://cdn.example.com/4.png", caption: "x".repeat(200) },
      ]);
    });

    it("deduplicates by trimmed URL and caps at MAX_KB_MEDIA_ITEMS", () => {
      const items = sanitizeKnowledgeMediaItems([
        { url: "https://cdn.example.com/1.jpg", caption: "First" },
        { url: "  https://cdn.example.com/1.jpg  ", caption: "Duplicate" },
        { url: "https://cdn.example.com/2.jpg" },
        { url: "https://cdn.example.com/3.jpg" },
        { url: "https://cdn.example.com/4.jpg" },
        { url: "https://cdn.example.com/5.jpg" },
        { url: "https://cdn.example.com/6.jpg" },
      ]);

      expect(items).toHaveLength(5);
      expect(items[0]).toEqual({ url: "https://cdn.example.com/1.jpg", caption: "First" });
      expect(items[4]).toEqual({ url: "https://cdn.example.com/5.jpg" });
    });

    it("returns empty array for non-array input", () => {
      expect(sanitizeKnowledgeMediaItems(null)).toEqual([]);
      expect(sanitizeKnowledgeMediaItems("https://cdn.example.com/1.jpg")).toEqual([]);
      expect(sanitizeKnowledgeMediaItems({ url: "https://cdn.example.com/1.jpg" })).toEqual([]);
    });
  });

  describe("parseKnowledgeMediaJson", () => {
    it("parses valid JSON and safely handles null, undefined, malformed, and invalid values", () => {
      expect(parseKnowledgeMediaJson(null)).toEqual([]);
      expect(parseKnowledgeMediaJson(undefined)).toEqual([]);
      expect(parseKnowledgeMediaJson("")).toEqual([]);
      expect(parseKnowledgeMediaJson("{bad json")).toEqual([]);
      expect(parseKnowledgeMediaJson('{"url":"https://cdn.example.com/1.jpg"}')).toEqual([]);
      expect(
        parseKnowledgeMediaJson(
          JSON.stringify([
            { url: "/api/media/a/1", caption: "Brosur" },
            { url: "http://invalid.example.com/2.jpg" },
          ]),
        ),
      ).toEqual([{ url: "/api/media/a/1", caption: "Brosur" }]);
    });
  });

  describe("selectValidatedMediaItems", () => {
    const allowedEntries = [
      {
        mediaUrls: [
          { url: "https://cdn.example.com/room-a.jpg" },
          { url: "/api/media/a/pool", caption: "Kolam Renang" },
        ],
      },
      {
        mediaUrls: [
          { url: "https://cdn.example.com/room-a.jpg", caption: "Kamar Tipe A" },
          { url: "https://cdn.example.com/menu.webp", caption: "Daftar Menu" },
          { url: "http://insecure.example.com/bad.jpg", caption: "Ditolak" },
        ],
      },
    ];

    it("keeps only allowlisted URLs, preserves captions, rejects hallucinated URLs, dedupes, and caps at 2", () => {
      const selected = selectValidatedMediaItems(
        [
          "https://evil.example.com/hallucinated.jpg",
          "http://insecure.example.com/bad.jpg",
          null,
          123,
          "  /api/media/a/pool  ",
          "/api/media/a/pool",
          "https://cdn.example.com/room-a.jpg",
          "https://cdn.example.com/menu.webp",
        ],
        allowedEntries,
      );

      expect(selected).toEqual([
        { url: "/api/media/a/pool", caption: "Kolam Renang" },
        { url: "https://cdn.example.com/room-a.jpg", caption: "Kamar Tipe A" },
      ]);
    });

    it("respects custom maxItems and non-array llmUrls", () => {
      expect(selectValidatedMediaItems("https://cdn.example.com/menu.webp", allowedEntries)).toEqual(
        [],
      );
      expect(selectValidatedMediaItems(["/api/media/a/pool"], allowedEntries, 0)).toEqual([]);
      expect(
        selectValidatedMediaItems(
          [
            "/api/media/a/pool",
            "https://cdn.example.com/room-a.jpg",
            "https://cdn.example.com/menu.webp",
          ],
          allowedEntries,
          3,
        ),
      ).toHaveLength(3);
    });
  });

  describe("media aliases (M1, M2)", () => {
    const entries = [
      {
        title: "Promo Ulang Tahun",
        mediaUrls: [
          { url: "https://pintasend.id/api/media/kb/t1/birthday.jpg", caption: "Paket Birthday" },
          { url: "https://pintasend.id/api/media/kb/t1/shared.jpg" },
        ],
      },
      {
        title: "Paket Meeting",
        mediaUrls: [
          { url: "https://pintasend.id/api/media/kb/t1/shared.jpg", caption: "Ruang Meeting" },
          { url: "https://pintasend.id/api/media/kb/t1/ballroom.jpg", caption: "Ayani Ballroom" },
        ],
      },
    ];

    it("builds compact prompt lines without full URLs and deduplicates shared URLs", () => {
      const map = buildKnowledgeMediaAliasMap(entries);
      expect(map.aliases).toHaveLength(3);
      expect(map.promptLines).toEqual([
        "- M1: Promo Ulang Tahun | Paket Birthday",
        "- M2: Promo Ulang Tahun",
        "- M3: Paket Meeting | Ayani Ballroom",
      ]);
      expect(map.promptLines.join("\n")).not.toContain("https://");
    });

    it("resolves short aliases case-insensitively, supports full URLs, ignores invalid items, and caps maxItems", () => {
      const map = buildKnowledgeMediaAliasMap(entries);
      const selected = resolveMediaAliasesAndUrls(
        ["M99", "m1", "https://evil.example.com/x.jpg", "https://pintasend.id/api/media/kb/t1/ballroom.jpg", "M2"],
        map.aliasToUrl,
        entries,
        2,
      );
      expect(selected).toEqual([
        { url: "https://pintasend.id/api/media/kb/t1/birthday.jpg", caption: "Paket Birthday" },
        { url: "https://pintasend.id/api/media/kb/t1/ballroom.jpg", caption: "Ayani Ballroom" },
      ]);
    });

    it("returns empty array when maxItems is 0 or selection is not an array", () => {
      const map = buildKnowledgeMediaAliasMap(entries);
      expect(resolveMediaAliasesAndUrls(["M1"], map.aliasToUrl, entries, 0)).toEqual([]);
      expect(resolveMediaAliasesAndUrls("M1", map.aliasToUrl, entries, 2)).toEqual([]);
    });
  });
});
