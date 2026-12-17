import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import {
  applyMessageDeliveryStatus,
  hasInboundMessageByExternalId,
  insertMessageLog,
  isMessageDeliveryStatus,
  mergeMessageReaction,
  setMessageReactions,
  updateMessageDeliveryStatus,
} from "./messageStore";

// ── Mocks ───────────────────────────────────────────────────────────────────
const queryMock = vi.fn();
const queryOneMock = vi.fn();
const sleepMock = vi.fn();
const incrementMessageCountMock = vi.fn();
const waitUntilMock = vi.fn();
const getCloudflareContextMock = vi.fn();

vi.mock("@/lib/db", () => ({
  query: (...a: unknown[]) => queryMock(...a),
  queryOne: (...a: unknown[]) => queryOneMock(...a),
}));
vi.mock("@/lib/delay", () => ({
  sleep: (...a: unknown[]) => sleepMock(...a),
}));
vi.mock("./quotaCounter", () => ({
  incrementMessageCount: (...a: unknown[]) => incrementMessageCountMock(...a),
}));
vi.mock("@opennextjs/cloudflare", () => ({
  getCloudflareContext: (...a: unknown[]) => getCloudflareContextMock(...a),
}));
vi.mock("@/lib/d1Chat", () => ({
  getChatD1: vi.fn().mockResolvedValue(null),
  queryChatD1: vi.fn(),
  queryChatD1One: vi.fn(),
  changesChatD1: vi.fn(),
}));

beforeEach(() => {
  vi.clearAllMocks();
  queryMock.mockResolvedValue([]);
  queryOneMock.mockResolvedValue(undefined);
  incrementMessageCountMock.mockResolvedValue(undefined);
  // Default: runtime Worker dengan ctx.waitUntil tersedia.
  getCloudflareContextMock.mockResolvedValue({
    ctx: { waitUntil: (...a: unknown[]) => waitUntilMock(...a) },
  });
});

afterEach(() => vi.restoreAllMocks());

describe("insertMessageLog — kolom watermark", () => {
  it("INSERT menyertakan kolom watermark (default false)", async () => {
    queryMock.mockResolvedValueOnce([]);
    await insertMessageLog({
      tenantId: "t1",
      direction: "outgoing",
      chatId: "62812@c.us",
      body: "Halo",
    });

    const [sql, params] = queryMock.mock.calls[0];
    expect(sql).toContain("watermark");
    expect(params[15]).toBe(false);
  });

  it("watermark true diteruskan ke kolom", async () => {
    queryMock.mockResolvedValueOnce([]);
    await insertMessageLog({
      tenantId: "t1",
      direction: "outgoing",
      chatId: "62812@c.us",
      body: "Halo",
      watermark: true,
    });

    const [, params] = queryMock.mock.calls[0];
    expect(params[15]).toBe(true);
  });

  it("triggeredAt kosong diisi waktu sekarang agar dashboard menghitung pesan baru", async () => {
    queryMock.mockResolvedValueOnce([]);
    await insertMessageLog({
      tenantId: "t1",
      direction: "incoming",
      chatId: "62812@c.us",
      body: "Halo",
    });

    const [, params] = queryMock.mock.calls[0];
    expect(params[13]).toBeInstanceOf(Date);
  });

  it("triggeredAt yang dikirim pemanggil tetap dipakai", async () => {
    queryMock.mockResolvedValueOnce([]);
    const t = new Date("2026-12-01T00:00:00.000Z");
    await insertMessageLog({
      tenantId: "t1",
      direction: "outgoing",
      chatId: "62812@c.us",
      body: "Halo",
      triggeredAt: t,
    });

    const [, params] = queryMock.mock.calls[0];
    expect(params[13]).toEqual(t);
  });
});

describe("isMessageDeliveryStatus", () => {
  it("mengenali delivered / read / failed", () => {
    expect(isMessageDeliveryStatus("delivered")).toBe(true);
    expect(isMessageDeliveryStatus("read")).toBe(true);
    expect(isMessageDeliveryStatus("failed")).toBe(true);
  });

  it("menolak sent / pending / status asing", () => {
    expect(isMessageDeliveryStatus("sent")).toBe(false);
    expect(isMessageDeliveryStatus("pending")).toBe(false);
    expect(isMessageDeliveryStatus("")).toBe(false);
    expect(isMessageDeliveryStatus("DELIVERED")).toBe(false);
  });
});

describe("applyMessageDeliveryStatus — guard forward-only", () => {
  it("delivered hanya dari sent (bukan menimpa read)", async () => {
    queryMock.mockResolvedValueOnce([{ id: "m1" }]);
    const ok = await applyMessageDeliveryStatus("t1", "m1", "delivered");
    expect(ok).toBe(true);

    const [sql, params] = queryMock.mock.calls[0];
    expect(sql).toContain("$3 = 'delivered' AND status = 'sent'");
    expect(params).toEqual(["t1", "m1", "delivered"]);
  });

  it("read dari sent atau delivered", async () => {
    queryMock.mockResolvedValueOnce([{ id: "m1" }]);
    await applyMessageDeliveryStatus("t1", "m1", "read");

    const [sql] = queryMock.mock.calls[0];
    expect(sql).toContain("$3 = 'read' AND status IN ('sent', 'delivered')");
  });

  it("failed hanya dari sent (tidak menimpa delivered/read)", async () => {
    queryMock.mockResolvedValueOnce([{ id: "m1" }]);
    await applyMessageDeliveryStatus("t1", "m1", "failed");

    const [sql] = queryMock.mock.calls[0];
    expect(sql).toContain("$3 = 'failed' AND status = 'sent'");
  });

  it("0 baris berubah → false", async () => {
    queryMock.mockResolvedValueOnce([]);
    expect(await applyMessageDeliveryStatus("t1", "m1", "read")).toBe(false);
  });
});

describe("updateMessageDeliveryStatus — reconcile", () => {
  it("langsung true tanpa retry bila baris berubah", async () => {
    queryMock.mockResolvedValueOnce([{ id: "m1" }]);
    expect(await updateMessageDeliveryStatus("t1", "m1", "read")).toBe(true);
    expect(queryMock).toHaveBeenCalledTimes(1);
    expect(sleepMock).not.toHaveBeenCalled();
  });

  it("retry sekali setelah delay 750ms bila pertama 0 baris", async () => {
    queryMock.mockResolvedValueOnce([]).mockResolvedValueOnce([{ id: "m1" }]);
    expect(await updateMessageDeliveryStatus("t1", "m1", "delivered")).toBe(true);
    expect(sleepMock).toHaveBeenCalledWith(750);
    expect(queryMock).toHaveBeenCalledTimes(2);
  });
});

describe("setMessageReactions — snapshot lengkap", () => {
  it("snapshot berisi → tulis JSON map & true", async () => {
    queryMock.mockResolvedValueOnce([{ id: "m1" }]);
    const ok = await setMessageReactions("t1", "m1", { "62812@c.us": "👍", "62813@c.us": "❤️" });
    expect(ok).toBe(true);

    const [sql, params] = queryMock.mock.calls[0];
    expect(sql).toContain('SET reaction = $3');
    expect(params).toEqual(["t1", "m1", JSON.stringify({ "62812@c.us": "👍", "62813@c.us": "❤️" })]);
  });

  it("snapshot kosong → tulis NULL & true", async () => {
    queryMock.mockResolvedValueOnce([{ id: "m1" }]);
    await setMessageReactions("t1", "m1", {});
    const [, params] = queryMock.mock.calls[0];
    expect(params[2]).toBeNull();
  });

  it("0 baris berubah → false", async () => {
    queryMock.mockResolvedValueOnce([]);
    expect(await setMessageReactions("t1", "m1", { "62812@c.us": "👍" })).toBe(false);
  });
});

const flushAsync = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("insertMessageLog — akuntansi kuota", () => {
  it("pesan masuk tidak menambah kuota", async () => {
    await insertMessageLog({
      tenantId: "t1",
      direction: "incoming",
      chatId: "62812@c.us",
      body: "Halo",
      status: "received",
    });
    await flushAsync();
    expect(incrementMessageCountMock).not.toHaveBeenCalled();
  });

  it("pesan keluar gagal tidak menambah kuota", async () => {
    await insertMessageLog({
      tenantId: "t1",
      direction: "outgoing",
      chatId: "62812@c.us",
      body: "Halo",
      status: "failed",
    });
    await flushAsync();
    expect(incrementMessageCountMock).not.toHaveBeenCalled();
  });

  it("pesan keluar sukses menambah 1", async () => {
    await insertMessageLog({
      tenantId: "t1",
      direction: "outgoing",
      chatId: "62812@c.us",
      body: "Halo",
      status: "sent",
    });
    await flushAsync();
    expect(incrementMessageCountMock).toHaveBeenCalledWith("t1", 1);
  });

  it("batch bulk menambah sebesar jumlah penerima", async () => {
    await insertMessageLog({
      tenantId: "t1",
      direction: "outgoing",
      chatId: "bulk:batch-1",
      body: "Broadcast 25 pesan",
      type: "bulk",
      status: "sent",
      quotaCount: 25,
    });
    await flushAsync();
    expect(incrementMessageCountMock).toHaveBeenCalledWith("t1", 25);
  });

  it("increment didaftarkan ke ctx.waitUntil, bukan ditunggu di jalur kirim", async () => {
    // Increment yang tidak pernah selesai membuktikan insertMessageLog tidak
    // menunggunya: kalau ia meng-await, tes ini akan menggantung.
    let selesai = false;
    incrementMessageCountMock.mockImplementationOnce(
      () => new Promise<void>((resolve) => setTimeout(() => { selesai = true; resolve(); }, 5)),
    );

    await insertMessageLog({
      tenantId: "t1",
      direction: "outgoing",
      chatId: "62812@c.us",
      body: "Halo",
      status: "sent",
    });

    expect(incrementMessageCountMock).toHaveBeenCalledWith("t1", 1);
    expect(waitUntilMock).toHaveBeenCalledTimes(1);
    expect(waitUntilMock.mock.calls[0][0]).toBeInstanceOf(Promise);
    expect(selesai).toBe(false); // belum selesai, tapi insert sudah return
  });

  it("tanpa ctx (non-Worker) increment ditunggu langsung, jadi tidak hilang", async () => {
    getCloudflareContextMock.mockRejectedValueOnce(new Error("no ctx"));
    let selesai = false;
    incrementMessageCountMock.mockImplementationOnce(
      () => new Promise<void>((resolve) => setTimeout(() => { selesai = true; resolve(); }, 5)),
    );

    await insertMessageLog({
      tenantId: "t1",
      direction: "outgoing",
      chatId: "62812@c.us",
      body: "Halo",
      status: "sent",
    });

    expect(waitUntilMock).not.toHaveBeenCalled();
    expect(selesai).toBe(true);
  });

  it("internal note tidak menambah kuota meskipun direction outgoing", async () => {
    await insertMessageLog({
      tenantId: "t1",
      direction: "outgoing",
      chatId: "62812@c.us",
      body: "Catatan internal agen",
      status: "sent",
      isInternalNote: true,
      conversationId: "conv-1",
    });
    await flushAsync();
    expect(incrementMessageCountMock).not.toHaveBeenCalled();
  });

  it("conversationId terisi → update Conversation.lastMessageAt & unreadCount (+1 incoming, +0 outgoing)", async () => {
    await insertMessageLog({
      tenantId: "t1",
      direction: "incoming",
      chatId: "62812@c.us",
      body: "Pesan masuk",
      status: "received",
      conversationId: "conv-1",
      channelAccountId: "ca-1",
      senderType: "contact",
      externalMessageId: "ext-1",
    });

    expect(queryMock).toHaveBeenCalledTimes(2);
    const [updateSql, updateParams] = queryMock.mock.calls[1];
    expect(updateSql).toContain('UPDATE "Conversation"');
    expect(updateParams).toEqual(["conv-1", "Pesan masuk", "incoming", 1, "t1", false, false]);
  });
});

describe("mergeMessageReaction — satu sender (read-modify-write)", () => {
  it("tambah reaksi pada baris yang sudah ada", async () => {
    queryOneMock.mockResolvedValueOnce({ id: "m1", reaction: '{"62812@c.us":"👍"}' });
    await mergeMessageReaction("t1", "msg-1", "62813@c.us", "❤️");

    const [sql, params] = queryMock.mock.calls[0];
    expect(sql).toContain('SET reaction = $2');
    expect(params[1]).toBe(JSON.stringify({ "62812@c.us": "👍", "62813@c.us": "❤️" }));
  });

  it("reaction kosong → hapus sender", async () => {
    queryOneMock.mockResolvedValueOnce({ id: "m1", reaction: '{"62812@c.us":"👍","62813@c.us":"❤️"}' });
    await mergeMessageReaction("t1", "msg-1", "62813@c.us", "");

    const [, params] = queryMock.mock.calls[0];
    expect(params[1]).toBe(JSON.stringify({ "62812@c.us": "👍" }));
  });

  it("baris tidak ditemukan → false (tanpa UPDATE)", async () => {
    queryOneMock.mockResolvedValueOnce(undefined);
    expect(await mergeMessageReaction("t1", "msg-1", "62813@c.us", "👍")).toBe(false);
    expect(queryMock).not.toHaveBeenCalled();
  });
});

describe("hasInboundMessageByExternalId", () => {
  it("returns true when incoming message with same externalMessageId already exists", async () => {
    queryOneMock.mockResolvedValueOnce({ id: "m-existing" });
    expect(await hasInboundMessageByExternalId("t1", "wamid-123")).toBe(true);
    expect(queryOneMock).toHaveBeenCalledWith(
      expect.stringContaining('FROM "MessageLog"'),
      ["t1", "wamid-123"],
    );
  });

  it("returns false when externalMessageId is empty or not found", async () => {
    expect(await hasInboundMessageByExternalId("t1", "")).toBe(false);
    expect(await hasInboundMessageByExternalId("t1", null)).toBe(false);
    expect(queryOneMock).not.toHaveBeenCalled();

    queryOneMock.mockResolvedValueOnce(undefined);
    expect(await hasInboundMessageByExternalId("t1", "wamid-new")).toBe(false);
  });
});
