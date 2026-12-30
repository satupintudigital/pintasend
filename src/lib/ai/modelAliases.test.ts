import { describe, expect, it } from "vitest";
import {
  isWithinFirstPaidPromo,
  normalizeAiWeight,
  normalizeUsageWeight,
  resolveEffectiveAiWeight,
  resolveMaskedModel,
  sanitizeAiErrorForTenant,
  type LlmModelMapping,
} from "./modelAliases";

const sampleMappings: LlmModelMapping[] = [
  {
    id: "1",
    provider: "google",
    realModel: "gemini-3.5-flash-lite",
    displayName: "Basic LLM",
    inputCostPer1MUsd: 0.075,
    outputCostPer1MUsd: 0.3,
    realInputCostPer1MUsd: 0.075,
    realOutputCostPer1MUsd: 0.3,
    isDefault: true,
    baseUrl: null,
    apiKeyEnv: null,
    isActive: true,
    createdAt: "",
    updatedAt: "",
  },
];

describe("modelAliases", () => {
  it("masks known realModel to configured displayName and rates", () => {
    const res = resolveMaskedModel("gemini-3.5-flash-lite", sampleMappings);
    expect(res.displayName).toBe("Basic LLM");
    expect(res.inputCostPer1MUsd).toBe(0.075);
    expect(res.outputCostPer1MUsd).toBe(0.3);
  });

  it("never leaks unmapped real model names to tenants", () => {
    const res = resolveMaskedModel("gpt-5-secret-preview", sampleMappings);
    expect(res.displayName).toBe("Basic LLM");
  });

  it("sanitizes provider and model names from tenant-facing error messages", () => {
    const sanitized = sanitizeAiErrorForTenant(
      "Gemini API error (503): gemini-3.5-flash-lite unavailable; openai gpt-4o-mini anthropic claude-3-5-sonnet deepseek-chat groq failed",
    );
    expect(sanitized).not.toMatch(/gemini|openai|anthropic|claude|deepseek|groq|gpt-/i);
    expect(sanitized).toContain("Layanan AI error (503)");
  });
});

describe("decimal aiWeight & first-paid promo", () => {
  it("normalizes decimal aiWeight up to 2 decimals and clamps bounds", () => {
    expect(normalizeAiWeight(1.5)).toBe(1.5);
    expect(normalizeAiWeight("0.25")).toBe(0.25);
    expect(normalizeAiWeight(1.567)).toBe(1.57);
    expect(normalizeAiWeight(0.001)).toBe(0.01);
    expect(normalizeAiWeight(99)).toBe(50);
    expect(normalizeAiWeight(0)).toBe(1);
    expect(normalizeAiWeight(Number.NaN)).toBe(1);
  });

  it("normalizes recorded usage weight preserving 0 and decimals", () => {
    expect(normalizeUsageWeight(0)).toBe(0);
    expect(normalizeUsageWeight(1.5)).toBe(1.5);
    expect(normalizeUsageWeight("2.754")).toBe(2.75);
    expect(normalizeUsageWeight(-1)).toBe(1);
  });

  it("checks first 30 days since firstPaidAt accurately", () => {
    const now = new Date("2026-12-30T00:00:00.000Z");
    expect(isWithinFirstPaidPromo(null, now)).toBe(false);
    expect(isWithinFirstPaidPromo("2026-12-15T00:00:00.000Z", now)).toBe(true);
    expect(isWithinFirstPaidPromo("2026-12-01T00:00:00.000Z", now)).toBe(true);
    expect(isWithinFirstPaidPromo("2026-11-30T00:00:00.000Z", now)).toBe(false);
    expect(isWithinFirstPaidPromo("2027-01-05T00:00:00.000Z", now)).toBe(false);
  });

  it("discounts Medium LLM to 1x only during first 30 paid days", () => {
    const now = new Date("2026-12-30T00:00:00.000Z");
    const day10 = "2026-12-20T00:00:00.000Z";
    const day35 = "2026-11-25T00:00:00.000Z";

    expect(
      resolveEffectiveAiWeight({
        baseWeight: 1.5,
        displayName: "Medium LLM",
        firstPaidAt: day10,
        now,
      }),
    ).toBe(1);

    expect(
      resolveEffectiveAiWeight({
        baseWeight: 1.5,
        displayName: "Medium LLM",
        firstPaidAt: day35,
        now,
      }),
    ).toBe(1.5);

    // Demo / unpaid tenant does NOT receive the paid promo discount
    expect(
      resolveEffectiveAiWeight({
        baseWeight: 1.5,
        displayName: "Medium LLM",
        firstPaidAt: null,
        now,
      }),
    ).toBe(1.5);

    // Pro/higher tiers are NOT discounted by Medium promo
    expect(
      resolveEffectiveAiWeight({
        baseWeight: 6,
        displayName: "Pro LLM",
        firstPaidAt: day10,
        now,
      }),
    ).toBe(6);

    // Basic stays at its base weight (supports decimal like 0.5)
    expect(
      resolveEffectiveAiWeight({
        baseWeight: 0.5,
        displayName: "Basic LLM",
        firstPaidAt: day10,
        now,
      }),
    ).toBe(0.5);
  });
});
