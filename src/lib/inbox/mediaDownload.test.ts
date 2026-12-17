import { describe, expect, it } from "vitest";
import {
  buildServerDownloadUrl,
  buildStructuredFolderPath,
  buildStructuredMediaFilename,
  inferMediaExtension,
} from "./mediaDownload";

describe("mediaDownload structured naming", () => {
  it("builds a clean structured filename and strips uuidv7 prefix", () => {
    const filename = buildStructuredMediaFilename({
      url: "https://pintasend.satupintudigital.co.id/api/media/t1/inbox/01948a12-7c00-7000-8000-0123456789ab-bukti-transfer.jpg",
      channelType: "whatsapp_baileys",
      contactName: "Mhd Iqbal Syahputra",
      createdAt: "2026-12-17T08:30:45.000Z",
      originalName: "01948a12-7c00-7000-8000-0123456789ab-bukti-transfer.jpg",
      mimetype: "image/jpeg",
      mediaType: "image",
    });

    expect(filename).toMatch(/^PintaSend_WhatsApp_Mhd-Iqbal-Syahputra_\d{8}-\d{6}_bukti-transfer\.jpg$/);
    expect(filename).not.toContain("01948a12");
  });

  it("infers extension from mimetype when proxy URL has no extension", () => {
    const ext = inferMediaExtension(
      "Invoice Desember",
      "application/pdf",
      "document",
      "/api/inbox/conversations/c1/messages/m1/media",
    );
    expect(ext).toBe("pdf");
  });

  it("builds hierarchical folder segments for structured user storage", () => {
    const pathInfo = buildStructuredFolderPath({
      url: "/api/inbox/conversations/c1/messages/m1/media",
      channelType: "livechat_web",
      contactName: "Budi / PT Maju: Jaya?",
      createdAt: "2026-12-17T08:30:45.000Z",
      mimetype: "image/png",
      mediaType: "image",
    });

    expect(pathInfo.segments[0]).toBe("PintaSend");
    expect(pathInfo.segments[1]).toBe("Livechat");
    expect(pathInfo.segments[2]).toBe("Budi-PT-Maju-Jaya");
    expect(pathInfo.segments[3]).toMatch(/^\d{4}-\d{2}$/);
    expect(pathInfo.leafFilename).toMatch(/^\d{8}-\d{6}_gambar\.png$/);
    expect(pathInfo.displayPath).toBe(`${pathInfo.segments.join("/")}/${pathInfo.leafFilename}`);
  });

  it("adds download=1 and filename to internal /api/ URLs", () => {
    const out = buildServerDownloadUrl(
      "/api/inbox/conversations/c1/messages/m1/media",
      "PintaSend_WhatsApp_Ani_20261217-120000_gambar.jpg",
    );
    expect(out).toContain("download=1");
    expect(out).toContain("filename=PintaSend_WhatsApp_Ani_20261217-120000_gambar.jpg");
  });
});
