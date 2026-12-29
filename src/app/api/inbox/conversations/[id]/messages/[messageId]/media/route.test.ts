import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockRequireInboxPrincipal,
  mockLoadMemberInboxAccess,
  mockCanViewConversation,
  mockGetChatD1,
  mockQueryOne,
  mockPutObjectToDefault,
  mockGetObjectByStorage,
  mockCheckStorageQuota,
  mockRecordMediaAsset,
  mockFindMediaAssetBySourceMessage,
  mockGetMediaAssetById,
  mockResolveMediaAssetByKey,
  mockGatewayGetMedia,
} = vi.hoisted(() => ({
  mockRequireInboxPrincipal: vi.fn(),
  mockLoadMemberInboxAccess: vi.fn(),
  mockCanViewConversation: vi.fn(),
  mockGetChatD1: vi.fn(),
  mockQueryOne: vi.fn(),
  mockPutObjectToDefault: vi.fn(),
  mockGetObjectByStorage: vi.fn(),
  mockCheckStorageQuota: vi.fn(),
  mockRecordMediaAsset: vi.fn(),
  mockFindMediaAssetBySourceMessage: vi.fn(),
  mockGetMediaAssetById: vi.fn(),
  mockResolveMediaAssetByKey: vi.fn(),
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

vi.mock("@/lib/storage/router", () => ({
  putObjectToDefault: mockPutObjectToDefault,
  getObjectByStorage: mockGetObjectByStorage,
}));

vi.mock("@/lib/storage", () => ({
  checkStorageQuota: mockCheckStorageQuota,
  recordMediaAsset: mockRecordMediaAsset,
  findMediaAssetBySourceMessage: mockFindMediaAssetBySourceMessage,
  getMediaAssetById: mockGetMediaAssetById,
  resolveMediaAssetByKey: mockResolveMediaAssetByKey,
}));

vi.mock("@/lib/gateway", () => ({
  gateway: { getMedia: mockGatewayGetMedia },
  GatewayError: class GatewayError extends Error {},
}));

import { POST } from "./route";

const SAMPLE_CONV = {
  id: "conv-1",
  tenantId: "tenant-1",
  externalThreadId: "628123456@s.whatsapp.net",
  assignedAgentId: "user-1",
  teamId: null,
  channelType: "whatsapp_baileys",
  channelExternalId: "dev-1",
  contactName: "Mhd Iqbal",
  contactChatId: "628123456",
};

const SAMPLE_IMAGE_MSG = {
  id: "msg-abc123",
  mediaUrl: null,
  messageId: "wamid-1",
  type: "image",
  body: "Bukti Transfer",
  mimetype: "image/jpeg",
  createdAt: "2026-12-17T08:00:00.000Z",
};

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
    mockFindMediaAssetBySourceMessage.mockResolvedValue(null);
    mockGetMediaAssetById.mockResolvedValue(null);
    mockResolveMediaAssetByKey.mockResolvedValue(null);
    mockPutObjectToDefault.mockImplementation(
      async (input: { objectKey: string; data: Uint8Array }) => ({
        storageId: "sys-r2",
        objectKey: input.objectKey,
        sizeBytes: input.data.byteLength,
        sha256: "sha256deadbeef",
      }),
    );
    mockRecordMediaAsset.mockImplementation(
      async (input: { id: string; storageId: string; objectKey: string }) => ({
        id: input.id,
        storageId: input.storageId,
        objectKey: input.objectKey,
        mediaUrl: `/api/media/a/${input.id}`,
      }),
    );
  });

  it("archives gateway WhatsApp media into canonical key with opaque URL (manual)", async () => {
    mockQueryOne
      .mockResolvedValueOnce(SAMPLE_CONV)
      .mockResolvedValueOnce(SAMPLE_IMAGE_MSG);

    mockGatewayGetMedia.mockResolvedValue(
      new Response(new Uint8Array([1, 2, 3, 4]), {
        status: 200,
        headers: { "content-type": "image/jpeg" },
      }),
    );

    const res = await POST(
      new Request("https://pintasend.test/api/inbox/conversations/conv-1/messages/msg-abc123/media", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ auto: false }),
      }),
      { params: Promise.resolve({ id: "conv-1", messageId: "msg-abc123" }) },
    );

    expect(res.status).toBe(201);
    const json = (await res.json()) as {
      ok: boolean;
      data: { assetId: string; objectKey: string; mediaUrl: string; sizeBytes: number };
    };
    expect(json.ok).toBe(true);
    expect(json.data.objectKey).toMatch(/^tenants\/tenant-1\/inbox\/whatsapp\/Mhd-Iqbal\/\d{4}-\d{2}\//);
    expect(json.data.mediaUrl).toBe(`/api/media/a/${json.data.assetId}`);
    expect(json.data.sizeBytes).toBe(4);
    expect(mockPutObjectToDefault).toHaveBeenCalledTimes(1);
    expect(mockRecordMediaAsset).toHaveBeenCalledWith(
      expect.objectContaining({
        id: json.data.assetId,
        tenantId: "tenant-1",
        storageId: "sys-r2",
        objectKey: json.data.objectKey,
        sourceMessageId: "msg-abc123",
        conversationId: "conv-1",
        uploadedByUserId: "user-1",
        source: "inbox_download",
      }),
    );
  });

  it("auto-save saves image with source inbox_preview and opaque mediaUrl", async () => {
    mockQueryOne
      .mockResolvedValueOnce(SAMPLE_CONV)
      .mockResolvedValueOnce(SAMPLE_IMAGE_MSG);

    mockGatewayGetMedia.mockResolvedValue(
      new Response(new Uint8Array([9, 8, 7]), {
        status: 200,
        headers: { "content-type": "image/png" },
      }),
    );

    const res = await POST(
      new Request("https://pintasend.test/api/inbox/conversations/conv-1/messages/msg-abc123/media", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ auto: true }),
      }),
      { params: Promise.resolve({ id: "conv-1", messageId: "msg-abc123" }) },
    );

    expect(res.status).toBe(201);
    const json = (await res.json()) as {
      ok: boolean;
      data: { assetId: string; mediaUrl: string };
    };
    expect(json.ok).toBe(true);
    expect(json.data.mediaUrl).toBe(`/api/media/a/${json.data.assetId}`);
    expect(mockRecordMediaAsset).toHaveBeenCalledWith(
      expect.objectContaining({
        source: "inbox_preview",
        sourceMessageId: "msg-abc123",
      }),
    );
  });

  it("auto-save soft-skips non-image (video/mp4)", async () => {
    mockQueryOne.mockResolvedValueOnce(SAMPLE_CONV).mockResolvedValueOnce({
      ...SAMPLE_IMAGE_MSG,
      type: "video",
      mimetype: "video/mp4",
    });

    const res = await POST(
      new Request("https://pintasend.test/api/inbox/conversations/conv-1/messages/msg-abc123/media", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ auto: true }),
      }),
      { params: Promise.resolve({ id: "conv-1", messageId: "msg-abc123" }) },
    );

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, skipped: true, reason: "not_image" });
    expect(mockGatewayGetMedia).not.toHaveBeenCalled();
    expect(mockPutObjectToDefault).not.toHaveBeenCalled();
  });

  it("auto-save soft-skips quota exceeded", async () => {
    mockQueryOne.mockResolvedValueOnce(SAMPLE_CONV).mockResolvedValueOnce(SAMPLE_IMAGE_MSG);
    mockGatewayGetMedia.mockResolvedValue(
      new Response(new Uint8Array([1, 2, 3]), {
        status: 200,
        headers: { "content-type": "image/jpeg" },
      }),
    );
    mockCheckStorageQuota.mockResolvedValue({
      ok: false,
      status: 413,
      error: "Kuota penuh",
      quota: {},
    });

    const res = await POST(
      new Request("https://pintasend.test/api/inbox/conversations/conv-1/messages/msg-abc123/media", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ auto: true }),
      }),
      { params: Promise.resolve({ id: "conv-1", messageId: "msg-abc123" }) },
    );

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, skipped: true, reason: "quota_exceeded" });
    expect(mockPutObjectToDefault).not.toHaveBeenCalled();
  });

  it("auto-save soft-skips storage errors", async () => {
    mockQueryOne.mockResolvedValueOnce(SAMPLE_CONV).mockResolvedValueOnce(SAMPLE_IMAGE_MSG);
    mockGatewayGetMedia.mockResolvedValue(
      new Response(new Uint8Array([1, 2, 3]), {
        status: 200,
        headers: { "content-type": "image/jpeg" },
      }),
    );
    mockPutObjectToDefault.mockRejectedValue(new Error("S3 timeout"));

    const res = await POST(
      new Request("https://pintasend.test/api/inbox/conversations/conv-1/messages/msg-abc123/media", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ auto: true }),
      }),
      { params: Promise.resolve({ id: "conv-1", messageId: "msg-abc123" }) },
    );

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, skipped: true, reason: "storage_error" });
  });

  it("is idempotent when MediaAsset already exists by sourceMessageId", async () => {
    mockQueryOne.mockResolvedValueOnce(SAMPLE_CONV).mockResolvedValueOnce(SAMPLE_IMAGE_MSG);
    mockFindMediaAssetBySourceMessage.mockResolvedValue({
      id: "asset-existing",
      r2Key: "tenants/tenant-1/inbox/whatsapp/Mhd-Iqbal/2026-12/existing.jpg",
      objectKey: "tenants/tenant-1/inbox/whatsapp/Mhd-Iqbal/2026-12/existing.jpg",
      mediaUrl: "/api/media/a/asset-existing",
      filename: "existing.jpg",
      sizeBytes: 4,
    });

    const res = await POST(
      new Request("https://pintasend.test/api/inbox/conversations/conv-1/messages/msg-abc123/media", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ auto: true }),
      }),
      { params: Promise.resolve({ id: "conv-1", messageId: "msg-abc123" }) },
    );

    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      ok: boolean;
      alreadySaved: boolean;
      data: { assetId: string; mediaUrl: string };
    };
    expect(json.ok).toBe(true);
    expect(json.alreadySaved).toBe(true);
    expect(json.data.mediaUrl).toBe("/api/media/a/asset-existing");
    expect(mockGatewayGetMedia).not.toHaveBeenCalled();
    expect(mockPutObjectToDefault).not.toHaveBeenCalled();
    expect(mockRecordMediaAsset).not.toHaveBeenCalled();
  });

  it("recognizes absolute /api/media/a/<assetId> URL as already saved without fetching gateway", async () => {
    mockQueryOne.mockResolvedValueOnce(SAMPLE_CONV).mockResolvedValueOnce({
      ...SAMPLE_IMAGE_MSG,
      mediaUrl: "https://pintasend.test/api/media/a/asset-abs-1",
    });
    mockGetMediaAssetById.mockResolvedValue({
      id: "asset-abs-1",
      tenantId: "tenant-1",
      r2Key: "tenants/tenant-1/attachments/2026-12/asset-abs-1-foto.png",
      objectKey: "tenants/tenant-1/attachments/2026-12/asset-abs-1-foto.png",
      mediaUrl: "/api/media/a/asset-abs-1",
      filename: "asset-abs-1-foto.png",
      sizeBytes: 1234,
    });

    const res = await POST(
      new Request("https://pintasend.test/api/inbox/conversations/conv-1/messages/msg-abc123/media", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ auto: true }),
      }),
      { params: Promise.resolve({ id: "conv-1", messageId: "msg-abc123" }) },
    );

    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      ok: boolean;
      alreadySaved: boolean;
      data: { assetId: string; mediaUrl: string; sizeBytes: number };
    };
    expect(json.ok).toBe(true);
    expect(json.alreadySaved).toBe(true);
    expect(json.data.assetId).toBe("asset-abs-1");
    expect(json.data.mediaUrl).toBe("/api/media/a/asset-abs-1");
    expect(json.data.sizeBytes).toBe(1234);
    expect(mockGetMediaAssetById).toHaveBeenCalledWith("asset-abs-1");
    expect(mockResolveMediaAssetByKey).not.toHaveBeenCalled();
    expect(mockGatewayGetMedia).not.toHaveBeenCalled();
    expect(mockPutObjectToDefault).not.toHaveBeenCalled();
  });

  it("manual save (auto: false) preserves HTTP 413 on quota exceeded", async () => {
    mockQueryOne.mockResolvedValueOnce(SAMPLE_CONV).mockResolvedValueOnce(SAMPLE_IMAGE_MSG);
    mockGatewayGetMedia.mockResolvedValue(
      new Response(new Uint8Array([1, 2, 3]), {
        status: 200,
        headers: { "content-type": "image/jpeg" },
      }),
    );
    mockCheckStorageQuota.mockResolvedValue({
      ok: false,
      status: 413,
      error: "Kuota penyimpanan penuh",
      quota: {},
    });

    const res = await POST(
      new Request("https://pintasend.test/api/inbox/conversations/conv-1/messages/msg-abc123/media", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ auto: false }),
      }),
      { params: Promise.resolve({ id: "conv-1", messageId: "msg-abc123" }) },
    );

    expect(res.status).toBe(413);
    expect(mockPutObjectToDefault).not.toHaveBeenCalled();
  });

  it("does not leak cross-tenant MediaAsset metadata for /api/media/a/<id>", async () => {
    mockQueryOne.mockResolvedValueOnce(SAMPLE_CONV).mockResolvedValueOnce({
      ...SAMPLE_IMAGE_MSG,
      mediaUrl: "/api/media/a/other-tenant-asset",
    });
    mockGetMediaAssetById.mockResolvedValueOnce({
      id: "other-tenant-asset",
      tenantId: "tenant-2",
      r2Key: "tenants/tenant-2/secret.jpg",
      objectKey: "tenants/tenant-2/secret.jpg",
      mediaUrl: "/api/media/a/other-tenant-asset",
      filename: "secret.jpg",
      sizeBytes: 9999,
    });

    const res = await POST(
      new Request("https://pintasend.test/api/inbox/conversations/conv-1/messages/msg-abc123/media", {
        method: "POST",
      }),
      { params: Promise.resolve({ id: "conv-1", messageId: "msg-abc123" }) },
    );

    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      ok: boolean;
      alreadySaved: boolean;
      data: Record<string, unknown>;
    };
    expect(json.alreadySaved).toBe(true);
    expect(json.data.assetId).toBeUndefined();
    expect(json.data.objectKey).toBeUndefined();
    expect(json.data.filename).toBeUndefined();
    expect(json.data.sizeBytes).toBeUndefined();
    expect(json.data.mediaUrl).toBe("/api/media/a/other-tenant-asset");
  });

  it("returns metadata for same-tenant /api/media/<key> and blocks cross-tenant key metadata", async () => {
    mockQueryOne.mockResolvedValueOnce(SAMPLE_CONV).mockResolvedValueOnce({
      ...SAMPLE_IMAGE_MSG,
      mediaUrl: "/api/media/tenants%2Ftenant-1%2Finbox%2Fa.jpg",
    });
    mockResolveMediaAssetByKey.mockResolvedValueOnce({
      id: "asset-same",
      tenantId: "tenant-1",
      r2Key: "tenants/tenant-1/inbox/a.jpg",
      objectKey: "tenants/tenant-1/inbox/a.jpg",
      mediaUrl: "/api/media/a/asset-same",
      filename: "a.jpg",
      sizeBytes: 321,
    });

    const okRes = await POST(
      new Request("https://pintasend.test/api/inbox/conversations/conv-1/messages/msg-abc123/media", {
        method: "POST",
      }),
      { params: Promise.resolve({ id: "conv-1", messageId: "msg-abc123" }) },
    );
    expect(okRes.status).toBe(200);
    const okJson = (await okRes.json()) as { data: Record<string, unknown> };
    expect(okJson.data.assetId).toBe("asset-same");
    expect(okJson.data.sizeBytes).toBe(321);

    mockQueryOne.mockResolvedValueOnce(SAMPLE_CONV).mockResolvedValueOnce({
      ...SAMPLE_IMAGE_MSG,
      mediaUrl: "/api/media/tenants%2Ftenant-2%2Finbox%2Fsecret.jpg",
    });
    mockResolveMediaAssetByKey.mockResolvedValueOnce({
      id: "asset-other",
      tenantId: "tenant-2",
      r2Key: "tenants/tenant-2/inbox/secret.jpg",
      objectKey: "tenants/tenant-2/inbox/secret.jpg",
      mediaUrl: "/api/media/a/asset-other",
      filename: "secret.jpg",
      sizeBytes: 999,
    });

    const crossRes = await POST(
      new Request("https://pintasend.test/api/inbox/conversations/conv-1/messages/msg-abc123/media", {
        method: "POST",
      }),
      { params: Promise.resolve({ id: "conv-1", messageId: "msg-abc123" }) },
    );
    expect(crossRes.status).toBe(200);
    const crossJson = (await crossRes.json()) as { data: Record<string, unknown> };
    expect(crossJson.data.assetId).toBeUndefined();
    expect(crossJson.data.objectKey).toBeUndefined();
  });

  it("returns 400 on malformed URI encoding in /api/media/a/", async () => {
    mockQueryOne.mockResolvedValueOnce(SAMPLE_CONV).mockResolvedValueOnce({
      ...SAMPLE_IMAGE_MSG,
      mediaUrl: "/api/media/a/%E0%A4%A",
    });

    const res = await POST(
      new Request("https://pintasend.test/api/inbox/conversations/conv-1/messages/msg-abc123/media", {
        method: "POST",
      }),
      { params: Promise.resolve({ id: "conv-1", messageId: "msg-abc123" }) },
    );

    expect(res.status).toBe(400);
    expect(mockGetMediaAssetById).not.toHaveBeenCalled();
  });
});
