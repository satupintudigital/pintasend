import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { executeClearChatMessages } from "./clearChatMessages";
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
    gateway: { deleteChatMessages: vi.fn() },
    GatewayError: MockGatewayError,
    publicGatewayError: (e: unknown) =>
      e instanceof MockGatewayError ? "Gateway WhatsApp sedang bermasalah." : String(e),
  };
});
vi.mock("./rate-limit", () => ({ checkRateLimit: vi.fn() }));

const ctx = { tenantId: "t1", keyId: "k1", requestId: "req-clr-1" };

function readyDevice(over = {}) {
  return { id: "dev1", label: "HP", sessionId: "owa-1", status: "ready", ...over };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(queryD1One).mockResolvedValue(readyDevice());
  vi.mocked(checkRateLimit).mockResolvedValue({ allowed: true });
  vi.mocked(gateway.deleteChatMessages).mockResolvedValue({ success: true });
});

afterEach(() => vi.restoreAllMocks());

describe("executeClearChatMessages", () => {
  it("clear messages → panggil gateway.deleteChatMessages", async () => {
    const r = await executeClearChatMessages({ chatId: "6281234567890@c.us" }, ctx);
    expect(r).toMatchObject({ ok: true, status: 200 });
    expect(gateway.deleteChatMessages).toHaveBeenCalledWith("owa-1", "6281234567890@c.us");
  });

  it("chatId tidak valid → 400", async () => {
    const r = await executeClearChatMessages({ chatId: "" }, ctx);
    expect(r).toMatchObject({ ok: false, status: 400 });
  });

  it("device tidak ditemukan → 409", async () => {
    vi.mocked(queryD1One).mockResolvedValue(undefined);
    const r = await executeClearChatMessages({ chatId: "6281234567890@c.us" }, ctx);
    expect(r).toMatchObject({ ok: false, status: 409 });
  });

  it("rate limit → 429", async () => {
    vi.mocked(checkRateLimit).mockResolvedValue({ allowed: false, retryAfterSec: 30 });
    const r = await executeClearChatMessages({ chatId: "6281234567890@c.us" }, ctx);
    expect(r).toMatchObject({ ok: false, status: 429 });
  });

  it("Gateway error → 502", async () => {
    vi.mocked(gateway.deleteChatMessages).mockRejectedValue(new GatewayError(502, "fail"));
    const r = await executeClearChatMessages({ chatId: "6281234567890@c.us" }, ctx);
    expect(r).toMatchObject({ ok: false, status: 502 });
  });
});
