import { describe, expect, it } from "vitest";
import { matchesEscalationKeyword } from "./escalationMatch";

const ITSI_KEYWORDS = ["cs", "admin", "operator", "manusia", "komplain", "min"];

describe("matchesEscalationKeyword", () => {
  it("does not match substring 'min' inside ordinary Indonesian words", () => {
    expect(matchesEscalationKeyword("Boleh minta rincian biaya kuliah?", ITSI_KEYWORDS)).toBe(false);
    expect(matchesEscalationKeyword("menurut mimin saya mengambil jurusan apa?", ITSI_KEYWORDS)).toBe(false);
    expect(matchesEscalationKeyword("prodi apa yang banyak peminat?", ITSI_KEYWORDS)).toBe(false);
    expect(matchesEscalationKeyword("aamiin kak", ITSI_KEYWORDS)).toBe(false);
  });

  it("does not escalate when ambiguous address words are used in normal questions", () => {
    expect(matchesEscalationKeyword("Teknik kimia min", ITSI_KEYWORDS)).toBe(false);
    expect(matchesEscalationKeyword("Biaya nya berapa min", ITSI_KEYWORDS)).toBe(false);
    expect(matchesEscalationKeyword("Selamat siang min, mau bertanya tentang RPL", ITSI_KEYWORDS)).toBe(false);
    expect(matchesEscalationKeyword("selamat siang dengan admin dari ITSI ?", ITSI_KEYWORDS)).toBe(false);
    expect(matchesEscalationKeyword("halo cs, tanya jadwal gelombang 1", ITSI_KEYWORDS)).toBe(false);
  });

  it("escalates on standalone ambiguous keywords", () => {
    expect(matchesEscalationKeyword("admin", ITSI_KEYWORDS)).toBe(true);
    expect(matchesEscalationKeyword("CS!", ITSI_KEYWORDS)).toBe(true);
    expect(matchesEscalationKeyword("min", ITSI_KEYWORDS)).toBe(true);
  });

  it("escalates on explicit handoff phrases with ambiguous keywords", () => {
    expect(matchesEscalationKeyword("tolong hubungi admin ya", ITSI_KEYWORDS)).toBe(true);
    expect(matchesEscalationKeyword("sambungkan ke cs dong", ITSI_KEYWORDS)).toBe(true);
    expect(matchesEscalationKeyword("mau bicara dengan admin", ITSI_KEYWORDS)).toBe(true);
    expect(matchesEscalationKeyword("bisa chat tim cs?", ITSI_KEYWORDS)).toBe(true);
  });

  it("escalates on explicit non-ambiguous keywords via word boundary", () => {
    expect(matchesEscalationKeyword("saya mau komplain pembayaran", ITSI_KEYWORDS)).toBe(true);
    expect(matchesEscalationKeyword("bicara dengan manusia saja", ITSI_KEYWORDS)).toBe(true);
    expect(matchesEscalationKeyword("hubungkan ke operator", ITSI_KEYWORDS)).toBe(true);
  });

  it("handles empty inputs safely", () => {
    expect(matchesEscalationKeyword("", ITSI_KEYWORDS)).toBe(false);
    expect(matchesEscalationKeyword("admin", [])).toBe(false);
  });
});
