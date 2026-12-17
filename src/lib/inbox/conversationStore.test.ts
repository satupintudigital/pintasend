import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  ensureDeviceChannelAccount,
  recordConversationMessage,
  resolveOrCreateContact,
  resolveOrCreateConversation,
} from "./conversationStore";
import { queryOne, query } from "@/lib/db";

vi.mock("@/lib/db", () => ({
  queryOne: vi.fn(),
  query: vi.fn(),
}));

const mockedQueryOne = vi.mocked(queryOne);
const mockedQuery = vi.mocked(query);

beforeEach(() => {
  vi.clearAllMocks();
});

describe("resolveOrCreateConversation", () => {
  it("returns existing open conversation when found", async () => {
    mockedQueryOne.mockResolvedValueOnce({
      id: "conv-1",
      tenantId: "t1",
      channelAccountId: "ca-1",
      contactId: "c-1",
      externalThreadId: "62812@c.us",
      status: "open",
      assignedAgentId: null,
      botPaused: false,
    });

    const conv = await resolveOrCreateConversation({
      tenantId: "t1",
      channelAccountId: "ca-1",
      contactId: "c-1",
      externalThreadId: "62812@c.us",
    });

    expect(conv.id).toBe("conv-1");
    expect(mockedQuery).not.toHaveBeenCalled();
  });

  it("creates new conversation when no active thread exists", async () => {
    mockedQueryOne
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce({
        id: "conv-new",
        tenantId: "t1",
        channelAccountId: "ca-1",
        contactId: "c-1",
        externalThreadId: "62812@c.us",
        status: "open",
        assignedAgentId: null,
        botPaused: false,
      });

    const conv = await resolveOrCreateConversation({
      tenantId: "t1",
      channelAccountId: "ca-1",
      contactId: "c-1",
      externalThreadId: "62812@c.us",
    });

    expect(conv.id).toBe("conv-new");
  });
});

describe("ensureDeviceChannelAccount", () => {
  it("returns existing ChannelAccount when found", async () => {
    mockedQueryOne.mockResolvedValueOnce({
      id: "ca-1",
      tenantId: "t1",
      type: "whatsapp_baileys",
      externalId: "owa-1",
      configJson: "{}",
    });

    const ca = await ensureDeviceChannelAccount({
      tenantId: "t1",
      deviceId: "dev-1",
      sessionId: "owa-1",
      label: "HP Kasir",
    });

    expect(ca.id).toBe("ca-1");
    expect(mockedQuery).not.toHaveBeenCalled();
  });

  it("creates ChannelAccount on miss", async () => {
    mockedQuery.mockResolvedValueOnce([]);
    mockedQueryOne.mockResolvedValueOnce(undefined).mockResolvedValueOnce({
      id: "ca-new",
      tenantId: "t1",
      type: "whatsapp_baileys",
      externalId: "owa-1",
      configJson: "{}",
    });

    const ca = await ensureDeviceChannelAccount({
      tenantId: "t1",
      deviceId: "dev-1",
      sessionId: "owa-1",
      label: "HP Kasir",
    });

    expect(ca.id).toBe("ca-new");
    expect(mockedQuery).toHaveBeenCalledTimes(1);
  });
});

describe("resolveOrCreateContact", () => {
  it("returns existing contact via ContactIdentity", async () => {
    mockedQueryOne.mockResolvedValueOnce({ contactId: "c-1", name: "Budi" });

    const contact = await resolveOrCreateContact({
      tenantId: "t1",
      channelType: "whatsapp_baileys",
      externalUserId: "62812@c.us",
      name: "Budi",
      chatId: "62812@c.us",
    });

    expect(contact).toEqual({ id: "c-1", name: "Budi" });
    expect(mockedQuery).not.toHaveBeenCalled();
  });

  it("creates Contact and ContactIdentity when none exist", async () => {
    mockedQueryOne.mockResolvedValueOnce(undefined).mockResolvedValueOnce(undefined);
    mockedQuery.mockResolvedValue([]);

    const contact = await resolveOrCreateContact({
      tenantId: "t1",
      channelType: "whatsapp_baileys",
      externalUserId: "62812@c.us",
      name: "Ani",
      chatId: "62812@c.us",
    });

    expect(contact.name).toBe("Ani");
    expect(contact.id).toBeTruthy();
    expect(mockedQuery).toHaveBeenCalledTimes(2);
  });
});

describe("recordConversationMessage", () => {
  it("increments unreadCount for incoming and keeps 0 delta for outgoing", async () => {
    mockedQuery.mockResolvedValue([]);

    await recordConversationMessage({
      tenantId: "t1",
      conversationId: "conv-1",
      direction: "incoming",
      preview: "Halo kak",
    });
    expect(mockedQuery.mock.calls[0][1]).toEqual(["conv-1", "Halo kak", "incoming", 1, "t1", false, false]);

    await recordConversationMessage({
      tenantId: "t1",
      conversationId: "conv-1",
      direction: "outgoing",
      preview: "Siap kak",
      operatorHandled: true,
    });
    expect(mockedQuery.mock.calls[1][1]).toEqual(["conv-1", "Siap kak", "outgoing", 0, "t1", false, true]);
  });
});
