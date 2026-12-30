import { describe, it, expect, vi, beforeEach } from "vitest";
import { GET } from "./route";
import { auth } from "@/lib/auth";
import { query } from "@/lib/db";
import { computeInboxAnalytics } from "@/lib/inbox/analytics";

vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/db", () => ({ query: vi.fn(), queryOne: vi.fn() }));
vi.mock("@/lib/inbox/analytics", () => ({ computeInboxAnalytics: vi.fn() }));

const OWNER = { user: { id: "u1", tenantId: "t1", role: "owner" } } as never;
const MEMBER = { user: { id: "u2", tenantId: "t1", role: "member" } } as never;

describe("GET /api/inbox/export", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("export leads menghasilkan CSV dengan escaping kutip", async () => {
    vi.mocked(auth).mockResolvedValue(OWNER);
    vi.mocked(query).mockResolvedValueOnce([
      {
        id: "lead-1",
        name: 'Budi "Bos"',
        phone: "62812",
        email: "budi@example.com",
        company: "PT Maju",
        need: "Paket\nMocha",
        status: "new",
        channelType: "whatsapp_baileys",
        rawReply: "Tertarik",
        createdAt: "2026-12-01T00:00:00.000Z",
        updatedAt: "2026-12-01T00:00:00.000Z",
      },
    ]);

    const res = await GET(new Request("http://localhost/api/inbox/export?type=leads"));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/csv");
    expect(res.headers.get("content-disposition")).toContain("leads-pintasend-");
    const text = await res.text();
    expect(text).toContain('"Budi ""Bos"""');
    expect(text).toContain('"PT Maju"');
    expect(text).toContain('"new"');
  });

  it("export conversations membutuhkan inbox:manage", async () => {
    vi.mocked(auth).mockResolvedValue(MEMBER);
    const res = await GET(new Request("http://localhost/api/inbox/export?type=conversations"));
    expect(res.status).toBe(403);
  });

  it("export conversations memetakan baris menjadi CSV", async () => {
    vi.mocked(auth).mockResolvedValue(OWNER);
    vi.mocked(query).mockResolvedValueOnce([
      {
        id: "conv-1",
        status: "resolved",
        priority: "normal",
        channelType: "livechat",
        contactName: "Siti",
        contactChatId: "lc-1",
        externalThreadId: "lc-1",
        assignedAgentName: "Andi",
        teamName: "Sales",
        lastMessagePreview: "Terima kasih",
        lastMessageAt: "2026-12-02T00:00:00.000Z",
        createdAt: "2026-12-01T00:00:00.000Z",
        firstResponseAt: "2026-12-01T00:01:00.000Z",
        operatorHandledAt: null,
        resolvedAt: "2026-12-01T00:10:00.000Z",
      },
    ]);

    const res = await GET(
      new Request("http://localhost/api/inbox/export?type=conversations&days=7"),
    );
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain('"Siti"');
    expect(text).toContain('"resolved"');
    expect(text).toContain('"Andi"');
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining('FROM "Conversation" c'),
      ["t1", 7],
    );
  });

  it("export performance memakai hasil computeInboxAnalytics", async () => {
    vi.mocked(auth).mockResolvedValue(OWNER);
    vi.mocked(computeInboxAnalytics).mockResolvedValueOnce({
      rangeDays: 30,
      policy: { firstResponseTargetMin: 5, resolutionTargetMin: 60, isActive: true },
      totalConversations: 1,
      respondedCount: 1,
      operatorHandledCount: 0,
      resolvedCount: 0,
      avgFrtSec: 12,
      avgOperatorSec: null,
      avgResolutionSec: null,
      slaCompliancePct: 100,
      csatAvg: 4.5,
      csatCount: 2,
      channels: [],
      attribution: [],
      agents: [
        {
          agentId: "u1",
          name: "Andi",
          conversations: 5,
          resolved: 3,
          avgFrtSec: 10.5,
          avgOperatorSec: null,
          avgResolutionSec: 120,
          slaCompliancePct: 90,
          csatAvg: 4.5,
          csatCount: 2,
        },
      ],
    });

    const res = await GET(new Request("http://localhost/api/inbox/export?type=performance"));
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain('"Andi"');
    expect(text).toContain('"90"');
    expect(text).toContain('"4.5"');
  });

  it("menolak type tidak valid dengan 400", async () => {
    vi.mocked(auth).mockResolvedValue(OWNER);
    const res = await GET(new Request("http://localhost/api/inbox/export?type=unknown"));
    expect(res.status).toBe(400);
  });

  it("mengembalikan 401 tanpa session", async () => {
    vi.mocked(auth).mockResolvedValue(null as never);
    const res = await GET(new Request("http://localhost/api/inbox/export?type=leads"));
    expect(res.status).toBe(401);
  });
});
