import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/d1Chat", () => ({
  getChatD1: vi.fn(),
  queryChatD1: vi.fn(),
  queryChatD1One: vi.fn(),
  changesChatD1: vi.fn(),
}));
vi.mock("@/lib/db", () => ({
  query: vi.fn(),
  queryOne: vi.fn(),
}));

import { auth } from "@/lib/auth";
import { changesChatD1, getChatD1, queryChatD1, queryChatD1One } from "@/lib/d1Chat";
import { query } from "@/lib/db";
import { POST } from "../route";
import { DELETE, PATCH } from "./route";

const mockedAuth = vi.mocked(auth);
const mockedGetD1 = vi.mocked(getChatD1);
const mockedQueryD1 = vi.mocked(queryChatD1);
const mockedQueryD1One = vi.mocked(queryChatD1One);
const mockedChangesD1 = vi.mocked(changesChatD1);
const mockedQuery = vi.mocked(query);

const fakeD1 = {} as never;

const session = (role: string, tenantId = "t1") =>
  ({ user: { id: "u1", email: "a@b.c", name: "User", role, tenantId } }) as never;

const params = (id = "lead1") => ({ params: Promise.resolve({ id }) });

function postReq(body: unknown) {
  return new Request("http://localhost/api/inbox/leads", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

function patchReq(body: unknown) {
  return new Request("http://localhost/api/inbox/leads/lead1", {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

function delReq() {
  return new Request("http://localhost/api/inbox/leads/lead1", { method: "DELETE" });
}

describe("/api/inbox/leads POST & /api/inbox/leads/[id]", () => {
  beforeEach(() => vi.clearAllMocks());

  it("POST returns 401 without session and 403 for member", async () => {
    mockedAuth.mockResolvedValueOnce(null as never);
    expect((await POST(postReq({ name: "Budi", phone: "08123" }))).status).toBe(401);

    mockedAuth.mockResolvedValueOnce(session("member"));
    expect((await POST(postReq({ name: "Budi", phone: "08123" }))).status).toBe(403);
  });

  it("POST returns 400 on missing name/phone or invalid email/status", async () => {
    mockedAuth.mockResolvedValue(session("supervisor"));
    expect((await POST(postReq({ phone: "08123" }))).status).toBe(400);
    expect((await POST(postReq({ name: "Budi" }))).status).toBe(400);
    expect(
      (await POST(postReq({ name: "Budi", phone: "08123", email: "not-email" }))).status,
    ).toBe(400);
    expect(
      (await POST(postReq({ name: "Budi", phone: "08123", status: "won" }))).status,
    ).toBe(400);
  });

  it("POST creates lead on D1 and returns 201", async () => {
    mockedAuth.mockResolvedValueOnce(session("supervisor"));
    mockedGetD1.mockResolvedValueOnce(fakeD1);
    mockedQueryD1.mockResolvedValueOnce([]);

    const res = await POST(
      postReq({
        name: " Budi Santoso ",
        phone: "081234567890",
        email: "budi@example.com",
        company: "Toko Maju",
        need: "Paket Pro",
        rawReply: "Input manual CS",
        status: "contacted",
      }),
    );
    expect(res.status).toBe(201);
    const json = (await res.json()) as { ok: boolean; data: Record<string, unknown> };
    expect(json.ok).toBe(true);
    expect(json.data).toMatchObject({
      name: "Budi Santoso",
      phone: "081234567890",
      email: "budi@example.com",
      company: "Toko Maju",
      need: "Paket Pro",
      rawReply: "Input manual CS",
      channelType: "manual",
      status: "contacted",
    });
    expect(typeof json.data.id).toBe("string");
    expect(mockedQueryD1).toHaveBeenCalledTimes(1);
    expect(mockedQuery).not.toHaveBeenCalled();
  });

  it("POST creates lead on Neon when D1 binding is absent", async () => {
    mockedAuth.mockResolvedValueOnce(session("owner"));
    mockedGetD1.mockResolvedValueOnce(null);
    mockedQuery.mockResolvedValueOnce([
      {
        id: "lead-neon-1",
        conversationId: null,
        channelType: "manual",
        externalThreadId: "",
        name: "Siti",
        phone: "081299998888",
        email: null,
        company: null,
        need: null,
        rawReply: "",
        status: "new",
        createdAt: "2026-12-27T00:00:00.000Z",
        updatedAt: "2026-12-27T00:00:00.000Z",
      },
    ]);

    const res = await POST(postReq({ name: "Siti", phone: "081299998888", email: "" }));
    expect(res.status).toBe(201);
    const json = (await res.json()) as { ok: boolean; data: Record<string, unknown> };
    expect(json.ok).toBe(true);
    expect(json.data.id).toBe("lead-neon-1");
    expect(mockedQuery).toHaveBeenCalledTimes(1);
  });

  it("PATCH /[id] returns 401, 403, and 400 on invalid payloads", async () => {
    mockedAuth.mockResolvedValueOnce(null as never);
    expect((await PATCH(patchReq({ name: "X" }), params())).status).toBe(401);

    mockedAuth.mockResolvedValueOnce(session("member"));
    expect((await PATCH(patchReq({ name: "X" }), params())).status).toBe(403);

    mockedAuth.mockResolvedValue(session("supervisor"));
    expect((await PATCH(patchReq({}), params())).status).toBe(400);
    expect((await PATCH(patchReq({ status: "invalid" }), params())).status).toBe(400);
    expect((await PATCH(patchReq({ email: "bad" }), params())).status).toBe(400);
    expect((await PATCH(patchReq({ name: "X" }), params("  "))).status).toBe(400);
  });

  it("PATCH /[id] returns 404 when not found and 200 on update (D1)", async () => {
    mockedAuth.mockResolvedValueOnce(session("tenant_admin"));
    mockedGetD1.mockResolvedValueOnce(fakeD1);
    mockedQueryD1One.mockResolvedValueOnce(undefined);
    expect((await PATCH(patchReq({ name: "Baru" }), params("missing"))).status).toBe(404);

    mockedAuth.mockResolvedValueOnce(session("tenant_admin"));
    mockedGetD1.mockResolvedValueOnce(fakeD1);
    mockedQueryD1One.mockResolvedValueOnce({
      id: "lead1",
      conversationId: null,
      channelType: "manual",
      externalThreadId: "",
      name: "Lama",
      phone: "08111",
      email: null,
      company: "PT Lama",
      need: "Starter",
      rawReply: "",
      status: "new",
      createdAt: "2026-12-27T00:00:00.000Z",
      updatedAt: "2026-12-27T00:00:00.000Z",
    });
    mockedQueryD1.mockResolvedValueOnce([]);

    const res = await PATCH(
      patchReq({ name: "Baru", company: "PT Baru", status: "qualified", rawReply: "Siap closing" }),
      params("lead1"),
    );
    expect(res.status).toBe(200);
    const json = (await res.json()) as { ok: boolean; data: Record<string, unknown> };
    expect(json.ok).toBe(true);
    expect(json.data).toMatchObject({
      id: "lead1",
      name: "Baru",
      phone: "08111",
      company: "PT Baru",
      status: "qualified",
      rawReply: "Siap closing",
    });
  });

  it("PATCH /[id] handles 404 and 200 on Neon fallback", async () => {
    mockedAuth.mockResolvedValueOnce(session("owner"));
    mockedGetD1.mockResolvedValueOnce(null);
    mockedQuery.mockResolvedValueOnce([]);
    expect((await PATCH(patchReq({ status: "closed" }), params("missing"))).status).toBe(404);

    mockedAuth.mockResolvedValueOnce(session("owner"));
    mockedGetD1.mockResolvedValueOnce(null);
    mockedQuery.mockResolvedValueOnce([
      {
        id: "lead1",
        conversationId: null,
        channelType: "whatsapp_baileys",
        externalThreadId: "628111@c.us",
        name: "Budi",
        phone: "08111",
        email: "budi@mail.com",
        company: "PT Maju",
        need: "Growth",
        rawReply: "ok",
        status: "closed",
        createdAt: "2026-12-27T00:00:00.000Z",
        updatedAt: "2026-12-27T01:00:00.000Z",
      },
    ]);
    const res = await PATCH(patchReq({ status: "closed" }), params("lead1"));
    expect(res.status).toBe(200);
    expect(((await res.json()) as { ok: boolean }).ok).toBe(true);
  });

  it("DELETE /[id] returns 401, 403, 404, and 200 on D1 and Neon", async () => {
    mockedAuth.mockResolvedValueOnce(null as never);
    expect((await DELETE(delReq(), params())).status).toBe(401);

    mockedAuth.mockResolvedValueOnce(session("member"));
    expect((await DELETE(delReq(), params())).status).toBe(403);

    mockedAuth.mockResolvedValueOnce(session("supervisor"));
    mockedGetD1.mockResolvedValueOnce(fakeD1);
    mockedChangesD1.mockResolvedValueOnce(0);
    expect((await DELETE(delReq(), params("missing"))).status).toBe(404);

    mockedAuth.mockResolvedValueOnce(session("supervisor"));
    mockedGetD1.mockResolvedValueOnce(fakeD1);
    mockedChangesD1.mockResolvedValueOnce(1);
    const okD1 = await DELETE(delReq(), params("lead1"));
    expect(okD1.status).toBe(200);
    expect(await okD1.json()).toEqual({ ok: true });

    mockedAuth.mockResolvedValueOnce(session("owner"));
    mockedGetD1.mockResolvedValueOnce(null);
    mockedQuery.mockResolvedValueOnce([]);
    expect((await DELETE(delReq(), params("missing"))).status).toBe(404);

    mockedAuth.mockResolvedValueOnce(session("owner"));
    mockedGetD1.mockResolvedValueOnce(null);
    mockedQuery.mockResolvedValueOnce([{ id: "lead1" }]);
    const okNeon = await DELETE(delReq(), params("lead1"));
    expect(okNeon.status).toBe(200);
    expect(await okNeon.json()).toEqual({ ok: true });
  });
});
