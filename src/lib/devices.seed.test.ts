import { describe, expect, it, vi, beforeEach } from "vitest";
import { createDeviceAndStart } from "./devices";

const createSessionMock = vi.fn();
const startSessionMock = vi.fn();
const registerWebhookMock = vi.fn();
const deleteSessionMock = vi.fn();
const deleteWebhookMock = vi.fn();
const seedTemplatesMock = vi.fn();
const enqueueCanonicalTemplatesMock = vi.fn();

vi.mock("@/lib/gateway", () => ({
  gatewayWebhookSecret: () => Promise.resolve("secret"),
  GATEWAY_WEBHOOK_EVENTS: ["message.received", "session.status"],
}));

vi.mock("@/lib/gateway/router", () => ({
  getGatewayService: () => mockGatewayService,
}));

const mockGatewayService = {
  backend: "openwa",
  createSession: (...args: unknown[]) => createSessionMock(...args),
  startSession: (...args: unknown[]) => startSessionMock(...args),
  registerWebhook: (...args: unknown[]) => registerWebhookMock(...args),
  deleteSession: (...args: unknown[]) => deleteSessionMock(...args),
  deleteWebhook: (...args: unknown[]) => deleteWebhookMock(...args),
};

vi.mock("@/lib/templates", () => ({
  seedTemplatesForSession: (...args: unknown[]) => seedTemplatesMock(...args),
}));

vi.mock("@/lib/templateSync", () => ({
  createTemplateSyncDb: () => ({}),
  enqueueActiveTemplateSyncForDevice: (...args: unknown[]) => enqueueCanonicalTemplatesMock(...args),
}));

vi.mock("@/lib/db", () => ({
  query: vi.fn().mockResolvedValue([]),
  queryOne: vi.fn(),
}));
vi.mock("@/lib/d1", () => ({ queryD1: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/lib/uuidv7", () => ({ uuidv7: () => "01900000-0000-7000-8000-000000000001" }));
vi.mock("@/lib/deviceCache", () => ({ deleteCachedDeviceList: vi.fn() }));

beforeEach(() => {
  createSessionMock.mockReset();
  startSessionMock.mockReset();
  registerWebhookMock.mockReset();
  deleteSessionMock.mockReset();
  deleteWebhookMock.mockReset();
  seedTemplatesMock.mockReset();
  enqueueCanonicalTemplatesMock.mockReset();

  createSessionMock.mockResolvedValue({ id: "sess-abc", name: "pintasend-abc", status: "created" });
  deleteSessionMock.mockResolvedValue(undefined);
  deleteWebhookMock.mockResolvedValue(undefined);
  startSessionMock.mockResolvedValue({ id: "sess-abc", name: "pintasend-abc", status: "qr_ready" });
  registerWebhookMock.mockResolvedValue({ id: "wh-1", url: "http://x", events: [], active: true });
  seedTemplatesMock.mockResolvedValue(undefined);
  enqueueCanonicalTemplatesMock.mockResolvedValue({ templates: 0, jobs: 0 });
});

describe("createDeviceAndStart — seed template otomatis", () => {
  it("memanggil startSession setelah createSession agar engine load & QR tersedia", async () => {
    await createDeviceAndStart("HP Kasir", "tenant-1");
    expect(startSessionMock).toHaveBeenCalledTimes(1);
    expect(startSessionMock).toHaveBeenCalledWith("sess-abc");
  });

  it("startSession gagal → session dibersihkan & error dilempar", async () => {
    startSessionMock.mockRejectedValue(new Error("engine boot gagal"));
    await expect(createDeviceAndStart("HP Kasir", "tenant-1")).rejects.toThrow("engine boot gagal");
    expect(deleteSessionMock).toHaveBeenCalledWith("sess-abc");
  });

  it("memanggil seedTemplatesForSession dengan session id setelah createSession", async () => {
    await createDeviceAndStart("HP Kasir", "tenant-1");
    expect(seedTemplatesMock).toHaveBeenCalledTimes(1);
    expect(seedTemplatesMock).toHaveBeenCalledWith("sess-abc");
  });

  it("mengantrekan catalog canonical untuk device baru setelah device tersimpan", async () => {
    await createDeviceAndStart("HP Kasir", "tenant-1");
    expect(enqueueCanonicalTemplatesMock).toHaveBeenCalledWith(expect.anything(), {
      tenantId: "tenant-1",
      deviceId: "01900000-0000-7000-8000-000000000001",
    });
  });

  it("gagal seed → dicatat, device tetap dibuat (best-effort)", async () => {
    seedTemplatesMock.mockRejectedValue(new Error("gateway down"));
    await expect(createDeviceAndStart("HP Kasir", "tenant-1")).resolves.toMatchObject({
      id: "01900000-0000-7000-8000-000000000001",
      sessionId: "sess-abc",
    });
  });
});
