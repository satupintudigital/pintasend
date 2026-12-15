import { describe, expect, it } from "vitest";
import { selectRelevantKnowledge, type KnowledgeEntryRecord } from "./knowledgeStore";

function mkEntry(id: string, title: string, content: string, keywords = ""): KnowledgeEntryRecord {
  return {
    id,
    tenantId: "t1",
    title,
    category: "Umum",
    content,
    keywords,
    isActive: true,
    createdBy: "u1",
    createdAt: "2026-12-15T00:00:00Z",
    updatedAt: "2026-12-15T00:00:00Z",
  };
}

describe("selectRelevantKnowledge", () => {
  it("ranks entries matching query tokens higher and respects limit", () => {
    const entries = [
      mkEntry("1", "Jam Operasional", "Buka Senin sampai Jumat jam 08.00-17.00"),
      mkEntry("2", "Cara Pembayaran", "Transfer bank BCA dan QRIS tersedia", "bayar qris transfer"),
      mkEntry("3", "Pengiriman Ekspedisi", "JNE, SiCepat, dan Instant Courier", "ongkir resi kirim"),
      mkEntry("4", "Garansi Produk", "Garansi 30 hari tukar baru", "retur komplain"),
    ];

    const picked = selectRelevantKnowledge(entries, "kak cara bayar pakai qris bagaimana?", 2);
    expect(picked.map((e) => e.id)[0]).toBe("2");
    expect(picked).toHaveLength(2);
  });
});
