import { describe, expect, it } from "vitest";
import {
  filterKnowledgeForPersona,
  matchTriggerPersona,
  mergeEffectiveConfig,
  normalizeKeywordList,
  type AiPersonaRecord,
} from "./personaRouting";
import type { AiBotConfigRecord, KnowledgeEntryRecord } from "./knowledgeStore";

function persona(overrides: Partial<AiPersonaRecord> = {}): AiPersonaRecord {
  return {
    id: "p1",
    tenantId: "t1",
    name: "Klinik",
    systemPrompt: "Prompt klinik",
    escalationMessage: "Eskalasi klinik",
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

function kb(overrides: Partial<KnowledgeEntryRecord>): KnowledgeEntryRecord {
  return {
    id: "k1",
    tenantId: "t1",
    title: "Jam buka",
    category: "Umum",
    content: "Buka 08.00",
    keywords: "",
    isActive: true,
    createdBy: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

const globalConfig: AiBotConfigRecord = {
  tenantId: "t1",
  isActive: true,
  personaName: "Global",
  systemPrompt: "Prompt global",
  escalationMessage: "Eskalasi global",
  escalationKeywords: ["admin"],
  channels: ["whatsapp_baileys", "livechat"],
  fallbackMenuEnabled: false,
  fallbackMenuGreeting: "Halo",
  fallbackMenuMediaUrl: null,
  fallbackMenuMediaType: null,
  fallbackButtons: [],
  fallbackWhatsappMode: "text_menu",
};

describe("personaRouting", () => {
  it("normalizes, lowercases, deduplicates, and limits keywords", () => {
    expect(normalizeKeywordList([" KLINIK ", "klinik", "", "PROMO"])).toEqual(["klinik", "promo"]);
    expect(normalizeKeywordList(Array.from({ length: 25 }, (_, i) => `k${i}`))).toHaveLength(20);
  });

  it("matches active persona by partial keyword case-insensitively", () => {
    const p = persona({ triggerKeywords: ["halo klinik"] });
    expect(matchTriggerPersona([p], "HALO KLINIK selamat pagi")?.id).toBe("p1");
    expect(matchTriggerPersona([p], "selamat pagi")).toBeNull();
  });

  it("picks the longest keyword and then the older persona", () => {
    const short = persona({ id: "p-short", triggerKeywords: ["promo"], createdAt: "2026-01-01T00:00:00.000Z" });
    const long = persona({ id: "p-long", triggerKeywords: ["promo klinik"], createdAt: "2026-02-01T00:00:00.000Z" });
    expect(matchTriggerPersona([short, long], "info promo klinik")?.id).toBe("p-long");

    const older = persona({ id: "p-old", triggerKeywords: ["promo"], createdAt: "2026-01-01T00:00:00.000Z" });
    const newer = persona({ id: "p-new", triggerKeywords: ["promo"], createdAt: "2026-02-01T00:00:00.000Z" });
    expect(matchTriggerPersona([newer, older], "promo")?.id).toBe("p-old");
  });

  it("ignores inactive personas", () => {
    expect(matchTriggerPersona([persona({ isActive: false, triggerKeywords: ["klinik"] })], "klinik")).toBeNull();
  });

  it("filters active KB by categories or entry ids; empty filters mean all active", () => {
    const entries = [
      kb({ id: "k1", category: "Klinik" }),
      kb({ id: "k2", category: "Umum" }),
      kb({ id: "k3", category: "Klinik", isActive: false }),
    ];
    expect(filterKnowledgeForPersona(entries, persona()).map((e) => e.id)).toEqual(["k1", "k2"]);
    expect(filterKnowledgeForPersona(entries, persona({ kbCategories: ["klinik"] })).map((e) => e.id)).toEqual(["k1"]);
    expect(filterKnowledgeForPersona(entries, persona({ kbEntryIds: ["k2"] })).map((e) => e.id)).toEqual(["k2"]);
    expect(
      filterKnowledgeForPersona(entries, persona({ kbCategories: ["Klinik"], kbEntryIds: ["k2"] })).map((e) => e.id),
    ).toEqual(["k1", "k2"]);
  });

  it("merges persona settings over global config but keeps isActive and channels", () => {
    const merged = mergeEffectiveConfig(globalConfig, persona({ name: "Asisten Klinik", fallbackMenuEnabled: true }));
    expect(merged.personaName).toBe("Asisten Klinik");
    expect(merged.systemPrompt).toBe("Prompt klinik");
    expect(merged.isActive).toBe(true);
    expect(merged.channels).toEqual(["whatsapp_baileys", "livechat"]);
    expect(merged.fallbackMenuEnabled).toBe(true);
  });
});
