import { describe, it, expect, vi, beforeEach } from "vitest";
import { archiveTenant, getTenantDetail } from "./platform";
import { query } from "./db";

vi.mock("./db", () => ({
  query: vi.fn(),
  queryOne: vi.fn(),
}));

vi.mock("./tenantConfig", () => ({
  tenantAddonActiveWhere: (alias: string) => `${alias}.active = true`,
  invalidateTenantConfig: vi.fn().mockResolvedValue(undefined),
}));

describe("getTenantDetail", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("berhasil memuat detail tenant tanpa error sintaks SQL comment", async () => {
    const mockedQuery = vi.mocked(query);
    mockedQuery.mockResolvedValueOnce([
      {
        id: "t-1",
        name: "Tenant Test",
        createdAt: "2026-10-01",
        suspendedAt: null,
        planId: "p-1",
        planName: "Latte",
        delayEnabled: false,
        messageRetentionDays: 30,
        delayAddonActive: false,
        watermarkAddonActive: false,
        devices: 1,
        users: 1,
        messages: 10,
      },
    ]);

    const res = await getTenantDetail("t-1");
    expect(res).not.toBeNull();
    expect(res?.id).toBe("t-1");
    expect(res?.name).toBe("Tenant Test");

    const sql = mockedQuery.mock.calls[0][0];
    // Pastikan tidak ada JS line comment // di dalam string SQL
    expect(sql).not.toContain("//");
  });
});

describe("archiveTenant", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("serializes Date archivedAt as ISO 8601 string", async () => {
    const mockedQuery = vi.mocked(query);
    const ts = new Date("2026-12-28T00:26:01.000Z");
    mockedQuery
      .mockResolvedValueOnce([{ id: "t-1", archivedAt: null }])
      .mockResolvedValueOnce([{ archivedAt: ts }]);

    const res = await archiveTenant("t-1");
    expect(res).toEqual({ ok: true, archivedAt: "2026-12-28T00:26:01.000Z" });
  });
});
