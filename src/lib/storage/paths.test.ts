import { describe, expect, it } from "vitest";
import {
  applyKeyPrefix,
  buildCanonicalObjectKey,
  buildMediaProxyUrl,
  isValidObjectKey,
  resolveModuleFromSource,
  stripKeyPrefix,
} from "./paths";

describe("storage canonical paths", () => {
  const fixedNow = new Date("2026-12-15T18:30:00Z"); // 2026-12-16 01:30 WIB -> 2026-12

  describe("buildCanonicalObjectKey", () => {
    it("builds ocr key with sha12, recordId, and inferred extension", () => {
      const key = buildCanonicalObjectKey({
        module: "ocr",
        tenantId: "tenant-01",
        now: fixedNow,
        sha256: "ABCDEF0123456789abcdef0123456789",
        recordId: "rec-999",
        mimeType: "image/png",
      });

      expect(key).toBe("tenants/tenant-01/ocr/2026-12/abcdef012345-rec-999.png");
      expect(isValidObjectKey(key)).toBe(true);
    });

    it("handles ocr heic/heif and missing sha256 fallback", () => {
      const heicKey = buildCanonicalObjectKey({
        module: "ocr",
        tenantId: "t1",
        now: fixedNow,
        sha256: "",
        recordId: "r1",
        mimeType: "image/heic",
      });
      expect(heicKey).toBe("tenants/t1/ocr/2026-12/000000000000-r1.heic");

      const heifKey = buildCanonicalObjectKey({
        module: "ocr",
        tenantId: "t1",
        now: fixedNow,
        sha256: "1234",
        recordId: "r2",
        mimeType: "image/heif",
      });
      expect(heifKey).toBe("tenants/t1/ocr/2026-12/1234-r2.heif");
    });

    it("uses WIB timezone for YYYY-MM boundary", () => {
      // 2026-12-31T17:30:00Z == 2027-01-01T00:30:00+07:00 (WIB)
      const wibNewYear = new Date("2026-12-31T17:30:00Z");
      const key = buildCanonicalObjectKey({
        module: "send",
        tenantId: "t1",
        now: wibNewYear,
        assetId: "01900000-0000-7000-8000-000000000010",
        originalName: "promo.jpg",
        mimeType: "image/jpeg",
      });
      expect(key).toBe(
        "tenants/t1/send/2027-01/01900000-0000-7000-8000-000000000010-promo.jpg",
      );
    });

    it("builds inbox key for whatsapp, livechat, and fallback channels", () => {
      const waKey = buildCanonicalObjectKey({
        module: "inbox",
        tenantId: "t-wa",
        now: fixedNow,
        channelType: "whatsapp_baileys",
        contactName: "Budi Santoso",
        assetId: "01900000-0000-7000-8000-000000000001",
        originalName: "nota.pdf",
        mimeType: "application/pdf",
      });
      expect(waKey).toBe(
        "tenants/t-wa/inbox/whatsapp/Budi-Santoso/2026-12/01900000-0000-7000-8000-000000000001-nota.pdf",
      );

      const lcKey = buildCanonicalObjectKey({
        module: "inbox",
        tenantId: "t-lc",
        now: fixedNow,
        channelType: "webchat",
        contactIdentifier: "visitor-42",
        assetId: "01900000-0000-7000-8000-000000000002",
        mimeType: "image/webp",
        mediaType: "image",
      });
      expect(lcKey).toBe(
        "tenants/t-lc/inbox/livechat/visitor-42/2026-12/01900000-0000-7000-8000-000000000002-gambar.webp",
      );

      const fallbackKey = buildCanonicalObjectKey({
        module: "inbox",
        tenantId: "t-fb",
        now: fixedNow,
        channelType: null,
        contactName: "🔥🔥🔥",
        assetId: "01900000-0000-7000-8000-000000000003",
        mediaType: "audio",
        mimeType: "audio/ogg",
      });
      expect(fallbackKey).toBe(
        "tenants/t-fb/inbox/inbox/kontak/2026-12/01900000-0000-7000-8000-000000000003-audio.ogg",
      );
    });

    it("sanitizes Unicode contact names, strips accents, and caps length to 40", () => {
      const key = buildCanonicalObjectKey({
        module: "inbox",
        tenantId: "t1",
        now: fixedNow,
        channelType: "whatsapp",
        contactName: "José Álvarez — Pelanggan Prioritas Sangat Panjang Sekali Namanya",
        assetId: "asset-1",
        mimeType: "image/jpeg",
      });

      const parts = key.split("/");
      expect(parts[3]).toBe("whatsapp");
      const contactSegment = parts[4];
      expect(contactSegment).toMatch(/^[a-zA-Z0-9_-]+$/);
      expect(contactSegment.startsWith("Jose-Alvarez")).toBe(true);
      expect(contactSegment.length).toBeLessThanOrEqual(40);
    });

    it("strips old UUID prefix, path separators, double extensions, and caps nama to 48", () => {
      const key = buildCanonicalObjectKey({
        module: "attachments",
        tenantId: "t1",
        now: fixedNow,
        assetId: "asset-2",
        originalName:
          "../../01900000-0000-7000-8000-000000000099-Laporan Keuangan Tahunan Perusahaan Cabang Jakarta Utara.pdf.png",
        mimeType: "image/png",
      });

      expect(isValidObjectKey(key)).toBe(true);
      const filename = key.split("/").pop()!;
      expect(filename.startsWith("asset-2-Laporan-Keuangan")).toBe(true);
      expect(filename.endsWith(".png")).toBe(true);
      expect(filename).not.toContain(".pdf.");
      const baseWithoutAssetAndExt = filename
        .slice("asset-2-".length, filename.length - ".png".length);
      expect(baseWithoutAssetAndExt.length).toBeLessThanOrEqual(48);
    });

    it("builds campaign and send keys with appropriate media fallbacks", () => {
      const sendKey = buildCanonicalObjectKey({
        module: "send",
        tenantId: "t1",
        now: fixedNow,
        assetId: "a1",
        mediaType: "video",
        mimeType: "video/mp4",
      });
      expect(sendKey).toBe("tenants/t1/send/2026-12/a1-video.mp4");

      const campaignKey = buildCanonicalObjectKey({
        module: "campaign",
        tenantId: "t1",
        now: fixedNow,
        assetId: "a2",
        originalName: "Brosur Promo.pdf",
        mimeType: "application/pdf",
      });
      expect(campaignKey).toBe("tenants/t1/campaign/2026-12/a2-Brosur-Promo.pdf");
    });

    it("auto-generates UUIDv7 assetId when omitted and sanitizes unsafe tenantId", () => {
      const key = buildCanonicalObjectKey({
        module: "attachments",
        tenantId: "../evil/tenant",
        now: fixedNow,
        mimeType: "application/pdf",
      });
      expect(isValidObjectKey(key)).toBe(true);
      expect(key).toMatch(
        /^tenants\/[a-zA-Z0-9_-]+\/attachments\/2026-12\/[0-9a-f-]{36}-dokumen\.pdf$/,
      );
    });
  });

  describe("isValidObjectKey", () => {
    it("accepts valid canonical and healthcheck keys", () => {
      expect(isValidObjectKey("tenants/t1/send/2026-12/a1-file.jpg")).toBe(true);
      expect(isValidObjectKey("_pintasend_healthcheck/0190.txt")).toBe(true);
    });

    it("rejects traversal, backslashes, leading/trailing/empty slashes, and control chars", () => {
      expect(isValidObjectKey("")).toBe(false);
      expect(isValidObjectKey("../secret.txt")).toBe(false);
      expect(isValidObjectKey("tenants/t1/../../secret.txt")).toBe(false);
      expect(isValidObjectKey("tenants/t1\\file.txt")).toBe(false);
      expect(isValidObjectKey("/tenants/t1/file.txt")).toBe(false);
      expect(isValidObjectKey("tenants/t1/")).toBe(false);
      expect(isValidObjectKey("tenants//t1/file.txt")).toBe(false);
      expect(isValidObjectKey("tenants/./t1/file.txt")).toBe(false);
      expect(isValidObjectKey("tenants/t1/file\x00.txt")).toBe(false);
    });
  });

  describe("applyKeyPrefix and stripKeyPrefix", () => {
    const key = "tenants/t1/send/2026-12/a1-file.jpg";

    it("returns objectKey unchanged when prefix is null, undefined, or blank", () => {
      expect(applyKeyPrefix(null, key)).toBe(key);
      expect(applyKeyPrefix(undefined, key)).toBe(key);
      expect(applyKeyPrefix("   ", key)).toBe(key);
      expect(stripKeyPrefix(null, key)).toBe(key);
    });

    it("applies and strips normalized prefix cleanly", () => {
      const prefixed = applyKeyPrefix("/pintasend-prod/", key);
      expect(prefixed).toBe("pintasend-prod/tenants/t1/send/2026-12/a1-file.jpg");
      expect(stripKeyPrefix("pintasend-prod", prefixed)).toBe(key);
      expect(stripKeyPrefix("/pintasend-prod/", prefixed)).toBe(key);
    });

    it("leaves key unchanged when stripKeyPrefix prefix does not match", () => {
      expect(stripKeyPrefix("other-prefix", key)).toBe(key);
    });

    it("rejects unsafe prefix or key containing traversal", () => {
      expect(() => applyKeyPrefix("../evil", key)).toThrow();
      expect(() => applyKeyPrefix("prod", "../evil")).toThrow();
      expect(() => applyKeyPrefix("prod\\sub", key)).toThrow();
    });
  });

  describe("buildMediaProxyUrl & resolveModuleFromSource", () => {
    it("builds opaque proxy URL", () => {
      expect(buildMediaProxyUrl("01900000-0000-7000-8000-000000000001")).toBe(
        "/api/media/a/01900000-0000-7000-8000-000000000001",
      );
    });

    it("maps MediaAsset source strings to canonical StorageModule", () => {
      expect(resolveModuleFromSource("ocr")).toBe("ocr");
      expect(resolveModuleFromSource("inbox")).toBe("inbox");
      expect(resolveModuleFromSource("inbox_download")).toBe("inbox");
      expect(resolveModuleFromSource("inbox_preview")).toBe("inbox");
      expect(resolveModuleFromSource("attachments")).toBe("attachments");
      expect(resolveModuleFromSource("attachment")).toBe("attachments");
      expect(resolveModuleFromSource("send")).toBe("send");
      expect(resolveModuleFromSource("campaign")).toBe("campaign");
      expect(resolveModuleFromSource("unknown_source")).toBe("attachments");
    });
  });
});
