import { describe, it, expect } from "vitest";
import { getGatewayService } from "./router";
import { OpenwaGatewayService } from "./openwa/service";
import { GowaGatewayService } from "./gowa/service";

describe("getGatewayService", () => {
  it("returns OpenwaGatewayService for 'openwa'", () => {
    const svc = getGatewayService("openwa");
    expect(svc.backend).toBe("openwa");
    expect(svc).toBeInstanceOf(OpenwaGatewayService);
  });

  it("returns GowaGatewayService for 'gowa'", () => {
    const svc = getGatewayService("gowa");
    expect(svc.backend).toBe("gowa");
    expect(svc).toBeInstanceOf(GowaGatewayService);
  });
});
