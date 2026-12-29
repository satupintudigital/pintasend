import { deleteMediaObject, getMediaObject, putMediaObject } from "@/lib/r2";
import { uuidv7 } from "@/lib/uuidv7";
import { decryptStorageSecret } from "./crypto";
import { isValidObjectKey } from "./paths";
import {
  getDefaultStorageProviderRecord,
  getStorageProviderRecordById,
  recordProviderTestResult,
  type StorageProviderRecord,
} from "./providers";
import {
  s3DeleteObject,
  s3GetObject,
  s3HeadObject,
  s3PutObject,
  sha256Hex,
  type S3ClientConfig,
} from "./s3Client";

const HEALTHCHECK_PREFIX = "_pintasend_healthcheck";
const textEncoder = new TextEncoder();

async function resolveS3Config(
  provider: StorageProviderRecord,
): Promise<S3ClientConfig> {
  if (!provider.endpoint || !provider.bucket || !provider.accessKeyId || !provider.secretAccessKeyEnc) {
    throw new Error(
      `Konfigurasi S3 untuk provider "${provider.slug}" tidak lengkap.`,
    );
  }
  const secretAccessKey = await decryptStorageSecret(provider.secretAccessKeyEnc);
  return {
    endpoint: provider.endpoint,
    region: provider.region || "auto",
    bucket: provider.bucket,
    keyPrefix: provider.keyPrefix,
    forcePathStyle: provider.forcePathStyle,
    accessKeyId: provider.accessKeyId,
    secretAccessKey,
  };
}

async function requireProvider(storageId: string): Promise<StorageProviderRecord> {
  const provider = await getStorageProviderRecordById(storageId);
  if (!provider) {
    throw new Error(`Storage provider tidak ditemukan: ${storageId}`);
  }
  return provider;
}

function assertValidKey(objectKey: string): void {
  if (!isValidObjectKey(objectKey)) {
    throw new Error("Object key tidak valid.");
  }
}

async function putWithProvider(
  provider: StorageProviderRecord,
  objectKey: string,
  data: Uint8Array,
  contentType: string,
): Promise<{ storageId: string; objectKey: string; sizeBytes: number; sha256: string }> {
  assertValidKey(objectKey);
  const resolvedContentType = contentType || "application/octet-stream";

  if (provider.kind === "r2_binding") {
    const sha256 = await sha256Hex(data);
    await putMediaObject(objectKey, data, resolvedContentType);
    return {
      storageId: provider.id,
      objectKey,
      sizeBytes: data.byteLength,
      sha256,
    };
  }

  const cfg = await resolveS3Config(provider);
  const result = await s3PutObject(cfg, objectKey, data, resolvedContentType);
  return {
    storageId: provider.id,
    objectKey,
    sizeBytes: data.byteLength,
    sha256: result.sha256,
  };
}

export async function putObjectToStorage(
  storageId: string,
  objectKey: string,
  data: Uint8Array,
  contentType: string,
): Promise<{ storageId: string; objectKey: string; sizeBytes: number; sha256: string }> {
  const provider = await requireProvider(storageId);
  return putWithProvider(provider, objectKey, data, contentType);
}

export async function putObjectToDefault(input: {
  objectKey: string;
  data: Uint8Array;
  contentType: string;
}): Promise<{ storageId: string; objectKey: string; sizeBytes: number; sha256: string }> {
  const provider = await getDefaultStorageProviderRecord();
  return putWithProvider(provider, input.objectKey, input.data, input.contentType);
}

export async function getObjectByStorage(
  storageId: string,
  objectKey: string,
): Promise<{ data: Uint8Array; contentType: string; contentLength: number } | null> {
  assertValidKey(objectKey);
  const provider = await requireProvider(storageId);

  if (provider.kind === "r2_binding") {
    const obj = await getMediaObject(objectKey);
    if (!obj) return null;
    const data = new Uint8Array(obj.data);
    return {
      data,
      contentType: obj.contentType || "application/octet-stream",
      contentLength: data.byteLength,
    };
  }

  const cfg = await resolveS3Config(provider);
  const obj = await s3GetObject(cfg, objectKey);
  if (!obj) return null;
  return {
    data: obj.data,
    contentType: obj.contentType,
    contentLength: obj.contentLength,
  };
}

export async function headObjectByStorage(
  storageId: string,
  objectKey: string,
): Promise<{ contentLength: number; contentType: string } | null> {
  assertValidKey(objectKey);
  const provider = await requireProvider(storageId);

  if (provider.kind === "r2_binding") {
    const obj = await getMediaObject(objectKey);
    if (!obj) return null;
    return {
      contentLength: obj.data.byteLength,
      contentType: obj.contentType || "application/octet-stream",
    };
  }

  const cfg = await resolveS3Config(provider);
  const head = await s3HeadObject(cfg, objectKey);
  if (!head) return null;
  return {
    contentLength: head.contentLength,
    contentType: head.contentType,
  };
}

export async function deleteObjectByStorage(
  storageId: string,
  objectKey: string,
): Promise<void> {
  assertValidKey(objectKey);
  const provider = await requireProvider(storageId);

  if (provider.kind === "r2_binding") {
    await deleteMediaObject(objectKey);
    return;
  }

  const cfg = await resolveS3Config(provider);
  await s3DeleteObject(cfg, objectKey);
}

function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.byteLength !== b.byteLength) return false;
  for (let i = 0; i < a.byteLength; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

export async function testProviderConnection(
  provider: StorageProviderRecord,
): Promise<{ ok: true; latencyMs: number } | { ok: false; error: string; latencyMs: number }> {
  const startedAt = Date.now();
  const key = `${HEALTHCHECK_PREFIX}/${uuidv7()}.txt`;
  const payload = textEncoder.encode(`pintasend-healthcheck:${uuidv7()}`);
  let putSucceeded = false;
  let s3Cfg: S3ClientConfig | null = null;

  try {
    if (provider.kind === "r2_binding") {
      await putMediaObject(key, payload, "text/plain");
      putSucceeded = true;

      const obj = await getMediaObject(key);
      if (!obj) {
        throw new Error("Healthcheck GET gagal: objek tidak ditemukan.");
      }
      const received = new Uint8Array(obj.data);
      if (!bytesEqual(received, payload)) {
        throw new Error("Healthcheck GET gagal: isi byte tidak cocok.");
      }
    } else {
      s3Cfg = await resolveS3Config(provider);
      await s3PutObject(s3Cfg, key, payload, "text/plain");
      putSucceeded = true;

      const head = await s3HeadObject(s3Cfg, key);
      if (!head) {
        throw new Error("Healthcheck HEAD gagal: objek tidak ditemukan.");
      }

      const obj = await s3GetObject(s3Cfg, key);
      if (!obj) {
        throw new Error("Healthcheck GET gagal: objek tidak ditemukan.");
      }
      if (!bytesEqual(obj.data, payload)) {
        throw new Error("Healthcheck GET gagal: isi byte tidak cocok.");
      }
    }

    // Cleanup before recording result so delete errors surface cleanly.
    if (putSucceeded) {
      if (provider.kind === "r2_binding") {
        await deleteMediaObject(key);
      } else if (s3Cfg) {
        await s3DeleteObject(s3Cfg, key);
      }
      putSucceeded = false;
    }

    const latencyMs = Date.now() - startedAt;
    await recordProviderTestResult(provider.id, "ok", null);
    return { ok: true, latencyMs };
  } catch (err) {
    if (putSucceeded) {
      try {
        if (provider.kind === "r2_binding") {
          await deleteMediaObject(key);
        } else if (s3Cfg) {
          await s3DeleteObject(s3Cfg, key);
        }
      } catch {
        // Best-effort cleanup after primary failure
      }
    }
    const latencyMs = Date.now() - startedAt;
    const message = err instanceof Error ? err.message : String(err);
    await recordProviderTestResult(provider.id, "error", message).catch(
      () => undefined,
    );
    return { ok: false, error: message, latencyMs };
  }
}
