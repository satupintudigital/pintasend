import { describe, expect, it, vi, beforeEach } from "vitest";
import { executePinMessage } from "./pinMessage";
import { queryD1One } from "./d1";
import { gateway, GatewayError } from "./gateway";
import { checkRateLimit } from "./rate-limit";

vi.mock("./d1", () => ({ queryD1One: vi.fn() }));
vi.mock("./tenantConfig", () => ({ getTenantConfig: vi.fn() }));
vi.mock("./gateway", () => {
  class E extends Error { status: number; constructor(s: number, m: string) { super(m); this.name = "GatewayError"; this.status = s; } }
  return { gateway: { pinMessage: vi.fn(), unpinMessage: vi.fn() }, GatewayError: E, publicGatewayError: () => "Gateway WhatsApp sedang bermasalah." };
});
vi.mock("./rate-limit", () => ({ checkRateLimit: vi.fn() }));

const ctx = { tenantId: "t1", keyId: "k1", requestId: "req-pin-1" };
const dev = { id: "dev1", sessionId: "owa-1", status: "ready" };

beforeEach(() => { vi.clearAllMocks(); vi.mocked(queryD1One).mockResolvedValue(dev); vi.mocked(checkRateLimit).mockResolvedValue({ allowed: true }); vi.mocked(gateway.pinMessage).mockResolvedValue({ success: true }); vi.mocked(gateway.unpinMessage).mockResolvedValue({ success: true }); });

describe("executePinMessage — pin", () => {
  it("pin default 24h → panggil Gateway", async () => {
    const r = await executePinMessage({ chatId: "6281234567890", messageId: "msg-1" }, ctx, true);
    expect(r).toMatchObject({ ok: true, status: 200, body: { pinned: true } });
    expect(gateway.pinMessage).toHaveBeenCalledWith("owa-1", "6281234567890@c.us", "msg-1", 86400);
  });
  it("pin 7d → kirim 604800", async () => {
    await executePinMessage({ chatId: "6281234567890", messageId: "msg-1", durationSeconds: 604800 }, ctx, true);
    expect(gateway.pinMessage).toHaveBeenCalledWith("owa-1", "6281234567890@c.us", "msg-1", 604800);
  });
  it("duration invalid → 400", async () => {
    const r = await executePinMessage({ chatId: "6281234567890", messageId: "msg-1", durationSeconds: 999 }, ctx, true);
    expect(r).toMatchObject({ ok: false, status: 400 });
  });
});

describe("executePinMessage — unpin", () => {
  it("unpin → panggil Gateway unpinMessage", async () => {
    const r = await executePinMessage({ chatId: "6281234567890", messageId: "msg-1" }, ctx, false);
    expect(r).toMatchObject({ ok: true, status: 200, body: { unpinned: true } });
    expect(gateway.unpinMessage).toHaveBeenCalledWith("owa-1", "6281234567890@c.us", "msg-1");
  });
});

describe("executePinMessage — errors", () => {
  it("chatId invalid → 400", async () => {
    const r = await executePinMessage({ chatId: "abc", messageId: "msg-1" }, ctx);
    expect(r).toMatchObject({ ok: false, status: 400 });
  });
  it("messageId kosong → 400", async () => {
    const r = await executePinMessage({ chatId: "6281234567890", messageId: "" }, ctx);
    expect(r).toMatchObject({ ok: false, status: 400 });
  });
  it("no device → 409", async () => {
    vi.mocked(queryD1One).mockResolvedValue(undefined);
    const r = await executePinMessage({ chatId: "6281234567890", messageId: "msg-1" }, ctx);
    expect(r).toMatchObject({ ok: false, status: 409 });
  });
  it("Gateway error → 502", async () => {
    vi.mocked(gateway.pinMessage).mockRejectedValue(new GatewayError(502, "down"));
    const r = await executePinMessage({ chatId: "6281234567890", messageId: "msg-1" }, ctx, true);
    expect(r).toMatchObject({ ok: false, status: 502 });
  });
});
