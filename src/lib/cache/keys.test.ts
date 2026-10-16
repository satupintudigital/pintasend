import { describe, expect, it } from "vitest";
import { cacheKeys } from "./keys";

describe("cache/keys", () => {
  it("apiKeyByHash", () => {
    expect(cacheKeys.apiKeyByHash("abc123")).toBe("apikey:hash:abc123");
  });
  it("tenantConfig", () => {
    expect(cacheKeys.tenantConfig("t1")).toBe("tenant:t1:config");
  });
  it("deviceById menyertakan tenantId dan deviceId", () => {
    expect(cacheKeys.deviceById("t1", "d1")).toBe("device:id:t1:d1");
  });
  it("deviceBySession", () => {
    expect(cacheKeys.deviceBySession("owa-1")).toBe("device:session:owa-1");
  });
  it("deviceList", () => {
    expect(cacheKeys.deviceList("t1")).toBe("devices:t1:list");
  });
  it("msgCount menyertakan bulan YYYY-MM", () => {
    expect(cacheKeys.msgCount("t1", "2026-10")).toBe("quota:msgcount:t1:2026-10");
  });
  it("planAll", () => {
    expect(cacheKeys.planAll()).toBe("plan:all");
  });
  it("platformSettings", () => {
    expect(cacheKeys.platformSettings()).toBe("platform:settings");
  });
});
