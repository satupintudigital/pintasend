import { getCloudflareContext } from "@opennextjs/cloudflare";

// Binding di-resolve sekali per isolate (env stabil). Memakai getCloudflareContext
// — binding hanya tersedia di runtime Worker, bukan process.env.
let cachedEnv: Record<string, unknown> | null = null;

async function getEnv(): Promise<Record<string, unknown>> {
  if (cachedEnv) return cachedEnv;
  const { env } = await getCloudflareContext({ async: true });
  cachedEnv = env as Record<string, unknown>;
  return cachedEnv;
}

export async function getBinding<T>(name: string): Promise<T> {
  const env = await getEnv();
  const binding = env[name] as T | undefined;
  if (!binding) throw new Error(`Cloudflare binding "${name}" tidak tersedia`);
  return binding;
}

/**
 * Jalankan efek samping "setelah response" tanpa menambah latensi kirim.
 *
 * Worker membatalkan promise yang tidak di-await dan tidak didaftarkan ke
 * `ctx.waitUntil` begitu invocation selesai, jadi `void somePromise()` bisa
 * hilang tanpa jejak (mis. increment counter kuota D1 tidak pernah ditulis).
 * Helper ini mendaftarkan pekerjaan ke `waitUntil`; di lingkungan tanpa ctx
 * (unit test, runtime non-Worker) pekerjaan ditunggu langsung agar hasilnya
 * tetap pasti.
 */
export async function runAfterResponse(work: Promise<unknown>): Promise<void> {
  try {
    const { ctx } = await getCloudflareContext({ async: true });
    if (typeof ctx?.waitUntil === "function") {
      ctx.waitUntil(work);
      return;
    }
  } catch {
    // Bukan runtime Worker — jatuh ke await di bawah.
  }
  await work;
}

/** Binding opsional (mis. token opsional untuk halaman status worker). */
export async function getOptionalBinding<T>(name: string): Promise<T | null> {
  try {
    return await getBinding<T>(name);
  } catch {
    return null;
  }
}
