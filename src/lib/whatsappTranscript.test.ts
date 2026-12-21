import { describe, expect, it, vi } from "vitest";

vi.mock("./gateway", () => ({
  gateway: { sendText: vi.fn() },
  GatewayError: class GatewayError extends Error {},
}));

import { buildWhatsappTranscriptParts, type TranscriptMessageRow } from "./whatsappTranscript";

function msg(over: Partial<TranscriptMessageRow> = {}): TranscriptMessageRow {
  return {
    direction: "incoming",
    body: "Halo, mau tanya harga",
    type: "text",
    senderType: "contact",
    senderName: null,
    createdAt: "2026-12-21T03:00:00.000Z",
    ...over,
  };
}

describe("buildWhatsappTranscriptParts", () => {
  it("menyusun header, kontak, dan pesan dengan label pengirim", () => {
    const parts = buildWhatsappTranscriptParts({
      title: "Budi",
      contactName: "Budi",
      messages: [
        msg(),
        msg({ direction: "outgoing", senderType: "agent", senderName: "Sari", body: "Halo Budi" }),
        msg({ direction: "outgoing", senderType: "bot", body: "Auto balasan" }),
      ],
    });
    expect(parts).toHaveLength(1);
    const text = parts[0];
    expect(text).toContain("*Transkrip Percakapan*");
    expect(text).toContain("Kontak: Budi");
    expect(text).toContain("Jumlah pesan: 3");
    expect(text).toContain("*Budi*:");
    expect(text).toContain("*Sari*:");
    expect(text).toContain("*Auto-Reply Bot*:");
  });

  it("menulis placeholder untuk pesan tanpa isi", () => {
    const parts = buildWhatsappTranscriptParts({
      title: "Budi",
      messages: [msg({ body: "", type: "image" })],
    });
    expect(parts[0]).toContain("[image]");
  });

  it("menulis pesan kosong bila tidak ada pesan", () => {
    const parts = buildWhatsappTranscriptParts({ title: "Budi", messages: [] });
    expect(parts).toHaveLength(1);
    expect(parts[0]).toContain("Tidak ada pesan");
  });

  it("memecah transkrip panjang menjadi beberapa bagian bernomor", () => {
    const messages = Array.from({ length: 30 }, (_, i) =>
      msg({ body: `Pesan ke-${i + 1} ` + "x".repeat(150), createdAt: "2026-12-21T03:00:00.000Z" }),
    );
    const parts = buildWhatsappTranscriptParts({ title: "Panjang", messages, maxChars: 500 });
    expect(parts.length).toBeGreaterThan(1);
    parts.forEach((part, i) => {
      expect(part.startsWith(`(Bagian ${i + 1}/${parts.length})`)).toBe(true);
      expect(part.length).toBeLessThanOrEqual(500 + 20);
    });
  });

  it("memecah satu pesan yang sangat panjang", () => {
    const parts = buildWhatsappTranscriptParts({
      title: "Panjang",
      messages: [msg({ body: "y".repeat(900) })],
      maxChars: 300,
    });
    expect(parts.length).toBeGreaterThan(1);
    expect(parts.join("")).toContain("yyy");
  });
});
