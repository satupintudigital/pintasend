// Kontak resmi SatuPintuDigital / PintaSend (dipakai untuk konsultasi paket Enterprise).
export const CONTACT_WHATSAPP = "6281776753715";

export function whatsappContactUrl(message: string): string {
  return `https://wa.me/${CONTACT_WHATSAPP}?text=${encodeURIComponent(message)}`;
}
