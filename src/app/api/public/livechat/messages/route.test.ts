import { describe, it, expect, vi, beforeEach } from "vitest";
import { GET, POST, OPTIONS } from "./route";
import { signVisitorToken } from "@/lib/channels/livechat";
import { insertMessageLog } from "@/lib/messageStore";
import { getLivechatWidgetByKey } from "@/lib/inbox/livechatStore";

import {
  LIVECHAT_MEDIA_BLOCKED_ERROR,
  LIVECHAT_OCR_PENDING_PIPELINE_ERROR,
  LIVECHAT_OCR_QUOTA_EXCEEDED_ERROR,
} from "@/lib/ai/inputGuard";
import { checkOcrAccess } from "@/lib/ocr/gate";
import { queryOne } from "@/lib/db";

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
  queryOne: vi.fn(async () => null),
}));

vi.mock("@/lib/d1Chat", () => ({
  getChatD1: vi.fn(async () => null),
  queryChatD1: vi.fn(async () => []),
  queryChatD1One: vi.fn(async () => null),
}));

vi.mock("@/lib/ocr/gate", () => ({
  isOcrImageMedia: vi.fn(
    ({ type, mimetype }: { type?: string | null; mimetype?: string | null }) =>
      type?.trim().toLowerCase() === "image" ||
      (mimetype?.trim().toLowerCase().startsWith("image/") ?? false),
  ),
  checkOcrAccess: vi.fn(),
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

  describe("OCR gate on unassigned media", () => {
    const activeWidget = {
      tenantId: "t1",
      channelAccountId: "ca1",
      widgetKey: "lc_1",
      allowedDomains: ["https://toko.id"],
      theme: {},
      preChatForm: {},
      offlineMessage: "",
      isActive: true,
    };

    async function postMedia(payload: Record<string, unknown>) {
      vi.mocked(getLivechatWidgetByKey).mockResolvedValue(activeWidget);
      vi.mocked(queryOne).mockResolvedValue({ assignedAgentId: null });
      const token = await signVisitorToken({
        visitorSessionId: "vs_1",
        widgetKey: "lc_1",
        tenantId: "t1",
        channelAccountId: "ca1",
      });
      return POST(
        new Request("http://localhost/api/public/livechat/messages", {
          method: "POST",
          headers: { origin: "https://toko.id", authorization: `Bearer ${token}` },
          body: JSON.stringify(payload),
        }),
      );
    }

    it("blocks non-image video when unassigned with MEDIA_BLOCKED without calling checkOcrAccess", async () => {
      const res = await postMedia({ type: "video", mediaUrl: "https://cdn.example.com/v.mp4" });
      expect(res.status).toBe(403);
      expect(res.headers.get("Access-Control-Allow-Origin")).toBe("https://toko.id");
      await expect(res.json()).resolves.toEqual({
        error: LIVECHAT_MEDIA_BLOCKED_ERROR,
        code: "MEDIA_BLOCKED",
      });
      expect(checkOcrAccess).not.toHaveBeenCalled();
      expect(insertMessageLog).not.toHaveBeenCalled();
    });

    it("blocks image when addon_required with OCR_BLOCKED", async () => {
      vi.mocked(checkOcrAccess).mockResolvedValueOnce({
        allowed: false,
        tier: null,
        source: null,
        used: 0,
        max: 0,
        baseQuota: 0,
        overflowUsed: 0,
        overflowAiUnits: 0,
        periodKey: null,
        reason: "addon_required",
      });
      const res = await postMedia({ type: "image", mediaUrl: "https://cdn.example.com/i.jpg" });
      expect(res.status).toBe(403);
      expect(res.headers.get("Access-Control-Allow-Origin")).toBe("https://toko.id");
      await expect(res.json()).resolves.toEqual({
        error: LIVECHAT_MEDIA_BLOCKED_ERROR,
        code: "OCR_BLOCKED",
      });
      expect(checkOcrAccess).toHaveBeenCalledWith("t1", {
        media: { type: "image", mimetype: null },
      });
      expect(insertMessageLog).not.toHaveBeenCalled();
    });

    it("blocks image when quota_exceeded with OCR_QUOTA_EXCEEDED", async () => {
      vi.mocked(checkOcrAccess).mockResolvedValueOnce({
        allowed: false,
        tier: "basic",
        source: "addon",
        used: 1000,
        max: 1000,
        baseQuota: 1000,
        overflowUsed: 0,
        overflowAiUnits: 0,
        periodKey: "2026-12",
        reason: "quota_exceeded",
      });
      const res = await postMedia({ type: "image", mediaUrl: "https://cdn.example.com/i.jpg" });
      expect(res.status).toBe(403);
      expect(res.headers.get("Access-Control-Allow-Origin")).toBe("https://toko.id");
      await expect(res.json()).resolves.toEqual({
        error: LIVECHAT_OCR_QUOTA_EXCEEDED_ERROR,
        code: "OCR_QUOTA_EXCEEDED",
      });
      expect(insertMessageLog).not.toHaveBeenCalled();
    });

    it("returns OCR_PIPELINE_PENDING when allowed: true without inserting message log", async () => {
      vi.mocked(checkOcrAccess).mockResolvedValueOnce({
        allowed: true,
        tier: "basic",
        source: "addon",
        used: 5,
        max: 1000,
        baseQuota: 1000,
        overflowUsed: 0,
        overflowAiUnits: 0,
        periodKey: "2026-12",
        reason: "ok",
      });
      const res = await postMedia({ type: "image", mediaUrl: "https://cdn.example.com/i.jpg" });
      expect(res.status).toBe(403);
      expect(res.headers.get("Access-Control-Allow-Origin")).toBe("https://toko.id");
      await expect(res.json()).resolves.toEqual({
        error: LIVECHAT_OCR_PENDING_PIPELINE_ERROR,
        code: "OCR_PIPELINE_PENDING",
      });
      expect(insertMessageLog).not.toHaveBeenCalled();
    });
  });
});
