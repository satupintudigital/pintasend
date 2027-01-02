import { beforeEach, describe, expect, it, vi } from "vitest";
import { resolveEffectiveAiPricing } from "./modelAliases";
import { checkAiCreditBalance } from "@/lib/quota";
import { checkTenantSpendCap } from "./spendCap";
import { callLlmJson } from "./modelRouter";
import { recordAiUsage } from "./gemini";
import { publishRealtimeEvent } from "@/lib/realtime/publisher";
import { getChatD1, queryChatD1, queryChatD1One } from "@/lib/d1Chat";
import {
  generateConversationSummary,
  getConversationSummary,
  resolveChatSummaryCreditCost,
  sanitizeSummaryJson,
} from "./chatSummary";

vi.mock("./modelAliases", () => ({
  DEFAULT_CHAT_SUMMARY_CREDIT_COST: 2,
  normalizeChatSummaryCreditCost: (raw: unknown) => {
    if (raw === null || raw === undefined) return null;
    if (typeof raw === "string" && raw.trim() === "") return null;
    const n = typeof raw === "number" ? raw : Number(raw);
    if (!Number.isFinite(n)) return null;
    return Math.round(Math.max(0, Math.min(50, n)) * 100) / 100;
  },
  resolveEffectiveAiPricing: vi.fn(),
}));

vi.mock("@/lib/quota", () => ({
  checkAiCreditBalance: vi.fn(),
}));

vi.mock("./spendCap", () => ({
  checkTenantSpendCap: vi.fn(),
}));

vi.mock("./modelRouter", () => ({
  callLlmJson: vi.fn(),
}));

vi.mock("./gemini", () => ({
  recordAiUsage: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/lib/realtime/publisher", () => ({
  publishRealtimeEvent: vi.fn().mockResolvedValue({ ok: true, skipped: false }),
}));

vi.mock("@/lib/d1Chat", () => ({
  getChatD1: vi.fn(),
  queryChatD1: vi.fn(),
  queryChatD1One: vi.fn(),
}));

const FAKE_D1 = { prepare: vi.fn() } as never;

const SAMPLE_MESSAGES_DESC = [
  {
    id: "m3",
    direction: "outgoing",
    senderType: "agent",
    body: "Baik kak, saya cek stoknya dulu.",
    createdAt: "2027-01-01T10:02:00.000Z",
  },
  {
    id: "m2",
    direction: "outgoing",
    senderType: "bot",
    body: "Halo, ada yang bisa dibantu?",
    createdAt: "2027-01-01T10:01:00.000Z",
  },
  {
    id: "m1",
    direction: "incoming",
    senderType: null,
    body: "Mau tanya harga paket Pro.",
    createdAt: "2027-01-01T10:00:00.000Z",
  },
];

describe("resolveChatSummaryCreditCost", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns tenant override value", async () => {
    vi.mocked(resolveEffectiveAiPricing).mockResolvedValue({
      source: "tenant",
      usdToIdrRate: 16000,
      markupPercent: 0,
      overrideInputPer1MUsd: null,
      overrideOutputPer1MUsd: null,
      chatSummaryCreditCost: 3.5,
    });
    await expect(resolveChatSummaryCreditCost("t1")).resolves.toBe(3.5);
  });

  it("falls back to global pricing value", async () => {
    vi.mocked(resolveEffectiveAiPricing).mockResolvedValue({
      source: "global",
      usdToIdrRate: 16000,
      markupPercent: 0,
      overrideInputPer1MUsd: null,
      overrideOutputPer1MUsd: null,
      chatSummaryCreditCost: 1.5,
    });
    await expect(resolveChatSummaryCreditCost("t1")).resolves.toBe(1.5);
  });

  it("defaults to 2 when chatSummaryCreditCost is missing", async () => {
    vi.mocked(resolveEffectiveAiPricing).mockResolvedValue({
      source: "default",
      usdToIdrRate: 16000,
      markupPercent: 0,
      overrideInputPer1MUsd: null,
      overrideOutputPer1MUsd: null,
    });
    await expect(resolveChatSummaryCreditCost("t1")).resolves.toBe(2);
  });

  it("preserves 0 (free summary)", async () => {
    vi.mocked(resolveEffectiveAiPricing).mockResolvedValue({
      source: "tenant",
      usdToIdrRate: 16000,
      markupPercent: 0,
      overrideInputPer1MUsd: null,
      overrideOutputPer1MUsd: null,
      chatSummaryCreditCost: 0,
    });
    await expect(resolveChatSummaryCreditCost("t1")).resolves.toBe(0);
  });
});

describe("sanitizeSummaryJson", () => {
  it("strips markdown json fences when input is a string", () => {
    const raw =
      '```json\n{"intent":"Tanya harga","summary":"User menanyakan paket Pro.","keyPoints":["Paket Pro"],"nextAction":"Kirim pricelist"}\n```';
    expect(sanitizeSummaryJson(raw)).toEqual({
      intent: "Tanya harga",
      summary: "User menanyakan paket Pro.",
      keyPoints: ["Paket Pro"],
      nextAction: "Kirim pricelist",
    });
  });

  it("clamps intent, summary, keyPoints (max 8 x 240), and nextAction", () => {
    const res = sanitizeSummaryJson({
      intent: "i".repeat(150),
      summary: "s".repeat(1700),
      keyPoints: [
        "  ",
        "",
        123,
        "a".repeat(300),
        "b",
        "c",
        "d",
        "e",
        "f",
        "g",
        "h-should-be-kept",
        "i-should-be-dropped",
      ],
      nextAction: "n".repeat(400),
    });
    expect(res).not.toBeNull();
    expect(res!.intent).toHaveLength(120);
    expect(res!.summary).toHaveLength(1500);
    expect(res!.keyPoints).toHaveLength(8);
    expect(res!.keyPoints[0]).toHaveLength(240);
    expect(res!.keyPoints[7]).toBe("h-should-be-kept");
    expect(res!.nextAction).toHaveLength(320);
  });

  it("returns null when summary is empty or json is invalid", () => {
    expect(sanitizeSummaryJson({ intent: "x", summary: "   " })).toBeNull();
    expect(sanitizeSummaryJson("not json")).toBeNull();
    expect(sanitizeSummaryJson(null)).toBeNull();
    expect(sanitizeSummaryJson([])).toBeNull();
  });

  it("defaults keyPoints to [] when not an array", () => {
    expect(
      sanitizeSummaryJson({
        intent: "Bantuan",
        summary: "User butuh bantuan login.",
        keyPoints: "bukan array",
        nextAction: "Reset password",
      }),
    ).toEqual({
      intent: "Bantuan",
      summary: "User butuh bantuan login.",
      keyPoints: [],
      nextAction: "Reset password",
    });
  });
});

describe("getConversationSummary", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns parsed summary record from D1", async () => {
    vi.mocked(getChatD1).mockResolvedValue(FAKE_D1);
    vi.mocked(queryChatD1One).mockResolvedValue({
      conversationId: "c1",
      tenantId: "t1",
      summaryText: "Ringkasan",
      intent: "Harga",
      keyPointsJson: '["Poin 1","Poin 2"]',
      nextAction: "Follow up",
      messageCount: 3,
      lastMessageId: "m3",
      generatedBy: "manual",
      creditCost: 2,
      model: "gemini-2.5-flash",
      createdAt: "2027-01-01T10:00:00.000Z",
      updatedAt: "2027-01-01T10:05:00.000Z",
    });
    const res = await getConversationSummary("t1", "c1");
    expect(res).toEqual({
      conversationId: "c1",
      tenantId: "t1",
      summaryText: "Ringkasan",
      intent: "Harga",
      keyPoints: ["Poin 1", "Poin 2"],
      nextAction: "Follow up",
      messageCount: 3,
      lastMessageId: "m3",
      generatedBy: "manual",
      creditCost: 2,
      model: "gemini-2.5-flash",
      createdAt: "2027-01-01T10:00:00.000Z",
      updatedAt: "2027-01-01T10:05:00.000Z",
    });
  });

  it("returns null when D1 is unavailable", async () => {
    vi.mocked(getChatD1).mockResolvedValue(null);
    await expect(getConversationSummary("t1", "c1")).resolves.toBeNull();
  });
});

describe("generateConversationSummary", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(resolveEffectiveAiPricing).mockResolvedValue({
      source: "global",
      usdToIdrRate: 16000,
      markupPercent: 0,
      overrideInputPer1MUsd: null,
      overrideOutputPer1MUsd: null,
      chatSummaryCreditCost: 2,
    });
    vi.mocked(checkAiCreditBalance).mockResolvedValue({
      ok: true,
      used: 10,
      max: 100,
      requiredCredit: 2,
    });
    vi.mocked(checkTenantSpendCap).mockResolvedValue({
      allowed: true,
      exceeded: false,
      capIdr: 500_000,
      platformCapIdr: 500_000,
      tenantCapIdr: null,
      spentIdr: 10_000,
      remainingIdr: 490_000,
      percentUsed: 2,
      month: "2027-01",
      updatedAt: null,
    });
    vi.mocked(getChatD1).mockResolvedValue(FAKE_D1);
    vi.mocked(queryChatD1).mockResolvedValue([]);
  });

  it("returns quota_exceeded without calling LLM when credit balance fails", async () => {
    vi.mocked(checkAiCreditBalance).mockResolvedValue({
      ok: false,
      used: 99,
      max: 100,
      requiredCredit: 2,
    });
    const res = await generateConversationSummary({
      tenantId: "t1",
      conversationId: "c1",
      userId: "u1",
      trigger: "manual",
    });
    expect(res).toEqual({
      ok: false,
      code: "quota_exceeded",
      creditCost: 2,
      used: 99,
      max: 100,
    });
    expect(callLlmJson).not.toHaveBeenCalled();
  });

  it("returns spend_cap_exceeded without calling LLM when spend cap blocks", async () => {
    vi.mocked(checkTenantSpendCap).mockResolvedValue({
      allowed: false,
      exceeded: true,
      capIdr: 500_000,
      platformCapIdr: 500_000,
      tenantCapIdr: null,
      spentIdr: 500_000,
      remainingIdr: 0,
      percentUsed: 100,
      month: "2027-01",
      updatedAt: null,
    });
    const res = await generateConversationSummary({
      tenantId: "t1",
      conversationId: "c1",
      trigger: "handoff",
    });
    expect(res).toEqual({
      ok: false,
      code: "spend_cap_exceeded",
      creditCost: 2,
    });
    expect(callLlmJson).not.toHaveBeenCalled();
  });

  it("returns no_messages when MessageLog has no non-note text messages", async () => {
    vi.mocked(queryChatD1).mockResolvedValueOnce([]);
    const res = await generateConversationSummary({
      tenantId: "t1",
      conversationId: "c1",
      trigger: "manual",
    });
    expect(res).toEqual({
      ok: false,
      code: "no_messages",
      creditCost: 2,
    });
    expect(callLlmJson).not.toHaveBeenCalled();
  });

  it("sanitizes, upserts D1, records weighted usage, and publishes realtime on success", async () => {
    vi.mocked(queryChatD1)
      .mockResolvedValueOnce(SAMPLE_MESSAGES_DESC)
      .mockResolvedValueOnce([]);
    vi.mocked(callLlmJson).mockResolvedValue({
      ok: true,
      data: {
        intent: "Tanya harga Pro",
        summary: "User menanyakan harga paket Pro dan sedang dicek stok oleh operator.",
        keyPoints: ["Tertarik paket Pro", "Menunggu cek stok"],
        nextAction: "Konfirmasi ketersediaan dan kirim penawaran",
      },
      provider: "google",
      model: "gemini-2.5-flash",
      usage: { promptTokens: 120, candidatesTokens: 60, totalTokens: 180 },
      latencyMs: 850,
    });

    const res = await generateConversationSummary({
      tenantId: "t1",
      conversationId: "c1",
      userId: "u1",
      trigger: "manual",
    });

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.creditCost).toBe(2);
    expect(res.summary).toMatchObject({
      conversationId: "c1",
      tenantId: "t1",
      intent: "Tanya harga Pro",
      summaryText: "User menanyakan harga paket Pro dan sedang dicek stok oleh operator.",
      keyPoints: ["Tertarik paket Pro", "Menunggu cek stok"],
      nextAction: "Konfirmasi ketersediaan dan kirim penawaran",
      messageCount: 3,
      lastMessageId: "m3",
      generatedBy: "manual",
      creditCost: 2,
      model: "gemini-2.5-flash",
    });

    const llmCall = vi.mocked(callLlmJson).mock.calls[0]?.[0];
    expect(llmCall?.feature).toBe("chat_summary");
    expect(llmCall?.tenantId).toBe("t1");
    expect(llmCall?.temperature).toBe(0.2);
    expect(llmCall?.timeoutMs).toBe(20_000);
    // Chronological order with proper labels
    const idxUser = llmCall!.prompt.indexOf("Pelanggan: Mau tanya harga paket Pro.");
    const idxAi = llmCall!.prompt.indexOf("AI: Halo, ada yang bisa dibantu?");
    const idxOp = llmCall!.prompt.indexOf("Operator: Baik kak, saya cek stoknya dulu.");
    expect(idxUser).toBeGreaterThan(-1);
    expect(idxAi).toBeGreaterThan(idxUser);
    expect(idxOp).toBeGreaterThan(idxAi);
    expect(llmCall!.prompt).toContain("operator customer service yang tidak selalu paham istilah teknis");
    expect(llmCall!.prompt).toContain("Jangan menulis kata 'user'");
    expect(llmCall!.prompt).toContain("Total pesan dalam percakapan: 3");
    expect(llmCall!.prompt).toContain("ringkasan harus lengkap, holistik");
    expect(llmCall!.prompt).toContain("Posisi terakhir percakapan");

    // Upsert SQL called
    expect(queryChatD1).toHaveBeenCalledTimes(2);
    expect(vi.mocked(queryChatD1).mock.calls[1]?.[0]).toContain('INSERT INTO "ConversationSummary"');

    // Usage recorded with weight: creditCost
    expect(recordAiUsage).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: "t1",
        userId: "u1",
        conversationId: "c1",
        feature: "chat_summary",
        provider: "google",
        model: "gemini-2.5-flash",
        status: "success",
        weight: 2,
      }),
    );

    // Realtime published
    expect(publishRealtimeEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: "t1",
        type: "conversation.summary_updated",
        payload: expect.objectContaining({
          conversationId: "c1",
          summary: res.summary,
        }),
      }),
    );
  });

  it("skips credit & spend cap checks when creditCost is 0", async () => {
    vi.mocked(resolveEffectiveAiPricing).mockResolvedValue({
      source: "tenant",
      usdToIdrRate: 16000,
      markupPercent: 0,
      overrideInputPer1MUsd: null,
      overrideOutputPer1MUsd: null,
      chatSummaryCreditCost: 0,
    });
    vi.mocked(queryChatD1)
      .mockResolvedValueOnce(SAMPLE_MESSAGES_DESC)
      .mockResolvedValueOnce([]);
    vi.mocked(callLlmJson).mockResolvedValue({
      ok: true,
      data: {
        intent: "Harga",
        summary: "Ringkasan gratis.",
        keyPoints: [],
        nextAction: "Balas user",
      },
      provider: "google",
      model: "gemini-2.5-flash",
      usage: { promptTokens: 50, candidatesTokens: 30, totalTokens: 80 },
      latencyMs: 500,
    });

    const res = await generateConversationSummary({
      tenantId: "t1",
      conversationId: "c1",
      trigger: "handoff",
    });

    expect(res.ok).toBe(true);
    expect(checkAiCreditBalance).not.toHaveBeenCalled();
    expect(checkTenantSpendCap).not.toHaveBeenCalled();
    expect(recordAiUsage).toHaveBeenCalledWith(
      expect.objectContaining({ status: "success", weight: 0 }),
    );
  });

  it("records error usage with weight 0 and returns llm_failed on LLM error", async () => {
    vi.mocked(queryChatD1).mockResolvedValueOnce(SAMPLE_MESSAGES_DESC);
    vi.mocked(callLlmJson).mockResolvedValue({
      ok: false,
      provider: "google",
      model: "gemini-2.5-flash",
      usage: { promptTokens: 0, candidatesTokens: 0, totalTokens: 0 },
      latencyMs: 12000,
      statusCode: 504,
      error: "Request timed out",
    });

    const res = await generateConversationSummary({
      tenantId: "t1",
      conversationId: "c1",
      userId: "u1",
      trigger: "manual",
    });

    expect(res).toEqual({
      ok: false,
      code: "llm_failed",
      creditCost: 2,
    });
    expect(recordAiUsage).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: "t1",
        conversationId: "c1",
        feature: "chat_summary",
        status: "error",
        weight: 0,
      }),
    );
    expect(publishRealtimeEvent).not.toHaveBeenCalled();
  });

  it("records error usage with weight 0 and returns llm_failed on invalid JSON from LLM", async () => {
    vi.mocked(queryChatD1).mockResolvedValueOnce(SAMPLE_MESSAGES_DESC);
    vi.mocked(callLlmJson).mockResolvedValue({
      ok: true,
      data: { intent: "Kosong", summary: "   " } as never,
      provider: "google",
      model: "gemini-2.5-flash",
      usage: { promptTokens: 80, candidatesTokens: 20, totalTokens: 100 },
      latencyMs: 400,
    });

    const res = await generateConversationSummary({
      tenantId: "t1",
      conversationId: "c1",
      trigger: "manual",
    });

    expect(res).toEqual({
      ok: false,
      code: "llm_failed",
      creditCost: 2,
    });
    expect(recordAiUsage).toHaveBeenCalledWith(
      expect.objectContaining({
        feature: "chat_summary",
        status: "error",
        weight: 0,
      }),
    );
    expect(publishRealtimeEvent).not.toHaveBeenCalled();
  });
});
