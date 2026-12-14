import { getOptionalBinding } from "@/lib/cf";
import { hmacSha256Hex } from "@/lib/hmac";

export interface RealtimeHubBinding {
  fetch: (req: Request) => Promise<Response>;
}

export interface RealtimePublishInput {
  tenantId: string;
  type: string;
  payload: Record<string, unknown>;
  livechatSessionKey?: string;
}

/**
 * Kirim event realtime ter-sign HMAC ke worker `realtime-hub`.
 * Melewatkan dengan aman (`skipped: true`) bila binding atau secret belum dikonfigurasi.
 */
export async function publishRealtimeEvent(
  input: RealtimePublishInput,
  opts?: { binding?: RealtimeHubBinding | null; secret?: string },
): Promise<{ ok: boolean; skipped: boolean }> {
  const binding =
    opts?.binding !== undefined ? opts.binding : await getOptionalBinding<RealtimeHubBinding>("REALTIME_HUB");
  if (!binding) return { ok: false, skipped: true };

  const secret =
    opts?.secret ??
    process.env.REALTIME_INTERNAL_SECRET ??
    (await getOptionalBinding<string>("REALTIME_INTERNAL_SECRET")) ??
    "";
  if (!secret) return { ok: false, skipped: true };

  const body = JSON.stringify(input);
  const sig = "sha256=" + (await hmacSha256Hex(secret, body));
  const res = await binding.fetch(
    new Request("https://realtime-hub/internal/publish", {
      method: "POST",
      headers: { "content-type": "application/json", "x-realtime-signature": sig },
      body,
    }),
  );
  return { ok: res.ok, skipped: false };
}
