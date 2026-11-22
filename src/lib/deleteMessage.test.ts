import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { executeDeleteMessage } from "./deleteMessage";
import { queryD1One } from "./d1";
import { gateway, GatewayError } from "./gateway";
import { checkRateLimit } from "./rate-limit";

vi.mock("./d1", () => ({ queryD1One: vi.fn() }));
vi.mock("./tenantConfig", () => ({ getTenantConfig: vi.fn() }));
vi.mock("./gateway", () => {
  class MockGatewayError extends Error {
    status: number;
    constructor(s: number, m: string) { super(m); this.name = "GatewayError"; this.status = s; }
  }
  return { gateway: { deleteMessage: vi.fn() }, GatewayError: MockGatewayError, publicGatewayError: () => "Gateway WhatsApp sedang bermasalah." };
});
vi.mock("./rate-limit", () => ({ checkRateLimit: vi.fn() }));

const ctx = { tenantId: "t1", keyId: "k1", requestId: "req-del-1" };
const dev = { id: "dev1", sessionId: "owa-1", status: "ready" };

beforeEach(() => { vi.clearAllMocks(); vi.mocked(queryD1One).mockResolvedValue(dev); vi.mocked(checkRateLimit).mockResolvedValue({ allowed: true }); vi.mocked(gateway.deleteMessage).mockResolvedValue({ success: true }); });

describe("executeDeleteMessage", () => {
  it("delete for everyone → panggil Gateway", async () => {
    const r = await executeDeleteMessage({ chatId: "6281234567890", messageId: "msg-1" }, ctx);
    expect(r).toMatchObject({ ok: true, status: 200 });
    expect(gateway.deleteMessage).toHaveBeenCalledWith("owa-1", "6281234567890@c.us", "msg-1", true);
  });
  it("forEveryone=false → kirim false", async () => {
    await executeDeleteMessage({ chatId: "6281234567890", messageId: "msg-1", forEveryone: false }, ctx);
    expect(gateway.deleteMessage).toHaveBeenCalledWith("owa-1", "6281234567890@c.us", "msg-1", false);
  });
  it("chatId invalid → 400", async () => {
    const r = await executeDeleteMessage({ chatId: "abc", messageId: "msg-1" }, ctx);
    expect(r).toMatchObject({ ok: false, status: 400 });
  });
  it("messageId kosong → 400", async () => {
    const r = await executeDeleteMessage({ chatId: "6281234567890", messageId: "" }, ctx);
    expect(r).toMatchObject({ ok: false, status: 400 });
  });
  it("no device → 409", async () => {
    vi.mocked(queryD1One).mockResolvedValue(undefined);
    const r = await executeDeleteMessage({ chatId: "6281234567890", messageId: "msg-1" }, ctx);
    expect(r).toMatchObject({ ok: false, status: 409 });
  });
  it("Gateway error → 502", async () => {
    vi.mocked(gateway.deleteMessage).mockRejectedValue(new GatewayError(502, "down"));
    const r = await executeDeleteMessage({ chatId: "6281234567890", messageId: "msg-1" }, ctx);
    expect(r).toMatchObject({ ok: false, status: 502 });
  });
});
