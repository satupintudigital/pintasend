import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET, POST } from "./route";
import { auth } from "@/lib/auth";
import { listKnowledgeEntries } from "@/lib/ai/knowledgeStore";
import { createPersona, listPersonas } from "@/lib/ai/personaStore";
import { DEMO_PLAN_ID } from "@/lib/demoTrial";
import { getTenantActivation } from "@/lib/tenantGate";

vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/ai/knowledgeStore", () => ({ listKnowledgeEntries: vi.fn() }));
vi.mock("@/lib/ai/personaStore", () => ({ listPersonas: vi.fn(), createPersona: vi.fn() }));
vi.mock("@/lib/tenantGate", () => ({ getTenantActivation: vi.fn() }));

const OWNER = { user: { id: "u1", tenantId: "t1", role: "owner" } } as never;
const MEMBER = { user: { id: "u2", tenantId: "t1", role: "member" } } as never;

function postReq(body: unknown): Request {
  return new Request("http://localhost/api/bot/personas", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("/api/bot/personas", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getTenantActivation).mockResolvedValue({ planId: "paid-plan" } as never);
  });

  it("blocks persona management on Demo 14 Hari plan", async () => {
    vi.mocked(auth).mockResolvedValue(OWNER);
    vi.mocked(getTenantActivation).mockResolvedValue({ planId: DEMO_PLAN_ID } as never);
    const getRes = await GET();
    const getJson = (await getRes.json()) as { ok: boolean; disabled: boolean; data: unknown[] };
    expect(getRes.status).toBe(200);
    expect(getJson.disabled).toBe(true);
    expect(getJson.data).toEqual([]);
    const postRes = await POST(postReq({ name: "X", systemPrompt: "Y" }));
    expect(postRes.status).toBe(403);
  });

  it("GET returns 401/403 for unauthenticated or member", async () => {
    vi.mocked(auth).mockResolvedValue(null as never);
    expect((await GET()).status).toBe(401);
    vi.mocked(auth).mockResolvedValue(MEMBER);
  });

  it("GET returns personas and KB options", async () => {
    vi.mocked(auth).mockResolvedValue(OWNER);
    vi.mocked(listPersonas).mockResolvedValue([{ id: "p1", name: "Klinik" }] as never);
    vi.mocked(listKnowledgeEntries).mockResolvedValue([
      { id: "k1", title: "Jam", category: "Klinik", isActive: true },
    ] as never);
    const res = await GET();
    const json = (await res.json()) as { ok: boolean; data: unknown[]; kb: { categories: string[] } };
    expect(res.status).toBe(200);
    expect(json.data).toHaveLength(1);
    expect(json.kb.categories).toEqual(["Klinik"]);
  });

  it("POST returns 400 for unknown KB category", async () => {
    vi.mocked(auth).mockResolvedValue(OWNER);
    vi.mocked(listKnowledgeEntries).mockResolvedValue([] as never);
    const res = await POST(postReq({ name: "X", systemPrompt: "Y", kbCategories: ["Lain"] }));
    expect(res.status).toBe(400);
  });

  it("POST returns 400 for missing name", async () => {
    vi.mocked(auth).mockResolvedValue(OWNER);
    vi.mocked(listKnowledgeEntries).mockResolvedValue([] as never);
    const res = await POST(postReq({ systemPrompt: "Y" }));
    expect(res.status).toBe(400);
  });

  it("POST creates persona and returns 201", async () => {
    vi.mocked(auth).mockResolvedValue(OWNER);
    vi.mocked(listKnowledgeEntries).mockResolvedValue([
      { id: "k1", title: "Jam", category: "Klinik", isActive: true },
    ] as never);
    vi.mocked(listPersonas).mockResolvedValue([] as never);
    vi.mocked(createPersona).mockResolvedValue({ id: "p1", name: "Klinik" } as never);
    const res = await POST(postReq({ name: "Klinik", systemPrompt: "Prompt", kbCategories: ["Klinik"] }));
    expect(res.status).toBe(201);
    expect(createPersona).toHaveBeenCalledWith(
      "t1",
      expect.objectContaining({ name: "Klinik", kbCategories: ["Klinik"] }),
    );
  });

  it("POST returns 400 when persona limit reached", async () => {
    vi.mocked(auth).mockResolvedValue(OWNER);
    vi.mocked(listKnowledgeEntries).mockResolvedValue([] as never);
    vi.mocked(listPersonas).mockResolvedValue(
      Array.from({ length: 20 }, (_, i) => ({ id: `p${i}`, name: `P${i}` })) as never,
    );
    const res = await POST(postReq({ name: "Baru", systemPrompt: "Prompt", kbCategories: ["Klinik"] }));
    expect(res.status).toBe(400);
  });
});
