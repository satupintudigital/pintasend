import { describe, expect, it } from "vitest";
import {
  BOT_ECHO_REPLY,
  CLOSING_ACK_REPLY,
  evaluateTurnFilter,
  groupHistoryBySender,
} from "./turnFilter";

describe("evaluateTurnFilter", () => {
  const nowMs = Date.parse("2026-12-31T14:15:00.000Z");
  const twoMinAgo = new Date(nowMs - 2 * 60_000).toISOString();

  it("detects copy-pasted bot echo message and returns 0-token nudge", () => {
    const botMsg =
      "Baik, terima kasih atas kesediaannya. Agar tim admin kami dapat membantu memberikan arahan yang tepat, silakan lengkapi data berikut ini.";
    const res = evaluateTurnFilter({
      incomingText: botMsg,
      recentBotMessages: [{ body: botMsg, createdAt: twoMinAgo }],
      nowMs,
    });
    expect(res).toEqual({ action: "reply_static", reply: BOT_ECHO_REPLY, reason: "bot_echo" });
  });

  it("replies once with warm closing template for thank-you/prayer closing turn", () => {
    const res = evaluateTurnFilter({
      incomingText: "baik kakak, cukup disini saja\nterimakasih banyak kak\nsemoga bisa bergabung\naamiin",
      recentBotMessages: [{ body: "Biaya UKT per semester Rp9.250.000.", createdAt: twoMinAgo }],
      nowMs,
    });
    expect(res).toEqual({ action: "reply_static", reply: CLOSING_ACK_REPLY, reason: "closing_ack" });
  });

  it("skips silently if closing ack was already sent within 10 minutes", () => {
    const res = evaluateTurnFilter({
      incomingText: "Okeyy Terima kasih",
      recentBotMessages: [{ body: CLOSING_ACK_REPLY, createdAt: twoMinAgo }],
      nowMs,
    });
    expect(res).toEqual({ action: "skip", reason: "duplicate_closing" });
  });

  it("skips silently on pure filler acks after recent bot reply", () => {
    for (const filler of ["Okeyy", "ok", "oke kak", "siap", "sip", "Sebntar ya kak", "tunggu ya"]) {
      const res = evaluateTurnFilter({
        incomingText: filler,
        recentBotMessages: [{ body: "Silakan kirimkan data Anda.", createdAt: twoMinAgo }],
        nowMs,
      });
      expect(res.action, `filler=${filler}`).toBe("skip");
    }
  });

  it("passes affirmative/negative answers through to AI for lead & escalation flows", () => {
    for (const answer of ["ya", "iya", "iy kak boleh", "boleh", "mau", "bersedia", "tidak", "belum"]) {
      const res = evaluateTurnFilter({
        incomingText: answer,
        recentBotMessages: [{ body: "Apakah Anda bersedia dihubungi tim marketing?", createdAt: twoMinAgo }],
        nowMs,
      });
      expect(res.action, `answer=${answer}`).toBe("proceed");
    }
  });

  it("passes closing message with an actual question through to AI", () => {
    const res = evaluateTurnFilter({
      incomingText: "terima kasih kak, btw kalau jalur RPL kapan buka?",
      recentBotMessages: [{ body: "Halo!", createdAt: twoMinAgo }],
      nowMs,
    });
    expect(res).toEqual({ action: "proceed" });
  });
});

describe("groupHistoryBySender", () => {
  it("groups consecutive bubbles from the same sender into one block", () => {
    const grouped = groupHistoryBySender([
      { direction: "incoming", body: "Siang kak" },
      { direction: "incoming", body: "Apakah itsi ada jalur prestasi" },
      { direction: "outgoing", body: "Siang! Informasi jalur prestasi belum tersedia." },
      { direction: "incoming", body: "Oke kak makasih" },
    ]);
    expect(grouped).toBe(
      "Pelanggan:\nSiang kak\nApakah itsi ada jalur prestasi\n" +
        "Asisten: Siang! Informasi jalur prestasi belum tersedia.\n" +
        "Pelanggan: Oke kak makasih",
    );
  });
});
