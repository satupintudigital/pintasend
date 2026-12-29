import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  decryptStorageSecret,
  encryptStorageSecret,
  maskAccessKeyId,
} from "./crypto";

describe("storage secret crypto", () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv };
    delete process.env.STORAGE_ENCRYPTION_KEY;
    delete process.env.CONNECTOR_ENCRYPTION_KEY;
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    process.env = originalEnv;
  });

  it("encrypts and decrypts using test fallback key when NODE_ENV=test", async () => {
    vi.stubEnv("NODE_ENV", "test");
    const secret = "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY";
    const cipher = await encryptStorageSecret(secret);

    expect(cipher.startsWith("v1:")).toBe(true);
    expect(cipher.split(":")).toHaveLength(3);
    expect(cipher).not.toContain(secret);
    expect(await decryptStorageSecret(cipher)).toBe(secret);
  });

  it("prioritizes STORAGE_ENCRYPTION_KEY over CONNECTOR_ENCRYPTION_KEY", async () => {
    const storageHex =
      "1111111111111111111111111111111111111111111111111111111111111111";
    const connectorHex =
      "2222222222222222222222222222222222222222222222222222222222222222";

    process.env.STORAGE_ENCRYPTION_KEY = storageHex;
    process.env.CONNECTOR_ENCRYPTION_KEY = connectorHex;

    const cipher = await encryptStorageSecret("s3-secret-priority");

    // Decrypting with only CONNECTOR_ENCRYPTION_KEY must fail because STORAGE_ENCRYPTION_KEY won
    delete process.env.STORAGE_ENCRYPTION_KEY;
    await expect(decryptStorageSecret(cipher)).rejects.toThrow();

    // Decrypting with STORAGE_ENCRYPTION_KEY succeeds
    process.env.STORAGE_ENCRYPTION_KEY = storageHex;
    delete process.env.CONNECTOR_ENCRYPTION_KEY;
    expect(await decryptStorageSecret(cipher)).toBe("s3-secret-priority");
  });

  it("falls back to CONNECTOR_ENCRYPTION_KEY when STORAGE_ENCRYPTION_KEY is absent", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const rawBytes = new Uint8Array(32);
    for (let i = 0; i < 32; i += 1) rawBytes[i] = i + 10;
    process.env.CONNECTOR_ENCRYPTION_KEY = btoa(String.fromCharCode(...rawBytes));

    const cipher = await encryptStorageSecret("fallback-s3-secret");
    expect(await decryptStorageSecret(cipher)).toBe("fallback-s3-secret");
  });

  it("fails closed outside test env when neither encryption key is set", async () => {
    vi.stubEnv("NODE_ENV", "production");
    await expect(encryptStorageSecret("secret")).rejects.toThrow(
      "STORAGE_ENCRYPTION_KEY",
    );
  });

  it("rejects invalid key format, empty plaintext, and tampered ciphertext", async () => {
    vi.stubEnv("NODE_ENV", "test");
    await expect(encryptStorageSecret("")).rejects.toThrow();
    await expect(decryptStorageSecret("")).rejects.toThrow();
    await expect(decryptStorageSecret("v2:abc:def")).rejects.toThrow();

    const validCipher = await encryptStorageSecret("top-secret");
    const [v, iv, ct] = validCipher.split(":");
    await expect(
      decryptStorageSecret(`${v}:${iv}:AAAA${ct.slice(4)}`),
    ).rejects.toThrow();

    process.env.STORAGE_ENCRYPTION_KEY = "not-a-valid-key";
    await expect(encryptStorageSecret("secret")).rejects.toThrow();
  });

  it("masks accessKeyId safely without exposing full value", () => {
    expect(maskAccessKeyId(null)).toBeNull();
    expect(maskAccessKeyId(undefined)).toBeNull();
    expect(maskAccessKeyId("   ")).toBeNull();
    expect(maskAccessKeyId("AKIAIOSFODNN7EXAMPLE")).toBe("AKIA****MPLE");
    expect(maskAccessKeyId("minio123")).toBe("mi****23");
    expect(maskAccessKeyId("abcd")).toBe("****");
    expect(maskAccessKeyId("ab")).toBe("****");
  });
});
