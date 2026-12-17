import { describe, it, expect, vi, beforeEach } from "vitest";
import { GET } from "./route";
import { auth } from "@/lib/auth";
import { query } from "@/lib/db";
import { getSlaPolicyCached } from "@/lib/inbox/sla";

vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/db", () => ({ query: vi.fn(), queryOne: vi.fn() }));
vi.mock("@/lib/inbox/sla", () => ({ getSlaPolicyCached: vi.fn() }));

const OWNER = { user: { id: "u1", tenantId: "t1", role: "owner" } } as never;
const MEMBER = { user: { id: "u2", tenantId: "t1", role: "member" } } as never;

describe("GET /api/inbox/monitor", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getSlaPolicyCached).mockResolvedValue({
      firstResponseTargetMin: 5,
      resolutionTargetMin: 60,
      isActive: true,
    });
    vi.mocked(query).mockResolvedValue([]);
  });

  it("mengembalikan antrean aktif, risiko SLA, dan status agen", async () => {
    vi.mocked(auth).mockResolvedValue(OWNER);
    const tenMinAgo = new Date(Date.now() - 10 * 60 * 1000).toISOString();
    vi.mocked(query)
      .mockResolvedValueOnce([
        {
          id: "conv-1",
          status: "open",
          priority: "high",
          createdAt: tenMinAgo,
          firstResponseAt: null,
          operatorHandledAt: null,
          resolvedAt: null,
          lastMessageAt: tenMinAgo,
          lastMessagePreview: "Tolong dibantu",
          assignedAgentId: "u2",
          agentName: "Andi",
          channelType: "whatsapp_baileys",
          contactName: "Budi",
          contactChatId: "62812@c.us",
        },
      ])
      .mockResolvedValueOnce([{ conversationId: "conv-1" }])
      .mockResolvedValueOnce([
        {
          id: "u2",
          name: "Andi",
          email: "andi@example.com",
          role: "member",
          availability: "online",
          maxConcurrentChats: 5,
        },
        {
          id: "u3",
          name: "Siti",
          email: "siti@example.com",
          role: "member",
          availability: "offline",
          maxConcurrentChats: 5,
        },
        {
          id: "pa",
          name: "Platform",
          email: "p@example.com",
          role: "platform_admin",
          availability: "offline",
          maxConcurrentChats: 5,
        },
      ]);

    const res = await GET();
    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      ok: boolean;
      data: {
        counts: { active: number; waiting: number; slaRisk: number; agentsOnline: number; agentsBusy: number; agentsOffline: number };
        agents: Array<{ userId: string; status: string; activeCount: number }>;
        queue: Array<{ id: string; waiting: boolean; sla: { state: string } | null }>;
        slaRisk: Array<{ id: string }>;
      };
    };
    expect(json.ok).toBe(true);
    expect(json.data.counts.active).toBe(1);
    expect(json.data.counts.waiting).toBe(1);
    expect(json.data.counts.slaRisk).toBe(1);
    expect(json.data.queue[0].waiting).toBe(true);
    expect(json.data.queue[0].sla?.state).toBe("breached");
    expect(json.data.slaRisk).toHaveLength(1);
    expect(json.data.counts.agentsOnline).toBe(1);
    expect(json.data.counts.agentsBusy).toBe(0);
    expect(json.data.agents.find((a) => a.userId === "u2")?.activeCount).toBe(1);
  });

  it("member tidak boleh mengakses live monitor", async () => {
    vi.mocked(auth).mockResolvedValue(MEMBER);
    const res = await GET();
    expect(res.status).toBe(403);
  });

  it("mengembalikan 401 tanpa session", async () => {
    vi.mocked(auth).mockResolvedValue(null as never);
    const res = await GET();
    expect(res.status).toBe(401);
  });
});
