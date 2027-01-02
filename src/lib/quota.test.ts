import { describe, expect, it, vi, beforeEach } from "vitest";
import {
  getTenantQuota,
  countMessagesThisMonth,
  countAiRepliesThisMonth,
  countRawAiRepliesToday,
  checkDeviceQuota,
  checkUserQuota,
  checkMessageQuota,
  checkFaqQuota,
  checkAiReplyQuota,
  checkAiCreditBalance,
} from "./quota";

const neonQuery = vi.fn(
  async (text: string, params?: unknown[]): Promise<Record<string, unknown>[]> => {
    void text;
    void params;
    return [];
  },
);
const d1Chat = {
  getChatD1: vi.fn(async (): Promise<unknown> => null),
  queryChatD1One: vi.fn(async (): Promise<Record<string, unknown> | null> => null),
};
vi.mock("@/lib/d1Chat", () => ({
  getChatD1: () => d1Chat.getChatD1(),
  queryChatD1One: (sql: string, params?: unknown[], db?: unknown) =>
    (d1Chat.queryChatD1One as (s: string, p?: unknown[], d?: unknown) => Promise<Record<string, unknown> | null>)(sql, params, db),
}));

vi.mock("@/lib/db", () => ({
  query: (text: string, params?: unknown[]) => neonQuery(text, params),
  queryOne: (text: string, params?: unknown[]) => neonQuery(text, params).then((rows) => rows[0]),
}));

describe("quota", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Reset antrian mockResolvedValueOnce lintas test + pasang default kosong.
    neonQuery.mockReset();
    neonQuery.mockImplementation(async () => []);
    d1Chat.getChatD1.mockResolvedValue(null);
    d1Chat.queryChatD1One.mockResolvedValue(null);
  });

  it("getTenantQuota: join Plan; tanpa plan → null", async () => {
    neonQuery.mockResolvedValueOnce([
      { maxDevices: 3, maxUsers: 5, maxMessagesPerMonth: 500 },
    ]);
    const q = await getTenantQuota("t1");
    expect(q).toEqual({ maxDevices: 3, maxUsers: 5, maxMessagesPerMonth: 500 });
    expect(neonQuery.mock.calls[0][0]).toContain("Plan");

    neonQuery.mockResolvedValueOnce([]);
    expect(await getTenantQuota("t-noplan")).toBeNull();
  });

  it("countMessagesThisMonth memakai batas awal bulan (Asia/Jakarta)", async () => {
    neonQuery.mockResolvedValueOnce([{ count: 42 }]);
    const n = await countMessagesThisMonth("t1");
    expect(n).toBe(42);
    const [sql, params] = neonQuery.mock.calls[0] as [string, unknown[]];
    expect(sql).toContain('"createdAt" >= $2');
    expect(sql).toContain('"tenantId" = $1');
    // Hanya pesan keluar non-gagal yang memakan kuota (sama dengan quotaCounter).
    expect(sql).toContain("direction = 'outgoing'");
    expect(sql).toContain("<> 'failed'");
    expect(params[0]).toBe("t1");
    // Awal bulan berjalan dalam WIB: YYYY-MM-01T00:00:00+07:00.
    expect(params[1]).toMatch(/^\d{4}-\d{2}-01T00:00:00\+07:00$/);
  });

  it("checkDeviceQuota: lolos di bawah, blokir di atas/sama", async () => {
    neonQuery.mockResolvedValueOnce([{ maxDevices: 3, maxUsers: 5, maxMessagesPerMonth: 500 }]);
    neonQuery.mockResolvedValueOnce([{ count: 2 }]);
    expect(await checkDeviceQuota("t1")).toEqual({ ok: true, used: 2, max: 3 });

    neonQuery.mockResolvedValueOnce([{ maxDevices: 3, maxUsers: 5, maxMessagesPerMonth: 500 }]);
    neonQuery.mockResolvedValueOnce([{ count: 3 }]);
    expect(await checkDeviceQuota("t1")).toEqual({ ok: false, used: 3, max: 3 });
  });

  it("checkMessageQuota: maxMessagesPerMonth null = unlimited", async () => {
    neonQuery.mockResolvedValueOnce([{ maxDevices: 1, maxUsers: 1, maxMessagesPerMonth: null }]);
    neonQuery.mockResolvedValueOnce([{ count: 999 }]);
    expect(await checkMessageQuota("t1")).toEqual({ ok: true, used: 0, max: null });
  });

  it("checkUserQuota: tanpa plan → tidak diblokir (max null)", async () => {
    neonQuery.mockResolvedValueOnce([]);
    const r = await checkUserQuota("t-noplan");
    expect(r.ok).toBe(true);
    expect(r.max).toBeNull();
  });

  it("checkFaqQuota: lolos di bawah batas, blokir saat sama; null = unlimited", async () => {
    neonQuery.mockResolvedValueOnce([{ maxFaq: 10 }]);
    neonQuery.mockResolvedValueOnce([{ count: 9 }]);
    expect(await checkFaqQuota("t1")).toEqual({ ok: true, used: 9, max: 10 });

    neonQuery.mockResolvedValueOnce([{ maxFaq: 10 }]);
    neonQuery.mockResolvedValueOnce([{ count: 10 }]);
    expect(await checkFaqQuota("t1")).toEqual({ ok: false, used: 10, max: 10 });

    neonQuery.mockResolvedValueOnce([{ maxFaq: null }]);
    expect(await checkFaqQuota("t1")).toEqual({ ok: true, used: 0, max: null });
  });

  it("checkFaqQuota: add-on Extra FAQ menambah kuota 50", async () => {
    neonQuery.mockResolvedValueOnce([{ maxFaq: 10 }]);
    neonQuery.mockResolvedValueOnce([{ count: 55 }]);
    neonQuery.mockResolvedValueOnce([{ count: 1 }]);
    expect(await checkFaqQuota("t1")).toEqual({ ok: true, used: 55, max: 60 });
  });

  it("checkAiReplyQuota: pakai Plan + bonus add-on Extra AI", async () => {
    neonQuery.mockResolvedValueOnce([{ maxAiRepliesPerMonth: 300 }]);
    neonQuery.mockResolvedValueOnce([{ count: 299 }]);
    neonQuery.mockResolvedValueOnce([{ count: 0 }]);
    expect(await checkAiReplyQuota("t1")).toEqual({ ok: true, used: 299, max: 300 });

    neonQuery.mockResolvedValueOnce([{ maxAiRepliesPerMonth: 300 }]);
    neonQuery.mockResolvedValueOnce([{ count: 800 }]);
    neonQuery.mockResolvedValueOnce([{ count: 1 }]);
    expect(await checkAiReplyQuota("t1")).toEqual({ ok: false, used: 800, max: 800 });

    neonQuery.mockResolvedValueOnce([{ maxAiRepliesPerMonth: null }]);
    expect(await checkAiReplyQuota("t1")).toEqual({ ok: true, used: 0, max: null });
  });

  it("checkAiReplyQuota: paket demo pakai batas harian 50/hari (WIB)", async () => {
    neonQuery.mockResolvedValueOnce([{ maxAiRepliesPerMonth: null, maxAiRepliesPerDay: 50 }]);
    neonQuery.mockResolvedValueOnce([{ count: 49 }]);
    expect(await checkAiReplyQuota("t-demo")).toEqual({ ok: true, used: 49, max: 50 });
    const dailySql = neonQuery.mock.calls[1][0] as string;
    const dailyParams = neonQuery.mock.calls[1][1] as unknown[];
    expect(dailySql).toContain("feature IN ('auto_reply', 'chat_summary', 'ai_insights')");
    expect(dailySql).toContain("SUM(COALESCE(weight, 1))");
    expect(dailySql).not.toContain("COUNT(*)");
    expect(dailyParams[1]).toMatch(/^\d{4}-\d{2}-\d{2}T00:00:00\+07:00$/);

    neonQuery.mockResolvedValueOnce([{ maxAiRepliesPerMonth: null, maxAiRepliesPerDay: 50 }]);
    neonQuery.mockResolvedValueOnce([{ count: 50 }]);
    expect(await checkAiReplyQuota("t-demo")).toEqual({ ok: false, used: 50, max: 50 });
  });

  it("checkAiReplyQuota: membaca D1 pintasend-chat dengan cutoff UTC ISO bila tersedia", async () => {
    d1Chat.getChatD1.mockResolvedValueOnce({} as never);
    d1Chat.queryChatD1One.mockResolvedValueOnce({ count: 50 });
    neonQuery.mockResolvedValueOnce([{ maxAiRepliesPerMonth: null, maxAiRepliesPerDay: 50 }]);

    expect(await checkAiReplyQuota("t-demo")).toEqual({ ok: false, used: 50, max: 50 });
    const calls = d1Chat.queryChatD1One.mock.calls as unknown as Array<[string, unknown[]]>;
    expect(calls[0][0]).toContain("AiUsageLog");
    expect(String(calls[0][1][1])).toMatch(/^\d{4}-\d{2}-\d{2}T17:00:00\.000Z$/);
  });

  it("checkAiReplyQuota: paket demo menjumlahkan overflow OCR 2x ke batas harian 50", async () => {
    // 30 auto-reply + 12 OCR demo (overflow 2 × 2 = 4 unit AI) = 34/50 → ok
    neonQuery.mockResolvedValueOnce([{ maxAiRepliesPerMonth: null, maxAiRepliesPerDay: 50 }]);
    neonQuery.mockResolvedValueOnce([{ count: 30 }]);
    neonQuery.mockResolvedValueOnce([{ used: 12 }]);
    expect(await checkAiReplyQuota("t-demo")).toEqual({ ok: true, used: 34, max: 50 });
    const ocrSql = neonQuery.mock.calls[2][0] as string;
    expect(ocrSql).toContain("OcrQuotaCounter");

    // 46 auto-reply + 12 OCR demo (4 unit AI) = 50/50 → blocked
    neonQuery.mockResolvedValueOnce([{ maxAiRepliesPerMonth: null, maxAiRepliesPerDay: 50 }]);
    neonQuery.mockResolvedValueOnce([{ count: 46 }]);
    neonQuery.mockResolvedValueOnce([{ used: 12 }]);
    expect(await checkAiReplyQuota("t-demo")).toEqual({ ok: false, used: 50, max: 50 });
  });

  it("checkAiReplyQuota: error membaca OcrQuotaCounter tidak melumpuhkan auto-reply teks", async () => {
    neonQuery.mockResolvedValueOnce([{ maxAiRepliesPerMonth: null, maxAiRepliesPerDay: 50 }]);
    neonQuery.mockResolvedValueOnce([{ count: 10 }]);
    neonQuery.mockRejectedValueOnce(new Error("neon timeout"));
    expect(await checkAiReplyQuota("t-demo")).toEqual({ ok: true, used: 10, max: 50 });
  });

  it("countAiRepliesThisMonth: menghitung feature auto_reply, chat_summary, dan ai_insights di D1 dan fallback Neon", async () => {
    d1Chat.getChatD1.mockResolvedValueOnce({} as never);
    d1Chat.queryChatD1One.mockResolvedValueOnce({ count: 12.345 });
    expect(await countAiRepliesThisMonth("t-month-d1")).toBe(12.35);
    const d1Calls = d1Chat.queryChatD1One.mock.calls as unknown as Array<[string, unknown[]]>;
    expect(d1Calls[0][0]).toContain("feature IN ('auto_reply', 'chat_summary', 'ai_insights')");
    expect(d1Calls[0][0]).toContain("SUM(COALESCE(weight, 1))");

    // Fallback Neon saat D1 tidak tersedia.
    d1Chat.getChatD1.mockResolvedValueOnce(null);
    neonQuery.mockResolvedValueOnce([{ count: 7.5 }]);
    expect(await countAiRepliesThisMonth("t-month-neon")).toBe(7.5);
    const neonSql = neonQuery.mock.calls[0][0] as string;
    expect(neonSql).toContain("feature IN ('auto_reply', 'chat_summary', 'ai_insights')");
    expect(neonSql).toContain("SUM(COALESCE(weight, 1))");
    expect(neonSql).toContain("::double precision");
  });

  it("countRawAiRepliesToday: menjumlahkan weight (bukan COUNT) untuk auto_reply, chat_summary, dan ai_insights di D1 dan Neon", async () => {
    // D1 path: misal 1 chat_summary dengan weight 2 + 1 auto_reply weight 1 = 3
    d1Chat.getChatD1.mockResolvedValueOnce({} as never);
    d1Chat.queryChatD1One.mockResolvedValueOnce({ count: 3.666 });
    expect(await countRawAiRepliesToday("t-day-d1")).toBe(3.67);
    const d1Calls = d1Chat.queryChatD1One.mock.calls as unknown as Array<[string, unknown[]]>;
    expect(d1Calls[0][0]).toContain("feature IN ('auto_reply', 'chat_summary', 'ai_insights')");
    expect(d1Calls[0][0]).toContain("COALESCE(SUM(COALESCE(weight, 1)), 0)");
    expect(d1Calls[0][0]).not.toContain("COUNT(*)");

    // Neon fallback path
    d1Chat.getChatD1.mockResolvedValueOnce(null);
    neonQuery.mockResolvedValueOnce([{ count: 2 }]);
    expect(await countRawAiRepliesToday("t-day-neon")).toBe(2);
    const neonSql = neonQuery.mock.calls[0][0] as string;
    expect(neonSql).toContain("feature IN ('auto_reply', 'chat_summary', 'ai_insights')");
    expect(neonSql).toContain("COALESCE(SUM(COALESCE(weight, 1)), 0)::double precision");
    expect(neonSql).not.toContain("COUNT(*)");
  });

  it("checkAiCreditBalance: memvalidasi sisa kredit harian/bulanan, biaya 0, unlimited, pembulatan & clamp negatif", async () => {
    // Sisa 1 kredit, butuh 2 → ditolak
    neonQuery.mockResolvedValueOnce([{ maxAiRepliesPerMonth: null, maxAiRepliesPerDay: 50 }]);
    neonQuery.mockResolvedValueOnce([{ count: 49 }]);
    expect(await checkAiCreditBalance("t-bal-low", 2)).toEqual({
      ok: false,
      used: 49,
      max: 50,
      requiredCredit: 2,
    });

    // Sisa 2 kredit, butuh 2 → lolos
    neonQuery.mockResolvedValueOnce([{ maxAiRepliesPerMonth: null, maxAiRepliesPerDay: 50 }]);
    neonQuery.mockResolvedValueOnce([{ count: 48 }]);
    expect(await checkAiCreditBalance("t-bal-ok", 2)).toEqual({
      ok: true,
      used: 48,
      max: 50,
      requiredCredit: 2,
    });

    // requiredCredit === 0 → selalu lolos walau kuota penuh
    neonQuery.mockResolvedValueOnce([{ maxAiRepliesPerMonth: null, maxAiRepliesPerDay: 50 }]);
    neonQuery.mockResolvedValueOnce([{ count: 50 }]);
    expect(await checkAiCreditBalance("t-bal-free", 0)).toEqual({
      ok: true,
      used: 50,
      max: 50,
      requiredCredit: 0,
    });

    // Plan unlimited (max === null) → lolos
    neonQuery.mockResolvedValueOnce([{ maxAiRepliesPerMonth: null, maxAiRepliesPerDay: null }]);
    expect(await checkAiCreditBalance("t-bal-unlimited", 2)).toEqual({
      ok: true,
      used: 0,
      max: null,
      requiredCredit: 2,
    });

    // Pembulatan 2 desimal & clamp nilai negatif ke 0
    neonQuery.mockResolvedValueOnce([{ maxAiRepliesPerMonth: null, maxAiRepliesPerDay: 50 }]);
    neonQuery.mockResolvedValueOnce([{ count: 48.76 }]);
    expect(await checkAiCreditBalance("t-bal-round", 1.236)).toEqual({
      ok: true,
      used: 48.76,
      max: 50,
      requiredCredit: 1.24,
    });

    neonQuery.mockResolvedValueOnce([{ maxAiRepliesPerMonth: null, maxAiRepliesPerDay: 50 }]);
    neonQuery.mockResolvedValueOnce([{ count: 50 }]);
    expect(await checkAiCreditBalance("t-bal-neg", -5)).toEqual({
      ok: true,
      used: 50,
      max: 50,
      requiredCredit: 0,
    });

    // Sisa 4 kredit, butuh 5 (ai_insights) → ditolak
    neonQuery.mockResolvedValueOnce([{ maxAiRepliesPerMonth: null, maxAiRepliesPerDay: 50 }]);
    neonQuery.mockResolvedValueOnce([{ count: 46 }]);
    expect(await checkAiCreditBalance("t1", 5)).toEqual({
      ok: false,
      used: 46,
      max: 50,
      requiredCredit: 5,
    });

    // Sisa 5 kredit, butuh 5 (ai_insights) → lolos
    neonQuery.mockResolvedValueOnce([{ maxAiRepliesPerMonth: null, maxAiRepliesPerDay: 50 }]);
    neonQuery.mockResolvedValueOnce([{ count: 45 }]);
    expect(await checkAiCreditBalance("t1", 5)).toEqual({
      ok: true,
      used: 45,
      max: 50,
      requiredCredit: 5,
    });
  });
});
