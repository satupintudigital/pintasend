import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { executeSendTyping } from "./sendTyping";
import { queryD1One } from "./d1";
import { gateway, GatewayError } from "./gateway";
import { checkRateLimit } from "./rate-limit";

vi.mock("./d1", () => ({ queryD1One: vi.fn() }));
vi.mock("./gateway", () => {
  class MockGatewayError extends Error {
    status: number;
    constructor(status: number, message: string) {
      super(message);
      this.name = "GatewayError";
      this.status = status;
    }
  }
  return {
    gateway: { sendTyping: vi.fn() },
    GatewayError: MockGatewayError,
    publicGatewayError: (e: unknown) =>
      e instanceof MockGatewayError ? "Gateway WhatsApp sedang bermasalah." : String(e),
  };
});
vi.mock("./rate-limit", () => ({ checkRateLimit: vi.fn() }));

const ctx = { tenantId: "t1", keyId: "k1", requestId: "req-typ-1" };

function readyDevice(over = {}) {
  return { id: "dev1", label: "HP", sessionId: "owa-1", status: "ready", ...over };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(queryD1One).mockResolvedValue(readyDevice());
  vi.mocked(checkRateLimit).mockResolvedValue({ allowed: true });
  vi.mocked(gateway.sendTyping).mockResolvedValue({ success: true });
});

afterEach(() => vi.restoreAllMocks());

describe("executeSendTyping", () => {
  it("send typing → panggil gateway.sendTyping", async () => {
    const r = await executeSendTyping({ chatId: "6281234567890@c.us" }, ctx);
    expect(r).toMatchObject({ ok: true, status: 200 });
    expect(gateway.sendTyping).toHaveBeenCalledWith("owa-1", "6281234567890@c.us", "typing");
  });

  it("chatId tidak valid → 400", async () => {
    const r = await executeSendTyping({ chatId: "" }, ctx);
    expect(r).toMatchObject({ ok: false, status: 400 });
  });

  it("device tidak ditemukan → 409", async () => {
    vi.mocked(queryD1One).mockResolvedValue(undefined);
    const r = await executeSendTyping({ chatId: "6281234567890@c.us" }, ctx);
    expect(r).toMatchObject({ ok: false, status: 409 });
  });

  it("rate limit → 429", async () => {
    vi.mocked(checkRateLimit).mockResolvedValue({ allowed: false, retryAfterSec: 30 });
    const r = await executeSendTyping({ chatId: "6281234567890@c.us" }, ctx);
    expect(r).toMatchObject({ ok: false, status: 429 });
  });

  it("Gateway error → 502", async () => {
    vi.mocked(gateway.sendTyping).mockRejectedValue(new GatewayError(502, "fail"));
    const r = await executeSendTyping({ chatId: "6281234567890@c.us" }, ctx);
    expect(r).toMatchObject({ ok: false, status: 502 });
  });
});
