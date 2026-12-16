import { describe, expect, it } from "vitest";
import { parseChatBlocks, parseChatInline } from "./chatFormat";

describe("chatFormat", () => {
  it("parses numbered lists and bold markdown cleanly", () => {
    const sample = [
      "PintaSend memiliki berbagai fitur:",
      "1. **Omnichannel & Multi-Agent Inbox**: Menyatukan WhatsApp dan Livechat.",
      "2. **Auto-Reply AI**: Menjawab otomatis.",
      "",
      "Ada fitur tertentu yang ingin diketahui?",
    ].join("\n");

    const blocks = parseChatBlocks(sample);
    expect(blocks).toHaveLength(3);
    expect(blocks[0]).toEqual({ type: "p", text: "PintaSend memiliki berbagai fitur:" });
    expect(blocks[1]).toEqual({
      type: "ol",
      items: [
        "**Omnichannel & Multi-Agent Inbox**: Menyatukan WhatsApp dan Livechat.",
        "**Auto-Reply AI**: Menjawab otomatis.",
      ],
    });
    expect(blocks[2]).toEqual({ type: "p", text: "Ada fitur tertentu yang ingin diketahui?" });

    const inline = parseChatInline(blocks[1].type === "ol" ? blocks[1].items[0] : "");
    expect(inline).toEqual([
      { type: "bold", text: "Omnichannel & Multi-Agent Inbox" },
      { type: "text", text: ": Menyatukan WhatsApp dan Livechat." },
    ]);
  });

  it("parses bullet lists, italic, inline code, and URLs", () => {
    const blocks = parseChatBlocks("- Cek `API` di https://pintasend.satupintudigital.co.id.");
    expect(blocks).toEqual([
      { type: "ul", items: ["Cek `API` di https://pintasend.satupintudigital.co.id."] },
    ]);
    const inline = parseChatInline("Cek `API` di https://pintasend.satupintudigital.co.id.");
    expect(inline).toEqual([
      { type: "text", text: "Cek " },
      { type: "code", text: "API" },
      { type: "text", text: " di " },
      {
        type: "link",
        text: "https://pintasend.satupintudigital.co.id",
        href: "https://pintasend.satupintudigital.co.id",
      },
      { type: "text", text: "." },
    ]);
  });
});
