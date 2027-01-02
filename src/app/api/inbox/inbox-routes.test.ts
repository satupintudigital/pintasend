import { describe, it, expect, vi, beforeEach } from "vitest";
import { jwtVerify } from "jose";
import { GET as getMessages, POST as postMessage } from "./conversations/[id]/messages/route";
import { POST as postRead } from "./conversations/[id]/read/route";
import { PATCH as patchAssign } from "./conversations/[id]/assign/route";
import { GET as getWsToken } from "./ws-token/route";
import { GET as getCanned, POST as postCanned } from "./canned-responses/route";
import { auth } from "@/lib/auth";
import { query, queryOne } from "@/lib/db";
import { assertTenantCanOperate } from "@/lib/tenantGate";
import { getChannelAdapter } from "@/lib/channels/registry";
import { insertMessageLog } from "@/lib/messageStore";
import { publishRealtimeEvent } from "@/lib/realtime/publisher";
import { getRoutingConfigCached } from "@/lib/inbox/routing";

vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/db", () => ({ query: vi.fn(), queryOne: vi.fn() }));
vi.mock("@/lib/tenantGate", () => ({ assertTenantCanOperate: vi.fn() }));
vi.mock("@/lib/channels/registry", () => ({ getChannelAdapter: vi.fn() }));
vi.mock("@/lib/messageStore", () => ({ insertMessageLog: vi.fn() }));
vi.mock("@/lib/realtime/publisher", () => ({ publishRealtimeEvent: vi.fn() }));
vi.mock("@/lib/inbox/routing", () => ({
  getRoutingConfigCached: vi.fn(),
}));

const OWNER_SESSION = { user: { id: "u1", tenantId: "t1", role: "owner" } } as never;

describe("Inbox REST API routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(query).mockReset();
    vi.mocked(queryOne).mockReset();
    vi.mocked(query).mockResolvedValue([]);
    vi.mocked(assertTenantCanOperate).mockResolvedValue({ ok: true });
    vi.mocked(insertMessageLog).mockResolvedValue("ml-test");
    vi.mocked(publishRealtimeEvent).mockResolvedValue({ ok: true, skipped: false });
    vi.mocked(getRoutingConfigCached).mockResolvedValue({ teams: [] } as never);
  });

  it("GET /conversations/[id]/messages returns messages and resets unreadCount", async () => {
    vi.mocked(auth).mockResolvedValue(OWNER_SESSION);
    vi.mocked(queryOne).mockResolvedValueOnce({
      id: "conv-1",
      tenantId: "t1",
      channelAccountId: "ca-1",
      contactId: "ct-1",
      externalThreadId: "62812@c.us",
      status: "open",
      assignedAgentId: null,
      teamId: null,
      botPaused: false,
      channelType: "whatsapp_baileys",
      channelExternalId: "sess-1",
      channelConfigJson: "{}",
      channelDeviceId: "dev-1",
      channelName: "WA Utama",
      contactName: "Budi",
      contactChatId: "62812@c.us",
    });
    vi.mocked(query)
      .mockResolvedValueOnce([{ id: "m1", body: "Halo", direction: "incoming" }])
      .mockResolvedValueOnce([]);

    const res = await getMessages(new Request("http://localhost/api/inbox/conversations/conv-1/messages"), {
      params: Promise.resolve({ id: "conv-1" }),
    });
    expect(res.status).toBe(200);
    const json = (await res.json()) as { ok: boolean; data: unknown[] };
    expect(json.ok).toBe(true);
    expect(json.data).toHaveLength(1);
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining('"unreadCount" = 0'),
      ["conv-1", "t1"],
    );
  });

  it("POST /conversations/[id]/messages dispatches outbound via adapter, sets botPaused, and publishes event", async () => {
    vi.mocked(auth).mockResolvedValue(OWNER_SESSION);
    vi.mocked(queryOne).mockResolvedValueOnce({
      id: "conv-1",
      tenantId: "t1",
      channelAccountId: "ca-1",
      contactId: "ct-1",
      externalThreadId: "62812@c.us",
      status: "open",
      assignedAgentId: null,
      teamId: null,
      botPaused: false,
      hasWaitingRequest: 1,
      channelType: "whatsapp_baileys",
      channelExternalId: "sess-1",
      channelConfigJson: "{}",
      channelDeviceId: "dev-1",
      channelName: "WA Utama",
      contactName: "Budi",
      contactChatId: "62812@c.us",
    });
    const sendMessage = vi.fn().mockResolvedValue({ externalMessageId: "ext-123", status: "sent" });
    vi.mocked(getChannelAdapter).mockReturnValue({
      type: "whatsapp_baileys",
      normalizeInbound: vi.fn(),
      sendMessage,
    });
    vi.mocked(query).mockResolvedValueOnce([]);

    const res = await postMessage(
      new Request("http://localhost/api/inbox/conversations/conv-1/messages", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ body: "Halo kak, ada yang bisa dibantu?" }),
      }),
      { params: Promise.resolve({ id: "conv-1" }) },
    );

    expect(res.status).toBe(201);
    expect(sendMessage).toHaveBeenCalledTimes(1);
    expect(insertMessageLog).toHaveBeenCalledWith(
      expect.objectContaining({
        conversationId: "conv-1",
        isInternalNote: false,
        senderType: "agent",
        senderUserId: "u1",
        quotaCount: 1,
      }),
    );
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining('"botPaused" = true'),
      ["conv-1", "t1", "u1"],
    );
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining('"assignedAgentId" = COALESCE("assignedAgentId", $3)'),
      ["conv-1", "t1", "u1"],
    );
    expect(publishRealtimeEvent).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId: "t1", type: "message.created" }),
    );
  });

  it("POST /conversations/[id]/messages with livechat channel passes quotaCount: 0", async () => {
    vi.mocked(auth).mockResolvedValue(OWNER_SESSION);
    vi.mocked(queryOne).mockResolvedValueOnce({
      id: "conv-lc-1",
      tenantId: "t1",
      channelAccountId: "ca-lc-1",
      contactId: "ct-lc-1",
      externalThreadId: "vs-1",
      status: "open",
      assignedAgentId: null,
      teamId: null,
      botPaused: false,
      hasWaitingRequest: 1,
      channelType: "livechat",
      channelExternalId: "wk-1",
      channelConfigJson: "{}",
      channelDeviceId: null,
      channelName: "Livechat Web",
      contactName: "Pengunjung",
      contactChatId: "vs-1",
    });
    const sendMessage = vi.fn().mockResolvedValue({ externalMessageId: "lc-ext-1", status: "sent" });
    vi.mocked(getChannelAdapter).mockReturnValue({
      type: "livechat",
      normalizeInbound: vi.fn(),
      sendMessage,
    });
    vi.mocked(query).mockResolvedValueOnce([]);

    const res = await postMessage(
      new Request("http://localhost/api/inbox/conversations/conv-lc-1/messages", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ body: "Halo dari agen livechat" }),
      }),
      { params: Promise.resolve({ id: "conv-lc-1" }) },
    );

    expect(res.status).toBe(201);
    expect(insertMessageLog).toHaveBeenCalledWith(
      expect.objectContaining({
        conversationId: "conv-lc-1",
        quotaCount: 0,
      }),
    );
  });

  it("POST /conversations/[id]/messages with isInternalNote skips channel adapter", async () => {
    vi.mocked(auth).mockResolvedValue(OWNER_SESSION);
    vi.mocked(queryOne).mockResolvedValueOnce({
      id: "conv-1",
      tenantId: "t1",
      channelAccountId: "ca-1",
      contactId: "ct-1",
      externalThreadId: "62812@c.us",
      status: "open",
      assignedAgentId: null,
      teamId: null,
      botPaused: false,
      channelType: "whatsapp_baileys",
      channelExternalId: "sess-1",
      channelConfigJson: "{}",
      channelDeviceId: "dev-1",
      channelName: "WA Utama",
      contactName: "Budi",
      contactChatId: "62812@c.us",
    });
    vi.mocked(query).mockResolvedValueOnce([]);

    const res = await postMessage(
      new Request("http://localhost/api/inbox/conversations/conv-1/messages", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ body: "Catatan internal", isInternalNote: true }),
      }),
      { params: Promise.resolve({ id: "conv-1" }) },
    );

    expect(res.status).toBe(201);
    expect(getChannelAdapter).not.toHaveBeenCalled();
    expect(insertMessageLog).toHaveBeenCalledWith(
      expect.objectContaining({ isInternalNote: true }),
    );
    expect(publishRealtimeEvent).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId: "t1", type: "message.note" }),
    );
  });

  it("POST /conversations/[id]/messages blocks operator reply when no operator request exists", async () => {
    vi.mocked(auth).mockResolvedValue(OWNER_SESSION);
    vi.mocked(queryOne).mockResolvedValueOnce({
      id: "conv-1",
      tenantId: "t1",
      channelAccountId: "ca-1",
      contactId: "ct-1",
      externalThreadId: "62812@c.us",
      status: "open",
      assignedAgentId: null,
      teamId: null,
      botPaused: false,
      hasWaitingRequest: 0,
      channelType: "whatsapp_baileys",
      channelExternalId: "sess-1",
      channelConfigJson: "{}",
      channelDeviceId: "dev-1",
      channelName: "WA Utama",
      contactName: "Budi",
      contactChatId: "62812@c.us",
    });

    const res = await postMessage(
      new Request("http://localhost/api/inbox/conversations/conv-1/messages", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ body: "Halo" }),
      }),
      { params: Promise.resolve({ id: "conv-1" }) },
    );

    expect(res.status).toBe(409);
    const json = (await res.json()) as { error: string };
    expect(json.error).toContain("Claim percakapan terlebih dahulu");
    expect(getChannelAdapter).not.toHaveBeenCalled();
    expect(insertMessageLog).not.toHaveBeenCalled();
  });

  it("PATCH /conversations/[id]/assign updates assignment, records ConversationEvent, and publishes event", async () => {
    vi.mocked(auth).mockResolvedValue(OWNER_SESSION);
    vi.mocked(queryOne)
      .mockResolvedValueOnce({
        id: "conv-1",
        tenantId: "t1",
        assignedAgentId: null,
        teamId: null,
        status: "open",
      })
      .mockResolvedValueOnce({ id: "u2" })
      .mockResolvedValueOnce({ id: "team-1" })
      .mockResolvedValueOnce({
        id: "conv-1",
        tenantId: "t1",
        assignedAgentId: "u2",
        teamId: "team-1",
        status: "pending",
      });
    vi.mocked(query).mockResolvedValueOnce([]);

    const res = await patchAssign(
      new Request("http://localhost/api/inbox/conversations/conv-1/assign", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ assignedAgentId: "u2", teamId: "team-1", status: "pending" }),
      }),
      { params: Promise.resolve({ id: "conv-1" }) },
    );

    expect(res.status).toBe(200);
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO "ConversationEvent"'),
      expect.arrayContaining(["t1", "conv-1", "u1"]),
    );
    expect(publishRealtimeEvent).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId: "t1", type: "conversation.updated" }),
    );
  });

  it("PATCH /conversations/[id]/assign blocks member from assigning to another agent", async () => {
    vi.mocked(auth).mockResolvedValue({
      user: { id: "m1", tenantId: "t1", role: "member" },
    } as never);
    vi.mocked(queryOne)
      .mockResolvedValueOnce({
        id: "conv-1",
        tenantId: "t1",
        assignedAgentId: null,
        teamId: null,
        status: "open",
      })
      .mockResolvedValueOnce({ inboxScope: "assigned_only" });

    const res = await patchAssign(
      new Request("http://localhost/api/inbox/conversations/conv-1/assign", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ assignedAgentId: "u2" }),
      }),
      { params: Promise.resolve({ id: "conv-1" }) },
    );

    expect(res.status).toBe(403);
    expect(publishRealtimeEvent).not.toHaveBeenCalled();
  });

  it("PATCH /conversations/[id]/assign rejects cross-tenant assignedAgentId with 400", async () => {
    vi.mocked(auth).mockResolvedValue(OWNER_SESSION);
    vi.mocked(queryOne)
      .mockResolvedValueOnce({
        id: "conv-1",
        tenantId: "t1",
        assignedAgentId: null,
        teamId: null,
        status: "open",
      })
      .mockResolvedValueOnce(undefined);

    const res = await patchAssign(
      new Request("http://localhost/api/inbox/conversations/conv-1/assign", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ assignedAgentId: "foreign-user-999" }),
      }),
      { params: Promise.resolve({ id: "conv-1" }) },
    );

    expect(res.status).toBe(400);
    expect(publishRealtimeEvent).not.toHaveBeenCalled();
  });

  it("GET /ws-token returns valid 15m JWT signed with jose", async () => {
    vi.mocked(auth).mockResolvedValue(OWNER_SESSION);
    process.env.REALTIME_JWT_SECRET = "test-realtime-secret-key-32-chars!";
    const res = await getWsToken();
    expect(res.status).toBe(200);
    const json = (await res.json()) as { ok: boolean; token: string; expiresIn: number; tenantId: string };
    expect(json.ok).toBe(true);
    expect(json.expiresIn).toBe(900);
    expect(json.tenantId).toBe("t1");

    const verified = await jwtVerify(json.token, new TextEncoder().encode(process.env.REALTIME_JWT_SECRET));
    expect(verified.payload.sub).toBe("u1");
    expect(verified.payload.tenantId).toBe("t1");
    expect(verified.payload.role).toBe("owner");
  });

  it("GET and POST /canned-responses list and upsert shortcuts", async () => {
    vi.mocked(auth).mockResolvedValue(OWNER_SESSION);
    vi.mocked(query).mockResolvedValueOnce([{ id: "cr-1", shortcut: "salam", title: "Salam", body: "Halo!" }]);
    const getRes = await getCanned(new Request("http://localhost/api/inbox/canned-responses"));
    expect(getRes.status).toBe(200);
    const getJson = (await getRes.json()) as { ok: boolean; data: unknown[] };
    expect(getJson.data).toHaveLength(1);

    vi.mocked(queryOne).mockResolvedValueOnce({
      id: "cr-2",
      tenantId: "t1",
      shortcut: "ongkir",
      title: "Info Ongkir",
      body: "Gratis ongkir min 100rb",
      channelTypesJson: "[]",
      createdBy: "u1",
      createdAt: "2026-12-14T00:00:00Z",
      updatedAt: "2026-12-14T00:00:00Z",
    });
    const postRes = await postCanned(
      new Request("http://localhost/api/inbox/canned-responses", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ shortcut: "/ongkir", title: "Info Ongkir", body: "Gratis ongkir min 100rb" }),
      }),
    );
    expect(postRes.status).toBe(201);
  });

  it("POST /conversations/[id]/messages blocks reply in another agent's conversation even with a waiting row", async () => {
    vi.mocked(auth).mockResolvedValue(OWNER_SESSION);
    vi.mocked(queryOne).mockResolvedValueOnce({
      id: "conv-1", tenantId: "t1", channelAccountId: "ca-1", contactId: "ct-1",
      externalThreadId: "62812@c.us", status: "open", assignedAgentId: "u2", teamId: null,
      botPaused: false, hasWaitingRequest: 1, channelType: "whatsapp_baileys",
      channelExternalId: "sess-1", channelConfigJson: "{}", channelDeviceId: "dev-1",
      channelName: "WA Utama", contactName: "Budi", contactChatId: "62812@c.us",
    });
    const res = await postMessage(
      new Request("http://localhost/api/inbox/conversations/conv-1/messages", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ body: "Halo" }),
      }),
      { params: Promise.resolve({ id: "conv-1" }) },
    );
    expect(res.status).toBe(409);
    expect(getChannelAdapter).not.toHaveBeenCalled();
  });

  it("POST /conversations/[id]/messages blocks supervisor who has not claimed the conversation", async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: "s1", tenantId: "t1", role: "supervisor" } } as never);
    vi.mocked(queryOne).mockResolvedValueOnce({
      id: "conv-1", tenantId: "t1", channelAccountId: "ca-1", contactId: "ct-1",
      externalThreadId: "62812@c.us", status: "open", assignedAgentId: null, teamId: null,
      botPaused: false, hasWaitingRequest: 0, channelType: "whatsapp_baileys",
      channelExternalId: "sess-1", channelConfigJson: "{}", channelDeviceId: "dev-1",
      channelName: "WA Utama", contactName: "Budi", contactChatId: "62812@c.us",
    });
    const res = await postMessage(
      new Request("http://localhost/api/inbox/conversations/conv-1/messages", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ body: "Halo" }),
      }),
      { params: Promise.resolve({ id: "conv-1" }) },
    );
    expect(res.status).toBe(409);
  });

  it("POST /conversations/[id]/messages lets member make the waiting-request first reply and auto-claims the conversation", async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: "m1", tenantId: "t1", role: "member" } } as never);
    vi.mocked(queryOne)
      .mockResolvedValueOnce({
        id: "conv-1", tenantId: "t1", channelAccountId: "ca-1", contactId: "ct-1",
        externalThreadId: "62812@c.us", status: "pending", assignedAgentId: null, teamId: null,
        botPaused: false, hasWaitingRequest: 1, channelType: "whatsapp_baileys",
        channelExternalId: "sess-1", channelConfigJson: "{}", channelDeviceId: "dev-1",
        channelName: "WA Utama", contactName: "Budi", contactChatId: "62812@c.us",
      })
      .mockResolvedValueOnce({ inboxScope: "assigned_only" }); // loadMemberInboxAccess for member role
    const sendMessage = vi.fn().mockResolvedValue({ externalMessageId: "ext-9", status: "sent" });
    vi.mocked(getChannelAdapter).mockReturnValue({
      type: "whatsapp_baileys", normalizeInbound: vi.fn(), sendMessage,
    });
    vi.mocked(query).mockResolvedValueOnce([]);
    const res = await postMessage(
      new Request("http://localhost/api/inbox/conversations/conv-1/messages", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ body: "Baik kak, saya operator PintaSend" }),
      }),
      { params: Promise.resolve({ id: "conv-1" }) },
    );
    expect(res.status).toBe(201);
    expect(sendMessage).toHaveBeenCalledTimes(1);
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining('"assignedAgentId" = COALESCE("assignedAgentId", $3)'),
      ["conv-1", "t1", "m1"],
    );
  });

  it("POST /conversations/[id]/messages blocks the assigned agent when the conversation is resolved", async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: "u1", tenantId: "t1", role: "owner" } } as never);
    vi.mocked(queryOne).mockResolvedValueOnce({
      id: "conv-1", tenantId: "t1", channelAccountId: "ca-1", contactId: "ct-1",
      externalThreadId: "62812@c.us", status: "resolved", assignedAgentId: "u1", teamId: null,
      botPaused: false, hasWaitingRequest: 0, channelType: "whatsapp_baileys",
      channelExternalId: "sess-1", channelConfigJson: "{}", channelDeviceId: "dev-1",
      channelName: "WA Utama", contactName: "Budi", contactChatId: "62812@c.us",
    });
    const res = await postMessage(
      new Request("http://localhost/api/inbox/conversations/conv-1/messages", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ body: "Halo" }),
      }),
      { params: Promise.resolve({ id: "conv-1" }) },
    );
    const json = (await res.json()) as { error: string };
    expect(res.status).toBe(409);
    expect(json.error).toContain("Buka kembali percakapan");
  });

  it("POST /conversations/[id]/messages exempts platform_admin from assignment", async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: "p1", tenantId: "t1", role: "platform_admin" } } as never);
    vi.mocked(queryOne).mockResolvedValueOnce({
      id: "conv-1", tenantId: "t1", channelAccountId: "ca-1", contactId: "ct-1",
      externalThreadId: "62812@c.us", status: "open", assignedAgentId: null, teamId: null,
      botPaused: false, hasWaitingRequest: 0, channelType: "whatsapp_baileys",
      channelExternalId: "sess-1", channelConfigJson: "{}", channelDeviceId: "dev-1",
      channelName: "WA Utama", contactName: "Budi", contactChatId: "62812@c.us",
    });
    const sendMessage = vi.fn().mockResolvedValue({ externalMessageId: "ext-p", status: "sent" });
    vi.mocked(getChannelAdapter).mockReturnValue({
      type: "whatsapp_baileys", normalizeInbound: vi.fn(), sendMessage,
    });
    vi.mocked(query).mockResolvedValueOnce([]);
    const res = await postMessage(
      new Request("http://localhost/api/inbox/conversations/conv-1/messages", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ body: "Halo dari platform admin" }),
      }),
      { params: Promise.resolve({ id: "conv-1" }) },
    );
    expect(res.status).toBe(201);
  });

  it("POST /conversations/[id]/messages allows supervisor after claiming the conversation", async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: "s1", tenantId: "t1", role: "supervisor" } } as never);
    vi.mocked(queryOne).mockResolvedValueOnce({
      id: "conv-1", tenantId: "t1", channelAccountId: "ca-1", contactId: "ct-1",
      externalThreadId: "62812@c.us", status: "open", assignedAgentId: "s1", teamId: null,
      botPaused: false, hasWaitingRequest: 0, channelType: "whatsapp_baileys",
      channelExternalId: "sess-1", channelConfigJson: "{}", channelDeviceId: "dev-1",
      channelName: "WA Utama", contactName: "Budi", contactChatId: "62812@c.us",
    });
    const sendMessage = vi.fn().mockResolvedValue({ externalMessageId: "ext-s1", status: "sent" });
    vi.mocked(getChannelAdapter).mockReturnValue({
      type: "whatsapp_baileys", normalizeInbound: vi.fn(), sendMessage,
    });
    vi.mocked(query).mockResolvedValueOnce([]);
    const res = await postMessage(
      new Request("http://localhost/api/inbox/conversations/conv-1/messages", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ body: "Halo kak, saya supervisor yang menangani chat ini" }),
      }),
      { params: Promise.resolve({ id: "conv-1" }) },
    );
    expect(res.status).toBe(201);
  });

  it("GET /conversations/[id]/messages preserves unreadCount when impersonating", async () => {
    vi.mocked(auth).mockResolvedValue({
      user: {
        id: "admin-1",
        tenantId: "t1",
        role: "owner",
        impersonatedTenantId: "t1",
        originalAdminRole: "platform_admin",
      },
    } as never);
    vi.mocked(queryOne).mockResolvedValueOnce({
      id: "conv-1",
      tenantId: "t1",
      channelAccountId: "ca-1",
      contactId: "ct-1",
      externalThreadId: "62812@c.us",
      status: "open",
      assignedAgentId: null,
      teamId: null,
      botPaused: false,
      unreadCount: 3,
      channelType: "whatsapp_baileys",
      channelExternalId: "sess-1",
      channelConfigJson: "{}",
      channelDeviceId: "dev-1",
      channelName: "WA Utama",
      contactName: "Budi",
      contactChatId: "62812@c.us",
    });
    vi.mocked(query).mockResolvedValueOnce([{ id: "m1", body: "Halo", direction: "incoming" }]);

    const res = await getMessages(new Request("http://localhost/api/inbox/conversations/conv-1/messages"), {
      params: Promise.resolve({ id: "conv-1" }),
    });
    expect(res.status).toBe(200);
    expect(query).not.toHaveBeenCalledWith(
      expect.stringContaining('"unreadCount" = 0'),
      expect.anything(),
    );
  });

  it("POST /conversations/[id]/read skips DB update and returns existing unreadCount when impersonating", async () => {
    vi.mocked(auth).mockResolvedValue({
      user: {
        id: "admin-1",
        tenantId: "t1",
        role: "owner",
        impersonatedTenantId: "t1",
        originalAdminRole: "platform_admin",
      },
    } as never);
    vi.mocked(queryOne).mockResolvedValueOnce({
      id: "conv-1",
      tenantId: "t1",
      assignedAgentId: null,
      teamId: null,
      unreadCount: 4,
    });

    const res = await postRead(
      new Request("http://localhost/api/inbox/conversations/conv-1/read", { method: "POST" }),
      { params: Promise.resolve({ id: "conv-1" }) },
    );
    expect(res.status).toBe(200);
    const json = (await res.json()) as { ok: boolean; data: { id: string; unreadCount: number; skipped?: boolean } };
    expect(json.data).toEqual({ id: "conv-1", unreadCount: 4, skipped: true });
    expect(query).not.toHaveBeenCalledWith(
      expect.stringContaining('"unreadCount" = 0'),
      expect.anything(),
    );
  });

  it("POST /conversations/[id]/messages internal note preserves unreadCount when impersonating", async () => {
    vi.mocked(auth).mockResolvedValue({
      user: {
        id: "admin-1",
        tenantId: "t1",
        role: "owner",
        impersonatedTenantId: "t1",
        originalAdminRole: "platform_admin",
      },
    } as never);
    vi.mocked(queryOne).mockResolvedValueOnce({
      id: "conv-1",
      tenantId: "t1",
      channelAccountId: "ca-1",
      contactId: "ct-1",
      externalThreadId: "62812@c.us",
      status: "open",
      assignedAgentId: null,
      teamId: null,
      botPaused: false,
      unreadCount: 2,
      channelType: "whatsapp_baileys",
      channelExternalId: "sess-1",
      channelConfigJson: "{}",
      channelDeviceId: "dev-1",
      channelName: "WA Utama",
      contactName: "Budi",
      contactChatId: "62812@c.us",
    });

    const res = await postMessage(
      new Request("http://localhost/api/inbox/conversations/conv-1/messages", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ body: "Catatan admin", isInternalNote: true }),
      }),
      { params: Promise.resolve({ id: "conv-1" }) },
    );
    expect(res.status).toBe(201);
    expect(query).not.toHaveBeenCalledWith(
      expect.stringContaining('"unreadCount" = 0'),
      expect.anything(),
    );
  });

  it("POST /conversations/[id]/messages outbound reply preserves unreadCount when impersonating", async () => {
    vi.mocked(auth).mockResolvedValue({
      user: {
        id: "admin-1",
        tenantId: "t1",
        role: "owner",
        impersonatedTenantId: "t1",
        originalAdminRole: "platform_admin",
      },
    } as never);
    vi.mocked(queryOne).mockResolvedValueOnce({
      id: "conv-1",
      tenantId: "t1",
      channelAccountId: "ca-1",
      contactId: "ct-1",
      externalThreadId: "62812@c.us",
      status: "open",
      assignedAgentId: null,
      teamId: null,
      botPaused: false,
      hasWaitingRequest: 1,
      unreadCount: 2,
      channelType: "whatsapp_baileys",
      channelExternalId: "sess-1",
      channelConfigJson: "{}",
      channelDeviceId: "dev-1",
      channelName: "WA Utama",
      contactName: "Budi",
      contactChatId: "62812@c.us",
    });
    const sendMessage = vi.fn().mockResolvedValue({ externalMessageId: "ext-imp", status: "sent" });
    vi.mocked(getChannelAdapter).mockReturnValue({
      type: "whatsapp_baileys",
      normalizeInbound: vi.fn(),
      sendMessage,
    });
    vi.mocked(query).mockResolvedValueOnce([]);

    const res = await postMessage(
      new Request("http://localhost/api/inbox/conversations/conv-1/messages", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ body: "Balasan saat impersonate" }),
      }),
      { params: Promise.resolve({ id: "conv-1" }) },
    );
    expect(res.status).toBe(201);
    expect(query).not.toHaveBeenCalledWith(
      expect.stringContaining('"unreadCount" = 0'),
      expect.anything(),
    );
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining('"botPaused" = true'),
      ["conv-1", "t1", "admin-1"],
    );
  });

  it("GET /conversations/[id]/messages preserves unreadCount for platform_admin even when impersonatedTenantId is null", async () => {
    vi.mocked(auth).mockResolvedValue({
      user: {
        id: "admin-1",
        tenantId: "t1",
        role: "platform_admin",
        impersonatedTenantId: null,
      },
    } as never);
    vi.mocked(queryOne).mockResolvedValueOnce({
      id: "conv-1",
      tenantId: "t1",
      channelAccountId: "ca-1",
      contactId: "ct-1",
      externalThreadId: "62812@c.us",
      status: "open",
      assignedAgentId: null,
      teamId: null,
      botPaused: false,
      unreadCount: 5,
      channelType: "whatsapp_baileys",
      channelExternalId: "sess-1",
      channelConfigJson: "{}",
      channelDeviceId: "dev-1",
      channelName: "WA Utama",
      contactName: "Budi",
      contactChatId: "62812@c.us",
    });
    vi.mocked(query).mockResolvedValueOnce([{ id: "m1", body: "Halo", direction: "incoming" }]);

    const res = await getMessages(new Request("http://localhost/api/inbox/conversations/conv-1/messages"), {
      params: Promise.resolve({ id: "conv-1" }),
    });
    expect(res.status).toBe(200);
    expect(query).not.toHaveBeenCalledWith(
      expect.stringContaining('"unreadCount" = 0'),
      expect.anything(),
    );
  });

  it("POST /conversations/[id]/read preserves unreadCount for platform_admin even when impersonatedTenantId is null", async () => {
    vi.mocked(auth).mockResolvedValue({
      user: {
        id: "admin-1",
        tenantId: "t1",
        role: "platform_admin",
        impersonatedTenantId: null,
      },
    } as never);
    vi.mocked(queryOne).mockResolvedValueOnce({
      id: "conv-1",
      tenantId: "t1",
      assignedAgentId: null,
      teamId: null,
      unreadCount: 7,
    });

    const res = await postRead(
      new Request("http://localhost/api/inbox/conversations/conv-1/read", { method: "POST" }),
      { params: Promise.resolve({ id: "conv-1" }) },
    );
    expect(res.status).toBe(200);
    const json = (await res.json()) as { ok: boolean; data: { id: string; unreadCount: number; skipped?: boolean } };
    expect(json.data).toEqual({ id: "conv-1", unreadCount: 7, skipped: true });
    expect(query).not.toHaveBeenCalledWith(
      expect.stringContaining('"unreadCount" = 0'),
      expect.anything(),
    );
  });
});
