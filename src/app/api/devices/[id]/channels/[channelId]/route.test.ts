import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/d1", () => ({ queryD1One: vi.fn() }));
vi.mock("@/lib/tenantGate", () => ({
  assertTenantCanOperate: vi.fn(async () => ({ ok: true })),
}));
vi.mock("@/lib/gateway", () => ({
  gateway: {
    listChannels: vi.fn(),
    createChannel: vi.fn(),
  },
  GatewayError: class GatewayError extends Error {
    status: number;
    constructor(status: number, message: string) {
      super(message);
      this.name = "GatewayError";
      this.status = status;
    }
  },
}));

import { auth } from "@/lib/auth";
import { queryD1One } from "@/lib/d1";
import { assertTenantCanOperate } from "@/lib/tenantGate";
import { gateway, GatewayError } from "@/lib/gateway";
import { DELETE, PATCH } from "./route";

const mockedAuth = vi.mocked(auth);
const mockedQueryD1One = vi.mocked(queryD1One);
const mockedGate = vi.mocked(assertTenantCanOperate);
const gatewayMutable = gateway as unknown as Record<string, unknown>;

const session = (role: string, tenantId = "t1") =>
  ({ user: { id: "u1", email: "owner@t1.id", name: "Owner", role, tenantId } }) as never;

const params = (id = "dev1", channelId = "ch1") => ({
  params: Promise.resolve({ id, channelId }),
});

function patchReq(body: unknown) {
  return new Request("http://localhost/api/devices/dev1/channels/ch1", {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

function deleteReq() {
  return new Request("http://localhost/api/devices/dev1/channels/ch1", {
    method: "DELETE",
  });
}

const readyDevice = { id: "dev1", sessionId: "sess-1", status: "ready" };

describe("PATCH/DELETE /api/devices/[id]/channels/[channelId]", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    delete gatewayMutable.updateChannel;
    delete gatewayMutable.deleteChannel;
    mockedGate.mockResolvedValue({ ok: true } as never);
  });

  it("PATCH returns 401 without session and 403 for member/supervisor or blocked tenant", async () => {
    mockedAuth.mockResolvedValueOnce(null as never);
    expect((await PATCH(patchReq({ name: "Baru" }), params())).status).toBe(401);

    mockedAuth.mockResolvedValueOnce(session("supervisor"));
    expect((await PATCH(patchReq({ name: "Baru" }), params())).status).toBe(403);

    mockedAuth.mockResolvedValueOnce(session("owner"));
    mockedGate.mockResolvedValueOnce({ ok: false, error: "Tenant suspended" } as never);
    expect((await PATCH(patchReq({ name: "Baru" }), params())).status).toBe(403);
  });

  it("DELETE returns 401 without session and 403 for member or blocked tenant", async () => {
    mockedAuth.mockResolvedValueOnce(null as never);
    expect((await DELETE(deleteReq(), params())).status).toBe(401);

    mockedAuth.mockResolvedValueOnce(session("member"));
    expect((await DELETE(deleteReq(), params())).status).toBe(403);

    mockedAuth.mockResolvedValueOnce(session("tenant_admin"));
    mockedGate.mockResolvedValueOnce({ ok: false, error: "Tenant suspended" } as never);
    expect((await DELETE(deleteReq(), params())).status).toBe(403);
  });

  it("PATCH returns 400 for empty body or invalid field values", async () => {
    mockedAuth.mockResolvedValue(session("owner"));
    expect((await PATCH(patchReq({}), params())).status).toBe(400);
    expect((await PATCH(patchReq({ name: "   " }), params())).status).toBe(400);
    expect((await PATCH(patchReq({ name: "a".repeat(121) }), params())).status).toBe(400);
  });

  it("returns 404 when device does not exist for tenant", async () => {
    mockedAuth.mockResolvedValue(session("owner"));
    mockedQueryD1One.mockResolvedValue(undefined);

    expect((await PATCH(patchReq({ name: "Info" }), params("dev-other", "ch1"))).status).toBe(404);
    expect((await DELETE(deleteReq(), params("dev-other", "ch1"))).status).toBe(404);
    expect(mockedQueryD1One).toHaveBeenCalledWith(
      expect.stringContaining("WHERE id = ? AND tenantId = ?"),
      ["dev-other", "t1"],
    );
  });

  it("returns structured 501 GATEWAY_UNSUPPORTED when gateway lacks update/delete methods", async () => {
    mockedAuth.mockResolvedValue(session("owner"));
    mockedQueryD1One.mockResolvedValue(readyDevice);

    const patchRes = await PATCH(patchReq({ name: "Info Baru", description: "Desc" }), params());
    expect(patchRes.status).toBe(501);
    expect(await patchRes.json()).toEqual({
      ok: false,
      code: "GATEWAY_UNSUPPORTED",
      error: "Gateway belum mendukung ubah/hapus channel WhatsApp",
    });

    const delRes = await DELETE(deleteReq(), params());
    expect(delRes.status).toBe(501);
    expect(await delRes.json()).toEqual({
      ok: false,
      code: "GATEWAY_UNSUPPORTED",
      error: "Gateway belum mendukung ubah/hapus channel WhatsApp",
    });
  });

  it("forwards to gateway when updateChannel/deleteChannel methods exist", async () => {
    mockedAuth.mockResolvedValue(session("tenant_admin"));
    mockedQueryD1One.mockResolvedValue(readyDevice);
    const updateChannel = vi.fn(async () => ({ id: "ch1", name: "Info Baru" }));
    const deleteChannel = vi.fn(async () => ({ deleted: true }));
    gatewayMutable.updateChannel = updateChannel;
    gatewayMutable.deleteChannel = deleteChannel;

    const patchRes = await PATCH(patchReq({ name: "  Info Baru  " }), params());
    expect(patchRes.status).toBe(200);
    expect(await patchRes.json()).toEqual({ ok: true, channel: { id: "ch1", name: "Info Baru" } });
    expect(updateChannel).toHaveBeenCalledWith("sess-1", "ch1", { name: "Info Baru" });

    const delRes = await DELETE(deleteReq(), params());
    expect(delRes.status).toBe(200);
    expect(await delRes.json()).toEqual({ ok: true });
    expect(deleteChannel).toHaveBeenCalledWith("sess-1", "ch1");
  });

  it("maps gateway 404/501 to GATEWAY_UNSUPPORTED 501 and other gateway errors to 502", async () => {
    mockedAuth.mockResolvedValue(session("owner"));
    mockedQueryD1One.mockResolvedValue(readyDevice);
    gatewayMutable.updateChannel = vi
      .fn()
      .mockRejectedValueOnce(new GatewayError(501, "Not implemented"))
      .mockRejectedValueOnce(new GatewayError(500, "Upstream boom"));

    const r501 = await PATCH(patchReq({ name: "Info" }), params());
    expect(r501.status).toBe(501);
    expect(await r501.json()).toMatchObject({ ok: false, code: "GATEWAY_UNSUPPORTED" });

    const r502 = await PATCH(patchReq({ name: "Info" }), params());
    expect(r502.status).toBe(502);
  });

  it("returns 409 when gateway supports mutation but device is not ready", async () => {
    mockedAuth.mockResolvedValue(session("owner"));
    mockedQueryD1One.mockResolvedValue({ ...readyDevice, status: "disconnected" });
    gatewayMutable.updateChannel = vi.fn();
    gatewayMutable.deleteChannel = vi.fn();

    expect((await PATCH(patchReq({ name: "Info" }), params())).status).toBe(409);
    expect((await DELETE(deleteReq(), params())).status).toBe(409);
  });
});
