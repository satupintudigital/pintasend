import { describe, it, expect } from "vitest";
import {
  ADDON_KEYS,
  CAMPAIGN_ADDON_KEY,
  DEMO_OCR_DAILY_QUOTA,
  DEMO_OCR_OVERFLOW_AI_WEIGHT,
  DEMO_OCR_PERIOD_PREFIX,
  DEMO_OCR_TIER,
  demoOcrPeriodKey,
  isGrantableAddonKey,
  KNOWN_ADDON_KEYS,
  OCR_BASIC_ADDON_KEY,
  OCR_SMART_ADDON_KEY,
  OCR_STANDARD_ADDON_KEY,
  OCR_TIER_PRIORITY,
  OCR_TIER_QUOTAS,
  RANDOM_DELAY_ADDON_KEY,
  REMOVE_WATERMARK_ADDON_KEY,
} from "./addonKeys";

describe("addonKeys — single source", () => {
  it("konstanta per-key sesuai whitelist", () => {
    expect(RANDOM_DELAY_ADDON_KEY).toBe("random_delay");
    expect(REMOVE_WATERMARK_ADDON_KEY).toBe("remove_watermark");
    expect(CAMPAIGN_ADDON_KEY).toBe("campaign");
    expect(OCR_BASIC_ADDON_KEY).toBe("ocr_basic");
    expect(OCR_STANDARD_ADDON_KEY).toBe("ocr_standard");
    expect(OCR_SMART_ADDON_KEY).toBe("ocr_smart");
  });

  it("ADDON_KEYS = subset KNOWN_ADDON_KEYS, tanpa duplikat", () => {
    expect(ADDON_KEYS).toEqual([
      "random_delay",
      "remove_watermark",
      "campaign",
      "extra_storage_5gb",
      "extra_storage_10gb",
      "extra_ai_500",
      "extra_faq_50",
      "ai_chat_assistant",
      "ocr_basic",
      "ocr_standard",
      "ocr_smart",
      "byok",
    ]);
    expect(new Set(ADDON_KEYS).size).toBe(ADDON_KEYS.length);
    for (const k of ADDON_KEYS) {
      expect(KNOWN_ADDON_KEYS).toContain(k);
    }
    expect(KNOWN_ADDON_KEYS).toContain(CAMPAIGN_ADDON_KEY);
  });

  it("isGrantableAddonKey menerima whitelist termasuk campaign, OCR, dan byok", () => {
    expect(isGrantableAddonKey("random_delay")).toBe(true);
    expect(isGrantableAddonKey("remove_watermark")).toBe(true);
    expect(isGrantableAddonKey("campaign")).toBe(true);
    expect(isGrantableAddonKey("extra_storage_5gb")).toBe(true);
    expect(isGrantableAddonKey("extra_storage_10gb")).toBe(true);
    expect(isGrantableAddonKey("extra_ai_500")).toBe(true);
    expect(isGrantableAddonKey("extra_faq_50")).toBe(true);
    expect(isGrantableAddonKey("ai_chat_assistant")).toBe(true);
    expect(isGrantableAddonKey("ocr_basic")).toBe(true);
    expect(isGrantableAddonKey("ocr_standard")).toBe(true);
    expect(isGrantableAddonKey("ocr_smart")).toBe(true);
    expect(isGrantableAddonKey("byok")).toBe(true);
    expect(isGrantableAddonKey("hack_key")).toBe(false);
    expect(isGrantableAddonKey("")).toBe(false);
  });

  it("konstanta tier dan overflow OCR Demo sesuai spec", () => {
    expect(OCR_TIER_PRIORITY).toEqual(["smart", "standard", "basic"]);
    expect(OCR_TIER_QUOTAS).toEqual({
      basic: 1000,
      standard: 500,
      smart: 1000,
    });
    expect(DEMO_OCR_TIER).toBe("basic");
    expect(DEMO_OCR_DAILY_QUOTA).toBe(10);
    expect(DEMO_OCR_OVERFLOW_AI_WEIGHT).toBe(2);
    expect(DEMO_OCR_PERIOD_PREFIX).toBe("trial:");
    expect(demoOcrPeriodKey("2026-12-28")).toBe("trial:2026-12-28");
  });
});
