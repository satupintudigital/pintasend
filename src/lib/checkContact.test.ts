import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { executeCheckContact } from "./checkContact";
import { resolveReadyDeviceForTenant } from "./devices";
import { gateway, GatewayError } from "./gateway";
import { checkRateLimit } from "./rate-limit";

// ── Mocks ───────────────────────────────────────────────────────────────────
vi.mock("./devices", () => ({ resolveReadyDeviceForTenant: vi.fn() }));
vi.mock("./tenantConfig", () => ({ getTenantConfig: vi.fn() }));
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
    gateway: { checkContact: vi.fn() },
    GatewayError: MockGatewayError,
    publicGatewayError: (e: unknown) =>
      e instanceof MockGatewayError ? "Gateway WhatsApp sedang bermasalah. Coba lagi nanti." : String(e),
  };
});
vi.mock("./rate-limit", () => ({ checkRateLimit: vi.fn() }));

const ctx = { tenantId: "t1", keyId: "k1", requestId: "req-check-1" };

function readyDevice(over: Partial<{ id: string; label: string; sessionId: string; status: string }> = {}) {
  return { id: "dev1", label: "HP Kasir", sessionId: "owa-1", status: "ready", ...over };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(resolveReadyDeviceForTenant).mockResolvedValue(readyDevice());
  vi.mocked(checkRateLimit).mockResolvedValue({ allowed: true });
  vi.mocked(gateway.checkContact).mockResolvedValue({
    number: "6281234567890",
    exists: true,
    whatsappId: "6281234567890@c.us",
  });
});

afterEach(() => vi.restoreAllMocks());

describe("executeCheckContact — sukses", () => {
  it("nomor valid → cek via Gateway & balas exists + whatsappId", async () => {
    const result = await executeCheckContact({ number: "081234567890" }, ctx);

    expect(result).toMatchObject({
      ok: true,
      status: 200,
      body: { ok: true, exists: true, whatsappId: "6281234567890@c.us", number: "6281234567890" },
    });
    expect(gateway.checkContact).toHaveBeenCalledWith("owa-1", "6281234567890");
  });

  it("nomor tidak terdaftar → exists false + whatsappId null (tetap 200)", async () => {
    vi.mocked(gateway.checkContact).mockResolvedValue({
      number: "6281234567890",
      exists: false,
      whatsappId: null,
    });
    const result = await executeCheckContact({ number: "6281234567890" }, ctx);
    expect(result).toMatchObject({ ok: true, status: 200, body: { exists: false, whatsappId: null } });
  });

  it("memakai deviceId bila diberikan", async () => {
    vi.mocked(resolveReadyDeviceForTenant).mockResolvedValue(readyDevice({ id: "dev2", sessionId: "owa-2" }));
    await executeCheckContact({ number: "6281234567890", deviceId: "dev2" }, ctx);

    expect(resolveReadyDeviceForTenant).toHaveBeenCalledWith("t1", "dev2");
    expect(gateway.checkContact).toHaveBeenCalledWith("owa-2", "6281234567890");
  });
});

describe("executeCheckContact — validasi & error", () => {
  it("nomor tidak valid → 400 (tanpa panggil Gateway)", async () => {
    const result = await executeCheckContact({ number: "abc" }, ctx);
    expect(result).toMatchObject({ ok: false, status: 400 });
    expect(gateway.checkContact).not.toHaveBeenCalled();
  });

  it("tanpa device ready → 409", async () => {
    vi.mocked(resolveReadyDeviceForTenant).mockResolvedValue(undefined);
    const result = await executeCheckContact({ number: "6281234567890" }, ctx);
    expect(result).toMatchObject({ ok: false, status: 409 });
  });

  it("deviceId tidak ditemukan → 404", async () => {
    vi.mocked(resolveReadyDeviceForTenant).mockResolvedValue(undefined);
    const result = await executeCheckContact({ number: "6281234567890", deviceId: "nope" }, ctx);
    expect(result).toMatchObject({ ok: false, status: 404 });
  });

  it("device tidak siap → 409", async () => {
    vi.mocked(resolveReadyDeviceForTenant).mockResolvedValue(readyDevice({ status: "disconnected" }));
    const result = await executeCheckContact({ number: "6281234567890" }, ctx);
    expect(result).toMatchObject({ ok: false, status: 409 });
  });

  it("rate limit → 429 dengan retryAfterSec", async () => {
    vi.mocked(checkRateLimit).mockResolvedValue({ allowed: false, retryAfterSec: 30 });
    const result = await executeCheckContact({ number: "6281234567890" }, ctx);
    expect(result).toMatchObject({ ok: false, status: 429, retryAfterSec: 30 });
    expect(gateway.checkContact).not.toHaveBeenCalled();
  });

  it("Gateway error → 502, pesan publik generik (tanpa detail internal)", async () => {
    vi.mocked(gateway.checkContact).mockRejectedValue(new GatewayError(502, "Connection refused: 10.0.0.5:2785"));
    const result = await executeCheckContact({ number: "6281234567890" }, ctx);

    expect(result).toMatchObject({ ok: false, status: 502 });
    if (!result.ok) {
      expect(result.error).not.toContain("10.0.0.5");
      expect(result.error).not.toContain("Connection refused");
      expect(result.error).toMatch(/Gateway WhatsApp/i);
    }
  });
});
