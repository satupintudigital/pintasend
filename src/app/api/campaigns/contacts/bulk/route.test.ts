import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/contacts", () => ({
  bulkUpdateContacts: vi.fn(),
}));

import { auth } from "@/lib/auth";
import { bulkUpdateContacts } from "@/lib/contacts";
import { POST } from "./route";

const mockedAuth = vi.mocked(auth);
const mockedBulk = vi.mocked(bulkUpdateContacts);

const session = (role: string, tenantId = "t1") =>
  ({ user: { id: "u1", email: "a@b.c", name: "User", role, tenantId } }) as never;

function req(body: unknown) {
  return new Request("http://localhost/api/campaigns/contacts/bulk", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("POST /api/campaigns/contacts/bulk", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns 401 without session and 403 for member/supervisor", async () => {
    mockedAuth.mockResolvedValueOnce(null as never);
    expect((await POST(req({ chatIds: ["628111@c.us"], action: "opt_out" }))).status).toBe(401);

    mockedAuth.mockResolvedValueOnce(session("member"));
    expect((await POST(req({ chatIds: ["628111@c.us"], action: "opt_out" }))).status).toBe(403);

    mockedAuth.mockResolvedValueOnce(session("supervisor"));
    expect((await POST(req({ chatIds: ["628111@c.us"], action: "delete" }))).status).toBe(403);
  });

  it("returns 400 on empty chatIds, >200 chatIds, bad action, or missing tag", async () => {
    mockedAuth.mockResolvedValue(session("tenant_admin"));

    expect((await POST(req({ chatIds: [], action: "opt_out" }))).status).toBe(400);
    const tooMany = Array.from({ length: 201 }, (_, i) => `6281000${i}@c.us`);
    expect((await POST(req({ chatIds: tooMany, action: "opt_out" }))).status).toBe(400);
    expect((await POST(req({ chatIds: ["628111@c.us"], action: "archive" }))).status).toBe(400);
    expect((await POST(req({ chatIds: ["628111@c.us"], action: "add_tag" }))).status).toBe(400);
    expect(
      (await POST(req({ chatIds: ["628111@c.us"], action: "remove_tag", tag: "   " }))).status,
    ).toBe(400);
  });

  it("deduplicates chatIds and returns affected count for opt_out, opt_in, delete", async () => {
    mockedAuth.mockResolvedValue(session("owner"));

    mockedBulk.mockResolvedValueOnce(2);
    const r1 = await POST(
      req({ chatIds: ["628111@c.us", "628111@c.us", "628222@c.us"], action: "opt_out" }),
    );
    expect(r1.status).toBe(200);
    expect(await r1.json()).toEqual({ ok: true, affected: 2 });
    expect(mockedBulk).toHaveBeenLastCalledWith(
      "t1",
      ["628111@c.us", "628222@c.us"],
      "opt_out",
      undefined,
    );

    mockedBulk.mockResolvedValueOnce(1);
    const r2 = await POST(req({ chatIds: ["628111@c.us"], action: "opt_in" }));
    expect(r2.status).toBe(200);
    expect(await r2.json()).toEqual({ ok: true, affected: 1 });

    mockedBulk.mockResolvedValueOnce(2);
    const r3 = await POST(req({ chatIds: ["628111@c.us", "628222@c.us"], action: "delete" }));
    expect(r3.status).toBe(200);
    expect(await r3.json()).toEqual({ ok: true, affected: 2 });
  });

  it("handles add_tag and remove_tag with trimmed tag", async () => {
    mockedAuth.mockResolvedValue(session("tenant_admin"));
    mockedBulk.mockResolvedValueOnce(2);
    const addRes = await POST(
      req({ chatIds: ["628111@c.us", "628222@c.us"], action: "add_tag", tag: " vip " }),
    );
    expect(addRes.status).toBe(200);
    expect(await addRes.json()).toEqual({ ok: true, affected: 2 });
    expect(mockedBulk).toHaveBeenLastCalledWith(
      "t1",
      ["628111@c.us", "628222@c.us"],
      "add_tag",
      "vip",
    );

    mockedBulk.mockResolvedValueOnce(1);
    const rmRes = await POST(
      req({ chatIds: ["628111@c.us"], action: "remove_tag", tag: "vip" }),
    );
    expect(rmRes.status).toBe(200);
    expect(await rmRes.json()).toEqual({ ok: true, affected: 1 });
    expect(mockedBulk).toHaveBeenLastCalledWith("t1", ["628111@c.us"], "remove_tag", "vip");
  });

  it("handles reset_outreach action", async () => {
    mockedAuth.mockResolvedValue(session("tenant_admin"));
    mockedBulk.mockResolvedValueOnce(2);
    const res = await POST(
      req({ chatIds: ["628111@c.us", "628222@c.us"], action: "reset_outreach" }),
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, affected: 2 });
    expect(mockedBulk).toHaveBeenLastCalledWith(
      "t1",
      ["628111@c.us", "628222@c.us"],
      "reset_outreach",
      undefined,
    );
  });
});
