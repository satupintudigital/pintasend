export interface EffectiveSellFxRateInput {
  fxRateMode: "auto_bank" | "manual";
  baseUsdToIdrRate: number;
  manualUsdToIdrRate: number;
  fxBufferPercent: number;
}

export interface TokenCostInput {
  promptTokens: number;
  completionTokens: number;
  realInputCostPer1MUsd: number;
  realOutputCostPer1MUsd: number;
  sellInputCostPer1MUsd: number;
  sellOutputCostPer1MUsd: number;
  markupPercent: number;
  baseUsdToIdrRate: number;
  sellUsdToIdrRate: number;
}

export interface TokenCostBreakdown {
  realCostUsd: number;
  realCostIdr: number;
  sellCostUsd: number;
  sellCostIdr: number;
  modelMarginIdr: number;
  markupMarginIdr: number;
  fxBufferProfitIdr: number;
  profitIdr: number;
  marginPercent: number;
}

export interface Per1MPreviewInput {
  realInputCostPer1MUsd: number;
  realOutputCostPer1MUsd: number;
  sellInputCostPer1MUsd: number;
  sellOutputCostPer1MUsd: number;
  markupPercent: number;
  baseUsdToIdrRate: number;
  sellUsdToIdrRate: number;
}

export interface Per1MPreview {
  realInputIdr: number;
  realOutputIdr: number;
  sellInputIdr: number;
  sellOutputIdr: number;
  profitInputIdr: number;
  profitOutputIdr: number;
  inputMarginPercent: number;
  outputMarginPercent: number;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function clampNonNegative(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 0;
}

export function computeEffectiveSellFxRate(input: EffectiveSellFxRateInput): number {
  if (input.fxRateMode === "manual") {
    return Math.max(1000, Math.round(input.manualUsdToIdrRate));
  }
  const base = Math.max(1000, input.baseUsdToIdrRate);
  const buffer = Math.max(0, input.fxBufferPercent);
  return Math.ceil(base * (1 + buffer / 100));
}

export function computeTokenCostBreakdown(input: TokenCostInput): TokenCostBreakdown {
  const promptTokens = clampNonNegative(input.promptTokens);
  const completionTokens = clampNonNegative(input.completionTokens);
  const realIn = clampNonNegative(input.realInputCostPer1MUsd);
  const realOut = clampNonNegative(input.realOutputCostPer1MUsd);
  const sellIn = clampNonNegative(input.sellInputCostPer1MUsd);
  const sellOut = clampNonNegative(input.sellOutputCostPer1MUsd);
  const markupFactor = 1 + clampNonNegative(input.markupPercent) / 100;
  const baseFx = clampNonNegative(input.baseUsdToIdrRate);
  const sellFx = clampNonNegative(input.sellUsdToIdrRate);

  const realCostUsd = (promptTokens * realIn + completionTokens * realOut) / 1_000_000;
  const sellBaseUsd = (promptTokens * sellIn + completionTokens * sellOut) / 1_000_000;
  const sellCostUsd = sellBaseUsd * markupFactor;

  const realCostIdr = Math.round(realCostUsd * baseFx);
  const sellCostIdr = Math.round(sellCostUsd * sellFx);
  const profitIdr = sellCostIdr - realCostIdr;

  const sellBaseAtBaseFxIdr = Math.round(sellBaseUsd * baseFx);
  const sellWithMarkupAtBaseFxIdr = Math.round(sellCostUsd * baseFx);
  const modelMarginIdr = sellBaseAtBaseFxIdr - realCostIdr;
  const markupMarginIdr = sellWithMarkupAtBaseFxIdr - sellBaseAtBaseFxIdr;
  const fxBufferProfitIdr = sellCostIdr - sellWithMarkupAtBaseFxIdr;

  const marginPercent = sellCostIdr > 0 ? round2((profitIdr / sellCostIdr) * 100) : 0;

  return {
    realCostUsd,
    realCostIdr,
    sellCostUsd,
    sellCostIdr,
    modelMarginIdr,
    markupMarginIdr,
    fxBufferProfitIdr,
    profitIdr,
    marginPercent,
  };
}

export function computePer1MPreview(input: Per1MPreviewInput): Per1MPreview {
  const realIn = clampNonNegative(input.realInputCostPer1MUsd);
  const realOut = clampNonNegative(input.realOutputCostPer1MUsd);
  const sellIn = clampNonNegative(input.sellInputCostPer1MUsd);
  const sellOut = clampNonNegative(input.sellOutputCostPer1MUsd);
  const markupFactor = 1 + clampNonNegative(input.markupPercent) / 100;
  const baseFx = clampNonNegative(input.baseUsdToIdrRate);
  const sellFx = clampNonNegative(input.sellUsdToIdrRate);

  const realInputIdr = Math.round(realIn * baseFx);
  const realOutputIdr = Math.round(realOut * baseFx);
  const sellInputIdr = Math.round(sellIn * markupFactor * sellFx);
  const sellOutputIdr = Math.round(sellOut * markupFactor * sellFx);
  const profitInputIdr = sellInputIdr - realInputIdr;
  const profitOutputIdr = sellOutputIdr - realOutputIdr;
  const inputMarginPercent =
    sellInputIdr > 0 ? round2((profitInputIdr / sellInputIdr) * 100) : 0;
  const outputMarginPercent =
    sellOutputIdr > 0 ? round2((profitOutputIdr / sellOutputIdr) * 100) : 0;

  return {
    realInputIdr,
    realOutputIdr,
    sellInputIdr,
    sellOutputIdr,
    profitInputIdr,
    profitOutputIdr,
    inputMarginPercent,
    outputMarginPercent,
  };
}
