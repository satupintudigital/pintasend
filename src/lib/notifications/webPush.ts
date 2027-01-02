import { getOptionalBinding } from "@/lib/cf";

export interface PushSubscriptionKeys {
  endpoint: string;
  p256dh: string;
  auth: string;
}

export interface WebPushPayload {
  title: string;
  body: string;
  tag: string;
  url: string;
}

export interface VapidConfig {
  publicKey: string;
  privateKey: string;
  subject: string;
}

export interface WebPushSendResult {
  ok: boolean;
  status: number;
  gone: boolean;
  skipped?: boolean;
}

const DEFAULT_VAPID_SUBJECT = "mailto:support@pintasend.id";
const VAPID_TTL_SEC = 12 * 60 * 60;
const PUSH_TTL_HEADER = "60";
const RECORD_SIZE = 4096;
const P256_PUBLIC_KEY_LEN = 65;

const textEncoder = new TextEncoder();

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(new ArrayBuffer(bytes.byteLength));
  copy.set(bytes);
  return copy.buffer;
}

function concatBytes(...parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  let total = 0;
  for (const part of parts) total += part.byteLength;
  const out = new Uint8Array(new ArrayBuffer(total));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.byteLength;
  }
  return out;
}

export function base64UrlEncode(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

export function base64UrlDecode(input: string): Uint8Array<ArrayBuffer> {
  const normalized = input.replace(/-/g, "+").replace(/_/g, "/");
  const padLen = (4 - (normalized.length % 4)) % 4;
  const padded = normalized + "=".repeat(padLen);
  const binary = atob(padded);
  const out = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export function isWebPushConfigured(env?: {
  publicKey?: string;
  privateKey?: string;
}): boolean {
  const publicKey = (env?.publicKey ?? process.env.VAPID_PUBLIC_KEY ?? "").trim();
  const privateKey = (env?.privateKey ?? process.env.VAPID_PRIVATE_KEY ?? "").trim();
  return Boolean(publicKey && privateKey);
}

export async function readVapidConfig(overrides?: {
  publicKey?: string;
  privateKey?: string;
  subject?: string;
}): Promise<VapidConfig | null> {
  const publicKey = (
    overrides?.publicKey ??
    process.env.VAPID_PUBLIC_KEY ??
    (await getOptionalBinding<string>("VAPID_PUBLIC_KEY")) ??
    ""
  ).trim();

  const privateKey = (
    overrides?.privateKey ??
    process.env.VAPID_PRIVATE_KEY ??
    (await getOptionalBinding<string>("VAPID_PRIVATE_KEY")) ??
    ""
  ).trim();

  if (!publicKey || !privateKey) {
    return null;
  }

  const subject =
    (
      overrides?.subject ??
      process.env.VAPID_SUBJECT ??
      (await getOptionalBinding<string>("VAPID_SUBJECT")) ??
      ""
    ).trim() || DEFAULT_VAPID_SUBJECT;

  return { publicKey, privateKey, subject };
}

async function importVapidPrivateKey(
  publicKeyB64Url: string,
  privateKeyB64Url: string,
): Promise<CryptoKey> {
  const pubBytes = base64UrlDecode(publicKeyB64Url);
  if (pubBytes.byteLength !== P256_PUBLIC_KEY_LEN || pubBytes[0] !== 0x04) {
    throw new Error("VAPID_PUBLIC_KEY harus berupa P-256 uncompressed 65-byte base64url");
  }
  const privBytes = base64UrlDecode(privateKeyB64Url);
  if (privBytes.byteLength !== 32) {
    throw new Error("VAPID_PRIVATE_KEY harus berupa P-256 raw 32-byte base64url");
  }

  const jwk: JsonWebKey = {
    kty: "EC",
    crv: "P-256",
    x: base64UrlEncode(pubBytes.slice(1, 33)),
    y: base64UrlEncode(pubBytes.slice(33, 65)),
    d: base64UrlEncode(privBytes),
    ext: true,
  };

  return crypto.subtle.importKey(
    "jwk",
    jwk,
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"],
  );
}

export async function buildVapidAuthHeader(
  endpoint: string,
  opts: {
    publicKey: string;
    privateKey: string;
    subject: string;
    nowSec?: number;
  },
): Promise<string> {
  const audience = new URL(endpoint).origin;
  const nowSec = opts.nowSec ?? Math.floor(Date.now() / 1000);
  const exp = nowSec + VAPID_TTL_SEC;

  const headerSegment = base64UrlEncode(
    textEncoder.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })),
  );
  const payloadSegment = base64UrlEncode(
    textEncoder.encode(
      JSON.stringify({
        aud: audience,
        exp,
        sub: opts.subject,
      }),
    ),
  );

  const signingInput = `${headerSegment}.${payloadSegment}`;
  const signingKey = await importVapidPrivateKey(opts.publicKey, opts.privateKey);
  const signatureBuffer = await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    signingKey,
    toArrayBuffer(textEncoder.encode(signingInput)),
  );
  const signatureSegment = base64UrlEncode(new Uint8Array(signatureBuffer));

  return `vapid t=${signingInput}.${signatureSegment}, k=${opts.publicKey}`;
}

async function hmacSha256(keyBytes: Uint8Array, data: Uint8Array): Promise<Uint8Array<ArrayBuffer>> {
  const hmacKey = await crypto.subtle.importKey(
    "raw",
    toArrayBuffer(keyBytes),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const mac = await crypto.subtle.sign("HMAC", hmacKey, toArrayBuffer(data));
  const out = new Uint8Array(new ArrayBuffer(mac.byteLength));
  out.set(new Uint8Array(mac));
  return out;
}

async function hkdfExtract(
  salt: Uint8Array,
  ikm: Uint8Array,
): Promise<Uint8Array<ArrayBuffer>> {
  return hmacSha256(salt, ikm);
}

async function hkdfExpandSingleBlock(
  prk: Uint8Array,
  info: Uint8Array,
  length: number,
): Promise<Uint8Array<ArrayBuffer>> {
  if (length > 32) {
    throw new Error("HKDF expand single-block hanya mendukung length <= 32");
  }
  const block = await hmacSha256(prk, concatBytes(info, new Uint8Array([0x01])));
  const out = new Uint8Array(new ArrayBuffer(length));
  out.set(block.subarray(0, length));
  return out;
}

export async function encryptWebPushPayload(
  payloadJson: string,
  sub: { p256dh: string; auth: string },
): Promise<Uint8Array<ArrayBuffer>> {
  const uaPublicBytes = base64UrlDecode(sub.p256dh);
  if (uaPublicBytes.byteLength !== P256_PUBLIC_KEY_LEN || uaPublicBytes[0] !== 0x04) {
    throw new Error("Kunci p256dh subscriber tidak valid");
  }
  const authSecret = base64UrlDecode(sub.auth);
  if (authSecret.byteLength !== 16) {
    throw new Error("Secret auth subscriber harus 16 byte");
  }

  const uaPublicKey = await crypto.subtle.importKey(
    "raw",
    toArrayBuffer(uaPublicBytes),
    { name: "ECDH", namedCurve: "P-256" },
    false,
    [],
  );

  const asKeyPair = await crypto.subtle.generateKey(
    { name: "ECDH", namedCurve: "P-256" },
    true,
    ["deriveBits"],
  );
  const asPublicRaw = new Uint8Array(
    await crypto.subtle.exportKey("raw", asKeyPair.publicKey),
  );
  if (asPublicRaw.byteLength !== P256_PUBLIC_KEY_LEN) {
    throw new Error("Gagal mengekspor public key ephemeral P-256");
  }

  const ecdhBits = await crypto.subtle.deriveBits(
    { name: "ECDH", public: uaPublicKey },
    asKeyPair.privateKey,
    256,
  );
  const ecdhSecret = new Uint8Array(ecdhBits);

  const salt = new Uint8Array(new ArrayBuffer(16));
  crypto.getRandomValues(salt);

  const prkKey = await hkdfExtract(authSecret, ecdhSecret);
  const keyInfo = concatBytes(
    textEncoder.encode("WebPush: info\0"),
    uaPublicBytes,
    asPublicRaw,
  );
  const ikm = await hkdfExpandSingleBlock(prkKey, keyInfo, 32);

  const prk = await hkdfExtract(salt, ikm);
  const cek = await hkdfExpandSingleBlock(
    prk,
    textEncoder.encode("Content-Encoding: aes128gcm\0"),
    16,
  );
  const nonce = await hkdfExpandSingleBlock(
    prk,
    textEncoder.encode("Content-Encoding: nonce\0"),
    12,
  );

  const paddedPlaintext = concatBytes(
    textEncoder.encode(payloadJson),
    new Uint8Array([0x02]),
  );

  const aesKey = await crypto.subtle.importKey(
    "raw",
    toArrayBuffer(cek),
    { name: "AES-GCM" },
    false,
    ["encrypt"],
  );
  const ciphertextBuffer = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: toArrayBuffer(nonce), tagLength: 128 },
    aesKey,
    toArrayBuffer(paddedPlaintext),
  );
  const ciphertext = new Uint8Array(ciphertextBuffer);

  const header = new Uint8Array(new ArrayBuffer(16 + 4 + 1 + P256_PUBLIC_KEY_LEN));
  header.set(salt, 0);
  const headerView = new DataView(header.buffer);
  headerView.setUint32(16, RECORD_SIZE, false);
  header[20] = P256_PUBLIC_KEY_LEN;
  header.set(asPublicRaw, 21);

  return concatBytes(header, ciphertext);
}

export async function sendWebPushNotification(
  sub: PushSubscriptionKeys,
  payload: WebPushPayload,
  opts?: {
    publicKey?: string;
    privateKey?: string;
    subject?: string;
    fetchImpl?: typeof fetch;
  },
): Promise<WebPushSendResult> {
  const config = await readVapidConfig({
    publicKey: opts?.publicKey,
    privateKey: opts?.privateKey,
    subject: opts?.subject,
  });

  if (!config) {
    return { ok: false, status: 0, gone: false, skipped: true };
  }

  const [authorization, body] = await Promise.all([
    buildVapidAuthHeader(sub.endpoint, config),
    encryptWebPushPayload(JSON.stringify(payload), {
      p256dh: sub.p256dh,
      auth: sub.auth,
    }),
  ]);

  const fetchFn = opts?.fetchImpl ?? fetch;
  const res = await fetchFn(sub.endpoint, {
    method: "POST",
    headers: {
      Authorization: authorization,
      "Content-Encoding": "aes128gcm",
      "Content-Type": "application/octet-stream",
      TTL: PUSH_TTL_HEADER,
    },
    body,
  });

  return {
    ok: res.ok,
    status: res.status,
    gone: res.status === 404 || res.status === 410,
  };
}
