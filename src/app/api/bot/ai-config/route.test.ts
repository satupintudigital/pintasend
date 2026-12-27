import { beforeEach, describe, expect, it, vi } from "vitest";
import { PUT } from "./route";
import { auth } from "@/lib/auth";
import { getAiBotConfig, upsertAiBotConfig } from "@/lib/ai/knowledgeStore";
import { listLlmModelMappings } from "@/lib/ai/modelAliases";

vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/db", () => ({ queryOne: vi.fn().mockResolvedValue({ name: "Tenant A" }) }));
vi.mock("@/lib/ai/knowledgeStore", () => ({
  getAiBotConfig: vi.fn(),
  upsertAiBotConfig: vi.fn(),
}));
vi.mock("@/lib/ai/modelAliases", () => ({ listLlmModelMappings: vi.fn() }));

const activeModels = [
  { id: "m1", isActive: true, displayName: "Basic LLM" },
  { id: "m2", isActive: true, displayName: "Medium LLM" },
  { id: "mOff", isActive: false, displayName: "Disabled LLM" },
];

const req = (body: unknown) =>
  new Request("http://localhost/api/bot/ai-config", {
    method: "PUT",
    body: JSON.stringify(body),
  });

describe("PUT /api/bot/ai-config model validation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(auth).mockResolvedValue({
      user: { id: "u1", tenantId: "t1", role: "owner" },
    } as never);
    vi.mocked(listLlmModelMappings).mockResolvedValue(activeModels as never);
    vi.mocked(getAiBotConfig).mockResolvedValue({
      tenantId: "t1",
      primaryModelId: "m1",
      fallbackModelId: null,
    } as never);
    vi.mocked(upsertAiBotConfig).mockImplementation(async (_t, patch) => ({
      tenantId: "t1",
      primaryModelId: patch.primaryModelId ?? null,
      fallbackModelId: patch.fallbackModelId ?? null,
    }) as never);
  });

  it("rejects inactive or unknown model ID with 400", async () => {
    const res = await PUT(req({ primaryModelId: "mOff" }));
    expect(res.status).toBe(400);
    expect(upsertAiBotConfig).not.toHaveBeenCalled();
  });

  it("rejects equal primary and fallback (both sent or against stored value)", async () => {
    const res1 = await PUT(req({ primaryModelId: "m2", fallbackModelId: "m2" }));
    expect(res1.status).toBe(400);

    const res2 = await PUT(req({ fallbackModelId: "m1" }));
    expect(res2.status).toBe(400);
    expect(upsertAiBotConfig).not.toHaveBeenCalled();
  });

  it("saves valid primaryModelId and fallbackModelId and treats empty string as null", async () => {
    const res = await PUT(req({ primaryModelId: "m2", fallbackModelId: "m1" }));
    expect(res.status).toBe(200);
    expect(upsertAiBotConfig).toHaveBeenCalledWith("t1", {
      primaryModelId: "m2",
      fallbackModelId: "m1",
    });

    const resClear = await PUT(req({ primaryModelId: "", fallbackModelId: "" }));
    expect(resClear.status).toBe(200);
    expect(upsertAiBotConfig).toHaveBeenCalledWith("t1", {
      primaryModelId: null,
      fallbackModelId: null,
    });
  });
});
