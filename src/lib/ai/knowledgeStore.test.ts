import { describe, expect, it } from "vitest";
import { estimateAiTokenCost } from "./knowledgeStore";

describe("estimateAiTokenCost", () => {
  it("calculates USD and IDR billing estimates for flash-lite model", () => {
    // 1M input ($0.075) + 1M output ($0.30) = $0.375 -> Rp 6000
    const res = estimateAiTokenCost("gemini-3.5-flash-lite", 1_000_000, 1_000_000);
    expect(res.estimatedCostUsd).toBe(0.375);
    expect(res.estimatedCostIdr).toBe(6000);
  });

  it("handles zero or negative token counts safely", () => {
    const res = estimateAiTokenCost("gemini-3.5-flash-lite", -10, 0);
    expect(res.estimatedCostUsd).toBe(0);
    expect(res.estimatedCostIdr).toBe(0);
  });

  it("applies custom markupPercent, usdToIdrRate, and rate overrides", () => {
    // 1M input ($0.10) + 1M output ($0.40) = $0.50 * 1.20 (20% markup) = $0.60 * 17000 = Rp 10200
    const res = estimateAiTokenCost("gemini-3.5-flash-lite", 1_000_000, 1_000_000, {
      overrideInputPer1MUsd: 0.1,
      overrideOutputPer1MUsd: 0.4,
      markupPercent: 20,
      usdToIdrRate: 17000,
    });
    expect(res.estimatedCostUsd).toBe(0.6);
    expect(res.estimatedCostIdr).toBe(10200);
  });
});
