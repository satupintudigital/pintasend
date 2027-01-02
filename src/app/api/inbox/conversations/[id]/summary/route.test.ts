import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET, POST } from "./route";
import { auth } from "@/lib/auth";
import { getChatD1, queryChatD1One } from "@/lib/d1Chat";
import { query, queryOne } from "@/lib/db";
import {
  generateConversationSummary,
  getConversationSummary,
  resolveChatSummaryCreditCost,
} from "@/lib/ai/chatSummary";
import { checkAiCreditBalance } from "@/lib/quota";
import { checkTenantSpendCap } from "@/lib/ai/spendCap";

vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/d1Chat", () => ({
  getChatD1: vi.fn(),
  queryChatD1One: vi.fn(),
}));
vi.mock("@/lib/db", () => ({
  query: vi.fn(),
  queryOne: vi.fn(),
}));
vi.mock("@/lib/ai/chatSummary", () => ({
  generateConversationSummary: vi.fn(),
  getConversationSummary: vi.fn(),
  resolveChatSummaryCreditCost: vi.fn(),
}));
vi.mock("@/lib/quota", () => ({
  checkAiCreditBalance: vi.fn(),
}));
vi.mock("@/lib/ai/spendCap", () => ({
  checkTenantSpendCap: vi.fn(),
}));
vi.mock("@/lib/inbox/memberAccess", () => ({
  readMemberAccessCache: vi.fn().mockResolvedValue(null),
  writeMemberAccessCache: vi.fn().mockResolvedValue(undefined),
}));

const OWNER = { user: { id: "u1", tenantId: "t1", role: "owner" } } as never;
const MEMBER = { user: { id: "u2", tenantId: "t1", role: "member" } } as never;
const FAKE_D1 = { prepare: vi.fn() } as never;
const ctx = { params: Promise.resolve({ id: "c1" }) };

const SAMPLE_SUMMARY = {
  conversationId: "c1",
  tenantId: "t1",
  summaryText: "Ringkasan percakapan.",
  intent: "Tanya harga",
  keyPoints: ["Paket Pro"],
  nextAction: "Kirim penawaran",
  messageCount: 4,
  lastMessageId: "m4",
  generatedBy: "manual" as const,
  creditCost: 2,
  model: "gemini-2.5-flash",
  createdAt: "2027-01-01T10:00:00.000Z",
  updatedAt: "2027-01-01T10:05:00.000Z",
};

function makeReq(method: "GET" | "POST") {
  return new Request("http://localhost/api/inbox/conversations/c1/summary", { method });
}

describe("GET /api/inbox/conversations/[id]/summary", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(auth).mockResolvedValue(OWNER);
    vi.mocked(getChatD1).mockResolvedValue(FAKE_D1);
    vi.mocked(resolveChatSummaryCreditCost).mockResolvedValue(2);
    vi.mocked(checkAiCreditBalance).mockResolvedValue({
      ok: true,
      used: 5,
      max: 100,
      requiredCredit: 2,
    });
    vi.mocked(checkTenantSpendCap).mockResolvedValue({
      allowed: true,
    } as never);
  });

  it("returns 401 when unauthenticated", async () => {
    vi.mocked(auth).mockResolvedValue(null as never);
    const res = await GET(makeReq("GET"), ctx);
    expect(res.status).toBe(401);
  });

  it("returns 404 when conversation does not exist", async () => {
    vi.mocked(queryChatD1One).mockResolvedValueOnce(undefined);
    const res = await GET(makeReq("GET"), ctx);
    expect(res.status).toBe(404);
  });

  it("returns 403 when member cannot view conversation", async () => {
    vi.mocked(auth).mockResolvedValue(MEMBER);
    vi.mocked(queryChatD1One).mockResolvedValueOnce({
      id: "c1",
      tenantId: "t1",
      assignedAgentId: "other-agent",
      teamId: null,
    });
    vi.mocked(queryOne).mockResolvedValueOnce({ inboxScope: "assigned_only" });
    const res = await GET(makeReq("GET"), ctx);
    expect(res.status).toBe(403);
  });

  it("returns hasNewMessages=false when summary matches latest message and canGenerate=true", async () => {
    vi.mocked(queryChatD1One)
      .mockResolvedValueOnce({
        id: "c1",
        tenantId: "t1",
        assignedAgentId: null,
        teamId: null,
      })
      .mockResolvedValueOnce({ id: "m4" })
      .mockResolvedValueOnce({ count: 14 });
    vi.mocked(getConversationSummary).mockResolvedValue(SAMPLE_SUMMARY);

    const res = await GET(makeReq("GET"), ctx);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json).toEqual({
      ok: true,
      data: {
        summary: SAMPLE_SUMMARY,
        creditCost: 2,
        canGenerate: true,
        hasNewMessages: false,
        messageCount: 14,
      },
    });
  });

  it("returns hasNewMessages=true when a newer message exists and canGenerate=false when quota fails", async () => {
    vi.mocked(queryChatD1One)
      .mockResolvedValueOnce({
        id: "c1",
        tenantId: "t1",
        assignedAgentId: null,
        teamId: null,
      })
      .mockResolvedValueOnce({ id: "m5" })
      .mockResolvedValueOnce({ count: 12 });
    vi.mocked(getConversationSummary).mockResolvedValue(SAMPLE_SUMMARY);
    vi.mocked(checkAiCreditBalance).mockResolvedValue({
      ok: false,
      used: 100,
      max: 100,
      requiredCredit: 2,
    });

    const res = await GET(makeReq("GET"), ctx);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.data.hasNewMessages).toBe(true);
    expect(json.data.canGenerate).toBe(false);
    expect(json.data.messageCount).toBe(12);
  });

  it("returns canGenerate=true when creditCost is 0 without checking balance", async () => {
    vi.mocked(resolveChatSummaryCreditCost).mockResolvedValue(0);
    vi.mocked(queryChatD1One)
      .mockResolvedValueOnce({
        id: "c1",
        tenantId: "t1",
        assignedAgentId: null,
        teamId: null,
      })
      .mockResolvedValueOnce({ id: "m4" })
      .mockResolvedValueOnce({ count: 3 });
    vi.mocked(getConversationSummary).mockResolvedValue(null);

    const res = await GET(makeReq("GET"), ctx);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.data.canGenerate).toBe(true);
    expect(json.data.hasNewMessages).toBe(false);
    expect(json.data.messageCount).toBe(3);
    expect(checkAiCreditBalance).not.toHaveBeenCalled();
  });
});

describe("POST /api/inbox/conversations/[id]/summary", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(auth).mockResolvedValue(OWNER);
    vi.mocked(getChatD1).mockResolvedValue(FAKE_D1);
    vi.mocked(queryChatD1One).mockResolvedValue({
      id: "c1",
      tenantId: "t1",
      assignedAgentId: null,
      teamId: null,
    });
    vi.mocked(query).mockResolvedValue([]);
  });

  it("returns 200 on success", async () => {
    vi.mocked(generateConversationSummary).mockResolvedValue({
      ok: true,
      summary: SAMPLE_SUMMARY,
      creditCost: 2,
    });

    const res = await POST(makeReq("POST"), ctx);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json).toEqual({
      ok: true,
      data: {
        summary: SAMPLE_SUMMARY,
        creditCost: 2,
      },
    });
    expect(generateConversationSummary).toHaveBeenCalledWith({
      tenantId: "t1",
      conversationId: "c1",
      userId: "u1",
      trigger: "manual",
    });
  });

  it("returns 402 on quota_exceeded", async () => {
    vi.mocked(generateConversationSummary).mockResolvedValue({
      ok: false,
      code: "quota_exceeded",
      creditCost: 2,
      used: 99,
      max: 100,
    });

    const res = await POST(makeReq("POST"), ctx);
    expect(res.status).toBe(402);
    const json = await res.json();
    expect(json.ok).toBe(false);
    expect(json.code).toBe("quota_exceeded");
    expect(json.creditCost).toBe(2);
    expect(typeof json.error).toBe("string");
  });

  it("returns 402 on spend_cap_exceeded", async () => {
    vi.mocked(generateConversationSummary).mockResolvedValue({
      ok: false,
      code: "spend_cap_exceeded",
      creditCost: 2,
    });

    const res = await POST(makeReq("POST"), ctx);
    expect(res.status).toBe(402);
    const json = await res.json();
    expect(json.ok).toBe(false);
    expect(json.code).toBe("spend_cap_exceeded");
    expect(json.creditCost).toBe(2);
  });

  it("returns 400 on no_messages", async () => {
    vi.mocked(generateConversationSummary).mockResolvedValue({
      ok: false,
      code: "no_messages",
      creditCost: 2,
    });

    const res = await POST(makeReq("POST"), ctx);
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.ok).toBe(false);
    expect(json.code).toBe("no_messages");
  });

  it("returns 502 on llm_failed", async () => {
    vi.mocked(generateConversationSummary).mockResolvedValue({
      ok: false,
      code: "llm_failed",
      creditCost: 2,
    });

    const res = await POST(makeReq("POST"), ctx);
    expect(res.status).toBe(502);
    const json = await res.json();
    expect(json.ok).toBe(false);
    expect(json.code).toBe("llm_failed");
  });

  it("returns 403 when member cannot view conversation", async () => {
    vi.mocked(auth).mockResolvedValue(MEMBER);
    vi.mocked(queryChatD1One).mockResolvedValueOnce({
      id: "c1",
      tenantId: "t1",
      assignedAgentId: "other-agent",
      teamId: null,
    });
    vi.mocked(queryOne).mockResolvedValueOnce({ inboxScope: "assigned_only" });

    const res = await POST(makeReq("POST"), ctx);
    expect(res.status).toBe(403);
    expect(generateConversationSummary).not.toHaveBeenCalled();
  });

  it("returns 404 when conversation does not exist", async () => {
    vi.mocked(queryChatD1One).mockResolvedValueOnce(undefined);
    const res = await POST(makeReq("POST"), ctx);
    expect(res.status).toBe(404);
    expect(generateConversationSummary).not.toHaveBeenCalled();
  });
});
