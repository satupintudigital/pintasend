import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/db", () => ({ query: vi.fn(), queryOne: vi.fn() }));

import { auth } from "@/lib/auth";
import { queryOne } from "@/lib/db";
import { PATCH } from "./route";

const mockedAuth = vi.mocked(auth);
const mockedQueryOne = vi.mocked(queryOne);

const session = (role: string, id = "u1", tenantId = "t1") =>
  ({ user: { id, email: "a@b.c", name: "Agent", role, tenantId } }) as never;

const params = (id = "cr1") => ({ params: Promise.resolve({ id }) });

function patchReq(body: unknown) {
  return new Request("http://localhost/api/inbox/canned-responses/cr1", {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

const existingShared = {
  id: "cr1",
  tenantId: "t1",
  shortcut: "halo",
  title: "Sapaan",
  body: "Halo kak!",
  scope: "shared",
  channelTypesJson: "[]",
  createdBy: "sup1",
  createdAt: "2026-12-20T00:00:00.000Z",
  updatedAt: "2026-12-20T00:00:00.000Z",
};

describe("PATCH /api/inbox/canned-responses/[id]", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns 401 without session", async () => {
    mockedAuth.mockResolvedValueOnce(null as never);
    expect((await PATCH(patchReq({ title: "Baru" }), params())).status).toBe(401);
  });

  it("returns 403 when member edits shared or another user's personal template", async () => {
    mockedAuth.mockResolvedValueOnce(session("member", "u1"));
    mockedQueryOne.mockResolvedValueOnce(existingShared);
    expect((await PATCH(patchReq({ title: "Ubah" }), params())).status).toBe(403);

    mockedAuth.mockResolvedValueOnce(session("member", "u1"));
    mockedQueryOne.mockResolvedValueOnce({
      ...existingShared,
      scope: "personal",
      createdBy: "u2",
    });
    expect((await PATCH(patchReq({ title: "Ubah" }), params())).status).toBe(403);
  });

  it("returns 400 on empty payload or invalid shortcut", async () => {
    mockedAuth.mockResolvedValue(session("supervisor"));
    expect((await PATCH(patchReq({}), params())).status).toBe(400);
    expect((await PATCH(patchReq({ shortcut: "///" }), params())).status).toBe(400);
  });

  it("returns 404 when canned response does not exist for tenant", async () => {
    mockedAuth.mockResolvedValueOnce(session("supervisor"));
    mockedQueryOne.mockResolvedValueOnce(undefined);
    expect((await PATCH(patchReq({ title: "Baru" }), params("missing"))).status).toBe(404);
  });

  it("returns 409 on shortcut conflict with another record in the same scope", async () => {
    mockedAuth.mockResolvedValueOnce(session("supervisor"));
    mockedQueryOne
      .mockResolvedValueOnce(existingShared)
      .mockResolvedValueOnce({ id: "cr-other" });

    const res = await PATCH(patchReq({ shortcut: "/promo" }), params("cr1"));
    expect(res.status).toBe(409);
  });

  it("returns 200 and updates explicitly by id without upsert", async () => {
    const updated = {
      ...existingShared,
      shortcut: "salam",
      title: "Sapaan Baru",
      updatedAt: "2026-12-27T12:00:00.000Z",
    };
    mockedAuth.mockResolvedValueOnce(session("supervisor"));
    mockedQueryOne
      .mockResolvedValueOnce(existingShared)
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce(updated);

    const res = await PATCH(
      patchReq({ shortcut: "/salam", title: "Sapaan Baru" }),
      params("cr1"),
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, data: updated });
    const updateSql = mockedQueryOne.mock.calls[2]?.[0] ?? "";
    expect(updateSql).toContain('UPDATE "CannedResponse"');
    expect(updateSql).not.toContain("ON CONFLICT");
  });
});
