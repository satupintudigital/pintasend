import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  createPersona,
  deletePersona,
  getPersona,
  listPersonas,
  updatePersona,
} from "./personaStore";
import { query, queryOne } from "@/lib/db";
import { kvDelete, kvGetRaw, kvPutRaw } from "@/lib/cache/kv";

vi.mock("@/lib/db", () => ({ query: vi.fn(), queryOne: vi.fn() }));
vi.mock("@/lib/cache/kv", () => ({
  kvGetRaw: vi.fn(),
  kvPutRaw: vi.fn(),
  kvDelete: vi.fn(),
}));

const row = {
  id: "p1",
  tenantId: "t1",
  name: "Klinik",
  systemPrompt: "Prompt",
  escalationMessage: "Eskalasi",
  escalationKeywordsJson: '["cs"]',
  triggerKeywordsJson: '["klinik"]',
  kbCategoriesJson: '["Klinik"]',
  kbEntryIdsJson: '["k1"]',
  fallbackMenuEnabled: 1,
  fallbackMenuGreeting: "Halo",
  fallbackMenuMediaUrl: null,
  fallbackMenuMediaType: null,
  fallbackButtonsJson: '[{"id":"b1","label":"Info","action":"reply","replyText":"Info"}]',
  fallbackWhatsappMode: "text_menu",
  isActive: 1,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

describe("personaStore", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(kvGetRaw).mockResolvedValue(null);
    vi.mocked(kvPutRaw).mockResolvedValue(undefined);
    vi.mocked(kvDelete).mockResolvedValue(undefined);
  });

  it("reads persona list from Neon and caches it", async () => {
    vi.mocked(query).mockResolvedValue([row] as never);
    const list = await listPersonas("t1");
    expect(list[0]).toMatchObject({ id: "p1", name: "Klinik", triggerKeywords: ["klinik"], isActive: true });
    expect(kvPutRaw).toHaveBeenCalledWith(
      "tenant:cfg:t1:ai_personas",
      expect.stringContaining('"id":"p1"'),
      3600,
    );
  });

  it("filters active personas from cached list", async () => {
    vi.mocked(kvGetRaw).mockResolvedValue(
      JSON.stringify([{ id: "p1", isActive: true }, { id: "p2", isActive: false }]),
    );
    const list = await listPersonas("t1", true);
    expect(list.map((p) => p.id)).toEqual(["p1"]);
    expect(query).not.toHaveBeenCalled();
  });

  it("creates persona, enforces max 20, and invalidates cache", async () => {
    vi.mocked(query).mockResolvedValueOnce(Array.from({ length: 20 }, (_, i) => ({ ...row, id: `p${i}` })) as never);
    await expect(createPersona("t1", { name: "X", systemPrompt: "Y" })).rejects.toThrow("PERSONA_LIMIT");

    vi.mocked(query).mockReset();
    vi.mocked(query).mockResolvedValueOnce([] as never); // list before create
    vi.mocked(query).mockResolvedValueOnce([] as never); // INSERT
    const created = await createPersona("t1", {
      name: " Klinik ",
      systemPrompt: "Prompt",
      triggerKeywords: [" KLINIK "],
    });
    expect(created.name).toBe("Klinik");
    expect(created.triggerKeywords).toEqual(["klinik"]);
    expect(kvDelete).toHaveBeenCalledWith("tenant:cfg:t1:ai_personas");
    expect(kvDelete).toHaveBeenCalledWith(expect.stringContaining("ai_persona:"));
  });

  it("gets persona from cache or Neon", async () => {
    vi.mocked(queryOne).mockResolvedValue(row as never);
    const fromNeon = await getPersona("t1", "p1");
    expect(fromNeon?.name).toBe("Klinik");
    expect(kvPutRaw).toHaveBeenCalledWith(
      "tenant:cfg:t1:ai_persona:p1",
      expect.stringContaining('"id":"p1"'),
      3600,
    );

    vi.mocked(kvGetRaw).mockResolvedValue(JSON.stringify({ ...fromNeon, name: "Cache" }));
    const fromCache = await getPersona("t1", "p1");
    expect(fromCache?.name).toBe("Cache");
  });

  it("updates persona and returns null when not found", async () => {
    vi.mocked(queryOne).mockResolvedValueOnce(null as never);
    expect(await updatePersona("t1", "missing", { name: "Baru" })).toBeNull();

    vi.mocked(queryOne).mockResolvedValueOnce(row as never);
    vi.mocked(query).mockResolvedValue([] as never);
    const updated = await updatePersona("t1", "p1", { name: "Baru", isActive: false });
    expect(updated?.isActive).toBe(false);
    expect(kvDelete).toHaveBeenCalledWith("tenant:cfg:t1:ai_persona:p1");
  });

  it("deletes persona and invalidates cache", async () => {
    vi.mocked(query).mockResolvedValue([{ id: "p1" }] as never);
    expect(await deletePersona("t1", "p1")).toBe(true);
    expect(kvDelete).toHaveBeenCalledWith("tenant:cfg:t1:ai_persona:p1");
  });
});
