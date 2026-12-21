import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET, PATCH } from "./route";
import { auth } from "@/lib/auth";
import { getAiBotConfig, listKnowledgeEntries } from "@/lib/ai/knowledgeStore";
import { getAiSetupProgress, saveAiSetupProgress } from "@/lib/ai/setupWizard";
import { listDevicesForTenant } from "@/lib/devices";

vi.mock("@/lib/auth", () => ({ auth: vi.fn() }));
vi.mock("@/lib/abac", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/abac")>();
  return { ...actual };
});
vi.mock("@/lib/ai/knowledgeStore", () => ({
  getAiBotConfig: vi.fn(),
  listKnowledgeEntries: vi.fn(),
}));
vi.mock("@/lib/ai/setupWizard", () => ({
  getAiSetupProgress: vi.fn(),
  parseSetupStep: (v: unknown) =>
    typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= 5 ? v : null,
  saveAiSetupProgress: vi.fn(),
}));
vi.mock("@/lib/db", () => ({
  queryOne: vi.fn().mockResolvedValue({ name: "Toko Kopi Nusantara" }),
  query: vi.fn().mockResolvedValue([]),
}));
vi.mock("@/lib/devices", () => ({
  listDevicesForTenant: vi.fn().mockResolvedValue([]),
}));

const ownerSession = { user: { id: "u1", tenantId: "t1", role: "owner" } };
const memberSession = { user: { id: "u2", tenantId: "t1", role: "member" } };

function makePatch(body: unknown) {
  return new Request("http://localhost/api/bot/ai-setup", {
    method: "PATCH",
    body: JSON.stringify(body),
  });
}

describe("/api/bot/ai-setup", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getAiBotConfig).mockResolvedValue({
      tenantId: "t1",
      isActive: true,
      personaName: "Kopi Asisten",
      systemPrompt: "Prompt",
      escalationMessage: "Pesan",
      escalationKeywords: ["cs"],
      channels: ["whatsapp_baileys"],
      fallbackMenuEnabled: false,
      fallbackMenuGreeting: "",
      fallbackMenuMediaUrl: null,
      fallbackMenuMediaType: null,
      fallbackButtons: [],
      fallbackWhatsappMode: "text_menu",
    });
    vi.mocked(listKnowledgeEntries).mockResolvedValue([]);
    vi.mocked(getAiSetupProgress).mockResolvedValue({
      currentStep: 2,
      completedAt: null,
      dismissedAt: null,
    });
    vi.mocked(listDevicesForTenant).mockResolvedValue([]);
    vi.mocked(saveAiSetupProgress).mockResolvedValue({
      currentStep: 3,
      completedAt: null,
      dismissedAt: null,
    });
  });

  it("GET returns 401 when unauthenticated", async () => {
    vi.mocked(auth).mockResolvedValue(null as never);
    const res = await GET();
    expect(res.status).toBe(401);
  });

  it("GET returns 403 for member without bot:manage", async () => {
    vi.mocked(auth).mockResolvedValue(memberSession as never);
    const res = await GET();
    expect(res.status).toBe(403);
  });

  it("GET returns wizard data for owner", async () => {
    vi.mocked(auth).mockResolvedValue(ownerSession as never);
    vi.mocked(listDevicesForTenant).mockResolvedValue([
      { id: "d1", tenantId: "t1", status: "ready" },
    ] as never);
    const res = await GET();
    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      ok: boolean;
      tenantName: string;
      progress: { currentStep: number };
      deviceReady: boolean;
      entries: unknown[];
      config: { isActive: boolean };
    };
    expect(json.ok).toBe(true);
    expect(json.tenantName).toBe("Toko Kopi Nusantara");
    expect(json.progress.currentStep).toBe(2);
    expect(json.deviceReady).toBe(true);
    expect(json.config.isActive).toBe(true);
    expect(Array.isArray(json.entries)).toBe(true);
  });

  it("PATCH returns 401 when unauthenticated", async () => {
    vi.mocked(auth).mockResolvedValue(null as never);
    const res = await PATCH(makePatch({ currentStep: 2 }));
    expect(res.status).toBe(401);
  });

  it("PATCH returns 403 for member without bot:manage", async () => {
    vi.mocked(auth).mockResolvedValue(memberSession as never);
    const res = await PATCH(makePatch({ currentStep: 2 }));
    expect(res.status).toBe(403);
  });

  it("PATCH returns 400 when no field is provided", async () => {
    vi.mocked(auth).mockResolvedValue(ownerSession as never);
    const res = await PATCH(makePatch({}));
    expect(res.status).toBe(400);
    expect(saveAiSetupProgress).not.toHaveBeenCalled();
  });

  it("PATCH returns 400 for invalid currentStep", async () => {
    vi.mocked(auth).mockResolvedValue(ownerSession as never);
    const res = await PATCH(makePatch({ currentStep: 9 }));
    expect(res.status).toBe(400);
    expect(saveAiSetupProgress).not.toHaveBeenCalled();
  });

  it("PATCH saves progress and returns it", async () => {
    vi.mocked(auth).mockResolvedValue(ownerSession as never);
    const res = await PATCH(makePatch({ currentStep: 3 }));
    expect(res.status).toBe(200);
    const json = (await res.json()) as { ok: boolean; progress: { currentStep: number } };
    expect(json.ok).toBe(true);
    expect(json.progress.currentStep).toBe(3);
    expect(saveAiSetupProgress).toHaveBeenCalledWith("t1", { currentStep: 3 });
  });

  it("PATCH supports completed and dismissed flags", async () => {
    vi.mocked(auth).mockResolvedValue(ownerSession as never);
    vi.mocked(saveAiSetupProgress).mockResolvedValue({
      currentStep: 5,
      completedAt: "2026-12-21T00:00:00.000Z",
      dismissedAt: null,
    });
    const res = await PATCH(makePatch({ currentStep: 5, completed: true }));
    expect(res.status).toBe(200);
    expect(saveAiSetupProgress).toHaveBeenCalledWith("t1", { currentStep: 5, completed: true });
  });
});
