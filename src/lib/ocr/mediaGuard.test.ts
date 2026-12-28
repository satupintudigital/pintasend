import { describe, expect, it, vi } from "vitest";
import {
  detectImageMimeFromBytes,
  fetchSafeExternalImage,
  isAllowedOcrMimetype,
  isSafeExternalImageUrl,
  MAX_OCR_IMAGE_BYTES,
} from "./mediaGuard";

const JPEG_BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
const WEBP_BYTES = new Uint8Array([
  0x52, 0x49, 0x46, 0x46, 0x20, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
]);
const HEIC_BYTES = new Uint8Array([
  0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63,
]);
const PDF_BYTES = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d]);
const SVG_BYTES = new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'></svg>");

describe("mediaGuard", () => {
  it("allows only raster image mimetypes", () => {
    expect(isAllowedOcrMimetype("image/jpeg")).toBe(true);
    expect(isAllowedOcrMimetype("image/png; charset=binary")).toBe(true);
    expect(isAllowedOcrMimetype("image/webp")).toBe(true);
    expect(isAllowedOcrMimetype("image/heic")).toBe(true);
    expect(isAllowedOcrMimetype("image/svg+xml")).toBe(false);
    expect(isAllowedOcrMimetype("application/pdf")).toBe(false);
    expect(isAllowedOcrMimetype("text/html")).toBe(false);
  });

  it("detects magic bytes accurately and rejects PDF/SVG", () => {
    expect(detectImageMimeFromBytes(JPEG_BYTES)).toBe("image/jpeg");
    expect(detectImageMimeFromBytes(PNG_BYTES)).toBe("image/png");
    expect(detectImageMimeFromBytes(WEBP_BYTES)).toBe("image/webp");
    expect(detectImageMimeFromBytes(HEIC_BYTES)).toBe("image/heic");
    expect(detectImageMimeFromBytes(PDF_BYTES)).toBeNull();
    expect(detectImageMimeFromBytes(SVG_BYTES)).toBeNull();
  });

  it("blocks unsafe SSRF URLs", () => {
    expect(isSafeExternalImageUrl("https://cdn.example.com/bukti.jpg")).toBe(true);
    expect(isSafeExternalImageUrl("http://cdn.example.com/bukti.jpg")).toBe(false);
    expect(isSafeExternalImageUrl("https://localhost/a.png")).toBe(false);
    expect(isSafeExternalImageUrl("https://127.0.0.1/a.png")).toBe(false);
    expect(isSafeExternalImageUrl("https://10.0.0.5/a.png")).toBe(false);
    expect(isSafeExternalImageUrl("https://192.168.1.1/a.png")).toBe(false);
    expect(isSafeExternalImageUrl("https://172.16.0.1/a.png")).toBe(false);
    expect(isSafeExternalImageUrl("https://169.254.169.254/latest/meta-data")).toBe(false);
    expect(isSafeExternalImageUrl("https://metadata.google.internal/a")).toBe(false);
    expect(isSafeExternalImageUrl("https://[::1]/a.png")).toBe(false);
    expect(isSafeExternalImageUrl("https://[::ffff:127.0.0.1]/a.png")).toBe(false);
    expect(isSafeExternalImageUrl("https://[::ffff:169.254.169.254]/latest/meta-data")).toBe(false);
    expect(isSafeExternalImageUrl("https://100.64.0.1/a.png")).toBe(false);
    expect(isSafeExternalImageUrl("https://224.0.0.1/a.png")).toBe(false);
    expect(isSafeExternalImageUrl("https://user:pass@cdn.example.com/a.png")).toBe(false);
    expect(isSafeExternalImageUrl("https://cdn.example.com/ok.png")).toBe(true);
  });

  it("rejects spoofed content-type or oversized response", async () => {
    const fetchPdf = vi.fn(async () => new Response(PDF_BYTES, { headers: { "content-type": "image/jpeg" } }));
    await expect(fetchSafeExternalImage("https://cdn.example.com/x.jpg", { fetchImpl: fetchPdf }))
      .rejects.toThrow("unsupported_media");

    const fetchSvg = vi.fn(async () => new Response(SVG_BYTES, { headers: { "content-type": "image/svg+xml" } }));
    await expect(fetchSafeExternalImage("https://cdn.example.com/x.svg", { fetchImpl: fetchSvg }))
      .rejects.toThrow("unsupported_media");

    const fetchHuge = vi.fn(async () => new Response(new Uint8Array(MAX_OCR_IMAGE_BYTES + 10), { headers: { "content-type": "image/png" } }));
    await expect(fetchSafeExternalImage("https://cdn.example.com/big.png", { fetchImpl: fetchHuge }))
      .rejects.toThrow("image_too_large");

    const fetchOk = vi.fn(async () => new Response(PNG_BYTES, { headers: { "content-type": "image/png" } }));
    const res = await fetchSafeExternalImage("https://cdn.example.com/ok.png", { fetchImpl: fetchOk });
    expect(res.contentType).toBe("image/png");
    expect(res.bytes.byteLength).toBe(PNG_BYTES.byteLength);
    expect(fetchOk).toHaveBeenCalledWith("https://cdn.example.com/ok.png", expect.objectContaining({ redirect: "error" }));
  });
});
