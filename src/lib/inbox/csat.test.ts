import { describe, it, expect, vi, beforeEach } from "vitest";
import { maybeCaptureWhatsappCsat, normalizeCsatRating, submitCsat } from "./csat";
import { queryOne } from "@/lib/db";
import { getChatD1, queryChatD1One } from "@/lib/d1Chat";

vi.mock("@/lib/db", () => ({ query: vi.fn(), queryOne: vi.fn() }));
vi.mock("@/lib/d1Chat", () => ({
  getChatD1: vi.fn(),
  queryChatD1: vi.fn(),
  queryChatD1One: vi.fn(),
}));
vi.mock("@/lib/channels/registry", () => ({ getChannelAdapter: vi.fn() }));
vi.mock("@/lib/messageStore", () => ({ insertMessageLog: vi.fn() }));
vi.mock("@/lib/realtime/publisher", () => ({ publishRealtimeEvent: vi.fn() }));
vi.mock("@/lib/uuidv7", () => ({ uuidv7: () => "csat-id-1" }));

describe("normalizeCsatRating", () => {
  it("accepts 1..5 including numeric strings", () => {
    expect(normalizeCsatRating(1)).toBe(1);
    expect(normalizeCsatRating(5)).toBe(5);
    expect(normalizeCsatRating("3")).toBe(3);
  });

  it("rejects invalid values", () => {
    expect(normalizeCsatRating(0)).toBeNull();
    expect(normalizeCsatRating(6)).toBeNull();
    expect(normalizeCsatRating(2.5)).toBeNull();
    expect(normalizeCsatRating("abc")).toBeNull();
    expect(normalizeCsatRating(null)).toBeNull();
  });
});

describe("submitCsat", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns null for invalid rating without DB call", async () => {
    const res = await submitCsat({ tenantId: "t1", conversationId: "c1", rating: 0 });
    expect(res).toBeNull();
    expect(queryOne).not.toHaveBeenCalled();
    expect(getChatD1).not.toHaveBeenCalled();
  });

  it("resolves agentId via D1 lookup, trims comment, and upserts into D1", async () => {
    vi.mocked(getChatD1).mockResolvedValue({} as never);
    vi.mocked(queryChatD1One)
      .mockResolvedValueOnce({ assignedAgentId: "agent-9", tenantId: "t1" } as never)
      .mockResolvedValueOnce({ id: "csat-id-1", rating: 4 } as never);
    const res = await submitCsat({
      tenantId: "t1",
      conversationId: "c1",
      rating: 4,
      comment: "  puas  ",
    });
    expect(res).toEqual({ id: "csat-id-1", rating: 4 });
    expect(queryChatD1One).toHaveBeenCalledWith(
      expect.stringContaining('SELECT "assignedAgentId", "tenantId" FROM "Conversation"'),
      ["c1", "t1"],
      expect.anything(),
    );
    expect(queryChatD1One).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO "CsatResponse"'),
      ["csat-id-1", "t1", "c1", "agent-9", 4, "puas", expect.any(String)],
      expect.anything(),
    );
    expect(queryOne).not.toHaveBeenCalled();
  });

  it("falls back to Neon when D1 is unavailable", async () => {
    vi.mocked(getChatD1).mockResolvedValue(null);
    vi.mocked(queryOne).mockResolvedValue({ id: "csat-id-1", rating: 5 } as never);
    const res = await submitCsat({
      tenantId: "t1",
      conversationId: "c1",
      rating: 5,
      comment: "   ",
      agentId: "agent-1",
    });
    expect(res).toEqual({ id: "csat-id-1", rating: 5 });
    expect(queryChatD1One).not.toHaveBeenCalled();
    expect(queryOne).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO "CsatResponse"'),
      ["csat-id-1", "t1", "c1", "agent-1", 5, null],
    );
  });

  it("checks existing CsatResponse in D1 before capturing WhatsApp CSAT", async () => {
    const d1 = {} as never;
    vi.mocked(getChatD1).mockResolvedValue(d1);
    vi.mocked(queryChatD1One)
      .mockResolvedValueOnce({ id: "c1", assignedAgentId: "agent-9" } as never)
      .mockResolvedValueOnce(undefined as never)
      .mockResolvedValueOnce({ id: "csat-existing" } as never);
    const res = await maybeCaptureWhatsappCsat({ tenantId: "t1", chatId: "628@c.us", body: "5" });
    expect(res).toBeNull();
    expect(queryChatD1One).toHaveBeenCalledWith(
      expect.stringContaining('SELECT id FROM "CsatResponse" WHERE "conversationId" = ?1'),
      ["c1"],
      expect.anything(),
    );
  });
});
