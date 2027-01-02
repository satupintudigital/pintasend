import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "./route";
import { auth } from "@/lib/auth";
import { getChatD1, queryChatD1 } from "@/lib/d1Chat";
import { query, queryOne } from "@/lib/db";

vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/d1Chat", () => ({
  getChatD1: vi.fn(),
  queryChatD1: vi.fn(),
}));
vi.mock("@/lib/db", () => ({
  query: vi.fn(),
  queryOne: vi.fn(),
}));
vi.mock("@/lib/inbox/memberAccess", () => ({
  readMemberAccessCache: vi.fn().mockResolvedValue(null),
  writeMemberAccessCache: vi.fn().mockResolvedValue(undefined),
}));

const OWNER = { user: { id: "u-owner", tenantId: "t1", role: "owner" } } as never;
const MEMBER = { user: { id: "u-agent-1", tenantId: "t1", role: "member" } } as never;
const FAKE_D1 = { prepare: vi.fn() } as never;

describe("GET /api/inbox/notifications/waiting", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(auth).mockResolvedValue(OWNER);
    vi.mocked(getChatD1).mockResolvedValue(FAKE_D1);
    vi.mocked(query).mockResolvedValue([]);
    vi.mocked(queryOne).mockResolvedValue(undefined);
  });

  it("returns 401 when unauthenticated", async () => {
    vi.mocked(auth).mockResolvedValue(null as never);
    const res = await GET();
    expect(res.status).toBe(401);
  });

  it("returns empty list gracefully when D1 chat binding is unavailable", async () => {
    vi.mocked(getChatD1).mockResolvedValue(null);
    const res = await GET();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, data: { count: 0, items: [] } });
  });

  it("filters out another agent's pending conversation for assigned_only member", async () => {
    vi.mocked(auth).mockResolvedValue(MEMBER);
    vi.mocked(queryOne).mockResolvedValueOnce({ inboxScope: "assigned_only" });
    vi.mocked(queryChatD1).mockResolvedValueOnce([
      {
        conversationId: "c-mine",
        tenantId: "t1",
        assignedAgentId: "u-agent-1",
        teamId: null,
        contactName: "Andi",
        channelType: "whatsapp_baileys",
        waitingSince: "2027-01-01T10:00:00.000Z",
        lastMessagePreview: "Halo min",
        intent: "Tanya stok",
      },
      {
        conversationId: "c-other",
        tenantId: "t1",
        assignedAgentId: "u-agent-2",
        teamId: null,
        contactName: "Budi",
        channelType: "instagram",
        waitingSince: "2027-01-01T10:01:00.000Z",
        lastMessagePreview: "Butuh CS",
        intent: "Komplain",
      },
      {
        conversationId: "c-unassigned",
        tenantId: "t1",
        assignedAgentId: null,
        teamId: null,
        contactName: "Citra",
        channelType: "livechat",
        waitingSince: "2027-01-01T10:02:00.000Z",
        lastMessagePreview: "Mau bicara dengan operator",
        intent: "Minta bantuan",
      },
    ]);

    const res = await GET();
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.ok).toBe(true);
    expect(json.data.count).toBe(2);
    expect(json.data.items).toEqual([
      {
        conversationId: "c-mine",
        contactName: "Andi",
        channelType: "whatsapp_baileys",
        waitingSince: "2027-01-01T10:00:00.000Z",
        lastMessagePreview: "Halo min",
        intent: "Tanya stok",
      },
      {
        conversationId: "c-unassigned",
        contactName: "Citra",
        channelType: "livechat",
        waitingSince: "2027-01-01T10:02:00.000Z",
        lastMessagePreview: "Mau bicara dengan operator",
        intent: "Minta bantuan",
      },
    ]);
  });

  it("caps returned items to 15 while reporting full visible count and intent", async () => {
    const rows = Array.from({ length: 18 }, (_, i) => ({
      conversationId: `c-${i + 1}`,
      tenantId: "t1",
      assignedAgentId: null,
      teamId: null,
      contactName: `Pelanggan ${i + 1}`,
      channelType: "whatsapp_baileys",
      waitingSince: `2027-01-01T10:${String(i).padStart(2, "0")}:00.000Z`,
      lastMessagePreview: `Pesan ${i + 1}`,
      intent: i === 0 ? "Tanya harga paket" : null,
    }));
    vi.mocked(queryChatD1).mockResolvedValueOnce(rows);

    const res = await GET();
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.ok).toBe(true);
    expect(json.data.count).toBe(18);
    expect(json.data.items).toHaveLength(15);
    expect(json.data.items[0].intent).toBe("Tanya harga paket");
    expect(json.data.items[1].intent).toBeNull();
  });
});
