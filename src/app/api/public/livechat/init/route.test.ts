import { describe, it, expect, vi, beforeEach } from "vitest";
import { POST, OPTIONS } from "./route";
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

describe("POST /api/public/livechat/init", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns 404 for unknown widgetKey", async () => {
    vi.mocked(getLivechatWidgetByKey).mockResolvedValue(null);
    const req = new Request("http://localhost/api/public/livechat/init", {
      method: "POST",
      body: JSON.stringify({ widgetKey: "lc_unknown" }),
    });
    const res = await POST(req);
    expect(res.status).toBe(404);
  });

  it("returns 403 when Origin is not in allowedDomains", async () => {
    vi.mocked(getLivechatWidgetByKey).mockResolvedValue({
      tenantId: "t1",
      channelAccountId: "ca-lc-1",
      widgetKey: "lc_live_1",
      allowedDomains: ["https://toko.id"],
      theme: {},
      preChatForm: { enabled: true, fields: ["name"] },
      offlineMessage: "Offline",
      isActive: true,
    });
    const req = new Request("http://localhost/api/public/livechat/init", {
      method: "POST",
      headers: { origin: "https://evil.com" },
      body: JSON.stringify({ widgetKey: "lc_live_1" }),
    });
    const res = await POST(req);
    expect(res.status).toBe(403);
  });

  it("returns visitorToken, widget config, and CORS headers for allowed Origin", async () => {
    vi.mocked(getLivechatWidgetByKey).mockResolvedValue({
      tenantId: "t1",
      channelAccountId: "ca-lc-1",
      widgetKey: "lc_live_1",
      allowedDomains: ["https://toko.id"],
      theme: { primaryColor: "#00aa5b" },
      preChatForm: { enabled: true, fields: ["name", "phone"] },
      offlineMessage: "Offline",
      isActive: true,
    });
    const req = new Request("http://localhost/api/public/livechat/init", {
      method: "POST",
      headers: { origin: "https://toko.id" },
      body: JSON.stringify({ widgetKey: "lc_live_1" }),
    });
    const res = await POST(req);
    expect(res.status).toBe(200);
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe("https://toko.id");
    const json = (await res.json()) as Record<string, unknown>;
    expect(json.ok).toBe(true);
    expect(typeof json.visitorSessionId).toBe("string");
    expect(typeof json.visitorToken).toBe("string");
    expect(json.theme).toEqual({ primaryColor: "#00aa5b" });
    expect(json.offlineMessage).toBe("Offline");
  });

  it("handles OPTIONS preflight with CORS headers", async () => {
    const req = new Request("http://localhost/api/public/livechat/init", {
      method: "OPTIONS",
      headers: { origin: "https://toko.id" },
    });
    const res = await OPTIONS(req);
    expect(res.status).toBe(204);
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe("https://toko.id");
    expect(res.headers.get("Access-Control-Allow-Methods")).toContain("POST");
  });

  it("ignores unverified visitorSessionId and generates a fresh session ID", async () => {
    vi.mocked(getLivechatWidgetByKey).mockResolvedValue({
      tenantId: "t1",
      channelAccountId: "ca-lc-1",
      widgetKey: "lc_live_1",
      allowedDomains: ["https://toko.id"],
      theme: {},
      preChatForm: {},
      offlineMessage: "",
      isActive: true,
    });
    const req = new Request("http://localhost/api/public/livechat/init", {
      method: "POST",
      headers: { origin: "https://toko.id" },
      body: JSON.stringify({ widgetKey: "lc_live_1", visitorSessionId: "victim-session-123" }),
    });
    const res = await POST(req);
    expect(res.status).toBe(200);
    const json = (await res.json()) as Record<string, unknown>;
    expect(json.visitorSessionId).not.toBe("victim-session-123");
    expect(typeof json.visitorSessionId).toBe("string");
  });

  it("reuses visitorSessionId when matching valid visitorToken is presented", async () => {
    vi.mocked(getLivechatWidgetByKey).mockResolvedValue({
      tenantId: "t1",
      channelAccountId: "ca-lc-1",
      widgetKey: "lc_live_1",
      allowedDomains: ["https://toko.id"],
      theme: {},
      preChatForm: {},
      offlineMessage: "",
      isActive: true,
    });
    const firstReq = new Request("http://localhost/api/public/livechat/init", {
      method: "POST",
      headers: { origin: "https://toko.id" },
      body: JSON.stringify({ widgetKey: "lc_live_1" }),
    });
    const firstJson = (await (await POST(firstReq)).json()) as {
      visitorSessionId: string;
      visitorToken: string;
    };

    const secondReq = new Request("http://localhost/api/public/livechat/init", {
      method: "POST",
      headers: {
        origin: "https://toko.id",
        authorization: `Bearer ${firstJson.visitorToken}`,
      },
      body: JSON.stringify({
        widgetKey: "lc_live_1",
        visitorSessionId: firstJson.visitorSessionId,
      }),
    });
    const secondRes = await POST(secondReq);
    expect(secondRes.status).toBe(200);
    const secondJson = (await secondRes.json()) as { visitorSessionId: string };
    expect(secondJson.visitorSessionId).toBe(firstJson.visitorSessionId);
  });
});
