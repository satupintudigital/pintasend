import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockRequireInboxPrincipal,
  mockLoadMemberInboxAccess,
  mockCanViewConversation,
  mockGetChatD1,
  mockQueryOne,
  mockPutMediaObject,
  mockGetMediaObject,
  mockCheckStorageQuota,
  mockRecordMediaAsset,
  mockGatewayGetMedia,
} = vi.hoisted(() => ({
  mockRequireInboxPrincipal: vi.fn(),
  mockLoadMemberInboxAccess: vi.fn(),
  mockCanViewConversation: vi.fn(),
  mockGetChatD1: vi.fn(),
  mockQueryOne: vi.fn(),
  mockPutMediaObject: vi.fn(),
  mockGetMediaObject: vi.fn(),
  mockCheckStorageQuota: vi.fn(),
  mockRecordMediaAsset: vi.fn(),
  mockGatewayGetMedia: vi.fn(),
}));

vi.mock("@/app/api/inbox/_access", () => ({
  requireInboxPrincipal: mockRequireInboxPrincipal,
  loadMemberInboxAccess: mockLoadMemberInboxAccess,
}));

vi.mock("@/lib/abac", () => ({
  canViewConversation: mockCanViewConversation,
  forbidden: () => new Response("Forbidden", { status: 403 }),
}));

vi.mock("@/lib/d1Chat", () => ({
  getChatD1: mockGetChatD1,
  queryChatD1One: vi.fn(),
  changesChatD1: vi.fn(),
}));

vi.mock("@/lib/db", () => ({
  queryOne: mockQueryOne,
  query: vi.fn().mockResolvedValue([]),
}));

vi.mock("@/lib/r2", () => ({
  putMediaObject: mockPutMediaObject,
  getMediaObject: mockGetMediaObject,
}));

vi.mock("@/lib/storage", () => ({
  checkStorageQuota: mockCheckStorageQuota,
  recordMediaAsset: mockRecordMediaAsset,
}));

vi.mock("@/lib/gateway", () => ({
  gateway: { getMedia: mockGatewayGetMedia },
  GatewayError: class GatewayError extends Error {},
}));

import { POST } from "./route";

describe("POST /api/inbox/conversations/[id]/messages/[messageId]/media", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetChatD1.mockResolvedValue(null);
    mockRequireInboxPrincipal.mockResolvedValue({
      ok: true,
      principal: { id: "user-1", tenantId: "tenant-1", role: "member" },
    });
    mockLoadMemberInboxAccess.mockResolvedValue({ scope: "all", memberTeamIds: [] });
    mockCanViewConversation.mockReturnValue(true);
    mockCheckStorageQuota.mockResolvedValue({ ok: true, quota: {} });
    mockPutMediaObject.mockResolvedValue(undefined);
    mockRecordMediaAsset.mockResolvedValue("asset-1");
  });

  it("archives gateway WhatsApp media into R2 MediaAsset with structured key", async () => {
    mockQueryOne
      .mockResolvedValueOnce({
        id: "conv-1",
        tenantId: "tenant-1",
        externalThreadId: "628123456@s.whatsapp.net",
        assignedAgentId: "user-1",
        teamId: null,
        channelType: "whatsapp_baileys",
        channelExternalId: "dev-1",
        contactName: "Mhd Iqbal",
        contactChatId: "628123456",
      })
      .mockResolvedValueOnce({
        id: "msg-abc123",
        mediaUrl: null,
        messageId: "wamid-1",
        type: "image",
        body: "Bukti Transfer",
        mimetype: "image/jpeg",
        createdAt: "2026-12-17T08:00:00.000Z",
      })
      .mockResolvedValueOnce(null); // no existing MediaAsset

    const fakeBytes = new Uint8Array([1, 2, 3, 4]);
    mockGatewayGetMedia.mockResolvedValue(
      new Response(fakeBytes, {
        status: 200,
        headers: { "content-type": "image/jpeg" },
      }),
    );

    const res = await POST(
      new Request("https://pintasend.test/api/inbox/conversations/conv-1/messages/msg-abc123/media", {
        method: "POST",
      }),
      { params: Promise.resolve({ id: "conv-1", messageId: "msg-abc123" }) },
    );

    expect(res.status).toBe(201);
    const json = (await res.json()) as {
      ok: boolean;
      data: { r2Key: string; mediaUrl: string; sizeBytes: number };
    };
    expect(json.ok).toBe(true);
    expect(json.data.r2Key).toMatch(/^tenant-1\/WhatsApp\/Mhd-Iqbal\/\d{4}-\d{2}\//);
    expect(json.data.mediaUrl).toBe(`/api/media/${json.data.r2Key}`);
    expect(json.data.sizeBytes).toBe(4);
    expect(mockPutMediaObject).toHaveBeenCalledTimes(1);
    expect(mockRecordMediaAsset).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: "tenant-1",
        r2Key: json.data.r2Key,
        conversationId: "conv-1",
        uploadedByUserId: "user-1",
        source: "inbox_download",
      }),
    );
  });

  it("is idempotent when MediaAsset already exists for the structured key", async () => {
    mockQueryOne
      .mockResolvedValueOnce({
        id: "conv-1",
        tenantId: "tenant-1",
        externalThreadId: "628123456@s.whatsapp.net",
        assignedAgentId: "user-1",
        teamId: null,
        channelType: "whatsapp_baileys",
        channelExternalId: "dev-1",
        contactName: "Mhd Iqbal",
        contactChatId: "628123456",
      })
      .mockResolvedValueOnce({
        id: "msg-abc123",
        mediaUrl: null,
        messageId: "wamid-1",
        type: "image",
        body: "Bukti Transfer",
        mimetype: "image/jpeg",
        createdAt: "2026-12-17T08:00:00.000Z",
      })
      .mockResolvedValueOnce({
        id: "asset-existing",
        r2Key: "tenant-1/WhatsApp/Mhd-Iqbal/2026-12/existing.jpg",
        filename: "existing.jpg",
        sizeBytes: 4,
      });

    const res = await POST(
      new Request("https://pintasend.test/api/inbox/conversations/conv-1/messages/msg-abc123/media", {
        method: "POST",
      }),
      { params: Promise.resolve({ id: "conv-1", messageId: "msg-abc123" }) },
    );

    expect(res.status).toBe(200);
    expect(mockGatewayGetMedia).not.toHaveBeenCalled();
    expect(mockPutMediaObject).not.toHaveBeenCalled();
    expect(mockRecordMediaAsset).not.toHaveBeenCalled();
  });
});
