import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/campaigns", () => ({
  getCampaignDetail: vi.fn(),
  updateCampaignDraft: vi.fn(),
  deleteOrCancelCampaign: vi.fn(),
}));

import { auth } from "@/lib/auth";
import {
  deleteOrCancelCampaign,
  getCampaignDetail,
  updateCampaignDraft,
} from "@/lib/campaigns";
import { DELETE, GET, PATCH } from "./route";

const mockedAuth = vi.mocked(auth);
const mockedGet = vi.mocked(getCampaignDetail);
const mockedUpdate = vi.mocked(updateCampaignDraft);
const mockedDeleteOrCancel = vi.mocked(deleteOrCancelCampaign);

const session = (role: string, tenantId = "t1", id = "u1") =>
  ({ user: { id, email: "a@b.c", name: "User", role, tenantId } }) as never;

const params = (id = "camp1") => ({ params: Promise.resolve({ id }) });

function patchReq(body: unknown) {
  return new Request("http://localhost/api/campaigns/camp1", {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

function delReq() {
  return new Request("http://localhost/api/campaigns/camp1", { method: "DELETE" });
}

describe("/api/campaigns/[id]", () => {
  beforeEach(() => vi.clearAllMocks());

  it("GET handles 401, 403, 404, and 200", async () => {
    const req = () => new Request("http://localhost/api/campaigns/camp1");
    mockedAuth.mockResolvedValueOnce(null as never);
    expect((await GET(req(), params())).status).toBe(401);

    mockedAuth.mockResolvedValueOnce(session("supervisor"));
    expect((await GET(req(), params())).status).toBe(403);

    mockedAuth.mockResolvedValueOnce(session("owner"));
    mockedGet.mockResolvedValueOnce(null);
    expect((await GET(req(), params("missing"))).status).toBe(404);

    mockedAuth.mockResolvedValueOnce(session("tenant_admin"));
    mockedGet.mockResolvedValueOnce({ id: "camp1", name: "Promo" } as never);
    const okRes = await GET(req(), params("camp1"));
    expect(okRes.status).toBe(200);
    expect(await okRes.json()).toEqual({ ok: true, campaign: { id: "camp1", name: "Promo" } });
  });

  it("PATCH returns 401 without session and 403 for non-admin roles", async () => {
    mockedAuth.mockResolvedValueOnce(null as never);
    expect((await PATCH(patchReq({ name: "Baru" }), params())).status).toBe(401);

    mockedAuth.mockResolvedValueOnce(session("member"));
    expect((await PATCH(patchReq({ name: "Baru" }), params())).status).toBe(403);

    mockedAuth.mockResolvedValueOnce(session("supervisor"));
    expect((await PATCH(patchReq({ name: "Baru" }), params())).status).toBe(403);
  });

  it("PATCH returns 400 on invalid JSON, empty object, invalid name, or invalid delay", async () => {
    mockedAuth.mockResolvedValue(session("tenant_admin"));

    const badJson = new Request("http://localhost/api/campaigns/camp1", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: "{bad",
    });
    expect((await PATCH(badJson, params())).status).toBe(400);
    expect((await PATCH(patchReq({}), params())).status).toBe(400);
    expect((await PATCH(patchReq({ name: "   " }), params())).status).toBe(400);
    expect((await PATCH(patchReq({ minDelaySec: 1 }), params())).status).toBe(400);
    expect((await PATCH(patchReq({ maxDelaySec: 90 }), params())).status).toBe(400);
    expect((await PATCH(patchReq({ name: "X" }), params("  "))).status).toBe(400);
  });

  it("PATCH returns 404 when missing and 409 when campaign is not draft", async () => {
    mockedAuth.mockResolvedValueOnce(session("owner"));
    mockedUpdate.mockResolvedValueOnce({
      ok: false,
      status: 404,
      error: "Campaign tidak ditemukan",
    });
    expect((await PATCH(patchReq({ name: "Baru" }), params("missing"))).status).toBe(404);

    mockedAuth.mockResolvedValueOnce(session("owner"));
    mockedUpdate.mockResolvedValueOnce({
      ok: false,
      status: 409,
      error: 'Campaign status "running" tidak dapat diubah',
    });
    expect((await PATCH(patchReq({ name: "Baru" }), params("camp1"))).status).toBe(409);
  });

  it("PATCH updates draft campaign and returns 200", async () => {
    mockedAuth.mockResolvedValueOnce(session("owner", "t1", "u9"));
    mockedUpdate.mockResolvedValueOnce({
      ok: true,
      status: 200,
      body: {
        ok: true,
        campaign: {
          id: "camp1",
          name: "Promo Ramadan",
          status: "draft",
          messageBody: "Halo {{nama}}",
        },
        variables: ["nama"],
      },
    });

    const res = await PATCH(
      patchReq({
        name: " Promo Ramadan ",
        messageBody: "Halo {{nama}}",
        minDelaySec: 5,
        maxDelaySec: 15,
        audienceTag: "vip",
      }),
      params("camp1"),
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      ok: true,
      campaign: {
        id: "camp1",
        name: "Promo Ramadan",
        status: "draft",
        messageBody: "Halo {{nama}}",
      },
      variables: ["nama"],
    });
    expect(mockedUpdate).toHaveBeenCalledWith(
      "camp1",
      {
        name: "Promo Ramadan",
        messageBody: "Halo {{nama}}",
        minDelaySec: 5,
        maxDelaySec: 15,
        audienceTag: "vip",
      },
      expect.objectContaining({ tenantId: "t1", keyId: "session:u9" }),
    );
  });

  it("DELETE returns 401, 403, 400 for blank id, 404, and 409 for completed/cancelled", async () => {
    mockedAuth.mockResolvedValueOnce(null as never);
    expect((await DELETE(delReq(), params())).status).toBe(401);

    mockedAuth.mockResolvedValueOnce(session("supervisor"));
    expect((await DELETE(delReq(), params())).status).toBe(403);

    mockedAuth.mockResolvedValueOnce(session("owner"));
    expect((await DELETE(delReq(), params(" "))).status).toBe(400);

    mockedAuth.mockResolvedValueOnce(session("owner"));
    mockedDeleteOrCancel.mockResolvedValueOnce({
      ok: false,
      status: 404,
      error: "Campaign tidak ditemukan",
    });
    expect((await DELETE(delReq(), params("missing"))).status).toBe(404);

    mockedAuth.mockResolvedValueOnce(session("tenant_admin"));
    mockedDeleteOrCancel.mockResolvedValueOnce({
      ok: false,
      status: 409,
      error: "Campaign sudah berakhir (completed)",
    });
    expect((await DELETE(delReq(), params("camp1"))).status).toBe(409);
  });

  it("DELETE hard-deletes draft and soft-cancels active campaign", async () => {
    mockedAuth.mockResolvedValueOnce(session("owner", "t1", "u1"));
    mockedDeleteOrCancel.mockResolvedValueOnce({
      ok: true,
      status: 200,
      body: { ok: true, mode: "deleted" },
    });
    const draftRes = await DELETE(delReq(), params("draft-1"));
    expect(draftRes.status).toBe(200);
    expect(await draftRes.json()).toEqual({ ok: true, mode: "deleted" });

    mockedAuth.mockResolvedValueOnce(session("tenant_admin", "t1", "u1"));
    mockedDeleteOrCancel.mockResolvedValueOnce({
      ok: true,
      status: 200,
      body: { ok: true, campaignId: "run-1", status: "cancelled", mode: "cancelled" },
    });
    const activeRes = await DELETE(delReq(), params("run-1"));
    expect(activeRes.status).toBe(200);
    expect(await activeRes.json()).toEqual({
      ok: true,
      campaignId: "run-1",
      status: "cancelled",
      mode: "cancelled",
    });
  });
});
