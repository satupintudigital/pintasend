import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/ai/knowledgeStore", () => {
  class DuplicateKnowledgeTitleError extends Error {
    constructor(title: string) {
      super(`Judul "${title}" sudah ada di Knowledge Base.`);
      this.name = "DuplicateKnowledgeTitleError";
    }
  }
  return {
    DuplicateKnowledgeTitleError,
    updateKnowledgeEntry: vi.fn(),
    deleteKnowledgeEntry: vi.fn(),
  };
});

import { auth } from "@/lib/auth";
import {
  DuplicateKnowledgeTitleError,
  deleteKnowledgeEntry,
  updateKnowledgeEntry,
} from "@/lib/ai/knowledgeStore";
import { DELETE, PATCH } from "./route";

const mockedAuth = vi.mocked(auth);
const mockedUpdate = vi.mocked(updateKnowledgeEntry);
const mockedDelete = vi.mocked(deleteKnowledgeEntry);

const session = (role: string, tenantId = "t1") =>
  ({ user: { id: "u1", email: "a@b.c", name: "User", role, tenantId } }) as never;

const params = (id = "kb1") => ({ params: Promise.resolve({ id }) });

function patchReq(body: unknown) {
  return new Request("http://localhost/api/bot/knowledge/kb1", {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("/api/bot/knowledge/[id]", () => {
  beforeEach(() => vi.clearAllMocks());

  it("PATCH returns 401 without session and 403 for member", async () => {
    mockedAuth.mockResolvedValueOnce(null as never);
    expect((await PATCH(patchReq({ title: "Baru" }), params())).status).toBe(401);

    mockedAuth.mockResolvedValueOnce(session("member"));
    expect((await PATCH(patchReq({ title: "Baru" }), params())).status).toBe(403);
  });

  it("PATCH returns 400 on invalid JSON or empty payload", async () => {
    mockedAuth.mockResolvedValue(session("supervisor"));
    const emptyRes = await PATCH(patchReq({}), params());
    expect(emptyRes.status).toBe(400);

    const blankTitleRes = await PATCH(patchReq({ title: "   " }), params());
    expect(blankTitleRes.status).toBe(400);
  });

  it("PATCH returns 404 when entry is not found for tenant", async () => {
    mockedAuth.mockResolvedValueOnce(session("tenant_admin"));
    mockedUpdate.mockResolvedValueOnce(null);

    const res = await PATCH(patchReq({ title: "Jam Buka" }), params("missing"));
    expect(res.status).toBe(404);
    expect(mockedUpdate).toHaveBeenCalledWith("t1", "missing", { title: "Jam Buka" });
  });

  it("PATCH returns 409 on duplicate case-insensitive title", async () => {
    mockedAuth.mockResolvedValueOnce(session("owner"));
    mockedUpdate.mockRejectedValueOnce(new DuplicateKnowledgeTitleError("Jam Buka"));

    const res = await PATCH(patchReq({ title: "jam buka" }), params("kb1"));
    expect(res.status).toBe(409);
  });

  it("PATCH returns 200 with updated record", async () => {
    const updated = {
      id: "kb1",
      tenantId: "t1",
      title: "Jam Operasional",
      category: "Umum",
      content: "Senin–Jumat 09.00–17.00",
      keywords: "jam,buka",
      isActive: true,
      createdBy: "u1",
      createdAt: "2026-12-27T00:00:00.000Z",
      updatedAt: "2026-12-27T01:00:00.000Z",
    };
    mockedAuth.mockResolvedValueOnce(session("owner"));
    mockedUpdate.mockResolvedValueOnce(updated);

    const res = await PATCH(
      patchReq({ title: " Jam Operasional ", isActive: true }),
      params("kb1"),
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, data: updated });
    expect(mockedUpdate).toHaveBeenCalledWith("t1", "kb1", {
      title: "Jam Operasional",
      isActive: true,
    });
  });

  it("DELETE handles 401, 403, 404, and 200", async () => {
    const delReq = () =>
      new Request("http://localhost/api/bot/knowledge/kb1", { method: "DELETE" });

    mockedAuth.mockResolvedValueOnce(null as never);
    expect((await DELETE(delReq(), params())).status).toBe(401);

    mockedAuth.mockResolvedValueOnce(session("member"));
    expect((await DELETE(delReq(), params())).status).toBe(403);

    mockedAuth.mockResolvedValueOnce(session("supervisor"));
    mockedDelete.mockResolvedValueOnce(false);
    expect((await DELETE(delReq(), params("missing"))).status).toBe(404);

    mockedAuth.mockResolvedValueOnce(session("owner"));
    mockedDelete.mockResolvedValueOnce(true);
    const okRes = await DELETE(delReq(), params("kb1"));
    expect(okRes.status).toBe(200);
    expect(await okRes.json()).toEqual({ ok: true });
    expect(mockedDelete).toHaveBeenCalledWith("t1", "kb1");
  });
});
