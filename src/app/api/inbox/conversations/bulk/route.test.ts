import { describe, it, expect, vi, beforeEach } from "vitest";
import { POST } from "./route";
import { auth } from "@/lib/auth";
import { query, queryOne } from "@/lib/db";
import { getChatD1 } from "@/lib/d1Chat";
import { publishRealtimeEvent } from "@/lib/realtime/publisher";
import { enqueueAutoResolvePolls, processDuePollDispatches } from "@/lib/polls";

vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/db", () => ({ query: vi.fn(), queryOne: vi.fn() }));
vi.mock("@/lib/d1Chat", () => ({
  getChatD1: vi.fn(),
  queryChatD1: vi.fn(),
  queryChatD1One: vi.fn(),
}));
vi.mock("@/lib/realtime/publisher", () => ({ publishRealtimeEvent: vi.fn() }));
vi.mock("@/lib/inbox/csat", () => ({ sendWhatsappCsatPrompt: vi.fn(async () => {}) }));
vi.mock("@/lib/polls", () => ({
  enqueueAutoResolvePolls: vi.fn(async () => 1),
  processDuePollDispatches: vi.fn(async () => ({ processed: 0, sent: 0, failed: 0 })),
}));

const OWNER = { user: { id: "u1", tenantId: "t1", role: "owner" } } as never;
const MEMBER = { user: { id: "u2", tenantId: "t1", role: "member" } } as never;

const convRow = {
  id: "conv-1",
  tenantId: "t1",
  assignedAgentId: null,
  teamId: null,
  status: "open",
  externalThreadId: "62812@c.us",
};

function jsonReq(body: unknown): Request {
  return new Request("http://localhost/api/inbox/conversations/bulk", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("POST /api/inbox/conversations/bulk", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getChatD1).mockResolvedValue(null);
    vi.mocked(query).mockResolvedValue([]);
    vi.mocked(publishRealtimeEvent).mockResolvedValue({ ok: true, skipped: false });
  });

  it("resolve massal memperbarui percakapan, antrean, event, dan realtime", async () => {
    vi.mocked(auth).mockResolvedValue(OWNER);
    vi.mocked(queryOne).mockResolvedValueOnce(convRow);

    const res = await POST(
      jsonReq({ conversationIds: ["conv-1"], action: "resolve" }),
    );
    expect(res.status).toBe(200);
    const json = (await res.json()) as { ok: boolean; data: { updated: number; ids: string[] } };
    expect(json.ok).toBe(true);
    expect(json.data.updated).toBe(1);
    expect(json.data.ids).toEqual(["conv-1"]);
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining('UPDATE "Conversation" SET status = \'resolved\''),
      ["conv-1", "t1"],
    );
    expect(publishRealtimeEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: "t1",
        type: "conversation.updated",
      }),
    );
    expect(enqueueAutoResolvePolls).toHaveBeenCalledWith({
      tenantId: "t1",
      conversationId: "conv-1",
      chatId: "62812@c.us",
    });
    expect(processDuePollDispatches).toHaveBeenCalledWith(5);
  });

  it("assign massal oleh owner memvalidasi agen tenant", async () => {
    vi.mocked(auth).mockResolvedValue(OWNER);
    vi.mocked(queryOne)
      .mockResolvedValueOnce({ id: "agent-9" }) // User lookup
      .mockResolvedValueOnce(convRow);

    const res = await POST(
      jsonReq({ conversationIds: ["conv-1"], action: "assign", assignedAgentId: "agent-9" }),
    );
    expect(res.status).toBe(200);
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining('UPDATE "Conversation" SET "assignedAgentId" = $3'),
      ["conv-1", "t1", "agent-9", "open"],
    );
  });

  it("member tidak boleh assign ke agen lain", async () => {
    vi.mocked(auth).mockResolvedValue(MEMBER);
    const res = await POST(
      jsonReq({ conversationIds: ["conv-1"], action: "assign", assignedAgentId: "agent-9" }),
    );
    expect(res.status).toBe(403);
  });

  it("member tidak boleh menambah label (butuh labels:manage)", async () => {
    vi.mocked(auth).mockResolvedValue(MEMBER);
    const res = await POST(
      jsonReq({ conversationIds: ["conv-1"], action: "label", labelId: "label-1" }),
    );
    expect(res.status).toBe(403);
  });

  it("label massal menyisipkan LabelContact berdasarkan externalThreadId", async () => {
    vi.mocked(auth).mockResolvedValue(OWNER);
    vi.mocked(queryOne)
      .mockResolvedValueOnce({ id: "label-1" }) // Label lookup
      .mockResolvedValueOnce(convRow);

    const res = await POST(
      jsonReq({ conversationIds: ["conv-1"], action: "label", labelId: "label-1" }),
    );
    expect(res.status).toBe(200);
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO "LabelContact"'),
      expect.arrayContaining(["t1", "label-1", "62812@c.us"]),
    );
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO "ConversationEvent"'),
      expect.arrayContaining(["conv-1", "u1", "conversation.labeled", '{"labelId":"label-1"}']),
    );
    expect(publishRealtimeEvent).toHaveBeenCalledWith({
      tenantId: "t1",
      type: "conversation.updated",
      payload: { conversationId: "conv-1", labelId: "label-1" },
    });
  });

  it("menolak lebih dari 100 percakapan", async () => {
    vi.mocked(auth).mockResolvedValue(OWNER);
    const ids = Array.from({ length: 101 }, (_, i) => `c-${i}`);
    const res = await POST(jsonReq({ conversationIds: ids, action: "resolve" }));
    expect(res.status).toBe(400);
  });

  it("menolak action tidak dikenal", async () => {
    vi.mocked(auth).mockResolvedValue(OWNER);
    const res = await POST(jsonReq({ conversationIds: ["conv-1"], action: "delete" }));
    expect(res.status).toBe(400);
  });

  it("mengembalikan 404 bila semua ID bukan milik/terlihat oleh principal", async () => {
    vi.mocked(auth).mockResolvedValue(OWNER);
    vi.mocked(queryOne).mockResolvedValueOnce(undefined);
    const res = await POST(jsonReq({ conversationIds: ["other-tenant-conv"], action: "resolve" }));
    expect(res.status).toBe(404);
  });
});
