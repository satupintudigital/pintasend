const TEST_FALLBACK_KEY_HEX =
  "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

const CIPHER_VERSION = "v1";
const IV_LENGTH_BYTES = 12;

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function hexToBytes(hex: string): Uint8Array {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < hex.length; i += 2) {
    bytes[i / 2] = parseInt(hex.slice(i, i + 2), 16);
  }
  return bytes;
}

function resolveKeyBytes(): Uint8Array {
  const raw = process.env.CONNECTOR_ENCRYPTION_KEY?.trim();
  if (!raw) {
    if (process.env.NODE_ENV === "test") {
      return hexToBytes(TEST_FALLBACK_KEY_HEX);
    }
    throw new Error("CONNECTOR_ENCRYPTION_KEY is not configured");
  }

  if (/^[0-9a-fA-F]{64}$/.test(raw)) {
    return hexToBytes(raw);
  }

  const decoded = base64ToBytes(raw);
  if (decoded.byteLength === 32) {
    return decoded;
  }

  throw new Error(
    "CONNECTOR_ENCRYPTION_KEY must be a 32-byte hex (64 chars) or base64 string",
  );
}

async function importAesKey(usage: KeyUsage): Promise<CryptoKey> {
  const keyBytes = resolveKeyBytes();
  return crypto.subtle.importKey(
    "raw",
    keyBytes.buffer.slice(
      keyBytes.byteOffset,
      keyBytes.byteOffset + keyBytes.byteLength,
    ) as ArrayBuffer,
    { name: "AES-GCM", length: 256 },
    false,
    [usage],
  );
}

/**
 * Encrypts a secret string using Web Crypto AES-256-GCM with a random 12-byte IV.
 * Output format: `v1:<iv_b64>:<ct_b64>`.
 */
export async function encryptSecret(plaintext: string): Promise<string> {
  if (typeof plaintext !== "string" || plaintext.length === 0) {
    throw new Error("Cannot encrypt empty secret");
  }
  const key = await importAesKey("encrypt");
  const iv = crypto.getRandomValues(new Uint8Array(IV_LENGTH_BYTES));
  const encoded = new TextEncoder().encode(plaintext);
  const cipherBuffer = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    encoded,
  );
  const ctBytes = new Uint8Array(cipherBuffer);
  return `${CIPHER_VERSION}:${bytesToBase64(iv)}:${bytesToBase64(ctBytes)}`;
}

/**
 * Decrypts a secret produced by `encryptSecret` (`v1:<iv_b64>:<ct_b64>`).
 */
export async function decryptSecret(ciphertext: string): Promise<string> {
  if (typeof ciphertext !== "string" || !ciphertext) {
    throw new Error("Cannot decrypt empty ciphertext");
  }
  const parts = ciphertext.split(":");
  if (parts.length !== 3 || parts[0] !== CIPHER_VERSION) {
    throw new Error("Unsupported ciphertext format");
  }
  const iv = base64ToBytes(parts[1]);
  const ct = base64ToBytes(parts[2]);
  if (iv.byteLength !== IV_LENGTH_BYTES) {
    throw new Error("Invalid IV length in ciphertext");
  }
  const key = await importAesKey("decrypt");
  const plainBuffer = await crypto.subtle.decrypt(
    {
      name: "AES-GCM",
      iv: iv.buffer.slice(iv.byteOffset, iv.byteOffset + iv.byteLength) as ArrayBuffer,
    },
    key,
    ct.buffer.slice(ct.byteOffset, ct.byteOffset + ct.byteLength) as ArrayBuffer,
  );
  return new TextDecoder().decode(plainBuffer);
}

/**
 * Builds a non-sensitive display prefix for an API key (e.g. `nnk_live_ab12...`).
 */
export function buildApiKeyPrefix(apiKey: string): string {
  const trimmed = apiKey.trim();
  if (trimmed.length <= 12) return `${trimmed.slice(0, 4)}...`;
  return `${trimmed.slice(0, 12)}...`;
}
