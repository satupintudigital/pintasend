import { describe, expect, it } from "vitest";
import {
  computeEffectiveSellFxRate,
  computePer1MPreview,
  computeTokenCostBreakdown,
} from "./pricingCalc";

describe("computeEffectiveSellFxRate", () => {
  it("applies fxBufferPercent with ceil in auto_bank mode", () => {
    expect(
      computeEffectiveSellFxRate({
        fxRateMode: "auto_bank",
        baseUsdToIdrRate: 16500,
        manualUsdToIdrRate: 16000,
        fxBufferPercent: 5,
      })
    ).toBe(17325);
  });

  it("clamps baseUsdToIdrRate to at least 1000 and negative buffer to 0", () => {
    expect(
      computeEffectiveSellFxRate({
        fxRateMode: "auto_bank",
        baseUsdToIdrRate: 500,
        manualUsdToIdrRate: 16000,
        fxBufferPercent: -10,
      })
    ).toBe(1000);
  });

  it("uses rounded manualUsdToIdrRate clamped to at least 1000 in manual mode", () => {
    expect(
      computeEffectiveSellFxRate({
        fxRateMode: "manual",
        baseUsdToIdrRate: 16500,
        manualUsdToIdrRate: 17123.6,
        fxBufferPercent: 5,
      })
    ).toBe(17124);

    expect(
      computeEffectiveSellFxRate({
        fxRateMode: "manual",
        baseUsdToIdrRate: 16500,
        manualUsdToIdrRate: 100,
        fxBufferPercent: 5,
      })
    ).toBe(1000);
  });
});

describe("computeTokenCostBreakdown", () => {
  it("reconciles realCostIdr + profitIdr === sellCostIdr with markup 45% and FX buffer 5%", () => {
    const result = computeTokenCostBreakdown({
      promptTokens: 1_000_000,
      completionTokens: 1_000_000,
      realInputCostPer1MUsd: 0.1,
      realOutputCostPer1MUsd: 0.4,
      sellInputCostPer1MUsd: 0.2,
      sellOutputCostPer1MUsd: 0.6,
      markupPercent: 45,
      baseUsdToIdrRate: 16500,
      sellUsdToIdrRate: 17325,
    });

    expect(result.realCostUsd).toBeCloseTo(0.5, 6);
    expect(result.sellCostUsd).toBeCloseTo(1.16, 6);
    expect(result.realCostIdr).toBe(8250);
    expect(result.sellCostIdr).toBe(20097);
    expect(result.profitIdr).toBe(result.sellCostIdr - result.realCostIdr);
    expect(result.realCostIdr + result.profitIdr).toBe(result.sellCostIdr);
    expect(result.modelMarginIdr).toBe(4950);
    expect(result.markupMarginIdr).toBe(5940);
    expect(result.fxBufferProfitIdr).toBe(957);
    expect(result.modelMarginIdr + result.markupMarginIdr + result.fxBufferProfitIdr).toBe(
      result.profitIdr
    );
    expect(result.marginPercent).toBe(58.95);
  });

  it("clamps negative tokens to 0 and returns marginPercent 0 when sellCostIdr is 0", () => {
    const result = computeTokenCostBreakdown({
      promptTokens: -500,
      completionTokens: -200,
      realInputCostPer1MUsd: 1,
      realOutputCostPer1MUsd: 2,
      sellInputCostPer1MUsd: 1.5,
      sellOutputCostPer1MUsd: 3,
      markupPercent: 20,
      baseUsdToIdrRate: 16000,
      sellUsdToIdrRate: 16800,
    });

    expect(result.realCostUsd).toBe(0);
    expect(result.sellCostUsd).toBe(0);
    expect(result.realCostIdr).toBe(0);
    expect(result.sellCostIdr).toBe(0);
    expect(result.profitIdr).toBe(0);
    expect(result.modelMarginIdr).toBe(0);
    expect(result.markupMarginIdr).toBe(0);
    expect(result.fxBufferProfitIdr).toBe(0);
    expect(result.marginPercent).toBe(0);
  });
});

describe("computePer1MPreview", () => {
  it("computes input/output modal IDR, sell IDR, profit IDR, and margin percentages", () => {
    const preview = computePer1MPreview({
      realInputCostPer1MUsd: 0.1,
      realOutputCostPer1MUsd: 0.4,
      sellInputCostPer1MUsd: 0.2,
      sellOutputCostPer1MUsd: 0.6,
      markupPercent: 45,
      baseUsdToIdrRate: 16500,
      sellUsdToIdrRate: 17325,
    });

    expect(preview.realInputIdr).toBe(1650);
    expect(preview.realOutputIdr).toBe(6600);
    expect(preview.sellInputIdr).toBe(5024);
    expect(preview.sellOutputIdr).toBe(15073);
    expect(preview.profitInputIdr).toBe(preview.sellInputIdr - preview.realInputIdr);
    expect(preview.profitOutputIdr).toBe(preview.sellOutputIdr - preview.realOutputIdr);
    expect(preview.inputMarginPercent).toBe(67.16);
    expect(preview.outputMarginPercent).toBe(56.21);
  });

  it("returns 0 margin percent when sell price is 0", () => {
    const preview = computePer1MPreview({
      realInputCostPer1MUsd: 0,
      realOutputCostPer1MUsd: 0,
      sellInputCostPer1MUsd: 0,
      sellOutputCostPer1MUsd: 0,
      markupPercent: 0,
      baseUsdToIdrRate: 16000,
      sellUsdToIdrRate: 16800,
    });

    expect(preview.inputMarginPercent).toBe(0);
    expect(preview.outputMarginPercent).toBe(0);
  });
});
