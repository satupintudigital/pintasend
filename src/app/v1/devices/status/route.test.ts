import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { GET } from "./route";

const authMock = vi.fn();
const listMock = vi.fn();
const reconcileMock = vi.fn();

vi.mock("@/lib/authStore", () => ({
  verifyApiKey: (...a: unknown[]) => authMock(...a),
}));

vi.mock("@/lib/devices", () => ({
  listDevicesForTenant: (...a: unknown[]) => listMock(...a),
  reconcileDeviceStatus: (...a: unknown[]) => reconcileMock(...a),
}));

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => vi.restoreAllMocks());

function get(headers: Record<string, string> = {}) {
  return GET(
    new Request("http://x/v1/devices/status", {
      method: "GET",
      headers,
    }),
  );
}

describe("GET /v1/devices/status", () => {
  it("tanpa auth header → 401", async () => {
    const res = await get();
    expect(res.status).toBe(401);
  });

  it("API key tidak valid → 401", async () => {
    authMock.mockResolvedValue(null);
    const res = await get({ authorization: "Bearer invalid" });
    expect(res.status).toBe(401);
  });

  it("tanpa device → connected false", async () => {
    authMock.mockResolvedValue({ tenantId: "t1", keyId: "k1" });
    listMock.mockResolvedValue([]);
    const res = await get({ authorization: "Bearer pintasend_123" });
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.connected).toBe(false);
    expect(data.status).toBe("disconnected");
  });

  it("device ready di OpenWA → connected true", async () => {
    authMock.mockResolvedValue({ tenantId: "t1", keyId: "k1" });
    listMock.mockResolvedValue([{ id: "d1", label: "HP Toko", openwaSessionId: "s1", status: "ready" }]);
    reconcileMock.mockResolvedValue({ status: "ready", phone: "628123456789" });

    const res = await get({ authorization: "Bearer pintasend_123" });
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.connected).toBe(true);
    expect(data.status).toBe("ready");
    expect(data.phone).toBe("628123456789");
    expect(data.deviceId).toBe("d1");
  });

  it("device disconnected di OpenWA → connected false", async () => {
    authMock.mockResolvedValue({ tenantId: "t1", keyId: "k1" });
    listMock.mockResolvedValue([{ id: "d1", label: "HP Toko", openwaSessionId: "s1", status: "ready" }]);
    reconcileMock.mockResolvedValue({ status: "disconnected", phone: null });

    const res = await get({ authorization: "Bearer pintasend_123" });
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.connected).toBe(false);
    expect(data.status).toBe("disconnected");
  });
});
