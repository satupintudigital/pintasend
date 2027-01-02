import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildVapidAuthHeader,
  encryptWebPushPayload,
  isWebPushConfigured,
  sendWebPushNotification,
} from "./webPush";

function b64UrlEncode(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function b64UrlDecode(str: string): Uint8Array {
  const padded = str.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(str.length / 4) * 4, "=");
  const binary = atob(padded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

async function generateVapidKeys() {
  const kp = await crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["sign", "verify"],
  );
  const pubRaw = new Uint8Array(await crypto.subtle.exportKey("raw", kp.publicKey));
  const jwk = await crypto.subtle.exportKey("jwk", kp.privateKey);
  if (!jwk.d) throw new Error("Missing private key d");
  return {
    publicKey: b64UrlEncode(pubRaw),
    privateKey: jwk.d,
    publicKeyCrypto: kp.publicKey,
    pubRaw,
  };
}

async function generateSubscriberKeys() {
  const kp = await crypto.subtle.generateKey(
    { name: "ECDH", namedCurve: "P-256" },
    true,
    ["deriveBits"],
  );
  const pubRaw = new Uint8Array(await crypto.subtle.exportKey("raw", kp.publicKey));
  const authSecret = crypto.getRandomValues(new Uint8Array(16));
  return {
    p256dh: b64UrlEncode(pubRaw),
    auth: b64UrlEncode(authSecret),
    pubRaw,
    authSecret,
    privateKey: kp.privateKey,
  };
}

async function hkdfExtractAndExpand(
  salt: Uint8Array,
  ikm: Uint8Array,
  info: Uint8Array,
  length: number,
): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    "raw",
    toArrayBuffer(ikm),
    { name: "HKDF" },
    false,
    ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: toArrayBuffer(salt),
      info: toArrayBuffer(info),
    },
    key,
    length * 8,
  );
  return new Uint8Array(bits);
}

async function decryptRfc8291Aes128Gcm(
  encrypted: Uint8Array,
  uaPublicRaw: Uint8Array,
  uaPrivateKey: CryptoKey,
  authSecret: Uint8Array,
): Promise<string> {
  const salt = encrypted.slice(0, 16);
  const asPublicRaw = encrypted.slice(21, 86);
  const ciphertext = encrypted.slice(86);

  const asPublicKey = await crypto.subtle.importKey(
    "raw",
    toArrayBuffer(asPublicRaw),
    { name: "ECDH", namedCurve: "P-256" },
    false,
    [],
  );
  const sharedSecret = new Uint8Array(
    await crypto.subtle.deriveBits({ name: "ECDH", public: asPublicKey }, uaPrivateKey, 256),
  );

  const infoPrefix = new TextEncoder().encode("WebPush: info\0");
  const keyInfo = new Uint8Array(infoPrefix.length + uaPublicRaw.length + asPublicRaw.length);
  keyInfo.set(infoPrefix, 0);
  keyInfo.set(uaPublicRaw, infoPrefix.length);
  keyInfo.set(asPublicRaw, infoPrefix.length + uaPublicRaw.length);

  const ikm = await hkdfExtractAndExpand(authSecret, sharedSecret, keyInfo, 32);
  const cekInfo = new TextEncoder().encode("Content-Encoding: aes128gcm\0");
  const nonceInfo = new TextEncoder().encode("Content-Encoding: nonce\0");
  const cek = await hkdfExtractAndExpand(salt, ikm, cekInfo, 16);
  const nonce = await hkdfExtractAndExpand(salt, ikm, nonceInfo, 12);

  const aesKey = await crypto.subtle.importKey(
    "raw",
    toArrayBuffer(cek),
    { name: "AES-GCM" },
    false,
    ["decrypt"],
  );
  const plainBuf = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: toArrayBuffer(nonce), tagLength: 128 },
    aesKey,
    toArrayBuffer(ciphertext),
  );
  const padded = new Uint8Array(plainBuf);
  let end = padded.length - 1;
  while (end >= 0 && padded[end] === 0) end--;
  expect(padded[end]).toBe(0x02);
  return new TextDecoder().decode(padded.slice(0, end));
}

describe("webPush (pure WebCrypto)", () => {
  const origPub = process.env.VAPID_PUBLIC_KEY;
  const origPriv = process.env.VAPID_PRIVATE_KEY;

  afterEach(() => {
    if (origPub === undefined) delete process.env.VAPID_PUBLIC_KEY;
    else process.env.VAPID_PUBLIC_KEY = origPub;
    if (origPriv === undefined) delete process.env.VAPID_PRIVATE_KEY;
    else process.env.VAPID_PRIVATE_KEY = origPriv;
    vi.restoreAllMocks();
  });

  it("returns false for isWebPushConfigured when env is empty and skips send", async () => {
    delete process.env.VAPID_PUBLIC_KEY;
    delete process.env.VAPID_PRIVATE_KEY;

    expect(isWebPushConfigured()).toBe(false);
    expect(isWebPushConfigured({ publicKey: "only-pub" })).toBe(false);
    expect(isWebPushConfigured({ privateKey: "only-priv" })).toBe(false);
    expect(isWebPushConfigured({ publicKey: "pub", privateKey: "priv" })).toBe(true);

    const fetchMock = vi.fn();
    const res = await sendWebPushNotification(
      {
        endpoint: "https://fcm.googleapis.com/fcm/send/abc",
        p256dh: "dGVzdA",
        auth: "dGVzdA",
      },
      {
        title: "Test",
        body: "Body",
        tag: "tag-1",
        url: "/inbox?conv=1",
      },
      { fetchImpl: fetchMock as unknown as typeof fetch },
    );

    expect(res).toEqual({ ok: false, status: 0, gone: false, skipped: true });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("builds a valid ES256 VAPID Authorization header verifiable with public key", async () => {
    const vapid = await generateVapidKeys();
    const endpoint = "https://fcm.googleapis.com/fcm/send/sub-123";
    const nowSec = 1700000000;

    const header = await buildVapidAuthHeader(endpoint, {
      publicKey: vapid.publicKey,
      privateKey: vapid.privateKey,
      subject: "mailto:support@pintasend.id",
      nowSec,
    });

    expect(header.startsWith("vapid t=")).toBe(true);
    expect(header).toContain(`, k=${vapid.publicKey}`);

    const token = header.slice("vapid t=".length, header.indexOf(", k="));
    const parts = token.split(".");
    expect(parts).toHaveLength(3);

    const decodedHeader = JSON.parse(new TextDecoder().decode(b64UrlDecode(parts[0])));
    expect(decodedHeader).toEqual({ typ: "JWT", alg: "ES256" });

    const decodedPayload = JSON.parse(new TextDecoder().decode(b64UrlDecode(parts[1])));
    expect(decodedPayload.aud).toBe("https://fcm.googleapis.com");
    expect(decodedPayload.sub).toBe("mailto:support@pintasend.id");
    expect(decodedPayload.exp).toBe(nowSec + 12 * 60 * 60);

    const signingInput = new TextEncoder().encode(`${parts[0]}.${parts[1]}`);
    const signature = b64UrlDecode(parts[2]);
    expect(signature.byteLength).toBe(64);

    const verified = await crypto.subtle.verify(
      { name: "ECDSA", hash: "SHA-256" },
      vapid.publicKeyCrypto,
      toArrayBuffer(signature),
      toArrayBuffer(signingInput),
    );
    expect(verified).toBe(true);
  });

  it("encrypts payload using valid RFC 8291 aes128gcm framing and decrypts cleanly", async () => {
    const sub = await generateSubscriberKeys();
    const payloadJson = JSON.stringify({
      title: "User menunggu balasan operator",
      body: "Budi: Tanya ongkir",
      tag: "waiting-c1",
      url: "/inbox?conv=c1",
    });

    const encrypted = await encryptWebPushPayload(payloadJson, {
      p256dh: sub.p256dh,
      auth: sub.auth,
    });

    expect(encrypted.byteLength).toBeGreaterThan(86);
    const view = new DataView(encrypted.buffer, encrypted.byteOffset, encrypted.byteLength);
    expect(view.getUint32(16, false)).toBe(4096);
    expect(encrypted[20]).toBe(65);
    expect(encrypted[21]).toBe(0x04);

    const decrypted = await decryptRfc8291Aes128Gcm(
      encrypted,
      sub.pubRaw,
      sub.privateKey,
      sub.authSecret,
    );
    expect(decrypted).toBe(payloadJson);
  });

  it("sends web push notification and classifies 201, 410, and 404 properly", async () => {
    const vapid = await generateVapidKeys();
    const sub = await generateSubscriberKeys();
    const endpoint = "https://updates.push.services.mozilla.com/wpush/v2/test";
    const payload = {
      title: "User menunggu balasan operator",
      body: "Siti: Mau pesan",
      tag: "waiting-c2",
      url: "/inbox?conv=c2",
    };

    const fetch201 = vi.fn().mockResolvedValue(new Response(null, { status: 201 }));
    const res201 = await sendWebPushNotification(
      { endpoint, p256dh: sub.p256dh, auth: sub.auth },
      payload,
      {
        publicKey: vapid.publicKey,
        privateKey: vapid.privateKey,
        subject: "mailto:support@pintasend.id",
        fetchImpl: fetch201 as unknown as typeof fetch,
      },
    );
    expect(res201).toEqual({ ok: true, status: 201, gone: false });
    expect(fetch201).toHaveBeenCalledTimes(1);
    const [calledUrl, init] = fetch201.mock.calls[0];
    expect(calledUrl).toBe(endpoint);
    expect(init.method).toBe("POST");
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization.startsWith("vapid t=")).toBe(true);
    expect(headers["Content-Encoding"]).toBe("aes128gcm");
    expect(headers["Content-Type"]).toBe("application/octet-stream");
    expect(headers.TTL).toBe("60");
    expect(init.body).toBeInstanceOf(Uint8Array);

    const fetch410 = vi.fn().mockResolvedValue(new Response(null, { status: 410 }));
    const res410 = await sendWebPushNotification(
      { endpoint, p256dh: sub.p256dh, auth: sub.auth },
      payload,
      {
        publicKey: vapid.publicKey,
        privateKey: vapid.privateKey,
        fetchImpl: fetch410 as unknown as typeof fetch,
      },
    );
    expect(res410).toEqual({ ok: false, status: 410, gone: true });

    const fetch404 = vi.fn().mockResolvedValue(new Response(null, { status: 404 }));
    const res404 = await sendWebPushNotification(
      { endpoint, p256dh: sub.p256dh, auth: sub.auth },
      payload,
      {
        publicKey: vapid.publicKey,
        privateKey: vapid.privateKey,
        fetchImpl: fetch404 as unknown as typeof fetch,
      },
    );
    expect(res404).toEqual({ ok: false, status: 404, gone: true });
  });
});
