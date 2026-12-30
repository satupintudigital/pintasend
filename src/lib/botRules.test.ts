import { describe, it, expect, vi, beforeEach } from "vitest";

const { kvGet, kvPut } = vi.hoisted(() => ({ kvGet: vi.fn(), kvPut: vi.fn() }));
vi.mock("@/lib/cf", () => ({
  getBinding: vi.fn(async () => ({ get: kvGet, put: kvPut, delete: vi.fn() })),
}));
vi.mock("./db", () => ({ query: vi.fn(), queryOne: vi.fn() }));

import { getBotRulesCached, matchBotRule, type BotRule } from "./botRules";
import { query as dbQuery } from "./db";

const sampleRules: BotRule[] = [
  {
    id: "r1",
    tenantId: "t1",
    name: "Info",
    keyword: "info",
    matchType: "exact",
    response: "Ini info dari bot.",
    action: "reply",
    teamId: null,
    isActive: true,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  },
  {
    id: "r2",
    tenantId: "t1",
    name: "Halo",
    keyword: "halo",
    matchType: "starts_with",
    response: "Halo juga!",
    action: "reply",
    teamId: null,
    isActive: true,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  },
  {
    id: "r3",
    tenantId: "t1",
    name: "Bantuan",
    keyword: "bantuan",
    matchType: "contains",
    response: "Ada yang bisa dibantu?",
    action: "reply",
    teamId: null,
    isActive: true,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  },
  {
    id: "r4",
    tenantId: "t1",
    name: "Inaktif",
    keyword: "off",
    matchType: "exact",
    response: "Tidak aktif",
    action: "reply",
    teamId: null,
    isActive: false,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  },
];

describe("getBotRulesCached", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("caches empty rule list so tenants without rules skip Neon", async () => {
    kvGet.mockResolvedValueOnce(null);
    vi.mocked(dbQuery).mockResolvedValueOnce([]);

    const first = await getBotRulesCached("t1");
    expect(first).toEqual([]);
    expect(dbQuery).toHaveBeenCalledTimes(1);
    expect(kvPut).toHaveBeenCalledWith(
      "tenant:cfg:t1:bot_rules",
      "[]",
      { expirationTtl: 300 },
    );

    kvGet.mockResolvedValueOnce("[]");
    const second = await getBotRulesCached("t1");
    expect(second).toEqual([]);
    expect(dbQuery).toHaveBeenCalledTimes(1);
  });
});

describe("botRules matcher", () => {
  it("matches exact keyword case-insensitively", () => {
    const match = matchBotRule(sampleRules, "  INFO ");
    expect(match).toBeDefined();
    expect(match?.id).toBe("r1");
  });

  it("matches starts_with keyword", () => {
    const match = matchBotRule(sampleRules, "halo kak");
    expect(match).toBeDefined();
    expect(match?.id).toBe("r2");
  });

  it("matches contains keyword", () => {
    const match = matchBotRule(sampleRules, "tolong bantuan ya");
    expect(match).toBeDefined();
    expect(match?.id).toBe("r3");
  });

  it("ignores inactive rules", () => {
    const match = matchBotRule(sampleRules, "off");
    expect(match).toBeNull();
  });

  it("returns null on no match", () => {
    const match = matchBotRule(sampleRules, "random message");
    expect(match).toBeNull();
  });
});
