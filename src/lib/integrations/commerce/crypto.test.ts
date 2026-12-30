import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildApiKeyPrefix, decryptSecret, encryptSecret } from "./crypto";

describe("commerce crypto helper", () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv };
    delete process.env.CONNECTOR_ENCRYPTION_KEY;
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    process.env = originalEnv;
  });

  it("encrypts and decrypts a secret using the test fallback when NODE_ENV=test", async () => {
    vi.stubEnv("NODE_ENV", "test");
    const secret = "nnk_live_super_secret_token_123456";
    const cipher = await encryptSecret(secret);

    expect(cipher.startsWith("v1:")).toBe(true);
    expect(cipher.split(":")).toHaveLength(3);
    expect(cipher).not.toContain(secret);

    const decrypted = await decryptSecret(cipher);
    expect(decrypted).toBe(secret);
  });

  it("supports both 32-byte hex and 32-byte base64 CONNECTOR_ENCRYPTION_KEY", async () => {
    const secret = "sk_commerce_roundtrip_test";

    process.env.CONNECTOR_ENCRYPTION_KEY =
      "abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789";
    const hexCipher = await encryptSecret(secret);
    expect(await decryptSecret(hexCipher)).toBe(secret);

    const rawBytes = new Uint8Array(32);
    for (let i = 0; i < 32; i += 1) rawBytes[i] = i + 1;
    process.env.CONNECTOR_ENCRYPTION_KEY = btoa(String.fromCharCode(...rawBytes));
    const b64Cipher = await encryptSecret(secret);
    expect(await decryptSecret(b64Cipher)).toBe(secret);
  });

  it("produces unique ciphertexts for the same plaintext (random IV)", async () => {
    vi.stubEnv("NODE_ENV", "test");
    const a = await encryptSecret("same-value");
    const b = await encryptSecret("same-value");
    expect(a).not.toBe(b);
    expect(await decryptSecret(a)).toBe("same-value");
    expect(await decryptSecret(b)).toBe("same-value");
  });

  it("fails closed in production when CONNECTOR_ENCRYPTION_KEY is missing", async () => {
    vi.stubEnv("NODE_ENV", "production");
    await expect(encryptSecret("secret")).rejects.toThrow(
      "CONNECTOR_ENCRYPTION_KEY",
    );
  });

  it("rejects tampered ciphertext", async () => {
    vi.stubEnv("NODE_ENV", "test");
    const cipher = await encryptSecret("sensitive");
    const [v, iv, ct] = cipher.split(":");
    const tampered = `${v}:${iv}:AAAA${ct.slice(4)}`;
    await expect(decryptSecret(tampered)).rejects.toThrow();
  });

  it("builds a masked prefix for API keys", () => {
    expect(buildApiKeyPrefix("nnk_live_1234567890abcdef")).toBe("nnk_live_123...");
    expect(buildApiKeyPrefix("short")).toBe("shor...");
  });
});
