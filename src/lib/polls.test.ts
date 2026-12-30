import { describe, expect, it, vi } from "vitest";

const { query, queryOne } = vi.hoisted(() => ({ query: vi.fn(), queryOne: vi.fn() }));
vi.mock("./db", () => ({ query, queryOne }));
vi.mock("./gateway", () => ({ gateway: { sendPoll: vi.fn() } }));
vi.mock("./messageStore", () => ({ insertMessageLog: vi.fn(async () => "") }));
vi.mock("./realtime/publisher", () => ({ publishRealtimeEvent: vi.fn(async () => ({})) }));
vi.mock("./workSignal", () => ({ markWorkSignal: vi.fn(async () => {}) }));
const { kvGetRaw, kvPutRaw } = vi.hoisted(() => ({ kvGetRaw: vi.fn(), kvPutRaw: vi.fn() }));
vi.mock("@/lib/cache/kv", () => ({ kvGetRaw, kvPutRaw }));
const { getChatD1, queryChatD1 } = vi.hoisted(() => ({
  getChatD1: vi.fn().mockResolvedValue(null),
  queryChatD1: vi.fn(),
}));
vi.mock("@/lib/d1Chat", () => ({ getChatD1, queryChatD1 }));
const {
  getTenantOutreachSettings,
  loadPausedContactMap,
  formatOutreachSkipReason,
  recordOutreachSentBatch,
} = vi.hoisted(() => ({
  getTenantOutreachSettings: vi.fn(),
  loadPausedContactMap: vi.fn(),
  formatOutreachSkipReason: vi.fn((count: number, pausedUntil: string | Date | null) =>
    `Dilewati: ${count}x tanpa respons hingga ${pausedUntil ?? ""}`.trim(),
  ),
  recordOutreachSentBatch: vi.fn(),
}));
vi.mock("./outreachGate", () => ({
  getTenantOutreachSettings,
  loadPausedContactMap,
  formatOutreachSkipReason,
  recordOutreachSentBatch,
}));

import { gateway } from "./gateway";
import {
  computePollTally,
  getPollResults,
  listPollTemplates,
  parsePollOptions,
  processDuePollDispatches,
  recordPollDispatch,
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
    getChatD1.mockReset().mockResolvedValue(null);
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

  it("writes PollVote to D1 first when binding is available", async () => {
    query.mockReset();
    queryOne.mockReset();
    queryChatD1.mockReset().mockResolvedValue([]);
    getChatD1.mockReset().mockResolvedValue({} as never);
    query.mockResolvedValue([]);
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
      votedAt: new Date("2026-12-18T00:00:00.000Z"),
    });

    expect(ok).toBe(true);
    expect(query).not.toHaveBeenCalled();
    expect(queryChatD1).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO "PollVote"'),
      [
        expect.any(String),
        "t1",
        "pt1",
        "pd1",
        "msg1",
        "v1",
        "628@c.us",
        '["A"]',
        "2026-12-18T00:00:00.000Z",
        "2026-12-18T00:00:00.000Z",
      ],
      expect.anything(),
    );
  });
});

describe("poll D1 reads", () => {
  it("overrides listPollTemplates voterCount from D1 vote counts", async () => {
    query.mockReset();
    queryChatD1.mockReset();
    getChatD1.mockReset().mockResolvedValue({} as never);
    query.mockResolvedValueOnce([
      {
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
        scheduleTargetGroupId: null,
        scheduleDeviceId: null,
        scheduleStatus: "idle",
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
        sentCount: 10,
        voterCount: 0,
      },
    ]);
    queryChatD1.mockResolvedValueOnce([{ pollTemplateId: "pt1", c: 4 }]);

    const rows = await listPollTemplates("t1");

    expect(rows[0].voterCount).toBe(4);
    expect(rows[0].responseRate).toBe(40);
    expect(queryChatD1).toHaveBeenCalledWith(
      expect.stringContaining('SELECT "pollTemplateId", COUNT(*) AS c FROM "PollVote"'),
      ["t1"],
      expect.anything(),
    );
    getChatD1.mockReset().mockResolvedValue(null);
  });

  it("reads PollVote rows from D1 in getPollResults", async () => {
    queryOne.mockReset();
    query.mockReset();
    queryChatD1.mockReset();
    getChatD1.mockReset().mockResolvedValue({} as never);
    queryOne
      .mockResolvedValueOnce({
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
        scheduleTargetGroupId: null,
        scheduleDeviceId: null,
        scheduleStatus: "idle",
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
      })
      .mockResolvedValueOnce({ c: 2 });
    queryChatD1.mockResolvedValueOnce([
      {
        id: "v1",
        voterId: "u1",
        chatId: "628@c.us",
        selectedOptionsJson: '["A"]',
        votedAt: "2026-01-02T00:00:00.000Z",
      },
    ]);

    const res = await getPollResults("t1", "pt1");

    expect(res?.tally.voterCount).toBe(1);
    expect(res?.tally.sentCount).toBe(2);
    expect(queryChatD1).toHaveBeenCalledWith(
      expect.stringContaining('FROM "PollVote"'),
      ["t1", "pt1"],
      expect.anything(),
    );
    getChatD1.mockReset().mockResolvedValue(null);
  });
});

describe("scheduleGroupPollDispatches", () => {
  it("queries contacts by tag and never references ContactGroupMember or phone", async () => {
    query.mockReset();
    queryOne.mockReset();
    getTenantOutreachSettings.mockReset().mockResolvedValue({
      enabled: true,
      maxNoResponse: 2,
      cooldownDays: 30,
      minGapHours: 24,
    });
    loadPausedContactMap.mockReset().mockResolvedValue(new Map());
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
    query.mockResolvedValueOnce([{ id: "c1", chatId: "628@c.us" }]).mockResolvedValue([]);

    const res = await scheduleGroupPollDispatches("t1", "pt1", { groupId: "vip" });

    expect(res).toEqual({ queued: 1, skippedByGate: 0 });
    const sqls = query.mock.calls.map((c) => String(c[0]));
    const contactSql = sqls.find((s) => s.includes('FROM "Contact"'));
    expect(contactSql).toBeTruthy();
    expect(contactSql).toContain("tags ILIKE");
    expect(contactSql).not.toContain("ContactGroupMember");
    expect(contactSql).not.toContain("phone");
    expect(sqls.join("\n")).not.toContain("ContactGroupMember");
    expect(sqls.join("\n")).not.toContain("phone");
  });

  it("excludes paused contacts, passes contactId for queued rows, and returns skippedByGate", async () => {
    query.mockReset();
    queryOne.mockReset();
    getTenantOutreachSettings.mockReset().mockResolvedValue({
      enabled: true,
      maxNoResponse: 2,
      cooldownDays: 30,
      minGapHours: 24,
    });
    loadPausedContactMap.mockReset().mockResolvedValue(
      new Map([
        ["c-paused", { noResponseCount: 2, outreachPausedUntil: "2027-01-30T00:00:00.000Z" }],
      ]),
    );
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
    query
      .mockResolvedValueOnce([
        { id: "c-ok", chatId: "628111@c.us" },
        { id: "c-paused", chatId: "628222@c.us" },
      ])
      .mockResolvedValue([]);

    const res = await scheduleGroupPollDispatches("t1", "pt1", { groupId: "vip" });

    expect(res).toEqual({ queued: 1, skippedByGate: 1 });
    expect(loadPausedContactMap).toHaveBeenCalledWith("t1", ["c-ok", "c-paused"]);
    const insertCalls = query.mock.calls.filter((c) => String(c[0]).includes('INSERT INTO "PollDispatch"'));
    expect(insertCalls).toHaveLength(1);
    expect(String(insertCalls[0][0])).toContain('"contactId"');
    expect(insertCalls[0][1]).toContain("c-ok");
    expect(insertCalls[0][1]).not.toContain("c-paused");
  });

  it("does not query paused contacts when outreach gate is disabled", async () => {
    query.mockReset();
    queryOne.mockReset();
    getTenantOutreachSettings.mockReset().mockResolvedValue({
      enabled: false,
      maxNoResponse: 2,
      cooldownDays: 30,
      minGapHours: 24,
    });
    loadPausedContactMap.mockReset();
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
    query.mockResolvedValueOnce([{ id: "c1", chatId: "628111@c.us" }]).mockResolvedValue([]);

    const res = await scheduleGroupPollDispatches("t1", "pt1", { groupId: "vip" });

    expect(res).toEqual({ queued: 1, skippedByGate: 0 });
    expect(loadPausedContactMap).not.toHaveBeenCalled();
  });
});

describe("recordPollDispatch", () => {
  it("persists optional contactId and defaults to null", async () => {
    query.mockReset().mockResolvedValue([]);

    await recordPollDispatch({
      tenantId: "t1",
      pollTemplateId: "pt1",
      chatId: "628111@c.us",
      contactId: "c1",
      status: "pending",
    });
    await recordPollDispatch({
      tenantId: "t1",
      pollTemplateId: "pt1",
      chatId: "628222@c.us",
      status: "pending",
    });

    expect(String(query.mock.calls[0][0])).toContain('"contactId"');
    expect(query.mock.calls[0][1]).toContain("c1");
    expect(query.mock.calls[1][1]).toContain(null);
  });
});

describe("processDuePollDispatches outreach gate", () => {
  const settings = {
    enabled: true,
    maxNoResponse: 2,
    cooldownDays: 30,
    minGapHours: 24,
  };

  it("skips paused contacts without calling gateway, caches per tenant, and records only successful non-null contactId sends", async () => {
    query.mockReset().mockResolvedValue([]);
    queryOne.mockReset();
    kvPutRaw.mockReset();
    vi.mocked(gateway.sendPoll).mockReset();
    getTenantOutreachSettings.mockReset().mockResolvedValue(settings);
    loadPausedContactMap.mockReset().mockResolvedValue(
      new Map([
        ["c-paused", { noResponseCount: 3, outreachPausedUntil: "2027-02-01T00:00:00.000Z" }],
      ]),
    );
    formatOutreachSkipReason
      .mockReset()
      .mockReturnValue("Dilewati: 3x tanpa respons hingga 1 Feb 2027");
    recordOutreachSentBatch.mockReset().mockResolvedValue(1);

    // 1. Due poll dispatches: paused, ok with contactId, failed with contactId, autoSendOnResolve (null contactId)
    query.mockResolvedValueOnce([
      {
        id: "pd-paused",
        tenantId: "t1",
        pollTemplateId: "pt1",
        deviceId: "d1",
        conversationId: null,
        contactId: "c-paused",
        chatId: "6281@c.us",
        question: "Q?",
        optionsJson: '["Ya","Tidak"]',
        allowMultipleAnswers: false,
      },
      {
        id: "pd-ok",
        tenantId: "t1",
        pollTemplateId: "pt1",
        deviceId: "d1",
        conversationId: null,
        contactId: "c-ok",
        chatId: "6282@c.us",
        question: "Q?",
        optionsJson: '["Ya","Tidak"]',
        allowMultipleAnswers: false,
      },
      {
        id: "pd-fail",
        tenantId: "t1",
        pollTemplateId: "pt1",
        deviceId: "d1",
        conversationId: null,
        contactId: "c-fail",
        chatId: "6283@c.us",
        question: "Q?",
        optionsJson: '["Ya","Tidak"]',
        allowMultipleAnswers: false,
      },
      {
        id: "pd-auto",
        tenantId: "t1",
        pollTemplateId: "pt2",
        deviceId: "d1",
        conversationId: "conv-1",
        contactId: null,
        chatId: "6284@c.us",
        question: "CSAT?",
        optionsJson: '["Puas","Tidak"]',
        allowMultipleAnswers: false,
      },
    ]);

    queryOne
      .mockResolvedValueOnce({ sessionId: "sess-1" }) // pd-ok
      .mockResolvedValueOnce({ sessionId: "sess-1" }) // pd-fail
      .mockResolvedValueOnce({ sessionId: "sess-1" }) // pd-auto
      .mockResolvedValueOnce({ nextAt: null }); // next work signal

    vi.mocked(gateway.sendPoll)
      .mockResolvedValueOnce({ messageId: "m-ok" } as never)
      .mockRejectedValueOnce(new Error("Gateway down"))
      .mockResolvedValueOnce({ messageId: "m-auto" } as never);

    const summary = await processDuePollDispatches(20);

    expect(summary).toEqual({ processed: 4, sent: 2, failed: 1, skipped: 1 });

    // Cached per tenantId (1 settings fetch, 1 paused map fetch)
    expect(getTenantOutreachSettings).toHaveBeenCalledTimes(1);
    expect(getTenantOutreachSettings).toHaveBeenCalledWith("t1");
    expect(loadPausedContactMap).toHaveBeenCalledTimes(1);
    expect(loadPausedContactMap).toHaveBeenCalledWith("t1", ["c-paused", "c-ok", "c-fail"]);

    // Gateway called 3 times (never for paused contact)
    expect(gateway.sendPoll).toHaveBeenCalledTimes(3);

    // Paused dispatch marked skipped with formatted errorMessage
    expect(formatOutreachSkipReason).toHaveBeenCalledWith(3, "2027-02-01T00:00:00.000Z");
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining("SET status = 'skipped', \"errorMessage\" = $1"),
      ["Dilewati: 3x tanpa respons hingga 1 Feb 2027", "pd-paused"],
    );

    // Only successful send with non-null contactId recorded (never failed, never null/autoSendOnResolve)
    expect(recordOutreachSentBatch).toHaveBeenCalledTimes(1);
    expect(recordOutreachSentBatch).toHaveBeenCalledWith("t1", ["c-ok"], settings);
  });

  it("does not call loadPausedContactMap or recordOutreachSentBatch when only autoSendOnResolve (contactId=null) rows exist", async () => {
    query.mockReset().mockResolvedValue([]);
    queryOne.mockReset();
    vi.mocked(gateway.sendPoll).mockReset();
    getTenantOutreachSettings.mockReset().mockResolvedValue(settings);
    loadPausedContactMap.mockReset().mockResolvedValue(new Map());
    recordOutreachSentBatch.mockReset();

    query.mockResolvedValueOnce([
      {
        id: "pd-auto",
        tenantId: "t1",
        pollTemplateId: "pt2",
        deviceId: "d1",
        conversationId: "conv-1",
        contactId: null,
        chatId: "6284@c.us",
        question: "CSAT?",
        optionsJson: '["Puas","Tidak"]',
        allowMultipleAnswers: false,
      },
    ]);
    queryOne
      .mockResolvedValueOnce({ sessionId: "sess-1" })
      .mockResolvedValueOnce({ nextAt: null });
    vi.mocked(gateway.sendPoll).mockResolvedValueOnce({ messageId: "m-auto" } as never);

    const summary = await processDuePollDispatches(20);

    expect(summary).toEqual({ processed: 1, sent: 1, failed: 0, skipped: 0 });
    expect(gateway.sendPoll).toHaveBeenCalledTimes(1);
    expect(loadPausedContactMap).not.toHaveBeenCalled();
    expect(recordOutreachSentBatch).not.toHaveBeenCalled();
  });

  it("skips gate calls when disabled and flushes Tenant A even if Tenant B loadPausedContactMap throws", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      // Part 1: disabled tenant skips both loadPausedContactMap and recordOutreachSentBatch
      query.mockReset().mockResolvedValue([]);
      queryOne.mockReset();
      vi.mocked(gateway.sendPoll).mockReset();
      getTenantOutreachSettings.mockReset().mockResolvedValue({ ...settings, enabled: false });
      loadPausedContactMap.mockReset();
      recordOutreachSentBatch.mockReset();

      query.mockResolvedValueOnce([
        {
          id: "pd-disabled",
          tenantId: "t-disabled",
          pollTemplateId: "pt1",
          deviceId: "d1",
          conversationId: null,
          contactId: "c-disabled",
          chatId: "6285@c.us",
          question: "Q?",
          optionsJson: '["Ya","Tidak"]',
          allowMultipleAnswers: false,
        },
      ]);
      queryOne
        .mockResolvedValueOnce({ sessionId: "sess-d" })
        .mockResolvedValueOnce({ nextAt: null });
      vi.mocked(gateway.sendPoll).mockResolvedValueOnce({ messageId: "m-dis" } as never);

      const disabledSummary = await processDuePollDispatches(20);
      expect(disabledSummary).toEqual({ processed: 1, sent: 1, failed: 0, skipped: 0 });
      expect(loadPausedContactMap).not.toHaveBeenCalled();
      expect(recordOutreachSentBatch).not.toHaveBeenCalled();

      // Part 2: Tenant A sends, Tenant B loadPausedContactMap throws -> Tenant A still flushes, no rejection
      query.mockReset().mockResolvedValue([]);
      queryOne.mockReset();
      vi.mocked(gateway.sendPoll).mockReset();
      getTenantOutreachSettings.mockReset().mockResolvedValue(settings);
      loadPausedContactMap
        .mockReset()
        .mockResolvedValueOnce(new Map())
        .mockRejectedValueOnce(new Error("Neon timeout"));
      recordOutreachSentBatch.mockReset().mockResolvedValue(1);

      query.mockResolvedValueOnce([
        {
          id: "pd-a",
          tenantId: "t-a",
          pollTemplateId: "pt1",
          deviceId: "d1",
          conversationId: null,
          contactId: "c-a",
          chatId: "6286@c.us",
          question: "Q?",
          optionsJson: '["Ya","Tidak"]',
          allowMultipleAnswers: false,
        },
        {
          id: "pd-b",
          tenantId: "t-b",
          pollTemplateId: "pt2",
          deviceId: "d2",
          conversationId: null,
          contactId: "c-b",
          chatId: "6287@c.us",
          question: "Q?",
          optionsJson: '["Ya","Tidak"]',
          allowMultipleAnswers: false,
        },
      ]);
      queryOne
        .mockResolvedValueOnce({ sessionId: "sess-a" })
        .mockResolvedValueOnce({ nextAt: null });
      vi.mocked(gateway.sendPoll).mockResolvedValueOnce({ messageId: "m-a" } as never);

      const multiSummary = await processDuePollDispatches(20);
      expect(multiSummary).toEqual({ processed: 2, sent: 1, failed: 0, skipped: 0 });
      expect(gateway.sendPoll).toHaveBeenCalledTimes(1);
      expect(recordOutreachSentBatch).toHaveBeenCalledTimes(1);
      expect(recordOutreachSentBatch).toHaveBeenCalledWith("t-a", ["c-a"], settings);
      expect(warnSpy).toHaveBeenCalled();
    } finally {
      warnSpy.mockRestore();
    }
  });
});
