import { describe, expect, it, vi, beforeEach } from "vitest";
import { executeStarMessage } from "./starMessage";
import { queryD1One } from "./d1";
import { gateway, GatewayError } from "./gateway";
import { checkRateLimit } from "./rate-limit";

vi.mock("./d1", () => ({ queryD1One: vi.fn() }));
vi.mock("./tenantConfig", () => ({ getTenantConfig: vi.fn() }));
vi.mock("./gateway", () => {
  class E extends Error { status: number; constructor(s: number, m: string) { super(m); this.name = "GatewayError"; this.status = s; } }
  return { gateway: { starMessage: vi.fn() }, GatewayError: E, publicGatewayError: () => "Gateway WhatsApp sedang bermasalah." };
});
vi.mock("./rate-limit", () => ({ checkRateLimit: vi.fn() }));

const ctx = { tenantId: "t1", keyId: "k1", requestId: "req-star-1" };
const dev = { id: "dev1", sessionId: "owa-1", status: "ready" };

beforeEach(() => { vi.clearAllMocks(); vi.mocked(queryD1One).mockResolvedValue(dev); vi.mocked(checkRateLimit).mockResolvedValue({ allowed: true }); vi.mocked(gateway.starMessage).mockResolvedValue({ success: true }); });

describe("executeStarMessage", () => {
  it("star=true → panggil Gateway", async () => {
    const r = await executeStarMessage({ chatId: "6281234567890", messageId: "msg-1", star: true }, ctx);
    expect(r).toMatchObject({ ok: true, status: 200, body: { starred: true } });
    expect(gateway.starMessage).toHaveBeenCalledWith("owa-1", "6281234567890@c.us", "msg-1", true);
  });
  it("star=false → unstar", async () => {
    await executeStarMessage({ chatId: "6281234567890", messageId: "msg-1", star: false }, ctx);
    expect(gateway.starMessage).toHaveBeenCalledWith("owa-1", "6281234567890@c.us", "msg-1", false);
  });
  it("chatId invalid → 400", async () => {
    const r = await executeStarMessage({ chatId: "abc", messageId: "msg-1", star: true }, ctx);
    expect(r).toMatchObject({ ok: false, status: 400 });
  });
  it("messageId kosong → 400", async () => {
    const r = await executeStarMessage({ chatId: "6281234567890", messageId: "", star: true }, ctx);
    expect(r).toMatchObject({ ok: false, status: 400 });
  });
  it("no device → 409", async () => {
    vi.mocked(queryD1One).mockResolvedValue(undefined);
    const r = await executeStarMessage({ chatId: "6281234567890", messageId: "msg-1", star: true }, ctx);
    expect(r).toMatchObject({ ok: false, status: 409 });
  });
  it("Gateway error → 502", async () => {
    vi.mocked(gateway.starMessage).mockRejectedValue(new GatewayError(502, "down"));
    const r = await executeStarMessage({ chatId: "6281234567890", messageId: "msg-1", star: true }, ctx);
    expect(r).toMatchObject({ ok: false, status: 502 });
  });
});
