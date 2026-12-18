import { describe, it, expect, vi, beforeEach } from "vitest";
import { GET } from "./route";
import { auth } from "@/lib/auth";
import { query, queryOne } from "@/lib/db";
import { queryD1 } from "@/lib/d1";
import { getChatD1, queryChatD1 } from "@/lib/d1Chat";
import { getSlaPolicyCached } from "@/lib/inbox/sla";

vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/db", () => ({ query: vi.fn(), queryOne: vi.fn() }));
vi.mock("@/lib/d1", () => ({ queryD1: vi.fn() }));
vi.mock("@/lib/d1Chat", () => ({ getChatD1: vi.fn(), queryChatD1: vi.fn() }));
vi.mock("@/lib/inbox/sla", () => ({ getSlaPolicyCached: vi.fn() }));

describe("GET /api/inbox/conversations", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getChatD1).mockResolvedValue(null);
    vi.mocked(queryD1).mockResolvedValue([]);
  });

  it("returns 401 when unauthenticated", async () => {
    vi.mocked(auth).mockResolvedValue(null as never);
    const res = await GET(new Request("http://localhost/api/inbox/conversations"));
    expect(res.status).toBe(401);
  });

  it("returns tenant conversations for authenticated agent", async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: "u1", tenantId: "t1", role: "owner" } } as never);
    vi.mocked(query).mockResolvedValueOnce([{ id: "conv-1", status: "open", lastMessagePreview: "Halo" }]);
    const res = await GET(new Request("http://localhost/api/inbox/conversations?status=open"));
    expect(res.status).toBe(200);
    const json = (await res.json()) as { ok: boolean; data: unknown[] };
    expect(json.ok).toBe(true);
    expect(json.data).toHaveLength(1);
  });

  it("defaults member without explicit inboxScope to assigned_only", async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: "u1", tenantId: "t1", role: "member" } } as never);
    vi.mocked(queryOne).mockResolvedValueOnce({});
    vi.mocked(query).mockResolvedValueOnce([
      { id: "conv-mine", tenantId: "t1", assignedAgentId: "u1", teamId: null },
      { id: "conv-unassigned", tenantId: "t1", assignedAgentId: null, teamId: null },
      { id: "conv-other", tenantId: "t1", assignedAgentId: "u2", teamId: null },
    ]);
    const res = await GET(new Request("http://localhost/api/inbox/conversations"));
    expect(res.status).toBe(200);
    const json = (await res.json()) as { data: Array<{ id: string }> };
    expect(json.data.map((c) => c.id)).toEqual(["conv-mine", "conv-unassigned"]);
  });

  it("filters conversations using ABAC canViewConversation for member with assigned_only scope", async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: "u1", tenantId: "t1", role: "member" } } as never);
    vi.mocked(queryOne).mockResolvedValueOnce({ inboxScope: "assigned_only" });
    vi.mocked(query).mockResolvedValueOnce([
      { id: "conv-mine", tenantId: "t1", assignedAgentId: "u1", teamId: null, status: "open" },
      { id: "conv-unassigned", tenantId: "t1", assignedAgentId: null, teamId: null, status: "open" },
      { id: "conv-other", tenantId: "t1", assignedAgentId: "u2", teamId: null, status: "open" },
    ]);
    const res = await GET(new Request("http://localhost/api/inbox/conversations"));
    expect(res.status).toBe(200);
    const json = (await res.json()) as { ok: boolean; data: Array<{ id: string }> };
    expect(json.ok).toBe(true);
    expect(json.data.map((c) => c.id)).toEqual(["conv-mine", "conv-unassigned"]);
  });

  it("applies server-side SLA risk condition for filter=sla on Neon path", async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: "u1", tenantId: "t1", role: "owner" } } as never);
    vi.mocked(getSlaPolicyCached).mockResolvedValue({
      firstResponseTargetMin: 5,
      resolutionTargetMin: 60,
      isActive: true,
    });
    vi.mocked(query).mockResolvedValueOnce([]);
    const res = await GET(new Request("http://localhost/api/inbox/conversations?filter=sla"));
    expect(res.status).toBe(200);
    expect(getSlaPolicyCached).toHaveBeenCalledWith("t1");
    const [sql, params] = vi.mocked(query).mock.calls[0] as [string, unknown[]];
    expect(sql).toContain("c.status != 'resolved'");
    expect(sql).toContain('c."resolvedAt" IS NULL');
    expect(sql).toContain('c."firstResponseAt" IS NULL');
    expect(sql).toContain('c."operatorHandledAt" IS NOT NULL');
    expect(sql).toContain('EXTRACT(EPOCH FROM (NOW() - c."createdAt"))');
    expect(sql).toContain('EXTRACT(EPOCH FROM (NOW() - c."operatorHandledAt"))');
    expect(params).toEqual(expect.arrayContaining(["t1", 225, 2700]));
  });

  it("applies server-side SLA risk condition for filter=sla on D1 path", async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: "u1", tenantId: "t1", role: "owner" } } as never);
    vi.mocked(getSlaPolicyCached).mockResolvedValue({
      firstResponseTargetMin: 5,
      resolutionTargetMin: 60,
      isActive: true,
    });
    vi.mocked(getChatD1).mockResolvedValue({ prepare: vi.fn() } as never);
    vi.mocked(queryChatD1).mockResolvedValueOnce([]);
    const res = await GET(new Request("http://localhost/api/inbox/conversations?filter=sla"));
    expect(res.status).toBe(200);
    const [sql, params] = vi.mocked(queryChatD1).mock.calls[0] as [string, unknown[]];
    expect(sql).toContain("c.status != 'resolved'");
    expect(sql).toContain('c."resolvedAt" IS NULL');
    expect(sql).toContain('c."firstResponseAt" IS NULL');
    expect(sql).toContain('julianday(\'now\') - julianday(c."createdAt")');
    expect(sql).toContain('julianday(\'now\') - julianday(c."operatorHandledAt")');
    expect(params).toEqual(expect.arrayContaining(["t1", 225, 2700]));
  });
});
