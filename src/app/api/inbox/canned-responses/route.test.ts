import { beforeEach, describe, expect, it, vi } from "vitest";
import { DELETE, GET, POST } from "./route";
import { auth } from "@/lib/auth";
import { query, queryOne } from "@/lib/db";

vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/db", () => ({ query: vi.fn(), queryOne: vi.fn() }));

describe("/api/inbox/canned-responses RBAC", () => {
  beforeEach(() => vi.clearAllMocks());

  it("GET filters member to shared + own templates, while supervisor sees all", async () => {
    vi.mocked(auth).mockResolvedValue({
      user: { id: "u1", tenantId: "t1", role: "member" },
    } as never);
    vi.mocked(query).mockResolvedValueOnce([]);

    const resMember = await GET(new Request("http://localhost/api/inbox/canned-responses"));
    expect(resMember.status).toBe(200);
    const jsonM = (await resMember.json()) as {
      permissions: { canViewAll: boolean; canPublishShared: boolean };
    };
    expect(jsonM.permissions.canViewAll).toBe(false);
    expect(jsonM.permissions.canPublishShared).toBe(false);
    expect(vi.mocked(query).mock.calls[0]?.[0]).toContain("cr.scope = 'shared' OR cr.\"createdBy\" = $2");

    vi.mocked(auth).mockResolvedValue({
      user: { id: "sup1", tenantId: "t1", role: "supervisor" },
    } as never);
    vi.mocked(query).mockResolvedValueOnce([]);

    const resSup = await GET(new Request("http://localhost/api/inbox/canned-responses"));
    expect(resSup.status).toBe(200);
    const jsonS = (await resSup.json()) as {
      permissions: { canViewAll: boolean; canPublishShared: boolean };
    };
    expect(jsonS.permissions.canViewAll).toBe(true);
    expect(jsonS.permissions.canPublishShared).toBe(true);
    expect(vi.mocked(query).mock.calls[1]?.[0]).not.toContain("cr.scope = 'shared'");
  });

  it("POST blocks member from publishing shared template", async () => {
    vi.mocked(auth).mockResolvedValue({
      user: { id: "u1", tenantId: "t1", role: "member" },
    } as never);

    const res = await POST(
      new Request("http://localhost/api/inbox/canned-responses", {
        method: "POST",
        body: JSON.stringify({
          shortcut: "promo",
          title: "Promo",
          body: "Halo {{nama}}",
          scope: "shared",
        }),
      }),
    );
    expect(res.status).toBe(403);
  });

  it("DELETE forbids member from deleting another user's or shared template, allows own personal", async () => {
    vi.mocked(auth).mockResolvedValue({
      user: { id: "u1", tenantId: "t1", role: "member" },
    } as never);

    vi.mocked(queryOne).mockResolvedValueOnce({
      id: "tpl-other",
      tenantId: "t1",
      scope: "personal",
      createdBy: "u2",
    });
    const resOther = await DELETE(
      new Request("http://localhost/api/inbox/canned-responses?id=tpl-other", { method: "DELETE" }),
    );
    expect(resOther.status).toBe(403);

    vi.mocked(queryOne).mockResolvedValueOnce({
      id: "tpl-shared",
      tenantId: "t1",
      scope: "shared",
      createdBy: "u1",
    });
    const resShared = await DELETE(
      new Request("http://localhost/api/inbox/canned-responses?id=tpl-shared", { method: "DELETE" }),
    );
    expect(resShared.status).toBe(403);

    vi.mocked(queryOne).mockResolvedValueOnce({
      id: "tpl-own",
      tenantId: "t1",
      scope: "personal",
      createdBy: "u1",
    });
    vi.mocked(query).mockResolvedValueOnce([]);
    const resOwn = await DELETE(
      new Request("http://localhost/api/inbox/canned-responses?id=tpl-own", { method: "DELETE" }),
    );
    expect(resOwn.status).toBe(200);
  });
});
