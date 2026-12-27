import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/authStore", () => ({
  revokeApiKey: vi.fn(),
  renameApiKey: vi.fn(),
}));
vi.mock("@/lib/audit", () => ({
  recordAuditFromSession: vi.fn(async () => undefined),
}));

import { auth } from "@/lib/auth";
import { renameApiKey } from "@/lib/authStore";
import { recordAuditFromSession } from "@/lib/audit";
import { PATCH } from "./route";

const mockedAuth = vi.mocked(auth);
const mockedRename = vi.mocked(renameApiKey);
const mockedAudit = vi.mocked(recordAuditFromSession);

const session = (role: string, tenantId = "t1") =>
  ({ user: { id: "u1", email: "admin@t1.id", name: "Admin", role, tenantId } }) as never;

const params = (id = "key1") => ({ params: Promise.resolve({ id }) });

function patchReq(body: unknown) {
  return new Request("http://localhost/api/admin/api-keys/key1", {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("PATCH /api/admin/api-keys/[id]", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns 401 without session and 403 for member/supervisor", async () => {
    mockedAuth.mockResolvedValueOnce(null as never);
    expect((await PATCH(patchReq({ label: "Key Prod" }), params())).status).toBe(401);

    mockedAuth.mockResolvedValueOnce(session("supervisor"));
    expect((await PATCH(patchReq({ label: "Key Prod" }), params())).status).toBe(403);
  });

  it("returns 400 when label is empty or exceeds 80 chars", async () => {
    mockedAuth.mockResolvedValue(session("tenant_admin"));
    expect((await PATCH(patchReq({ label: "  " }), params())).status).toBe(400);
    expect((await PATCH(patchReq({ label: "x".repeat(81) }), params())).status).toBe(400);
  });

  it("returns 404 when API key is not found", async () => {
    mockedAuth.mockResolvedValueOnce(session("owner"));
    mockedRename.mockResolvedValueOnce({ updated: false, d1Ok: false });

    const res = await PATCH(patchReq({ label: "Prod" }), params("missing"));
    expect(res.status).toBe(404);
    expect(mockedRename).toHaveBeenCalledWith("missing", "t1", "Prod");
  });

  it("returns 200, updates Neon+D1 via renameApiKey, and audits apikey.update", async () => {
    const sess = session("owner");
    mockedAuth.mockResolvedValueOnce(sess);
    mockedRename.mockResolvedValueOnce({ updated: true, d1Ok: true });

    const res = await PATCH(patchReq({ label: "  Webhook ERP  " }), params("key1"));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, id: "key1", label: "Webhook ERP" });
    expect(mockedRename).toHaveBeenCalledWith("key1", "t1", "Webhook ERP");
    expect(mockedAudit).toHaveBeenCalledWith(
      sess,
      expect.objectContaining({
        tenantId: "t1",
        action: "apikey.update",
        targetType: "apikey",
        targetId: "key1",
        meta: { label: "Webhook ERP" },
      }),
    );
  });
});
