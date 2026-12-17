import { describe, it, expect, vi, beforeEach } from "vitest";
import { POST as retryMessage } from "./route";
import { auth } from "@/lib/auth";
import { query, queryOne } from "@/lib/db";
import { assertTenantCanOperate } from "@/lib/tenantGate";
import { getChannelAdapter } from "@/lib/channels/registry";
import { publishRealtimeEvent } from "@/lib/realtime/publisher";

vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/db", () => ({ query: vi.fn(), queryOne: vi.fn() }));
vi.mock("@/lib/tenantGate", () => ({ assertTenantCanOperate: vi.fn() }));
vi.mock("@/lib/channels/registry", () => ({ getChannelAdapter: vi.fn() }));
vi.mock("@/lib/realtime/publisher", () => ({ publishRealtimeEvent: vi.fn() }));

const MEMBER_SESSION = { user: { id: "m1", tenantId: "t1", role: "member" } } as never;

function convRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "conv-1",
    tenantId: "t1",
    channelAccountId: "ca-1",
    externalThreadId: "62812@c.us",
    assignedAgentId: null,
    teamId: null,
    status: "open",
    hasWaitingRequest: 0,
    channelType: "whatsapp_baileys",
    channelExternalId: "sess-1",
    channelConfigJson: "{}",
    channelDeviceId: "dev-1",
    ...overrides,
  };
}

function failedRow() {
  return {
    id: "ml-1",
    body: "Halo kak",
    type: "text",
    mediaUrl: null,
    mimetype: null,
    status: "failed",
    senderType: "agent",
    senderUserId: "m1",
    isInternalNote: false,
  };
}

function call() {
  return retryMessage(
    new Request("http://localhost/api/inbox/conversations/conv-1/messages/retry", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ messageId: "ml-1" }),
    }),
    { params: Promise.resolve({ id: "conv-1" }) },
  );
}

describe("POST /api/inbox/conversations/[id]/messages/retry", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(assertTenantCanOperate).mockResolvedValue({ ok: true });
    vi.mocked(publishRealtimeEvent).mockResolvedValue({ ok: true, skipped: false });
  });

  it("rejects unassigned member retry with 409 before touching the message row", async () => {
    vi.mocked(auth).mockResolvedValue(MEMBER_SESSION);
    vi.mocked(queryOne)
      .mockResolvedValueOnce(convRow())
      .mockResolvedValueOnce({ inboxScope: "assigned_only" });
    const res = await call();
    const json = (await res.json()) as { error: string };
    expect(res.status).toBe(409);
    expect(json.error).toContain("Claim percakapan terlebih dahulu");
    expect(query).not.toHaveBeenCalled();
  });

  it("rejects retry in another agent's conversation with 409", async () => {
    vi.mocked(auth).mockResolvedValue(MEMBER_SESSION);
    vi.mocked(queryOne)
      .mockResolvedValueOnce(convRow({ assignedAgentId: "u2" }))
      // Scope "all" agar lulus pemeriksaan canViewConversation; gate send
      // tetap memblokir member di percakapan agen lain dengan 409.
      .mockResolvedValueOnce({ inboxScope: "all" });
    const res = await call();
    expect(res.status).toBe(409);
    const json = (await res.json()) as { error: string };
    expect(json.error).toContain("belum ditugaskan kepada Anda");
  });

  it("resends a failed message for the assigned operator", async () => {
    vi.mocked(auth).mockResolvedValue(MEMBER_SESSION);
    vi.mocked(queryOne)
      .mockResolvedValueOnce(convRow({ assignedAgentId: "m1" }))
      .mockResolvedValueOnce({ inboxScope: "assigned_only" })
      .mockResolvedValueOnce(failedRow());
    const sendMessage = vi.fn().mockResolvedValue({ externalMessageId: "ext-r1", status: "sent" });
    vi.mocked(getChannelAdapter).mockReturnValue({
      type: "whatsapp_baileys", normalizeInbound: vi.fn(), sendMessage,
    });
    vi.mocked(query).mockResolvedValue([]);
    const res = await call();
    expect(res.status).toBe(200);
    expect(sendMessage).toHaveBeenCalledTimes(1);
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining("UPDATE \"MessageLog\" SET status = 'sent'"),
      expect.arrayContaining(["ml-1", "t1"]),
    );
  });

  it("auto-claims the conversation when retrying via the waiting-request arm", async () => {
    vi.mocked(auth).mockResolvedValue(MEMBER_SESSION);
    vi.mocked(queryOne)
      .mockResolvedValueOnce(convRow({ status: "pending", hasWaitingRequest: 1 }))
      .mockResolvedValueOnce({ inboxScope: "assigned_only" })
      .mockResolvedValueOnce(failedRow());
    const sendMessage = vi.fn().mockResolvedValue({ externalMessageId: "ext-r2", status: "sent" });
    vi.mocked(getChannelAdapter).mockReturnValue({
      type: "whatsapp_baileys", normalizeInbound: vi.fn(), sendMessage,
    });
    vi.mocked(query).mockResolvedValue([]);
    const res = await call();
    expect(res.status).toBe(200);
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining('"assignedAgentId" = COALESCE("assignedAgentId", $3)'),
      ["conv-1", "t1", "m1"],
    );
  });

  it("rejects retry on a resolved conversation with 409", async () => {
    vi.mocked(auth).mockResolvedValue(MEMBER_SESSION);
    vi.mocked(queryOne)
      .mockResolvedValueOnce(convRow({ assignedAgentId: "m1", status: "resolved" }))
      .mockResolvedValueOnce({ inboxScope: "assigned_only" });
    const res = await call();
    const json = (await res.json()) as { error: string };
    expect(res.status).toBe(409);
    expect(json.error).toContain("Buka kembali percakapan");
  });
});
