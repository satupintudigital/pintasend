import { describe, expect, it } from "vitest";
import {
  displayPhoneFromChatId,
  extractPhoneCusFromWebhookData,
  isLidJid,
  phoneToCusJid,
} from "./whatsappJid";

describe("whatsappJid", () => {
  it("detects @lid JIDs case-insensitively", () => {
    expect(isLidJid("157514385604839@lid")).toBe(true);
    expect(isLidJid("157514385604839@LID")).toBe(true);
    expect(isLidJid("6282221692309@c.us")).toBe(false);
    expect(isLidJid(null)).toBe(false);
  });

  it("normalizes valid phone strings and JIDs to @c.us", () => {
    expect(phoneToCusJid("6282221692309")).toBe("6282221692309@c.us");
    expect(phoneToCusJid("+62 822-2169-2309")).toBe("6282221692309@c.us");
    expect(phoneToCusJid("6282221692309@s.whatsapp.net")).toBe("6282221692309@c.us");
    expect(phoneToCusJid("6282221692309:4@s.whatsapp.net")).toBe("6282221692309@c.us");
    expect(phoneToCusJid("157514385604839@lid")).toBeNull();
    expect(phoneToCusJid("120363000000@g.us")).toBeNull();
    expect(phoneToCusJid("08123456789")).toBeNull();
    expect(phoneToCusJid("12345")).toBeNull();
  });

  it("extracts phone JID from alternate webhook fields", () => {
    expect(
      extractPhoneCusFromWebhookData({
        chatId: "157514385604839@lid",
        remoteJidAlt: "6282221692309@s.whatsapp.net",
      }),
    ).toBe("6282221692309@c.us");
    expect(
      extractPhoneCusFromWebhookData({
        chatId: "157514385604839@lid",
        contact: { number: "6282221692309" },
      }),
    ).toBe("6282221692309@c.us");
    expect(
      extractPhoneCusFromWebhookData({
        chatId: "157514385604839@lid",
        from: "157514385604839@lid",
      }),
    ).toBeNull();
  });

  it("formats display phone and hides @lid identifiers", () => {
    expect(displayPhoneFromChatId("6282221692309@c.us")).toBe("6282221692309");
    expect(displayPhoneFromChatId("6282221692309@s.whatsapp.net")).toBe("6282221692309");
    expect(displayPhoneFromChatId("157514385604839@lid")).toBe("");
    expect(displayPhoneFromChatId("120363123456@g.us")).toBe("");
    expect(displayPhoneFromChatId(null)).toBe("");
  });
});
