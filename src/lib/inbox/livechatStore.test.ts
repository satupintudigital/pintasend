import { describe, it, expect, vi, beforeEach } from "vitest";
import { getLivechatWidgetByKey, isOriginAllowed } from "./livechatStore";
import { queryD1One } from "@/lib/d1";
import { queryOne } from "@/lib/db";
import { kvGetRaw, kvPutRaw } from "@/lib/cache/kv";

vi.mock("@/lib/d1", () => ({
  queryD1One: vi.fn(),
}));

vi.mock("@/lib/db", () => ({
  queryOne: vi.fn(),
}));
vi.mock("@/lib/cache/kv", () => ({
  kvGetRaw: vi.fn(),
  kvPutRaw: vi.fn(),
}));

describe("livechatStore", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(kvGetRaw).mockResolvedValue(null);
    vi.mocked(kvPutRaw).mockResolvedValue(undefined);
  });

  it("reads widget config from KV cache before D1/Neon", async () => {
    vi.mocked(kvGetRaw).mockResolvedValue(
      JSON.stringify({
        v: {
          widgetKey: "lc_kv",
          tenantId: "t_kv",
          channelAccountId: "ca",
          allowedDomains: [],
          theme: {},
          preChatForm: {},
          offlineMessage: "",
          isActive: true,
        },
        ts: Date.now(),
      }),
    );
    const res = await getLivechatWidgetByKey("lc_kv");
    expect(res?.tenantId).toBe("t_kv");
    expect(queryD1One).not.toHaveBeenCalled();
    expect(queryOne).not.toHaveBeenCalled();
  });

  it("writes KV on D1 hit", async () => {
    vi.mocked(queryD1One).mockResolvedValue({
      widgetKey: "lc_1",
      tenantId: "t1",
      channelAccountId: "ca1",
      allowedDomainsJson: '["https://toko.id"]',
      themeJson: '{"primary":"#000"}',
      preChatFormJson: '{"enabled":true}',
      offlineMessage: "Offline",
      isActive: 1,
    });
    await getLivechatWidgetByKey("lc_1");
    expect(kvPutRaw).toHaveBeenCalledWith(
      "tenant:cfg:widget:lc_1",
      expect.stringContaining('"tenantId":"t1"'),
      300,
    );
  });

  it("reads LivechatWidgetCache from D1 first without querying Neon", async () => {
    vi.mocked(queryD1One).mockResolvedValue({
      widgetKey: "lc_1",
      tenantId: "t1",
      channelAccountId: "ca1",
      allowedDomainsJson: '["https://toko.id"]',
      themeJson: '{"primary":"#000"}',
      preChatFormJson: '{"enabled":true}',
      offlineMessage: "Offline",
      isActive: 1,
    });

    const res = await getLivechatWidgetByKey("lc_1");
    expect(res).toEqual({
      widgetKey: "lc_1",
      tenantId: "t1",
      channelAccountId: "ca1",
      allowedDomains: ["https://toko.id"],
      theme: { primary: "#000" },
      preChatForm: { enabled: true },
      offlineMessage: "Offline",
      isActive: true,
    });
    expect(queryOne).not.toHaveBeenCalled();
  });

  it("falls back to Neon LivechatWidget when D1 misses or throws", async () => {
    vi.mocked(queryD1One).mockRejectedValue(new Error("D1 unavailable"));
    vi.mocked(queryOne).mockResolvedValue({
      widgetKey: "lc_2",
      tenantId: "t2",
      channelAccountId: "ca2",
      allowedDomainsJson: "[]",
      themeJson: "{}",
      preChatFormJson: '{"enabled":false}',
      offlineMessage: "Away",
      isActive: true,
    });

    const res = await getLivechatWidgetByKey("lc_2");
    expect(res?.tenantId).toBe("t2");
    expect(res?.allowedDomains).toEqual([]);
    expect(queryOne).toHaveBeenCalledTimes(1);
  });

  it("validates origins accurately", () => {
    expect(isOriginAllowed("https://evil.com", [])).toBe(true);
    expect(isOriginAllowed("https://toko.id", ["https://toko.id"])).toBe(true);
    expect(isOriginAllowed("https://evil.com", ["https://toko.id"])).toBe(false);
    expect(isOriginAllowed("", ["https://toko.id"])).toBe(false);
  });
});
