import { describe, it, expect, vi, beforeEach } from "vitest";
import { GET, PUT } from "./route";
import { auth } from "@/lib/auth";
import { query, queryOne } from "@/lib/db";
import { syncLivechatWidgetToD1 } from "@/lib/inbox/livechatStore";

vi.mock("@/lib/auth", () => ({
  auth: vi.fn(),
}));

vi.mock("@/lib/db", () => ({
  query: vi.fn(),
  queryOne: vi.fn(),
}));

vi.mock("@/lib/inbox/livechatStore", () => ({
  syncLivechatWidgetToD1: vi.fn().mockResolvedValue(undefined),
}));

describe("/api/channels/livechat", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("GET", () => {
    it("returns 401 when unauthenticated", async () => {
      vi.mocked(auth).mockResolvedValue(null as never);
      const res = await GET();
      expect(res.status).toBe(401);
    });

    it("returns null data when tenant has no livechat widget yet", async () => {
      vi.mocked(auth).mockResolvedValue({
        user: { id: "u1", role: "owner", tenantId: "t1" },
      } as never);
      vi.mocked(queryOne).mockResolvedValue(undefined);

      const res = await GET();
      expect(res.status).toBe(200);
      const json = (await res.json()) as { ok: boolean; data: unknown };
      expect(json).toEqual({ ok: true, canEdit: true, data: null });
    });

    it("returns parsed widget config when widget exists", async () => {
      vi.mocked(auth).mockResolvedValue({
        user: { id: "u1", role: "owner", tenantId: "t1" },
      } as never);
      vi.mocked(queryOne).mockResolvedValue({
        id: "lw1",
        tenantId: "t1",
        channelAccountId: "ca1",
        widgetKey: "lc_abc123",
        name: "Livechat Toko",
        allowedDomainsJson: '["https://toko.id"]',
        themeJson: '{"primaryColor":"#10b981"}',
        preChatFormJson: '{"enabled":true,"fields":["name","phone"]}',
        offlineMessage: "Sedang offline",
        isActive: true,
      });

      const res = await GET();
      expect(res.status).toBe(200);
      const json = (await res.json()) as { ok: boolean; data: Record<string, unknown> };
      expect(json.ok).toBe(true);
      expect(json.data).toEqual({
        tenantId: "t1",
        channelAccountId: "ca1",
        widgetKey: "lc_abc123",
        name: "Livechat Toko",
        allowedDomains: ["https://toko.id"],
        theme: { primaryColor: "#10b981" },
        preChatForm: { enabled: true, fields: ["name", "phone"] },
        offlineMessage: "Sedang offline",
        isActive: true,
      });
    });
  });

  describe("PUT", () => {
    it("returns 401 when unauthenticated", async () => {
      vi.mocked(auth).mockResolvedValue(null as never);
      const req = new Request("http://localhost/api/channels/livechat", {
        method: "PUT",
        body: JSON.stringify({}),
      });
      const res = await PUT(req);
      expect(res.status).toBe(401);
    });

    it("returns 403 when member role tries to update config", async () => {
      vi.mocked(auth).mockResolvedValue({
        user: { id: "u2", role: "member", tenantId: "t1" },
      } as never);
      const req = new Request("http://localhost/api/channels/livechat", {
        method: "PUT",
        body: JSON.stringify({ isActive: false }),
      });
      const res = await PUT(req);
      expect(res.status).toBe(403);
    });

    it("returns 400 when body is invalid JSON", async () => {
      vi.mocked(auth).mockResolvedValue({
        user: { id: "u1", role: "owner", tenantId: "t1" },
      } as never);
      const req = new Request("http://localhost/api/channels/livechat", {
        method: "PUT",
        body: "not-json",
      });
      const res = await PUT(req);
      expect(res.status).toBe(400);
    });

    it("creates ChannelAccount + LivechatWidget on first save and syncs to D1", async () => {
      vi.mocked(auth).mockResolvedValue({
        user: { id: "u1", role: "owner", tenantId: "t1" },
      } as never);
      vi.mocked(queryOne).mockResolvedValue(undefined);
      vi.mocked(query).mockResolvedValue([]);

      const req = new Request("http://localhost/api/channels/livechat", {
        method: "PUT",
        body: JSON.stringify({
          name: "CS Website",
          allowedDomains: ["https://toko.id"],
          theme: { primaryColor: "#10b981", title: "CS Toko" },
          preChatForm: { enabled: true, fields: ["name", "email"] },
          offlineMessage: "Tinggalkan pesan",
          isActive: true,
        }),
      });

      const res = await PUT(req);
      expect(res.status).toBe(200);
      const json = (await res.json()) as { ok: boolean; data: Record<string, unknown> };
      expect(json.ok).toBe(true);
      expect(typeof json.data.widgetKey).toBe("string");
      expect((json.data.widgetKey as string).startsWith("lc_")).toBe(true);
      expect(json.data.name).toBe("CS Website");
      expect(json.data.allowedDomains).toEqual(["https://toko.id"]);
      expect(query).toHaveBeenCalledTimes(2);
      expect(syncLivechatWidgetToD1).toHaveBeenCalledTimes(1);
      expect(syncLivechatWidgetToD1).toHaveBeenCalledWith(
        expect.objectContaining({
          tenantId: "t1",
          widgetKey: json.data.widgetKey,
          allowedDomains: ["https://toko.id"],
          isActive: true,
        }),
      );
    });

    it("updates existing LivechatWidget + ChannelAccount and syncs to D1", async () => {
      vi.mocked(auth).mockResolvedValue({
        user: { id: "u1", role: "tenant_admin", tenantId: "t1" },
      } as never);
      vi.mocked(queryOne).mockResolvedValue({
        id: "lw1",
        tenantId: "t1",
        channelAccountId: "ca1",
        widgetKey: "lc_existing",
      });
      vi.mocked(query).mockResolvedValue([]);

      const req = new Request("http://localhost/api/channels/livechat", {
        method: "PUT",
        body: JSON.stringify({
          name: "Livechat Baru",
          allowedDomains: ["https://a.com", "https://b.com"],
          theme: { primaryColor: "#000000" },
          preChatForm: { enabled: false, fields: [] },
          offlineMessage: "Offline",
          isActive: false,
        }),
      });

      const res = await PUT(req);
      expect(res.status).toBe(200);
      const json = (await res.json()) as { ok: boolean; data: Record<string, unknown> };
      expect(json.data.widgetKey).toBe("lc_existing");
      expect(json.data.isActive).toBe(false);
      expect(query).toHaveBeenCalledTimes(2);
      expect(syncLivechatWidgetToD1).toHaveBeenCalledWith(
        expect.objectContaining({
          widgetKey: "lc_existing",
          channelAccountId: "ca1",
          isActive: false,
        }),
      );
    });
  });
});
