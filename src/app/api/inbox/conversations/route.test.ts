import { describe, it, expect, vi, beforeEach } from "vitest";
import { GET } from "./route";
import { auth } from "@/lib/auth";
import { query, queryOne } from "@/lib/db";

vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/db", () => ({ query: vi.fn(), queryOne: vi.fn() }));

describe("GET /api/inbox/conversations", () => {
  beforeEach(() => vi.clearAllMocks());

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
});
