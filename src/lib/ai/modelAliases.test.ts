import { describe, expect, it } from "vitest";
import { resolveMaskedModel, sanitizeAiErrorForTenant, type LlmModelMapping } from "./modelAliases";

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
