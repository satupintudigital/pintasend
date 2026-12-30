import { describe, expect, it } from "vitest";
import {
  buildEmbedTextForEntry,
  computeKbContentHash,
  cosineFloatVsInt8,
  dequantizeInt8,
  normalizeFaqQuery,
  packInt8Base64,
  parseSampleQuestions,
  quantizeInt8,
  unpackInt8Base64,
} from "./faqVector";

describe("faqVector", () => {
  it("quantizes and dequantizes Float -> Int8 with high cosine accuracy", () => {
    const raw = Array.from({ length: 768 }, (_, i) => Math.sin(i * 0.13) * 0.45);
    const { int8, scale } = quantizeInt8(raw);
    expect(int8).toHaveLength(768);
    expect(scale).toBeGreaterThan(0);

    const b64 = packInt8Base64(int8);
    const unpacked = unpackInt8Base64(b64);
    expect(Array.from(unpacked)).toEqual(Array.from(int8));

    const dq = dequantizeInt8(unpacked, scale);
    const cosDirect = cosineFloatVsInt8(raw, unpacked);
    expect(cosDirect).toBeGreaterThan(0.999);
    // Max absolute error <= half step
    let maxErr = 0;
    for (let i = 0; i < raw.length; i++) {
      maxErr = Math.max(maxErr, Math.abs(raw[i] - dq[i]));
    }
    expect(maxErr).toBeLessThanOrEqual(scale);
  });

  it("handles zero vector safely without NaN", () => {
    const zero = new Array(16).fill(0);
    const { int8, scale } = quantizeInt8(zero);
    expect(scale).toBe(1);
    expect(cosineFloatVsInt8(zero, int8)).toBe(0);
  });

  it("normalizes Indonesian FAQ queries and parses sampleQuestions", () => {
    expect(normalizeFaqQuery("  Berapa Biaya UKT, Kak?!  ")).toBe("berapa biaya ukt kak");
    expect(
      parseSampleQuestions("ukt ti berapa\n\n  spp informatika \n\r\n   x "),
    ).toEqual(["ukt ti berapa", "spp informatika"]);
  });

  it("builds rich embed text and deterministic SHA-256 content hash", async () => {
    const text = buildEmbedTextForEntry({
      title: "Biaya UKT",
      category: "Keuangan",
      keywords: "ukt,spp,bayar",
      sampleQuestions: "berapa ukt\ninfo spp",
      content: "Biaya UKT mulai Rp 3.500.000 per semester.",
    });
    expect(text).toContain("Variasi pertanyaan:");
    expect(text).toContain("- berapa ukt");
    const h1 = await computeKbContentHash(text, "gemini-embedding-2");
    const h2 = await computeKbContentHash(text, "gemini-embedding-2");
    const h3 = await computeKbContentHash(text, "gemini-embedding-001");
    expect(h1).toBe(h2);
    expect(h1).not.toBe(h3);
    expect(h1).toHaveLength(64);
  });
});
