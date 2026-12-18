import { describe, expect, it, vi } from "vitest";

const { query, queryOne } = vi.hoisted(() => ({ query: vi.fn(), queryOne: vi.fn() }));
vi.mock("./db", () => ({ query, queryOne }));
vi.mock("./gateway", () => ({ gateway: { sendPoll: vi.fn() } }));
vi.mock("./messageStore", () => ({ insertMessageLog: vi.fn(async () => "") }));
vi.mock("./realtime/publisher", () => ({ publishRealtimeEvent: vi.fn(async () => ({})) }));
vi.mock("./workSignal", () => ({ markWorkSignal: vi.fn(async () => {}) }));
const { kvGetRaw, kvPutRaw } = vi.hoisted(() => ({ kvGetRaw: vi.fn(), kvPutRaw: vi.fn() }));
vi.mock("@/lib/cache/kv", () => ({ kvGetRaw, kvPutRaw }));

import {
  computePollTally,
  parsePollOptions,
  scheduleGroupPollDispatches,
  upsertPollVoteByMessageId,
} from "./polls";

describe("polls tally engine", () => {
  it("parses valid options and caps 2..12", () => {
    expect(parsePollOptions('["Puas","Cukup","Kurang"]')).toEqual(["Puas", "Cukup", "Kurang"]);
    expect(parsePollOptions("bad-json")).toEqual([]);
  });

  it("computes voterCount, responseRate, and per-option percentages excluding cleared votes", () => {
    const tally = computePollTally(
      ["Puas", "Cukup", "Kurang"],
      10,
      [
        { selectedOptions: ["Puas"] },
        { selectedOptions: ["Puas"] },
        { selectedOptions: ["Cukup"] },
        { selectedOptions: [] }, // cleared vote should not count as active voter
      ],
    );

    expect(tally.sentCount).toBe(10);
    expect(tally.voterCount).toBe(3);
    expect(tally.responseRate).toBe(30);
    expect(tally.options).toEqual([
      { option: "Puas", count: 2, percent: 67 },
      { option: "Cukup", count: 1, percent: 33 },
      { option: "Kurang", count: 0, percent: 0 },
    ]);
  });

  it("handles zero sentCount safely without NaN", () => {
    const tally = computePollTally(["A", "B"], 0, []);
    expect(tally.responseRate).toBe(0);
    expect(tally.options.every((o) => o.percent === 0)).toBe(true);
  });
});

describe("upsertPollVoteByMessageId", () => {
  it("uses cached dispatch mapping without querying Neon PollDispatch", async () => {
    query.mockReset();
    queryOne.mockReset();
    query.mockResolvedValueOnce([]);
    kvGetRaw.mockResolvedValueOnce(
      JSON.stringify({
        v: { id: "pd1", pollTemplateId: "pt1" },
        ts: Date.now(),
      }),
    );

    const ok = await upsertPollVoteByMessageId({
      tenantId: "t1",
      pollMessageId: "msg1",
      voterId: "v1",
      chatId: "628@c.us",
      selectedOptions: ["A"],
    });

    expect(ok).toBe(true);
    expect(kvGetRaw).toHaveBeenCalledWith("poll:dispatch:t1:msg1");
    expect(queryOne).not.toHaveBeenCalled();
    expect(query).toHaveBeenCalledTimes(1);
  });
});

describe("scheduleGroupPollDispatches", () => {
  it("queries contacts by tag and never references ContactGroupMember or phone", async () => {
    query.mockReset();
    queryOne.mockReset();
    queryOne.mockResolvedValueOnce({
      id: "pt1",
      tenantId: "t1",
      title: "T",
      question: "Q",
      optionsJson: '["A","B"]',
      allowMultipleAnswers: false,
      isActive: true,
      autoSendOnResolve: false,
      autoSendDelayMin: 0,
      scheduledAt: null,
      scheduleTargetGroupId: "vip",
      scheduleDeviceId: null,
      scheduleStatus: "idle",
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    });
    query.mockResolvedValueOnce([{ chatId: "628@c.us" }]).mockResolvedValue([]);

    const res = await scheduleGroupPollDispatches("t1", "pt1", { groupId: "vip" });

    expect(res).toEqual({ queued: 1 });
    const sqls = query.mock.calls.map((c) => String(c[0]));
    const contactSql = sqls.find((s) => s.includes('FROM "Contact"'));
    expect(contactSql).toBeTruthy();
    expect(contactSql).toContain("tags ILIKE");
    expect(contactSql).not.toContain("ContactGroupMember");
    expect(contactSql).not.toContain("phone");
    expect(sqls.join("\n")).not.toContain("ContactGroupMember");
    expect(sqls.join("\n")).not.toContain("phone");
  });
});
