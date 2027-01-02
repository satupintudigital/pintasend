import { beforeEach, describe, expect, it, vi } from "vitest";
import { query, queryOne } from "@/lib/db";
import { setConversationPersona } from "@/lib/inbox/conversationStore";
import { kvDelete } from "@/lib/cache/kv";
import * as demoPersonaAccess from "./demoPersonaAccess";
import { getPlatformDemoTenantId } from "./demoPersonaAccess";
import { applyDemoPersonaTemplate, switchConversationToTemplate } from "./demoPersonaSwitch";
import { upsertAiBotConfig } from "./knowledgeStore";
import { createPersona, invalidatePersonaCache, listPersonas, updatePersona } from "./personaStore";
import { getPersonaTemplateByKey } from "./personaTemplates";

vi.mock("@/lib/db", () => ({
  query: vi.fn().mockResolvedValue([]),
  queryOne: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/lib/cache/kv", () => ({
  kvGetRaw: vi.fn().mockResolvedValue(null),
  kvPutRaw: vi.fn().mockResolvedValue(undefined),
  kvDelete: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/lib/inbox/conversationStore", () => ({
  setConversationPersona: vi.fn().mockResolvedValue(true),
}));

vi.mock("./knowledgeStore", () => ({
  upsertAiBotConfig: vi.fn().mockResolvedValue({}),
}));

vi.mock("./personaStore", () => ({
  listPersonas: vi.fn().mockResolvedValue([]),
  createPersona: vi.fn(),
  updatePersona: vi.fn(),
  invalidatePersonaCache: vi.fn().mockResolvedValue(undefined),
}));

describe("demoPersonaSwitch", () => {
  const demoId = getPlatformDemoTenantId();

  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("applyDemoPersonaTemplate", () => {
    it("throws TEMPLATE_NOT_FOUND for unknown template key", async () => {
      await expect(
        applyDemoPersonaTemplate({ tenantId: demoId, templateKey: "unknown_template" }),
      ).rejects.toThrow("TEMPLATE_NOT_FOUND");
      expect(upsertAiBotConfig).not.toHaveBeenCalled();
    });

    it("updates AiBotConfig with template fields, enabledIntegrations, and invalidates KB cache when seedSampleKb is true", async () => {
      const template = getPersonaTemplateByKey("toko_online")!;
      const result = await applyDemoPersonaTemplate({
        tenantId: demoId,
        templateKey: "toko_online",
        seedSampleKb: true,
        enableNalaniaga: true,
      });

      expect(result.template.key).toBe("toko_online");
      expect(result.enabledIntegrations).toEqual(["nalaniaga"]);
      expect(result.seededKbCount).toBe(template.sampleKbEntries.length);

      expect(upsertAiBotConfig).toHaveBeenCalledWith(
        demoId,
        expect.objectContaining({
          personaName: template.defaultName,
          systemPrompt: template.systemPrompt,
          escalationMessage: template.escalationMessage,
          escalationKeywords: template.escalationKeywords,
          fallbackMenuEnabled: true,
          fallbackMenuGreeting: template.fallbackMenuGreeting,
          fallbackButtons: template.fallbackButtons,
          templateKey: "toko_online",
          enabledIntegrations: ["nalaniaga"],
          isActive: true,
        }),
      );

      // DELETE must scope to createdBy LIKE 'persona-template:%'
      const deleteCall = vi.mocked(query).mock.calls[0];
      expect(deleteCall[0]).toContain(`"createdBy" LIKE 'persona-template:%'`);
      expect(deleteCall[1]).toEqual([demoId]);

      // Inserts each sample KB entry with createdBy = 'persona-template:toko_online'
      expect(vi.mocked(query)).toHaveBeenCalledTimes(1 + template.sampleKbEntries.length);
      expect(vi.mocked(query).mock.calls[1][1]?.[6]).toBe("persona-template:toko_online");

      expect(kvDelete).toHaveBeenCalledWith(`tenant:cfg:${demoId}:ai_kb_active`);
      expect(invalidatePersonaCache).toHaveBeenCalledWith(demoId);
    });

    it("does not enable nalaniaga for non-commerce templates even if enableNalaniaga is true", async () => {
      const result = await applyDemoPersonaTemplate({
        tenantId: demoId,
        templateKey: "booking_rs",
        enableNalaniaga: true,
      });

      expect(result.enabledIntegrations).toEqual([]);
      expect(result.seededKbCount).toBe(0);
      expect(query).not.toHaveBeenCalled();
      expect(kvDelete).not.toHaveBeenCalled();
    });

    it("throws TEMPLATE_NOT_APPROVED for unapproved regular tenant using exclusive template", async () => {
      vi.mocked(queryOne).mockResolvedValueOnce({ approvedPersonaTemplatesJson: "[]" });
      await expect(
        applyDemoPersonaTemplate({ tenantId: "regular-tenant", templateKey: "hotel_ayani" }),
      ).rejects.toThrow("TEMPLATE_NOT_APPROVED");
      expect(upsertAiBotConfig).not.toHaveBeenCalled();
    });

    it("allows approved regular tenant to apply exclusive template", async () => {
      vi.mocked(queryOne).mockResolvedValueOnce({
        approvedPersonaTemplatesJson: '["hotel_ayani"]',
      });
      const result = await applyDemoPersonaTemplate({
        tenantId: "regular-tenant",
        templateKey: "hotel_ayani",
      });
      expect(result.template.key).toBe("hotel_ayani");
      expect(upsertAiBotConfig).toHaveBeenCalledWith(
        "regular-tenant",
        expect.objectContaining({ templateKey: "hotel_ayani" }),
      );
    });
  });

  describe("switchConversationToTemplate", () => {
    it("rejects non-demo tenants with DEMO_ONLY", async () => {
      const result = await switchConversationToTemplate({
        tenantId: "non-demo-tenant",
        conversationId: "conv-1",
        alias: "toko",
      });

      expect(result).toEqual({ ok: false, error: "DEMO_ONLY" });
      expect(listPersonas).not.toHaveBeenCalled();
      expect(setConversationPersona).not.toHaveBeenCalled();
    });

    it("returns TEMPLATE_NOT_APPROVED when template access check denies switching", async () => {
      const spy = vi
        .spyOn(demoPersonaAccess, "canTenantUsePersonaTemplate")
        .mockReturnValueOnce(false);
      const result = await switchConversationToTemplate({
        tenantId: demoId,
        conversationId: "conv-1",
        alias: "hotel",
      });
      spy.mockRestore();

      expect(result).toEqual({ ok: false, error: "TEMPLATE_NOT_APPROVED" });
      expect(listPersonas).not.toHaveBeenCalled();
      expect(setConversationPersona).not.toHaveBeenCalled();
    });

    it("lazily creates AiPersona if absent and binds Conversation.aiPersonaId", async () => {
      vi.mocked(listPersonas).mockResolvedValueOnce([]);
      vi.mocked(createPersona).mockResolvedValueOnce({
        id: "p-new",
        tenantId: demoId,
        name: "Maya",
        systemPrompt: "...",
        escalationMessage: "...",
        escalationKeywords: [],
        triggerKeywords: [],
        kbCategories: [],
        kbEntryIds: [],
        fallbackMenuEnabled: true,
        fallbackMenuGreeting: "...",
        fallbackMenuMediaUrl: null,
        fallbackMenuMediaType: null,
        fallbackButtons: [],
        fallbackWhatsappMode: "poll",
        templateKey: "toko_online",
        enabledIntegrations: ["nalaniaga"],
        isActive: true,
        createdAt: "",
        updatedAt: "",
      });

      const result = await switchConversationToTemplate({
        tenantId: demoId,
        conversationId: "conv-1",
        alias: "toko",
      });

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.persona.id).toBe("p-new");
        expect(result.template.key).toBe("toko_online");
        expect(result.confirmationText).toContain(result.template.label);
      }
      expect(createPersona).toHaveBeenCalledWith(
        demoId,
        expect.objectContaining({
          templateKey: "toko_online",
          enabledIntegrations: ["nalaniaga"],
          isActive: true,
        }),
      );
      expect(setConversationPersona).toHaveBeenCalledWith({
        tenantId: demoId,
        conversationId: "conv-1",
        personaId: "p-new",
      });
    });

    it("reuses existing inactive AiPersona by reactivating it instead of creating a duplicate", async () => {
      const inactivePersona = {
        id: "p-existing",
        tenantId: demoId,
        name: "RS",
        systemPrompt: "...",
        escalationMessage: "...",
        escalationKeywords: [],
        triggerKeywords: [],
        kbCategories: [],
        kbEntryIds: [],
        fallbackMenuEnabled: true,
        fallbackMenuGreeting: "...",
        fallbackMenuMediaUrl: null,
        fallbackMenuMediaType: null,
        fallbackButtons: [],
        fallbackWhatsappMode: "poll" as const,
        templateKey: "booking_rs",
        enabledIntegrations: [],
        isActive: false,
        createdAt: "",
        updatedAt: "",
      };
      vi.mocked(listPersonas).mockResolvedValueOnce([inactivePersona]);
      vi.mocked(updatePersona).mockResolvedValueOnce({ ...inactivePersona, isActive: true });

      const result = await switchConversationToTemplate({
        tenantId: demoId,
        conversationId: "conv-2",
        alias: "rs",
      });

      expect(result.ok).toBe(true);
      expect(createPersona).not.toHaveBeenCalled();
      expect(updatePersona).toHaveBeenCalledWith(demoId, "p-existing", { isActive: true });
      expect(setConversationPersona).toHaveBeenCalledWith({
        tenantId: demoId,
        conversationId: "conv-2",
        personaId: "p-existing",
      });
    });
  });
});
