import { describe, expect, it } from "vitest";
import { getOcrPreset, listOcrPresets, OCR_BUSINESS_PRESETS } from "./presets";

describe("ocr presets", () => {
  it("exposes all built-in business presets with valid field keys and reply templates", () => {
    const presets = listOcrPresets();
    expect(presets.map((p) => p.key)).toEqual([
      "kampus_ukt",
      "toko_transfer",
      "klinik_resep",
      "dokumen_umum",
    ]);
    for (const p of presets) {
      expect(p.fields.length).toBeGreaterThan(0);
      expect(p.fields.length).toBeLessThanOrEqual(15);
      const keys = new Set(p.fields.map((f) => f.key));
      expect(keys.size).toBe(p.fields.length);
      if (p.referenceFieldKey) expect(keys.has(p.referenceFieldKey)).toBe(true);
      expect(p.replyTemplates.valid.length).toBeGreaterThan(0);
      expect(p.replyTemplates.needsReview.length).toBeGreaterThan(0);
      expect(p.replyTemplates.duplicate.length).toBeGreaterThan(0);
      expect(p.replyTemplates.nonDocument.length).toBeGreaterThan(0);
      expect(p.replyTemplates.failed.length).toBeGreaterThan(0);
    }
  });

  it("falls back to dokumen_umum for custom preset", () => {
    expect(OCR_BUSINESS_PRESETS).toContain("custom");
    expect(getOcrPreset("custom").key).toBe("dokumen_umum");
  });
});
