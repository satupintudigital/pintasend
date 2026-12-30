import { describe, expect, it } from "vitest";
import { checkDirectReplyGuards, type GuardCandidate } from "./entityGuard";

const uktTi: GuardCandidate = {
  id: "faq-ti",
  title: "Biaya UKT Teknik Informatika S1",
  category: "Keuangan",
  keywords: "ukt,informatika,ti,s1",
  sampleQuestions: "berapa biaya ukt ti\nspp teknik informatika",
  content: "UKT Teknik Informatika S1 sebesar Rp 4.500.000 per semester.",
  score: 0.91,
};

const uktAgri: GuardCandidate = {
  id: "faq-agri",
  title: "Biaya UKT Agribisnis S1",
  category: "Keuangan",
  keywords: "ukt,agribisnis,pertanian,s1",
  content: "UKT Agribisnis S1 sebesar Rp 4.000.000 per semester.",
  score: 0.86,
};

const jadwalGel1: GuardCandidate = {
  id: "faq-gel1",
  title: "Jadwal PMB Gelombang 1 Tahun 2026",
  category: "PMB",
  keywords: "pmb,jadwal,gelombang 1,2026",
  content: "Pendaftaran Gelombang 1 dibuka 1 Januari – 31 Maret 2026.",
  score: 0.9,
};

describe("entityGuard", () => {
  it("allows clean exact/paraphrase FAQ matches", () => {
    expect(checkDirectReplyGuards("Berapa biaya UKT Teknik Informatika?", uktTi, uktAgri)).toEqual({
      allowed: true,
      reason: null,
    });
  });

  it("blocks wrong Pasal / wrong Gelombang / wrong Jenjang / wrong Year", () => {
    expect(
      checkDirectReplyGuards("Apa isi Pasal 999 tentang subsidi laptop?", uktTi),
    ).toEqual({ allowed: false, reason: "entity_mismatch:pasal 999" });

    expect(
      checkDirectReplyGuards("Kapan pendaftaran PMB Gelombang 2?", jadwalGel1),
    ).toEqual({ allowed: false, reason: "entity_mismatch:gelombang 2" });

    expect(
      checkDirectReplyGuards("Berapa biaya UKT S2?", uktTi),
    ).toEqual({ allowed: false, reason: "entity_mismatch:s2" });

    expect(
      checkDirectReplyGuards("Jadwal Gelombang 1 tahun 2027 kapan?", jadwalGel1),
    ).toEqual({ allowed: false, reason: "entity_mismatch:2027" });
  });

  it("blocks distinguishing keyword conflict against high-scoring top2", () => {
    const res = checkDirectReplyGuards(
      "Berapa biaya UKT agribisnis ya?",
      uktTi,
      uktAgri,
    );
    expect(res).toEqual({ allowed: false, reason: "keyword_conflict_top2:agribisnis" });
  });

  it("blocks compound multi-question and personal/action intents", () => {
    expect(
      checkDirectReplyGuards("Berapa UKT TI? Terus jadwal gelombang 1 kapan?", uktTi),
    ).toEqual({ allowed: false, reason: "compound_question" });

    expect(
      checkDirectReplyGuards("Saya sudah bayar UKT, tolong cek status saya", uktTi),
    ).toEqual({ allowed: false, reason: "action_or_personal_intent" });

    expect(
      checkDirectReplyGuards("Apakah UKT bisa cicilan?", uktTi),
    ).toEqual({ allowed: false, reason: "action_or_personal_intent" });
  });
});
