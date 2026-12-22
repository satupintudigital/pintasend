// UUID v7 generator untuk script Node ESM (prisma/*.mjs).
// Sama dengan src/lib/uuidv7.ts: 48-bit timestamp ms + version 7 + variant 10xx + 62-bit acak.
let _getRandomValues;

if (typeof crypto !== "undefined" && crypto.getRandomValues) {
  _getRandomValues = (buf) => crypto.getRandomValues(buf);
} else {
  _getRandomValues = (buf) => {
    for (let i = 0; i < buf.length; i++) {
      buf[i] = Math.floor(Math.random() * 256);
    }
  };
}

export function uuidv7FromTimestamp(inputMs) {
  const bytes = new Uint8Array(16);
  _getRandomValues(bytes);

  const ms = Number.isFinite(inputMs) && inputMs >= 0 ? Math.floor(inputMs) : Date.now();
  bytes[0] = Math.floor(ms / 2 ** 40) % 256;
  bytes[1] = Math.floor(ms / 2 ** 32) % 256;
  bytes[2] = Math.floor(ms / 2 ** 24) % 256;
  bytes[3] = Math.floor(ms / 2 ** 16) % 256;
  bytes[4] = Math.floor(ms / 2 ** 8) % 256;
  bytes[5] = ms % 256;

  bytes[6] = (bytes[6] & 0x0f) | 0x70;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;

  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0"));
  return [
    hex[0], hex[1], hex[2], hex[3], "-",
    hex[4], hex[5], "-",
    hex[6], hex[7], "-",
    hex[8], hex[9], "-",
    hex[10], hex[11], hex[12], hex[13], hex[14], hex[15],
  ].join("");
}

export function uuidv7() {
  return uuidv7FromTimestamp(Date.now());
}
