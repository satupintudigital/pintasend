import { describe, expect, it } from "vitest";
import {
  buildButtonActionReplyText,
  detectLivechatButtonsForBotMessage,
  formatWhatsappNumberedMenu,
  matchFallbackButton,
  parseFallbackButtons,
  type FallbackButtonItem,
} from "./buttonFallback";

const sampleButtons: FallbackButtonItem[] = [
  {
    id: "btn_1",
    label: "Katalog Produk",
    action: "reply",
    replyText: "Berikut katalog terbaru kami.",
    mediaUrl: "https://pintasend.test/api/media/t1/inbox/katalog.jpg",
    mediaType: "image",
  },
  {
    id: "btn_2",
    label: "Hubungi Operator",
    action: "escalate_operator",
    replyText: "Baik, kami sambungkan ke operator.",
  },
  {
    id: "btn_3",
    label: "Buka Website",
    action: "open_url",
    url: "https://example.com/promo",
  },
];

describe("buttonFallback", () => {
  it("parses valid JSON and caps to 5 buttons safely", () => {
    const raw = JSON.stringify([
      ...sampleButtons,
      { id: "b4", label: "FAQ", action: "reply" },
      { id: "b5", label: "Lokasi", action: "reply" },
      { id: "b6", label: "ExtraIgnored", action: "reply" },
    ]);
    const parsed = parseFallbackButtons(raw);
    expect(parsed).toHaveLength(5);
    expect(parsed[0].mediaUrl).toBe("https://pintasend.test/api/media/t1/inbox/katalog.jpg");
    expect(parsed[0].mediaType).toBe("image");
  });

  it("returns empty array for malformed JSON", () => {
    expect(parseFallbackButtons("{bad")).toEqual([]);
  });

  it("matches numeric choices, button IDs, and case-insensitive labels", () => {
    expect(matchFallbackButton(sampleButtons, "1")?.id).toBe("btn_1");
    expect(matchFallbackButton(sampleButtons, "2.")?.id).toBe("btn_2");
    expect(matchFallbackButton(sampleButtons, "hubungi operator")?.id).toBe("btn_2");
    expect(matchFallbackButton(sampleButtons, "btn_3")?.id).toBe("btn_3");
    expect(matchFallbackButton(sampleButtons, "9")).toBeNull();
  });

  it("formats numbered menu and detects livechat buttons from bot message", () => {
    const text = formatWhatsappNumberedMenu("Selamat datang!", sampleButtons);
    expect(text).toContain("1. Katalog Produk");
    expect(text).toContain("2. Hubungi Operator");
    const detected = detectLivechatButtonsForBotMessage(text, sampleButtons);
    expect(detected).toEqual([
      { id: "btn_1", label: "Katalog Produk" },
      { id: "btn_2", label: "Hubungi Operator" },
      { id: "btn_3", label: "Buka Website" },
    ]);
  });

  it("builds action reply text including URL for open_url", () => {
    expect(buildButtonActionReplyText(sampleButtons[2])).toContain("https://example.com/promo");
  });
});
