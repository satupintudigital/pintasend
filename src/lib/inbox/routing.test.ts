import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  autoRouteNewConversation,
  cacheKeyTeams,
  deleteTeam,
  pickAgentForRouting,
} from "./routing";

const mocks = vi.hoisted(() => ({
  store: new Map<string, string>(),
  kvGetRaw: vi.fn(async (k: string) => mocks.store.get(k) ?? null),
  kvPutRaw: vi.fn(async (k: string, v: string, _ttl: number) => {
    mocks.store.set(k, v);
  }),
  kvDelete: vi.fn(async (k: string) => {
    mocks.store.delete(k);
  }),
  query: vi.fn(async (): Promise<unknown[]> => []),
  queryOne: vi.fn(async (): Promise<unknown> => undefined),
  invalidateMemberInboxAccess: vi.fn(async () => {}),
}));

vi.mock("@/lib/db", () => ({
  query: mocks.query,
  queryOne: mocks.queryOne,
}));
vi.mock("@/lib/d1Chat", () => ({
  getChatD1: vi.fn(async () => null),
  queryChatD1: vi.fn(async () => []),
  queryChatD1One: vi.fn(async () => undefined),
}));
vi.mock("@/lib/cache/kv", () => ({
  kvGetRaw: mocks.kvGetRaw,
  kvPutRaw: mocks.kvPutRaw,
  kvDelete: mocks.kvDelete,
}));
vi.mock("./businessHours", () => ({
  getBusinessHoursCached: vi.fn(async () => ({ isEnabled: false })),
  isWithinBusinessHours: vi.fn(() => true),
}));
vi.mock("./memberAccess", () => ({
  invalidateMemberInboxAccess: mocks.invalidateMemberInboxAccess,
}));

describe("pickAgentForRouting", () => {
  const members = [
    { userId: "u1", availability: "online" },
    { userId: "u2", availability: "online" },
    { userId: "u3", availability: "offline" },
  ];

  it("manual tidak pernah memilih agen", () => {
    expect(pickAgentForRouting({ strategy: "manual", members })).toBeNull();
  });

  it("round_robin memilih agen online berikutnya setelah lastAssignedUserId", () => {
    expect(
      pickAgentForRouting({ strategy: "round_robin", members, lastAssignedUserId: "u1" }),
    ).toBe("u2");
    expect(
      pickAgentForRouting({ strategy: "round_robin", members, lastAssignedUserId: "u2" }),
    ).toBe("u1");
    expect(pickAgentForRouting({ strategy: "round_robin", members })).toBe("u1");
  });

  it("round_robin fallback ke semua member bila tidak ada yang online", () => {
    const offline = [
      { userId: "u1", availability: "offline" },
      { userId: "u2", availability: "offline" },
    ];
    expect(pickAgentForRouting({ strategy: "round_robin", members: offline, lastAssignedUserId: "u1" })).toBe(
      "u2",
    );
  });

  it("least_busy memilih agen dengan beban paling sedikit", () => {
    expect(
      pickAgentForRouting({
        strategy: "least_busy",
        members,
        openCounts: { u1: 5, u2: 2 },
      }),
    ).toBe("u2");
    expect(
      pickAgentForRouting({
        strategy: "least_busy",
        members,
        openCounts: { u1: 1, u2: 3 },
      }),
    ).toBe("u1");
  });
});

describe("autoRouteNewConversation", () => {
  beforeEach(() => {
    mocks.store.clear();
    vi.clearAllMocks();
  });

  it("patch cache routing in place tanpa invalidate", async () => {
    const cfg = {
      teams: [
        {
          id: "team1",
          tenantId: "t1",
          name: "Sales",
          routingStrategy: "round_robin",
          lastAssignedUserId: "u1",
          members: [
            { userId: "u1", name: null, email: "u1@x", role: "member", availability: "online", maxConcurrentChats: 10 },
            { userId: "u2", name: null, email: "u2@x", role: "member", availability: "online", maxConcurrentChats: 10 },
          ],
        },
      ],
      mappings: { ch1: "team1" },
    };
    mocks.store.set(
      cacheKeyTeams("t1"),
      JSON.stringify({ v: cfg, ts: Date.now() }),
    );
    mocks.queryOne.mockResolvedValueOnce({ id: "team1" });

    const out = await autoRouteNewConversation({
      tenantId: "t1",
      conversationId: "c1",
      channelAccountId: "ch1",
    });

    expect(out).toEqual({ teamId: "team1", assignedAgentId: "u2" });
    expect(mocks.kvDelete).not.toHaveBeenCalled();
    const cached = JSON.parse(mocks.store.get(cacheKeyTeams("t1")) ?? "{}");
    expect(cached.v.teams[0].lastAssignedUserId).toBe("u2");
    const putCall = mocks.kvPutRaw.mock.calls.find((c) => c[0] === cacheKeyTeams("t1"));
    expect(putCall?.[2]).toBe(300);
  });

  it("cache routing absen → tidak menulis KV", async () => {
    // getRoutingConfigCached melakukan raw fetch (3 query Neon), lalu menulis cache.
    // Mock raw kosong: semua query default [], mapping kosong → null.
    mocks.query.mockResolvedValue([]);
    const out = await autoRouteNewConversation({
      tenantId: "t1",
      conversationId: "c1",
      channelAccountId: "ch1",
    });
    expect(out).toBeNull();
    expect(mocks.kvDelete).not.toHaveBeenCalled();
  });
});

describe("team CRUD invalidation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("deleteTeam meng-invalidate member access", async () => {
    mocks.queryOne.mockResolvedValueOnce({ id: "team1" });
    mocks.query.mockResolvedValue([]);
    await expect(deleteTeam("t1", "team1")).resolves.toBe(true);
    expect(mocks.invalidateMemberInboxAccess).toHaveBeenCalledWith("t1");
  });
});
