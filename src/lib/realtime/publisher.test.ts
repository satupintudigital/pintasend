import { beforeEach, describe, expect, it, vi } from "vitest";

const { getOptionalBindingMock } = vi.hoisted(() => ({
  getOptionalBindingMock: vi.fn(async () => null as unknown),
}));

vi.mock("@/lib/cf", () => ({
  getOptionalBinding: getOptionalBindingMock,
}));

import { hmacSha256Hex } from "@/lib/hmac";
import { publishRealtimeEvent } from "./publisher";

describe("publishRealtimeEvent", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getOptionalBindingMock.mockResolvedValue(null);
    delete process.env.REALTIME_INTERNAL_SECRET;
  });

  it("skips gracefully when REALTIME_HUB binding is not configured", async () => {
    const res = await publishRealtimeEvent({ tenantId: "t1", type: "message.created", payload: { id: "m1" } });
    expect(res).toEqual({ ok: false, skipped: true });
    expect(getOptionalBindingMock).toHaveBeenCalledWith("REALTIME_HUB");
  });

  it("skips gracefully when REALTIME_INTERNAL_SECRET is missing", async () => {
    const fetchMock = vi.fn();
    const res = await publishRealtimeEvent(
      { tenantId: "t1", type: "message.created", payload: { id: "m1" } },
      { binding: { fetch: fetchMock } },
    );
    expect(res).toEqual({ ok: false, skipped: true });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("posts signed JSON event to REALTIME_HUB binding when available", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ ok: true }), { status: 200 }));
    const input = { tenantId: "t1", type: "message.created", payload: { id: "m1" } };

    const res = await publishRealtimeEvent(input, { binding: { fetch: fetchMock }, secret: "test-secret" });

    expect(res).toEqual({ ok: true, skipped: false });
    expect(fetchMock).toHaveBeenCalledOnce();
    const req = fetchMock.mock.calls[0][0] as Request;
    expect(req.url).toBe("https://realtime-hub/internal/publish");
    expect(req.method).toBe("POST");
    expect(req.headers.get("content-type")).toBe("application/json");
    const rawBody = await req.text();
    expect(JSON.parse(rawBody)).toEqual(input);
    const expectedSig = `sha256=${await hmacSha256Hex("test-secret", rawBody)}`;
    expect(req.headers.get("x-realtime-signature")).toBe(expectedSig);
  });

  it("resolves REALTIME_HUB binding from Cloudflare env when opts.binding is omitted", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ ok: true }), { status: 200 }));
    getOptionalBindingMock.mockResolvedValueOnce({ fetch: fetchMock });
    process.env.REALTIME_INTERNAL_SECRET = "env-secret";

    const res = await publishRealtimeEvent({
      tenantId: "t1",
      type: "message.created",
      payload: { id: "m2" },
      livechatSessionKey: "t1:sess1",
    });

    expect(res).toEqual({ ok: true, skipped: false });
    expect(getOptionalBindingMock).toHaveBeenCalledWith("REALTIME_HUB");
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("returns ok: false and skipped: false when REALTIME_HUB responds with error status", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response("Unauthorized", { status: 401 }));
    const res = await publishRealtimeEvent(
      { tenantId: "t1", type: "message.created", payload: { id: "m1" } },
      { binding: { fetch: fetchMock }, secret: "wrong-secret" },
    );
    expect(res).toEqual({ ok: false, skipped: false });
  });
});
