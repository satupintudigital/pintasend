import { kvDelete } from "./kv";

export interface WriteThroughOptions<T> {
  /** Mutasi terhadap Neon (SSOT). Dijalankan tepat sekali. */
  mutate: () => Promise<T>;
  /** Kunci KV yang harus di-invalidate setelah mutasi sukses. */
  invalidateKeys: string[];
  /** Opsional: setelah mutasi sukses, hangatkan D1 agar read berikutnya bebas Neon. */
  toD1?: (value: T) => Promise<void>;
}

/**
 * Create Once Read Many: tulis ke Neon sekali, lalu jaga cache tetap benar.
 * Urutan: mutate (Neon) → hangatkan D1 → invalidate KV. Invalidate KV terakhir
 * agar read konkuren berikutnya mengisi ulang dari D1 yang sudah hangat.
 * Bila mutate gagal, error diteruskan tanpa menyentuh cache (tidak ada perubahan).
 */
export async function writeThrough<T>(opts: WriteThroughOptions<T>): Promise<T> {
  const result = await opts.mutate();

  if (opts.toD1) {
    try {
      await opts.toD1(result);
    } catch {
      /* kegagalan write-through D1 dipulihkan oleh d1-resync */
    }
  }

  for (const key of opts.invalidateKeys) {
    await kvDelete(key);
  }

  return result;
}
