import { describe, it, expect, vi, beforeEach } from "vitest";
import { GET, POST, OPTIONS } from "./route";
import { signVisitorToken } from "@/lib/channels/livechat";
import { insertMessageLog } from "@/lib/messageStore";
import { getLivechatWidgetByKey } from "@/lib/inbox/livechatStore";

vi.mock("@/lib/inbox/livechatStore", () => ({
  getLivechatWidgetByKey: vi.fn(),
  isOriginAllowed: vi.fn((origin: string, allowed: string[]) => allowed.length === 0 || allowed.includes(origin)),
  buildLivechatCorsHeaders: vi.fn((origin: string | null) => ({
    "Access-Control-Allow-Origin": origin || "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
  })),
}));

vi.mock("@/lib/inbox/conversationStore", () => ({
  resolveOrCreateContact: vi.fn(async () => ({ id: "ct1", name: "Budi" })),
  resolveOrCreateConversation: vi.fn(async () => ({
    id: "conv1",
    tenantId: "t1",
    channelAccountId: "ca1",
    contactId: "ct1",
    externalThreadId: "vs_1",
    status: "open",
    assignedAgentId: null,
    botPaused: false,
  })),
}));

vi.mock("@/lib/messageStore", () => ({
  insertMessageLog: vi.fn(async () => {}),
}));

vi.mock("@/lib/realtime/publisher", () => ({
  publishRealtimeEvent: vi.fn(async () => ({ ok: true, skipped: false })),
}));

vi.mock("@/lib/db", () => ({
  query: vi.fn(async () => []),
}));

describe("POST /api/public/livechat/messages", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns 401 without valid visitor token", async () => {
    const req = new Request("http://localhost/api/public/livechat/messages", {
      method: "POST",
      body: JSON.stringify({ body: "Halo" }),
    });
    const res = await POST(req);
    expect(res.status).toBe(401);
  });

  it("stores message with quotaCount: 0 and returns CORS headers", async () => {
    vi.mocked(getLivechatWidgetByKey).mockResolvedValue({
      tenantId: "t1",
      channelAccountId: "ca1",
      widgetKey: "lc_1",
      allowedDomains: ["https://toko.id"],
      theme: {},
      preChatForm: {},
      offlineMessage: "",
      isActive: true,
    });
    const token = await signVisitorToken({
      visitorSessionId: "vs_1",
      widgetKey: "lc_1",
      tenantId: "t1",
      channelAccountId: "ca1",
    });
    const req = new Request("http://localhost/api/public/livechat/messages", {
      method: "POST",
      headers: {
        origin: "https://toko.id",
        authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ body: "Halo admin", name: "Budi" }),
    });

    const res = await POST(req);
    expect(res.status).toBe(201);
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe("https://toko.id");
    expect(insertMessageLog).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: "t1",
        direction: "incoming",
        conversationId: "conv1",
        quotaCount: 0,
      }),
    );
  });

  it("handles OPTIONS preflight", async () => {
    const req = new Request("http://localhost/api/public/livechat/messages", {
      method: "OPTIONS",
      headers: { origin: "https://toko.id" },
    });
    const res = await OPTIONS(req);
    expect(res.status).toBe(204);
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe("https://toko.id");
  });

  it("returns 404 on POST and GET when widget is missing or inactive", async () => {
    vi.mocked(getLivechatWidgetByKey).mockResolvedValue({
      tenantId: "t1",
      channelAccountId: "ca1",
      widgetKey: "lc_1",
      allowedDomains: ["https://toko.id"],
      theme: {},
      preChatForm: {},
      offlineMessage: "",
      isActive: false,
    });
    const token = await signVisitorToken({
      visitorSessionId: "vs_1",
      widgetKey: "lc_1",
      tenantId: "t1",
      channelAccountId: "ca1",
    });

    const postReq = new Request("http://localhost/api/public/livechat/messages", {
      method: "POST",
      headers: { origin: "https://toko.id", authorization: `Bearer ${token}` },
      body: JSON.stringify({ body: "Halo" }),
    });
    expect((await POST(postReq)).status).toBe(404);

    vi.mocked(getLivechatWidgetByKey).mockResolvedValue(null);
    const getReq = new Request("http://localhost/api/public/livechat/messages", {
      method: "GET",
      headers: { origin: "https://toko.id", authorization: `Bearer ${token}` },
    });
    expect((await GET(getReq)).status).toBe(404);
  });
});
