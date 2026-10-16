import { kvGetRaw, kvPutRaw } from "./kv";

export interface ReadCachedOptions<T> {
  /** Cache key (pakai builder dari ./keys). */
  key: string;
  /** TTL logis (detik) untuk lapisan KV. */
  ttlSeconds: number;
  /** Query replica D1. Kembalikan null/undefined bila miss. */
  fromD1: () => Promise<T | null | undefined>;
  /** Query Neon (SSOT) — hanya dipanggil saat cold miss (KV dan D1 miss). */
  fromNeon: () => Promise<T | null | undefined>;
  /** Opsional: setelah Neon hit, write-through ke D1 agar D1 hangat utk read berikutnya. */
  toD1?: (value: T) => Promise<void>;
}

interface Stored<T> {
  v: T;
  ts: number;
}

function isFresh(ts: number, ttlSeconds: number): boolean {
  return Date.now() - ts <= ttlSeconds * 1000;
}

/**
 * Baca berlapis: KV (hot) → D1 (replica) → Neon (cold miss saja).
 * Neon hanya disentuh saat KV dan D1 sama-sama miss. Hasil Neon di-
 * write-through ke D1 lalu ke KV agar read berikutnya bebas Neon.
 */
export async function readCached<T>(opts: ReadCachedOptions<T>): Promise<T | null> {
  // 1. KV hot layer.
  const raw = await kvGetRaw(opts.key);
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as Partial<Stored<T>> | null;
      if (parsed && "v" in parsed && typeof parsed.ts === "number" && isFresh(parsed.ts, opts.ttlSeconds)) return parsed.v as T;
    } catch {
      /* payload korup → anggap miss */
    }
  }

  // 2. D1 replica.
  const d1Val = await opts.fromD1();
  if (d1Val !== null && d1Val !== undefined) {
    await kvPutRaw(opts.key, JSON.stringify({ v: d1Val, ts: Date.now() }), opts.ttlSeconds);
    return d1Val;
  }

  // 3. Neon — hanya saat cold miss.
  const neonVal = await opts.fromNeon();
  if (neonVal !== null && neonVal !== undefined) {
    if (opts.toD1) {
      try {
        await opts.toD1(neonVal);
      } catch {
        /* kegagalan write-through D1 dipulihkan oleh d1-resync */
      }
    }
    await kvPutRaw(opts.key, JSON.stringify({ v: neonVal, ts: Date.now() }), opts.ttlSeconds);
    return neonVal;
  }

  return null;
}
