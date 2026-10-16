import { getBinding } from "@/lib/cf";

export interface KvLike {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, opts?: { expirationTtl?: number }): Promise<void>;
  delete(key: string): Promise<void>;
}

// KV expirationTtl minimum 60 detik — hanya jaring pengaman; TTL logis
// dijaga oleh payload (embedded `ts`) di pembaca.
const KV_MIN_TTL_S = 60;

export async function getKv(): Promise<KvLike | null> {
  try {
    return await getBinding<KvLike>("PINTSEND_CACHE");
  } catch {
    return null;
  }
}

export async function kvGetRaw(key: string): Promise<string | null> {
  const kv = await getKv();
  if (!kv) return null;
  try {
    return await kv.get(key);
  } catch {
    return null;
  }
}

export async function kvPutRaw(key: string, value: string, ttlSeconds: number): Promise<void> {
  const kv = await getKv();
  if (!kv) return;
  try {
    await kv.put(key, value, {
      expirationTtl: Math.max(KV_MIN_TTL_S, Math.ceil(ttlSeconds)),
    });
  } catch {
    /* ignore — degrade ke miss */
  }
}

export async function kvDelete(key: string): Promise<void> {
  const kv = await getKv();
  if (!kv) return;
  try {
    await kv.delete(key);
  } catch {
    /* ignore */
  }
}
