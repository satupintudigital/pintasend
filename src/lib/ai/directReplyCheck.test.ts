import { describe, expect, it } from "vitest";
import { evaluateDirectReplySuitability } from "./directReplyCheck";

describe("evaluateDirectReplySuitability", () => {
  it("recommends short factual static FAQs (alamat, jam buka, rekening, link)", () => {
    const alamat = evaluateDirectReplySuitability({
      title: "Alamat Kampus",
      content: "Jl. Rumah Sakit Haji No. 12, Medan. Maps: https://maps.google.com/?q=itsi",
    });
    expect(alamat.level).toBe("recommended");
    expect(alamat.canEnable).toBe(true);

    const jam = evaluateDirectReplySuitability({
      title: "Jam Layanan PMB",
      content: "Senin–Jumat pukul 08.00–16.00 WIB, Sabtu 08.00–12.00 WIB.",
    });
    expect(jam.level).toBe("recommended");

    const rek = evaluateDirectReplySuitability({
      title: "Rekening Pembayaran",
      content: "Transfer ke Bank Mandiri no. rek 105-00-1234567 a.n. Yayasan ITSI.",
    });
    expect(rek.level).toBe("recommended");
  });

  it("blocks content > 900 chars, dynamic variables, placeholders, and AI instructions", () => {
    const tooLong = evaluateDirectReplySuitability({
      title: "SOP Panjang",
      content: "a".repeat(950),
    });
    expect(tooLong.level).toBe("blocked");
    expect(tooLong.canEnable).toBe(false);

    const withVar = evaluateDirectReplySuitability({
      title: "Sapaan",
      content: "Halo {{nama}}, terima kasih sudah menghubungi kami.",
    });
    expect(withVar.level).toBe("blocked");
    expect(withVar.canEnable).toBe(false);

    const withPlaceholder = evaluateDirectReplySuitability({
      title: "Info Harga",
      content: "Biaya pendaftaran sebesar [isi nominal] rupiah.",
    });
    expect(withPlaceholder.level).toBe("blocked");
    expect(withPlaceholder.canEnable).toBe(false);

    const withAiRule = evaluateDirectReplySuitability({
      title: "Aturan Harga",
      content: "Jika pelanggan bertanya harga, jangan langsung sebutkan nominal, arahkan ke CS.",
    });
    expect(withAiRule.level).toBe("blocked");
    expect(withAiRule.canEnable).toBe(false);
  });

  it("warns on conditional content, medium length, and high tenant ratio (>70%)", () => {
    const cond = evaluateDirectReplySuitability({
      title: "Promo PMB",
      content: "Promo potongan biaya pendaftaran berlaku sampai 30 Mei tergantung jalur masuk.",
    });
    expect(cond.level).toBe("warning");
    expect(cond.canEnable).toBe(true);

    const highRatio = evaluateDirectReplySuitability({
      title: "Alamat Cabang",
      content: "Jl. Merdeka No. 1, Medan.",
      existingTotalEntries: 5,
      existingDirectReplyCount: 3,
      currentlyEnabled: false, // 4/5 = 80% > 70%
    });
    expect(highRatio.level).toBe("warning");
    expect(highRatio.reasons.some((r) => r.includes("80%"))).toBe(true);
  });
});
