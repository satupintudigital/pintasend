import { beforeEach, describe, expect, it, vi } from "vitest";
import { DELETE, PATCH } from "./route";
import { auth } from "@/lib/auth";
import { listKnowledgeEntries } from "@/lib/ai/knowledgeStore";
import { deletePersona, getPersona, updatePersona } from "@/lib/ai/personaStore";
import { DEMO_PLAN_ID } from "@/lib/demoTrial";
import { getTenantActivation } from "@/lib/tenantGate";

vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/ai/knowledgeStore", () => ({ listKnowledgeEntries: vi.fn() }));
vi.mock("@/lib/ai/personaStore", () => ({
  getPersona: vi.fn(),
  updatePersona: vi.fn(),
  deletePersona: vi.fn(),
}));
vi.mock("@/lib/tenantGate", () => ({ getTenantActivation: vi.fn() }));

const OWNER = { user: { id: "u1", tenantId: "t1", role: "owner" } } as never;
const ctx = { params: Promise.resolve({ id: "p1" }) };

describe("/api/bot/personas/[id]", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getTenantActivation).mockResolvedValue({ planId: "paid-plan" } as never);
  });

  it("returns 403 on PATCH and DELETE for Demo 14 Hari plan", async () => {
    vi.mocked(auth).mockResolvedValue(OWNER);
    vi.mocked(getTenantActivation).mockResolvedValue({ planId: DEMO_PLAN_ID } as never);
    const req = new Request("http://localhost/api/bot/personas/p1", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ isActive: false }),
    });
    expect((await PATCH(req, ctx))!.status).toBe(403);
    expect((await DELETE(new Request("http://localhost"), ctx))!.status).toBe(403);
  });

  it("PATCH returns 404 when persona not found", async () => {
    vi.mocked(auth).mockResolvedValue(OWNER);
    vi.mocked(getPersona).mockResolvedValue(null);
    const req = new Request("http://localhost/api/bot/personas/p1", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ isActive: false }),
    });
    expect((await PATCH(req, ctx))!.status).toBe(404);
  });

  it("PATCH returns 400 for invalid KB category", async () => {
    vi.mocked(auth).mockResolvedValue(OWNER);
    vi.mocked(getPersona).mockResolvedValue({ id: "p1", name: "Klinik" } as never);
    vi.mocked(listKnowledgeEntries).mockResolvedValue([] as never);
    vi.mocked(updatePersona).mockResolvedValue(null);
    const req = new Request("http://localhost/api/bot/personas/p1", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ kbCategories: ["Lain"] }),
    });
    expect((await PATCH(req, ctx))!.status).toBe(400);
  });

  it("PATCH updates persona", async () => {
    vi.mocked(auth).mockResolvedValue(OWNER);
    vi.mocked(getPersona).mockResolvedValue({ id: "p1", name: "Klinik" } as never);
    vi.mocked(listKnowledgeEntries).mockResolvedValue([] as never);
    vi.mocked(updatePersona).mockResolvedValue({ id: "p1", name: "Baru", isActive: false } as never);
    const req = new Request("http://localhost/api/bot/personas/p1", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ isActive: false }),
    });
    const res = await PATCH(req, ctx);
    expect(res!.status).toBe(200);
    expect(updatePersona).toHaveBeenCalledWith("t1", "p1", { isActive: false });
  });

  it("DELETE removes persona and returns 200 when found", async () => {
    vi.mocked(auth).mockResolvedValue(OWNER);
    vi.mocked(deletePersona).mockResolvedValueOnce(true);
    expect((await DELETE(new Request("http://localhost"), ctx))!.status).toBe(200);
    vi.mocked(deletePersona).mockResolvedValueOnce(false);
    expect((await DELETE(new Request("http://localhost"), ctx))!.status).toBe(404);
  });
});
