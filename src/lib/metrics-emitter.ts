/**
 * Non-blocking cross-app metrics emitter for PintaSend → Client Portal D1 (METRICS_DB).
 *
 * Fire-and-forget helper: never throws, never blocks transactional user flows.
 * Silently no-ops when METRICS_INGEST_SECRET_PINTASEND is unset.
 */

const DEFAULT_INGEST_URL = "https://portal-api.satupintudigital.co.id/internal/metrics/ingest";
const EMIT_TIMEOUT_MS = 3000;

export interface PintaSendMetricsPayload {
  health_status?: "healthy" | "degraded" | "down" | "unknown";
  kpi?: Record<string, number | string | boolean | null>;
  daily_deltas?: Array<{
    date: string;
    key: string;
    op?: "inc" | "set";
    value: number;
    meta?: Record<string, unknown>;
  }>;
  tenants?: Array<{
    tenant_id: string;
    tenant_code?: string | null;
    name: string;
    domain?: string | null;
    plan_name?: string | null;
    status?: "active" | "demo" | "suspended" | "trial" | "expired";
    health_flag?: "ok" | "warning" | "critical";
    primary_usage_label?: string | null;
    primary_usage_value?: number;
    secondary_usage_value?: number;
    mrr_amount?: number;
    attention_reason?: string | null;
    meta?: Record<string, unknown>;
  }>;
  events?: Array<{
    id: string;
    severity: "info" | "warning" | "error" | "critical";
    category: "integration" | "device" | "billing" | "license" | "sync" | "action" | "system";
    event_type: string;
    tenant_id?: string | null;
    tenant_name?: string | null;
    message: string;
    detail?: Record<string, unknown>;
    created_at?: string;
  }>;
}

export function wibTodayKey(now: Date = new Date()): string {
  const shifted = new Date(now.getTime() + 7 * 3600 * 1000);
  return shifted.toISOString().slice(0, 10);
}

async function signHmacHex(secret: string, timestamp: string, rawBody: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(`${timestamp}.${rawBody}`));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export async function emitPintaSendMetrics(payload: PintaSendMetricsPayload): Promise<boolean> {
  const secret = process.env.METRICS_INGEST_SECRET_PINTASEND || process.env.PORTAL_SERVICE_SECRET;
  if (!secret) return false;

  const url = process.env.PORTAL_METRICS_INGEST_URL || DEFAULT_INGEST_URL;
  const rawBody = JSON.stringify({ app: "pintasend", ...payload });
  const ts = String(Math.floor(Date.now() / 1000));
  const sig = await signHmacHex(secret, ts, rawBody);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), EMIT_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Metrics-App": "pintasend",
        "X-Metrics-Timestamp": ts,
        "X-Metrics-Signature": sig,
      },
      body: rawBody,
      signal: controller.signal,
    });
    if (!res.ok) {
      console.warn(`[metrics-emitter] pintasend ingest HTTP ${res.status}`);
      return false;
    }
    return true;
  } catch (err) {
    console.warn("[metrics-emitter] pintasend ingest failed:", err instanceof Error ? err.message : err);
    return false;
  } finally {
    clearTimeout(timer);
  }
}
