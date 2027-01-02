import { describe, expect, it } from "vitest";
import {
  formatPersonaListReply,
  getPersonaTemplateByKey,
  listPersonaTemplates,
  parsePersonaCommand,
  resolvePersonaTemplateAlias,
} from "./personaTemplates";

describe("personaTemplates", () => {
  it("exposes all 9 required templates with unique keys and aliases", () => {
    const templates = listPersonaTemplates();
    expect(templates).toHaveLength(9);
    const keys = new Set(templates.map((t) => t.key));
    expect(keys.size).toBe(9);
    const seenAliases = new Set<string>();
    for (const t of templates) {
      expect(t.defaultName.length).toBeGreaterThan(0);
      expect(t.defaultName.length).toBeLessThanOrEqual(80);
      expect(t.systemPrompt.length).toBeGreaterThan(50);
      expect(t.systemPrompt.length).toBeLessThanOrEqual(2500);
      expect(t.sampleKbEntries.length).toBeGreaterThan(0);
      expect(t.sampleKbEntries.length).toBeLessThanOrEqual(6);
      for (const alias of t.aliases) {
        expect(seenAliases.has(alias)).toBe(false);
        seenAliases.add(alias);
      }
    }
  });

  it("enforces commerce connector only on toko_online", () => {
    for (const t of listPersonaTemplates()) {
      expect(t.supportsCommerceConnector).toBe(t.key === "toko_online");
    }
  });

  it("enforces non-diagnostic medical guardrails on RS and Klinik templates", () => {
    for (const key of ["booking_rs", "booking_klinik"]) {
      const t = getPersonaTemplateByKey(key);
      expect(t).not.toBeNull();
      expect(t!.systemPrompt.toLowerCase()).toContain("diagnosis");
      expect(t!.systemPrompt.toLowerCase()).toMatch(/igd|119/);
    }
  });

  it("marks only hotel_ayani as exclusive", () => {
    for (const t of listPersonaTemplates()) {
      expect(Boolean(t.exclusive)).toBe(t.key === "hotel_ayani");
    }
    expect(getPersonaTemplateByKey("hotel_ayani")?.exclusive).toBe(true);
  });

  it("enforces reservation disclaimer and official handoff on hotel_ayani template", () => {
    const t = getPersonaTemplateByKey("hotel_ayani");
    expect(t).not.toBeNull();
    expect(t!.supportsCommerceConnector).toBe(false);
    expect(t!.defaultName).toBe("Aya — Asisten Ayani Hotel");
    expect(t!.systemPrompt.toLowerCase()).toContain("ketersediaan");
    expect(t!.systemPrompt.toLowerCase()).toContain("check-in");
    expect(t!.systemPrompt.toLowerCase()).toContain("check-out");
    expect(t!.fallbackButtons).toHaveLength(4);
    expect(t!.fallbackButtons.some((b) => b.action === "escalate_operator")).toBe(true);
    expect(t!.escalationKeywords).not.toContain("wedding");
    expect(t!.escalationKeywords).not.toContain("meeting");
    expect(t!.escalationKeywords).not.toContain("ballroom");
    expect(t!.escalationKeywords).toContain("wedding custom");
    expect(t!.escalationKeywords).toContain("reservasi langsung");
  });

  it("resolves Indonesian aliases case-insensitively", () => {
    expect(resolvePersonaTemplateAlias("TOKO")?.key).toBe("toko_online");
    expect(resolvePersonaTemplateAlias("pmb")?.key).toBe("pmb_kampus");
    expect(resolvePersonaTemplateAlias("rs")?.key).toBe("booking_rs");
    expect(resolvePersonaTemplateAlias("puskesmas")?.key).toBe("booking_klinik");
    expect(resolvePersonaTemplateAlias("kafe")?.key).toBe("resto_kafe");
    expect(resolvePersonaTemplateAlias("rumah")?.key).toBe("properti");
    expect(resolvePersonaTemplateAlias("bengkel")?.key).toBe("jasa_servis");
    expect(resolvePersonaTemplateAlias("HOTEL")?.key).toBe("hotel_ayani");
    expect(resolvePersonaTemplateAlias("ayani")?.key).toBe("hotel_ayani");
    expect(resolvePersonaTemplateAlias("hospitality")?.key).toBe("hotel_ayani");
    expect(resolvePersonaTemplateAlias("default")?.key).toBe("pintasend_saas");
    expect(resolvePersonaTemplateAlias("tidak-ada")).toBeNull();
  });

  it("parses #persona commands cleanly and ignores normal chat", () => {
    expect(parsePersonaCommand("#persona")).toEqual({ type: "list" });
    expect(parsePersonaCommand("  #Persona  LIST  ")).toEqual({ type: "list" });
    expect(parsePersonaCommand("#persona reset")).toEqual({ type: "reset" });
    expect(parsePersonaCommand("#persona toko")).toEqual({ type: "switch", alias: "toko" });
    expect(parsePersonaCommand("#persona hotel")).toEqual({ type: "switch", alias: "hotel" });
    expect(parsePersonaCommand("#persona ayani")).toEqual({ type: "switch", alias: "ayani" });
    expect(parsePersonaCommand("halo kak, ada stok baju?")).toBeNull();
    expect(parsePersonaCommand("#promo")).toBeNull();
  });

  it("formats persona list reply with commands", () => {
    const msg = formatPersonaListReply("toko_online");
    expect(msg).toContain("#persona toko");
    expect(msg).toContain("#persona rs");
    expect(msg).toContain("#persona reset");
    expect(msg).toContain("Aktif");

    const hotelMsg = formatPersonaListReply("hotel_ayani");
    expect(hotelMsg).toContain("#persona hotel");
    expect(hotelMsg).toContain("Ayani Hotel & Hospitality (Aktif)");

    const filtered = listPersonaTemplates().filter((t) => !t.exclusive);
    const filteredMsg = formatPersonaListReply("toko_online", filtered);
    expect(filteredMsg).toContain("#persona toko");
    expect(filteredMsg).not.toContain("#persona hotel");
    expect(filteredMsg).not.toContain("Ayani Hotel");
  });
});
