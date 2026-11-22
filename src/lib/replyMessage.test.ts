import { describe, expect, it, vi, beforeEach } from "vitest";
import { executeReplyMessage } from "./replyMessage";
import { queryD1One } from "./d1";
import { gateway, GatewayError } from "./gateway";
import { checkRateLimit } from "./rate-limit";

vi.mock("./d1", () => ({ queryD1One: vi.fn() }));
vi.mock("./tenantConfig", () => ({ getTenantConfig: vi.fn() }));
vi.mock("./gateway", () => {
  class E extends Error { status: number; constructor(s: number, m: string) { super(m); this.name = "GatewayError"; this.status = s; } }
  return { gateway: { replyMessage: vi.fn() }, GatewayError: E, publicGatewayError: () => "Gateway WhatsApp sedang bermasalah." };
});
vi.mock("./rate-limit", () => ({ checkRateLimit: vi.fn() }));

const ctx = { tenantId: "t1", keyId: "k1", requestId: "req-reply-1" };
const dev = { id: "dev1", sessionId: "owa-1", status: "ready" };

beforeEach(() => { vi.clearAllMocks(); vi.mocked(queryD1One).mockResolvedValue(dev); vi.mocked(checkRateLimit).mockResolvedValue({ allowed: true }); vi.mocked(gateway.replyMessage).mockResolvedValue({ messageId: "reply-1" }); });

describe("executeReplyMessage", () => {
  it("reply → panggil Gateway", async () => {
    const r = await executeReplyMessage({ chatId: "6281234567890", quotedMessageId: "orig-1", text: "Reply!" }, ctx);
    expect(r).toMatchObject({ ok: true, status: 200 });
    expect(gateway.replyMessage).toHaveBeenCalledWith("owa-1", "6281234567890@c.us", "orig-1", { text: "Reply!" });
  });
  it("quotedMessageId kosong → 400", async () => {
    const r = await executeReplyMessage({ chatId: "6281234567890", quotedMessageId: "", text: "Hi" }, ctx);
    expect(r).toMatchObject({ ok: false, status: 400 });
  });
  it("text kosong → 400", async () => {
    const r = await executeReplyMessage({ chatId: "6281234567890", quotedMessageId: "orig-1", text: "" }, ctx);
    expect(r).toMatchObject({ ok: false, status: 400 });
  });
  it("text terlalu panjang → 400", async () => {
    const r = await executeReplyMessage({ chatId: "6281234567890", quotedMessageId: "orig-1", text: "x".repeat(4097) }, ctx);
    expect(r).toMatchObject({ ok: false, status: 400 });
  });
  it("no device → 409", async () => {
    vi.mocked(queryD1One).mockResolvedValue(undefined);
    const r = await executeReplyMessage({ chatId: "6281234567890", quotedMessageId: "orig-1", text: "Hi" }, ctx);
    expect(r).toMatchObject({ ok: false, status: 409 });
  });
  it("Gateway error → 502", async () => {
    vi.mocked(gateway.replyMessage).mockRejectedValue(new GatewayError(502, "down"));
    const r = await executeReplyMessage({ chatId: "6281234567890", quotedMessageId: "orig-1", text: "Hi" }, ctx);
    expect(r).toMatchObject({ ok: false, status: 502 });
  });
});
