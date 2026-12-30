import { describe, it, expect } from "vitest";
import {
  extractAttribution,
  parseAttributionJson,
  attributionBadgeText,
  attributionSourceLabel,
} from "./attribution";

describe("extractAttribution", () => {
  it("mengambil CTWA dari metadata.adReferral", () => {
    const attr = extractAttribution({
      body: "Saya tertarik dengan promonya",
      metadata: {
        adReferral: {
          sourceId: "ad-123",
          headline: "Promo Akhir Tahun",
          clickId: "click-9",
          sourceUrl: "https://fb.example.com/ad",
        },
      },
    });
    expect(attr).toMatchObject({
      source: "ctwa",
      label: "Promo Akhir Tahun",
      adId: "ad-123",
      clickId: "click-9",
      sourceUrl: "https://fb.example.com/ad",
    });
    expect(attr?.capturedAt).toBeTruthy();
  });

  it("mengambil CTWA dari adReferral di root metadata", () => {
    const attr = extractAttribution({
      metadata: { sourceId: "ad-2", sourceUrl: "https://contoh.id/x", conversionSource: "ctwa" },
    });
    expect(attr?.source).toBe("ctwa");
    expect(attr?.label).toBe("https://contoh.id/x");
  });

  it("mengambil UTM dari link di pesan pertama", () => {
    const attr = extractAttribution({
      body: "Halo, saya klik https://toko.id/produk?utm_source=instagram&utm_campaign=promo_12_12&utm_medium=social",
    });
    expect(attr).toMatchObject({
      source: "utm",
      label: "promo_12_12",
      utmSource: "instagram",
      utmMedium: "social",
      utmCampaign: "promo_12_12",
    });
  });

  it("mengembalikan null bila tidak ada sinyal atribusi", () => {
    expect(extractAttribution({ body: "Halo kak" })).toBeNull();
    expect(extractAttribution({ body: "Cek https://toko.id/produk" })).toBeNull();
    expect(extractAttribution({ body: "Halo", metadata: {} })).toBeNull();
  });
});

describe("parseAttributionJson & label", () => {
  it("mengurai JSON atribusi valid dan mengabaikan {} / invalid", () => {
    const parsed = parseAttributionJson(
      JSON.stringify({ source: "ctwa", label: "Iklan A", capturedAt: "2026-12-22T00:00:00.000Z" }),
    );
    expect(parsed?.source).toBe("ctwa");
    expect(parseAttributionJson("{}")).toBeNull();
    expect(parseAttributionJson("")).toBeNull();
    expect(parseAttributionJson("bukan json")).toBeNull();
    expect(parseAttributionJson(null)).toBeNull();
  });

  it("menyusun label badge & sumber", () => {
    const ctwa = { source: "ctwa" as const, label: "Iklan A", capturedAt: "x" };
    const utm = { source: "utm" as const, label: "promo_12_12", capturedAt: "x" };
    expect(attributionBadgeText(ctwa)).toBe("Iklan CTWA");
    expect(attributionBadgeText(utm)).toBe("UTM: promo_12_12");
    expect(attributionSourceLabel("ctwa")).toBe("Iklan CTWA");
    expect(attributionSourceLabel("utm")).toBe("UTM");
    expect(attributionSourceLabel("direct")).toBe("Langsung");
  });
});
