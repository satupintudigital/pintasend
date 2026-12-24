import { describe, it, expect, vi, afterEach } from "vitest";
import { OpenwaGatewayService } from "./service";

describe("OpenwaGatewayService", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("has backend 'openwa'", () => {
    const svc = new OpenwaGatewayService();
    expect(svc.backend).toBe("openwa");
  });

  it("createSession delegates to client and returns GatewaySession", async () => {
    const fakeSession = {
      id: "sess_1",
      name: "pintasend-abc",
      status: "created",
      phone: null,
      pushName: null,
      connectedAt: null,
      lastActive: null,
      createdAt: "2026-12-24T00:00:00Z",
      updatedAt: "2026-12-24T00:00:00Z",
      lastError: null,
      engineLoaded: false,
    };
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify(fakeSession), { status: 200 })));

    const svc = new OpenwaGatewayService();
    const session = await svc.createSession("pintasend-abc");
    expect(session.id).toBe("sess_1");
    expect(session.status).toBe("created");
  });
});
