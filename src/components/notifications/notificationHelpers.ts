export interface WaitingQueueItem {
  conversationId: string;
  contactName: string | null;
  channelType: string;
  waitingSince: string | null;
  lastMessagePreview: string | null;
  intent: string | null;
}

/**
 * Memformat angka badge antrian menunggu operator.
 * 0 atau negatif => string kosong, > 99 => "99+".
 */
export function formatBadgeCount(count: number): string {
  if (!Number.isFinite(count) || count <= 0) return "";
  const rounded = Math.floor(count);
  if (rounded <= 0) return "";
  return rounded > 99 ? "99+" : String(rounded);
}

/**
 * Menambahkan, memperbarui, atau menghapus prefix `(N) ` pada judul tab browser.
 */
export function formatTitleWithWaitingCount(title: string, count: number): string {
  const baseTitle = title.replace(/^\(\d+\+?\)\s*/, "");
  if (!Number.isFinite(count) || count <= 0) return baseTitle;
  const rounded = Math.floor(count);
  if (rounded <= 0) return baseTitle;
  return `(${rounded}) ${baseTitle}`;
}

/**
 * Mengonversi VAPID public key (base64url) menjadi Uint8Array<ArrayBuffer>
 * yang kompatibel dengan `pushManager.subscribe({ applicationServerKey })` di TypeScript 5.x.
 */
export function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}
