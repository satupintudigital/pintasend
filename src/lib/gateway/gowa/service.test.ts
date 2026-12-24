import { describe, it, expect, vi, afterEach } from "vitest";
import { GowaGatewayService } from "./service";
import { NotSupportedError } from "../errors";

describe("GowaGatewayService", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("has backend 'gowa'", () => {
    const svc = new GowaGatewayService();
    expect(svc.backend).toBe("gowa");
  });

  it("createSession delegates to client and returns GatewaySession", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            code: 200,
            message: "ok",
            results: { id: "dev_1", name: "pintasend-abc", state: "created" },
          }),
          { status: 200 }
        )
      )
    );

    const svc = new GowaGatewayService();
    const session = await svc.createSession("pintasend-abc");
    expect(session.id).toBe("dev_1");
    expect(session.status).toBe("created");
  });

  it("throws NotSupportedError for GOWA gaps", async () => {
    const svc = new GowaGatewayService();
    await expect(svc.listCatalogProducts("dev_1")).rejects.toBeInstanceOf(NotSupportedError);
    await expect(svc.sendTemplate("dev_1", "62812@c.us", "tpl", {})).rejects.toBeInstanceOf(NotSupportedError);
    await expect(svc.deleteChatMessages("dev_1", "62812@c.us")).rejects.toBeInstanceOf(NotSupportedError);
  });
});
