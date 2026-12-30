import { beforeEach, describe, expect, it, vi } from "vitest";
import { resolvePersonaForAutoReply } from "./personaResolver";
import { getPersona, listPersonas } from "./personaStore";
import { getLivechatWidgetByChannelAccountId } from "@/lib/inbox/livechatStore";
import { setConversationPersona } from "@/lib/inbox/conversationStore";
import type { AiBotConfigRecord } from "./knowledgeStore";
import type { AiPersonaRecord } from "./personaRouting";

vi.mock("./personaStore", () => ({ getPersona: vi.fn(), listPersonas: vi.fn() }));
vi.mock("@/lib/inbox/livechatStore", () => ({ getLivechatWidgetByChannelAccountId: vi.fn() }));
vi.mock("@/lib/inbox/conversationStore", () => ({
  setConversationPersona: vi.fn().mockResolvedValue(true),
}));

const globalConfig: AiBotConfigRecord = {
  tenantId: "t1",
  isActive: true,
  personaName: "Global",
  systemPrompt: "Global",
  escalationMessage: "Eskalasi",
  escalationKeywords: ["cs"],
  channels: ["whatsapp_baileys", "livechat"],
  fallbackMenuEnabled: false,
  fallbackMenuGreeting: "",
  fallbackMenuMediaUrl: null,
  fallbackMenuMediaType: null,
  fallbackButtons: [],
  fallbackWhatsappMode: "text_menu",
};

function persona(overrides: Partial<AiPersonaRecord> = {}): AiPersonaRecord {
  return {
    id: "p1",
    tenantId: "t1",
    name: "Klinik",
    systemPrompt: "Prompt klinik",
    escalationMessage: "Eskalasi",
    escalationKeywords: ["cs"],
    triggerKeywords: ["klinik"],
    kbCategories: [],
    kbEntryIds: [],
    fallbackMenuEnabled: false,
    fallbackMenuGreeting: "",
    fallbackMenuMediaUrl: null,
    fallbackMenuMediaType: null,
    fallbackButtons: [],
    fallbackWhatsappMode: "text_menu",
    isActive: true,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

const base = {
  tenantId: "t1",
  conversationId: "c1",
  channelType: "whatsapp_baileys",
  channelAccountId: "ca1",
  boundPersonaId: null as string | null,
  incomingText: "halo",
};

describe("resolvePersonaForAutoReply", () => {
  beforeEach(() => vi.clearAllMocks());

  it("uses bound active persona without matching keywords", async () => {
    vi.mocked(getPersona).mockResolvedValue(persona());
    const res = await resolvePersonaForAutoReply({ ...base, boundPersonaId: "p1" }, globalConfig);
    expect(res.persona?.id).toBe("p1");
    expect(res.effectiveConfig.personaName).toBe("Klinik");
    expect(listPersonas).not.toHaveBeenCalled();
    expect(setConversationPersona).not.toHaveBeenCalled();
  });

  it("falls back to global when bound persona is missing or inactive", async () => {
    vi.mocked(getPersona).mockResolvedValue(persona({ isActive: false }));
    const res = await resolvePersonaForAutoReply({ ...base, boundPersonaId: "p1" }, globalConfig);
    expect(res.persona).toBeNull();
    expect(res.effectiveConfig.personaName).toBe("Global");
  });

  it("binds livechat conversation to widget persona", async () => {
    vi.mocked(getLivechatWidgetByChannelAccountId).mockResolvedValue({ aiPersonaId: "p1" } as never);
    vi.mocked(getPersona).mockResolvedValue(persona());
    const res = await resolvePersonaForAutoReply({ ...base, channelType: "livechat" }, globalConfig);
    expect(res.persona?.id).toBe("p1");
    expect(setConversationPersona).toHaveBeenCalledWith({
      tenantId: "t1",
      conversationId: "c1",
      personaId: "p1",
    });
  });

  it("binds WhatsApp conversation when trigger keyword matches and otherwise uses global", async () => {
    vi.mocked(listPersonas).mockResolvedValue([persona()]);
    const matched = await resolvePersonaForAutoReply({ ...base, incomingText: "info klinik" }, globalConfig);
    expect(matched.persona?.id).toBe("p1");
    expect(setConversationPersona).toHaveBeenCalledWith({
      tenantId: "t1",
      conversationId: "c1",
      personaId: "p1",
    });

    vi.mocked(setConversationPersona).mockClear();
    const plain = await resolvePersonaForAutoReply({ ...base, incomingText: "halo" }, globalConfig);
    expect(plain.persona).toBeNull();
    expect(setConversationPersona).not.toHaveBeenCalled();
  });
});
