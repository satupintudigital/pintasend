import { describe, it, expect, vi, beforeEach } from "vitest";
import { GET, POST, OPTIONS } from "./route";
import { signVisitorToken } from "@/lib/channels/livechat";
import { insertMessageLog } from "@/lib/messageStore";
import { publishRealtimeEvent } from "@/lib/realtime/publisher";
import { getLivechatWidgetByKey } from "@/lib/inbox/livechatStore";

import {
  LIVECHAT_MEDIA_BLOCKED_ERROR,
  LIVECHAT_OCR_QUOTA_EXCEEDED_ERROR,
} from "@/lib/ai/inputGuard";
import { checkOcrAccess } from "@/lib/ocr/gate";
import { runOcrPipeline } from "@/lib/ocr/pipeline";
import { maybeRunAiAutoReply } from "@/lib/ai/autoResponder";
import { getTenantConfig } from "@/lib/tenantConfig";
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

vi.mock("@/lib/ocr/pipeline", () => ({
  runOcrPipeline: vi.fn(),
}));

vi.mock("@/lib/ocr/mediaGuard", () => ({
  isSafeExternalImageUrl: vi.fn((u: string) => u.startsWith("https://cdn.example.com/")),
  fetchSafeExternalImage: vi.fn(async () => ({
    bytes: new Uint8Array([0xff, 0xd8, 0xff]),
    contentType: "image/jpeg",
  })),
}));

vi.mock("@/lib/ai/autoResponder", () => ({
  maybeRunAiAutoReply: vi.fn(async () => ({ handled: false })),
}));

vi.mock("@/lib/tenantConfig", () => ({
  getTenantConfig: vi.fn(async () => ({ addons: { aiChatAssistant: false } })),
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

    it("runs OCR pipeline when allowed: true, saves internal note & template reply, returns 201 with ocrStatus", async () => {
      vi.mocked(checkOcrAccess).mockResolvedValueOnce({
        allowed: true,
        tier: "smart",
        source: "addon",
        used: 5,
        max: 1000,
        baseQuota: 1000,
        overflowUsed: 0,
        overflowAiUnits: 0,
        periodKey: "2026-12",
        reason: "ok",
      });
      vi.mocked(runOcrPipeline).mockResolvedValueOnce({
        handled: true,
        status: "valid",
        tier: "smart",
        internalNote: "[OCR] status=valid",
        replyText: "Bukti transfer diterima.",
        replyMode: "template",
        shouldPassToAi: false,
        needsOperatorAttention: false,
      });
      const res = await postMedia({ type: "image", mediaUrl: "https://cdn.example.com/i.jpg" });
      expect(res.status).toBe(201);
      expect(res.headers.get("Access-Control-Allow-Origin")).toBe("https://toko.id");
      const json = await res.json();
      expect(json.ok).toBe(true);
      expect(json.data.ocrStatus).toBe("valid");
      expect(runOcrPipeline).toHaveBeenCalledTimes(1);
      expect(insertMessageLog).toHaveBeenCalledWith(
        expect.objectContaining({
          conversationId: "conv1",
          body: "[OCR] status=valid",
          isInternalNote: true,
          senderType: "system",
        }),
      );
      expect(insertMessageLog).toHaveBeenCalledWith(
        expect.objectContaining({
          conversationId: "conv1",
          direction: "outgoing",
          body: "Bukti transfer diterima.",
          senderType: "bot",
        }),
      );
      expect(publishRealtimeEvent).toHaveBeenCalledWith(
        expect.objectContaining({
          tenantId: "t1",
          type: "message.created",
          livechatSessionKey: "t1:vs_1",
        }),
      );
    });

    it("returns 403 MEDIA_BLOCKED when pipeline returns unsupported_media", async () => {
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
      vi.mocked(runOcrPipeline).mockResolvedValueOnce({
        handled: false,
        status: "unsupported_media",
        tier: "basic",
        internalNote: "",
        replyText: null,
        replyMode: null,
        shouldPassToAi: false,
        needsOperatorAttention: true,
      });
      const res = await postMedia({ type: "image", mediaUrl: "https://cdn.example.com/bad.svg" });
      expect(res.status).toBe(403);
      expect(res.headers.get("Access-Control-Allow-Origin")).toBe("https://toko.id");
      await expect(res.json()).resolves.toEqual({
        error: LIVECHAT_MEDIA_BLOCKED_ERROR,
        code: "MEDIA_BLOCKED",
      });
    });

    it("returns 201 with ocrStatus not_configured and sends replyText", async () => {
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
      vi.mocked(runOcrPipeline).mockResolvedValueOnce({
        handled: false,
        status: "not_configured",
        tier: "basic",
        internalNote: "[OCR] Belum dikonfigurasi",
        replyText: "Analisa gambar otomatis belum diaktifkan.",
        replyMode: "template",
        shouldPassToAi: false,
        needsOperatorAttention: true,
      });
      const res = await postMedia({ type: "image", mediaUrl: "https://cdn.example.com/i.jpg" });
      expect(res.status).toBe(201);
      expect(res.headers.get("Access-Control-Allow-Origin")).toBe("https://toko.id");
      const json = await res.json();
      expect(json.data.ocrStatus).toBe("not_configured");
    });

    it("runs hybrid maybeRunAiAutoReply when shouldPassToAi and addon active", async () => {
      vi.mocked(checkOcrAccess).mockResolvedValueOnce({
        allowed: true,
        tier: "smart",
        source: "addon",
        used: 5,
        max: 1000,
        baseQuota: 1000,
        overflowUsed: 0,
        overflowAiUnits: 0,
        periodKey: "2026-12",
        reason: "ok",
      });
      vi.mocked(getTenantConfig).mockResolvedValueOnce({ addons: { aiChatAssistant: true } } as never);
      vi.mocked(maybeRunAiAutoReply).mockResolvedValueOnce({ handled: true });
      vi.mocked(runOcrPipeline).mockResolvedValueOnce({
        handled: true,
        status: "valid",
        tier: "smart",
        internalNote: "[OCR] status=valid",
        replyText: "Template fallback",
        replyMode: "hybrid",
        shouldPassToAi: true,
        aiContextSummary: "[HASIL OCR: valid]",
        needsOperatorAttention: false,
      });
      const res = await postMedia({ type: "image", mediaUrl: "https://cdn.example.com/i.jpg", body: "ini buktinya" });
      expect(res.status).toBe(201);
      expect(maybeRunAiAutoReply).toHaveBeenCalledTimes(1);
    });

    it("rejects unsafe SSRF mediaUrl with 403 MEDIA_BLOCKED before persisting message", async () => {
      const res = await postMedia({ type: "image", mediaUrl: "https://127.0.0.1/secret.png" });
      expect(res.status).toBe(403);
      expect(res.headers.get("Access-Control-Allow-Origin")).toBe("https://toko.id");
      await expect(res.json()).resolves.toEqual({
        error: LIVECHAT_MEDIA_BLOCKED_ERROR,
        code: "MEDIA_BLOCKED",
      });
      expect(checkOcrAccess).not.toHaveBeenCalled();
      expect(insertMessageLog).not.toHaveBeenCalled();
      expect(runOcrPipeline).not.toHaveBeenCalled();
    });

    it("skips maybeRunAiAutoReply when conversation botPaused is true", async () => {
      vi.mocked(getLivechatWidgetByKey).mockResolvedValue(activeWidget);
      vi.mocked(queryOne).mockResolvedValue({ assignedAgentId: null, botPaused: true });
      vi.mocked(checkOcrAccess).mockResolvedValueOnce({
        allowed: true,
        tier: "smart",
        source: "addon",
        used: 5,
        max: 1000,
        baseQuota: 1000,
        overflowUsed: 0,
        overflowAiUnits: 0,
        periodKey: "2026-12",
        reason: "ok",
      });
      vi.mocked(getTenantConfig).mockResolvedValueOnce({ addons: { aiChatAssistant: true } } as never);
      vi.mocked(runOcrPipeline).mockResolvedValueOnce({
        handled: true,
        status: "valid",
        tier: "smart",
        internalNote: "[OCR] status=valid",
        replyText: "Template reply",
        replyMode: "hybrid",
        shouldPassToAi: true,
        aiContextSummary: "[HASIL OCR: valid]",
        needsOperatorAttention: false,
      });

      const token = await signVisitorToken({
        visitorSessionId: "vs_1",
        widgetKey: "lc_1",
        tenantId: "t1",
        channelAccountId: "ca1",
      });
      const res = await POST(
        new Request("http://localhost/api/public/livechat/messages", {
          method: "POST",
          headers: { origin: "https://toko.id", authorization: `Bearer ${token}` },
          body: JSON.stringify({ type: "image", mediaUrl: "https://cdn.example.com/i.jpg", body: "cek" }),
        }),
      );
      expect(res.status).toBe(201);
      expect(maybeRunAiAutoReply).not.toHaveBeenCalled();
    });
  });
});
