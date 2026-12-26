/**
 * Helper murni untuk membedakan JID WhatsApp biasa (@c.us / @s.whatsapp.net)
 * dari privacy ID (@lid) serta menormalisasi nomor telepon hasil resolve.
 */

export function isLidJid(jid: string | null | undefined): boolean {
  return typeof jid === "string" && /@lid$/i.test(jid.trim());
}

/**
 * Konversi string nomor telepon / JID non-LID menjadi `<digits>@c.us`.
 * Mengembalikan `null` bila kosong, masih `@lid`, `@g.us`, atau panjang digit
 * tidak masuk akal untuk nomor telepon internasional.
 */
export function phoneToCusJid(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/@(lid|g\.us|broadcast|newsletter)$/i.test(trimmed)) return null;

  const base = trimmed.includes("@") ? trimmed.split("@")[0] : trimmed;
  // Strip device suffix (mis. "6281234567890:12") bila ada.
  const withoutDevice = base.split(":")[0];
  const digits = withoutDevice.replace(/\D/g, "");
  if (digits.length < 7 || digits.length > 15) return null;
  if (digits.startsWith("0")) return null;
  return `${digits}@c.us`;
}

/**
 * Cari nomor telepon asli di field alternatif payload webhook OpenWA/Baileys
 * (0 API call jika gateway sudah menyertakannya di event masuk).
 */
export function extractPhoneCusFromWebhookData(data: Record<string, unknown>): string | null {
  const contactObj =
    data.contact && typeof data.contact === "object"
      ? (data.contact as Record<string, unknown>)
      : {};
  const candidates: unknown[] = [
    data.remoteJidAlt,
    data.senderPn,
    data.participantPn,
    data.phone,
    data.senderPhone,
    contactObj.number,
    contactObj.phone,
    contactObj.phoneNumber,
    contactObj.id,
    data.from,
    data.chatId,
  ];
  for (const c of candidates) {
    const cus = phoneToCusJid(c);
    if (cus) return cus;
  }
  return null;
}

/**
 * Ambil digit nomor telepon untuk ditampilkan di UI atau link `wa.me/<digits>`.
 * Mengembalikan `""` bila `chatId` adalah `@lid` / grup / kosong.
 */
export function displayPhoneFromChatId(chatId: string | null | undefined): string {
  if (!chatId) return "";
  const trimmed = chatId.trim();
  if (isLidJid(trimmed) || /@(g\.us|broadcast|newsletter)$/i.test(trimmed)) return "";
  const base = trimmed.replace(/@(c\.us|s\.whatsapp\.net)$/i, "").split(":")[0];
  return /^\d{7,15}$/.test(base) ? base : "";
}
