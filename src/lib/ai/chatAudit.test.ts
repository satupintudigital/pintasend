import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockGetChatD1,
  mockQuery,
  mockQueryOne,
  mockKvGetRaw,
  mockKvPutRaw,
  mockCallGeminiJson,
  mockRecordAiUsage,
} = vi.hoisted(() => ({
  mockGetChatD1: vi.fn(),
  mockQuery: vi.fn(),
  mockQueryOne: vi.fn(),
  mockKvGetRaw: vi.fn(),
  mockKvPutRaw: vi.fn(),
  mockCallGeminiJson: vi.fn(),
  mockRecordAiUsage: vi.fn(),
}));

vi.mock("@/lib/d1Chat", () => ({
  getChatD1: mockGetChatD1,
  queryChatD1: vi.fn(),
  queryChatD1One: vi.fn(),
}));

vi.mock("@/lib/db", () => ({
  query: mockQuery,
  queryOne: mockQueryOne,
}));

vi.mock("@/lib/cache/kv", () => ({
  kvGetRaw: mockKvGetRaw,
  kvPutRaw: mockKvPutRaw,
}));

vi.mock("./gemini", () => ({
  callGeminiJson: mockCallGeminiJson,
  recordAiUsage: mockRecordAiUsage,
}));

vi.mock("./spendCap", () => ({
  checkTenantSpendCap: vi.fn().mockResolvedValue({
    allowed: true,
    exceeded: false,
    capIdr: 500000,
    platformCapIdr: 500000,
    tenantCapIdr: null,
    spentIdr: 0,
    remainingIdr: 500000,
    percentUsed: 0,
    month: "2026-12",
    updatedAt: null,
  }),
}));

import {
  canViewChatAudit,
  computeAdaptiveAuditIntervalMs,
  runTenantChatAudit,
} from "./chatAudit";

describe("chatAudit", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetChatD1.mockResolvedValue(null);
    mockKvGetRaw.mockResolvedValue(null);
    mockKvPutRaw.mockResolvedValue(undefined);
    mockRecordAiUsage.mockResolvedValue(undefined);
  });

  it("enforces admin-only RBAC for chat audit visibility", () => {
    expect(canViewChatAudit({ role: "owner" })).toBe(true);
    expect(canViewChatAudit({ role: "admin" })).toBe(true);
    expect(canViewChatAudit({ role: "tenant_admin" })).toBe(true);
    expect(canViewChatAudit({ role: "platform_admin" })).toBe(true);

    expect(canViewChatAudit({ role: "member" })).toBe(false);
    expect(canViewChatAudit({ role: "agent" })).toBe(false);
    expect(canViewChatAudit({ role: "supervisor" })).toBe(false);
  });

  it("computes adaptive interval from 15m message intensity", () => {
    expect(computeAdaptiveAuditIntervalMs(0)).toBeNull();
    expect(computeAdaptiveAuditIntervalMs(2)).toBe(600_000); // 10m
    expect(computeAdaptiveAuditIntervalMs(10)).toBe(300_000); // 5m
    expect(computeAdaptiveAuditIntervalMs(25)).toBe(60_000); // 1m
  });

  it("skips idle tenants when force is false", async () => {
    mockQueryOne.mockResolvedValueOnce({ cnt: 0 });
    const res = await runTenantChatAudit("t1");
    expect(res).toEqual({ skipped: "idle", audited: 0, intervalMs: null });
    expect(mockCallGeminiJson).not.toHaveBeenCalled();
  });

  it("skips when within adaptive cooldown window", async () => {
    mockQueryOne.mockResolvedValueOnce({ cnt: 3 }); // 10m interval
    mockKvGetRaw.mockResolvedValueOnce(String(Date.now() - 120_000)); // 2m ago
    const res = await runTenantChatAudit("t1");
    expect(res).toEqual({ skipped: "cooldown", audited: 0, intervalMs: 600_000 });
    expect(mockCallGeminiJson).not.toHaveBeenCalled();
  });

  it("audits changed conversations, records AI usage, and skips unchanged ones", async () => {
    mockQueryOne.mockResolvedValueOnce({ cnt: 22 }); // high intensity -> 1m
    // 1. Recent conversations with latest message
    mockQuery
      .mockResolvedValueOnce([
        {
          conversationId: "c1",
          channelType: "whatsapp_baileys",
          assignedAgentId: "u1",
          agentName: "Budi",
          contactName: "Sari",
          lastMessageId: "m-new",
        },
        {
          conversationId: "c2",
          channelType: "whatsapp_baileys",
          assignedAgentId: "u1",
          agentName: "Budi",
          contactName: "Andi",
          lastMessageId: "m-same",
        },
      ])
      // 2. Existing ChatAuditResult lastAuditedMessageId
      .mockResolvedValueOnce([
        { conversationId: "c2", lastAuditedMessageId: "m-same" },
      ])
      // 3. Messages for c1
      .mockResolvedValueOnce([
        {
          id: "m-old",
          direction: "incoming",
          senderType: "contact",
          body: "Kak harga paket pro berapa ya?",
          createdAt: "2026-12-18T04:00:00.000Z",
        },
        {
          id: "m-new",
          direction: "incoming",
          senderType: "contact",
          body: "Halo kak kok belum dibalas?",
          createdAt: "2026-12-18T04:30:00.000Z",
        },
      ])
      // 4. Upsert ChatAuditResult
      .mockResolvedValueOnce([]);

    mockCallGeminiJson.mockResolvedValueOnce({
      ok: true,
      model: "gemini-3.5-flash-lite",
      usage: { promptTokens: 120, candidatesTokens: 45, totalTokens: 165 },
      latencyMs: 320,
      attempts: 1,
      data: {
        score: 35,
        grade: "neglected_lead",
        isLeadProspect: true,
        neglectedReason: "Pelanggan bertanya harga 2x tanpa respons operator.",
        recommendation: "Segera follow up dengan penawaran harga paket Pro.",
      },
    });

    const res = await runTenantChatAudit("t1", { force: true });
    expect(res.audited).toBe(1);
    expect(mockCallGeminiJson).toHaveBeenCalledTimes(1);
    expect(mockRecordAiUsage).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: "t1",
        feature: "chat_audit",
        conversationId: "c1",
      }),
    );
  });
});
