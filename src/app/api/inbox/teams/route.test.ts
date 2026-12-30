import { describe, it, expect, vi, beforeEach } from "vitest";
import { GET, POST } from "./route";
import { auth } from "@/lib/auth";
import { query } from "@/lib/db";
import { getChatD1 } from "@/lib/d1Chat";
import { createTeam, getRoutingConfigRaw } from "@/lib/inbox/routing";
import { listTenantMembers } from "@/lib/tenantMembers";

vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/db", () => ({ query: vi.fn(), queryOne: vi.fn() }));
vi.mock("@/lib/d1Chat", () => ({
  getChatD1: vi.fn(),
  queryChatD1: vi.fn(),
  queryChatD1One: vi.fn(),
}));
vi.mock("@/lib/inbox/routing", () => ({
  ROUTING_STRATEGIES: ["manual", "round_robin", "least_busy"],
  createTeam: vi.fn(),
  getRoutingConfigRaw: vi.fn(),
}));
vi.mock("@/lib/tenantMembers", () => ({ listTenantMembers: vi.fn() }));

const OWNER = { user: { id: "u1", tenantId: "t1", role: "owner" } } as never;
const MEMBER = { user: { id: "u2", tenantId: "t1", role: "member" } } as never;

function jsonReq(body: unknown): Request {
  return new Request("http://localhost/api/inbox/teams", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("/api/inbox/teams", () => {
  beforeEach(() => vi.clearAllMocks());

  it("GET returns 401 when unauthenticated", async () => {
    vi.mocked(auth).mockResolvedValue(null as never);
    const res = await GET();
    expect(res.status).toBe(401);
  });

  it("GET returns 403 for member without inbox:manage", async () => {
    vi.mocked(auth).mockResolvedValue(MEMBER);
    const res = await GET();
    expect(res.status).toBe(403);
  });

  it("GET returns teams, mappings, channels, agents for owner", async () => {
    vi.mocked(auth).mockResolvedValue(OWNER);
    vi.mocked(getRoutingConfigRaw).mockResolvedValue({
      teams: [{ id: "team-1", name: "Support" }],
      mappings: { "ch-1": "team-1" },
    } as never);
    vi.mocked(getChatD1).mockResolvedValue(null as never);
    vi.mocked(query).mockResolvedValue([{ id: "ch-1", type: "whatsapp", name: "WA" }] as never);
    vi.mocked(listTenantMembers).mockResolvedValue({
      users: [{ id: "u1", name: "Owner", email: "o@x.com", role: "owner" }],
    } as never);
    const res = await GET();
    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      ok: boolean;
      data: { teams: unknown[]; mappings: unknown; channels: unknown[]; agents: unknown[] };
    };
    expect(json.ok).toBe(true);
    expect(json.data.teams).toEqual([{ id: "team-1", name: "Support" }]);
    expect(json.data.mappings).toEqual({ "ch-1": "team-1" });
    expect(json.data.channels).toEqual([{ id: "ch-1", type: "whatsapp", name: "WA" }]);
    expect(json.data.agents).toEqual([
      { id: "u1", name: "Owner", email: "o@x.com", role: "owner", inboxScope: null },
    ]);
  });

  it("POST returns 400 when name missing", async () => {
    vi.mocked(auth).mockResolvedValue(OWNER);
    const res = await POST(jsonReq({ name: "   " }));
    expect(res.status).toBe(400);
    expect(createTeam).not.toHaveBeenCalled();
  });

  it("POST returns 400 for invalid routingStrategy", async () => {
    vi.mocked(auth).mockResolvedValue(OWNER);
    const res = await POST(jsonReq({ name: "Support", routingStrategy: "bogus" }));
    expect(res.status).toBe(400);
    expect(createTeam).not.toHaveBeenCalled();
  });

  it("POST creates team and returns 201", async () => {
    vi.mocked(auth).mockResolvedValue(OWNER);
    vi.mocked(createTeam).mockResolvedValue({ id: "team-1", name: "Support" } as never);
    const res = await POST(jsonReq({ name: " Support ", routingStrategy: "round_robin" }));
    expect(res.status).toBe(201);
    expect(createTeam).toHaveBeenCalledWith("t1", {
      name: "Support",
      routingStrategy: "round_robin",
      memberIds: undefined,
      channelAccountIds: undefined,
    });
    const json = (await res.json()) as { ok: boolean; data: unknown };
    expect(json.ok).toBe(true);
    expect(json.data).toEqual({ id: "team-1", name: "Support" });
  });

  it("POST returns 409 on duplicate team name", async () => {
    vi.mocked(auth).mockResolvedValue(OWNER);
    vi.mocked(createTeam).mockRejectedValue(new Error("duplicate key value violates unique constraint"));
    const res = await POST(jsonReq({ name: "Support" }));
    expect(res.status).toBe(409);
  });
});
