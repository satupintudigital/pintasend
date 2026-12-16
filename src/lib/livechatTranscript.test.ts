import { describe, expect, it } from "vitest";
import { buildLivechatTranscriptHtml } from "./livechatTranscript";

describe("buildLivechatTranscriptHtml", () => {
  it("escapes HTML and renders visitor and bot messages", () => {
    const html = buildLivechatTranscriptHtml({
      title: "PintaSend Demo Chat",
      visitorName: "Budi <script>",
      messages: [
        {
          direction: "incoming",
          senderType: "contact",
          body: "Halo <b>admin</b>",
          createdAt: "2026-12-16T00:00:00.000Z",
        },
        {
          direction: "outgoing",
          senderType: "bot",
          body: "Halo! Ada yang bisa dibantu?",
          createdAt: "2026-12-16T00:00:05.000Z",
        },
      ],
    });
    expect(html).toContain("PintaSend Demo Chat");
    expect(html).toContain("Budi &lt;script&gt;");
    expect(html).toContain("Halo &lt;b&gt;admin&lt;/b&gt;");
    expect(html).toContain("Auto-Reply Bot");
    expect(html).not.toContain("<script>");
  });
});
