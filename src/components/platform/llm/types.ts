import type { LlmModelMapping } from "@/lib/ai/modelAliases";

export type EnrichedLlmModel = LlmModelMapping & {
  apiKeyConfigured?: boolean;
  apiKeyEnvName?: string;
};

export type NotifyKind = "ok" | "err";
export type NotifyFn = (kind: NotifyKind, text: string) => void;

export type PreviewConfig = {
  baseFx: number;
  sellFx: number;
  markupPercent: number;
  overrideIn: number | null;
  overrideOut: number | null;
};

export type GlobalPricingDraft = {
  fxRateMode: "auto_bank" | "manual";
  fxBankCode: "bca" | "bri" | "mandiri";
  fxBufferPercent: string;
  usdToIdrRate: string;
  markupPercent: string;
  overrideIn: string;
  overrideOut: string;
  spendCap: string;
  chatSummaryCreditCost: string;
  aiInsightsCreditCost: string;
  aiMediaSurchargeIdr: string;
  aiMediaCreditCost: string;
  aiFaqMediaSurchargeIdr: string;
};
