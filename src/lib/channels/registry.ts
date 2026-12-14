import type { ChannelAdapter } from "./adapter";
import { whatsappBaileysAdapter } from "./whatsappBaileys";

const adapters = new Map<string, ChannelAdapter>([[whatsappBaileysAdapter.type, whatsappBaileysAdapter]]);

/** Mendaftarkan implementasi `ChannelAdapter` baru ke registry runtime. */
export function registerChannelAdapter(adapter: ChannelAdapter): void {
  adapters.set(adapter.type, adapter);
}

/** Mengambil `ChannelAdapter` berdasarkan `type`, atau `null` bila belum terdaftar. */
export function getChannelAdapter(type: string): ChannelAdapter | null {
  return adapters.get(type) ?? null;
}
