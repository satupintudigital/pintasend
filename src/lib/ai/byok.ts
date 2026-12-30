// ─── BYOK (Bring Your Own Key) per tenant ───────────────────────────────────
// Menggunakan enkripsi AES-256-GCM existing (`src/lib/storage/crypto.ts`).
// API key plaintext TIDAK PERNAH dikembalikan ke client maupun disimpan di KV.

import { kvDelete, kvGetRaw, kvPutRaw } from "@/lib/cache/kv";
import { query, queryOne } from "@/lib/db";
import {
  decryptStorageSecret,
  encryptStorageSecret,
} from "@/lib/storage/crypto";
import { callAnthropicJson } from "./providers/anthropic";
import { callGoogleJson } from "./providers/google";
import { callOpenAiCompatJson } from "./providers/openaiCompat";
import { isValidBaseUrl, normalizeProviderName } from "./providers/registry";
import type { LlmCallResult, LlmJsonRequest, LlmProviderName } from "./providers/types";

const BYOK_CACHE_TTL_S = 300;
const byokCacheKey = (tenantId: string) => `tenant:cfg:${tenantId}:byok`;

export const BYOK_PROVIDERS: readonly LlmProviderName[] = [
  "google",
  "openai",
  "anthropic",
  "deepseek",
  "groq",
  "custom",
] as const;

export interface TenantByokRecord {
  tenantId: string;
  provider: LlmProviderName;
  model: string;
  baseUrl: string | null;
  apiKeyEnc: string;
  apiKeyMasked: string;
  isActive: boolean;
  lastTestStatus: "ok" | "error" | null;
  lastTestAt: string | null;
  lastTestError: string | null;
  updatedByUserId: string | null;
  updatedAt: string;
}

export interface TenantByokPublic {
  provider: LlmProviderName;
  model: string;
  baseUrl: string | null;
  apiKeyMasked: string;
  isActive: boolean;
  lastTestStatus: "ok" | "error" | null;
  lastTestAt: string | null;
  lastTestError: string | null;
  updatedAt: string;
}

export function maskByokApiKey(rawKey: string): string {
  const key = rawKey.trim();
  if (key.length <= 8) return "••••";
  return `${key.slice(0, 4)}••••${key.slice(-4)}`;
}

export function toPublicByok(record: TenantByokRecord): TenantByokPublic {
  return {
    provider: record.provider,
    model: record.model,
    baseUrl: record.baseUrl,
    apiKeyMasked: record.apiKeyMasked,
    isActive: Boolean(record.isActive),
    lastTestStatus: record.lastTestStatus ?? null,
    lastTestAt: record.lastTestAt ?? null,
    lastTestError: record.lastTestError ?? null,
    updatedAt: record.updatedAt,
  };
}

export async function getTenantByokRecord(tenantId: string): Promise<TenantByokRecord | null> {
  const cached = await kvGetRaw(byokCacheKey(tenantId)).catch(() => null);
  if (cached) {
    try {
      const parsed = JSON.parse(cached) as TenantByokRecord | { none: true };
      if ("none" in parsed && parsed.none) return null;
      return parsed as TenantByokRecord;
    } catch {}
  }
  const row = await queryOne<TenantByokRecord>(
    'SELECT "tenantId", provider, model, "baseUrl", "apiKeyEnc", "apiKeyMasked", ' +
      '"isActive", "lastTestStatus", "lastTestAt", "lastTestError", "updatedByUserId", "updatedAt" ' +
      'FROM "TenantByokConfig" WHERE "tenantId" = $1 LIMIT 1',
    [tenantId],
  ).catch(() => undefined);
  if (!row) {
    await kvPutRaw(byokCacheKey(tenantId), JSON.stringify({ none: true }), BYOK_CACHE_TTL_S).catch(() => {});
    return null;
  }
  const normalized: TenantByokRecord = {
    ...row,
    provider: normalizeProviderName(row.provider),
    isActive: Boolean(row.isActive),
  };
  await kvPutRaw(byokCacheKey(tenantId), JSON.stringify(normalized), BYOK_CACHE_TTL_S).catch(() => {});
  return normalized;
}

export async function saveTenantByokConfig(input: {
  tenantId: string;
  provider: string;
  model: string;
  baseUrl?: string | null;
  apiKey?: string | null;
  isActive?: boolean;
  userId?: string | null;
}): Promise<{ ok: true; data: TenantByokPublic } | { ok: false; error: string }> {
  const provider = normalizeProviderName(input.provider);
  const model = input.model.trim();
  if (!model || model.length > 120) {
    return { ok: false, error: "Nama model wajib diisi (maks. 120 karakter)." };
  }
  const baseUrl = input.baseUrl?.trim() || null;
  if (provider === "custom") {
    if (!baseUrl || !isValidBaseUrl(baseUrl)) {
      return { ok: false, error: "Base URL https:// wajib diisi untuk provider custom." };
    }
  } else if (baseUrl && !isValidBaseUrl(baseUrl)) {
    return { ok: false, error: "Base URL harus diawali https://." };
  }

  const existing = await getTenantByokRecord(input.tenantId);
  const rawKey = input.apiKey?.trim() ?? "";
  let apiKeyEnc = existing?.apiKeyEnc ?? "";
  let apiKeyMasked = existing?.apiKeyMasked ?? "";
  if (rawKey) {
    if (rawKey.length < 10 || rawKey.length > 512) {
      return { ok: false, error: "Format API key tidak valid (10–512 karakter)." };
    }
    apiKeyEnc = await encryptStorageSecret(rawKey);
    apiKeyMasked = maskByokApiKey(rawKey);
  } else if (!apiKeyEnc) {
    return { ok: false, error: "API key wajib diisi pada konfigurasi awal BYOK." };
  }

  const row = await queryOne<TenantByokRecord>(
    'INSERT INTO "TenantByokConfig" ' +
      '("tenantId", provider, model, "baseUrl", "apiKeyEnc", "apiKeyMasked", "isActive", "updatedByUserId", "updatedAt") ' +
      'VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW()) ' +
      'ON CONFLICT ("tenantId") DO UPDATE SET ' +
      'provider = EXCLUDED.provider, model = EXCLUDED.model, "baseUrl" = EXCLUDED."baseUrl", ' +
      '"apiKeyEnc" = EXCLUDED."apiKeyEnc", "apiKeyMasked" = EXCLUDED."apiKeyMasked", ' +
      '"isActive" = EXCLUDED."isActive", "updatedByUserId" = EXCLUDED."updatedByUserId", "updatedAt" = NOW() ' +
      'RETURNING "tenantId", provider, model, "baseUrl", "apiKeyEnc", "apiKeyMasked", ' +
      '"isActive", "lastTestStatus", "lastTestAt", "lastTestError", "updatedByUserId", "updatedAt"',
    [
      input.tenantId,
      provider,
      model,
      baseUrl,
      apiKeyEnc,
      apiKeyMasked,
      input.isActive ?? true,
      input.userId ?? null,
    ],
  );
  await kvDelete(byokCacheKey(input.tenantId)).catch(() => {});
  if (!row) return { ok: false, error: "Gagal menyimpan konfigurasi BYOK." };
  return { ok: true, data: toPublicByok({ ...row, provider }) };
}

export async function deleteTenantByokConfig(tenantId: string): Promise<void> {
  await query('DELETE FROM "TenantByokConfig" WHERE "tenantId" = $1', [tenantId]);
  await kvDelete(byokCacheKey(tenantId)).catch(() => {});
}

export async function recordByokTestResult(
  tenantId: string,
  status: "ok" | "error",
  error?: string | null,
): Promise<void> {
  await query(
    'UPDATE "TenantByokConfig" SET "lastTestStatus" = $2, "lastTestAt" = NOW(), "lastTestError" = $3, "updatedAt" = NOW() ' +
      'WHERE "tenantId" = $1',
    [tenantId, status, error ? error.slice(0, 300) : null],
  ).catch(() => {});
  await kvDelete(byokCacheKey(tenantId)).catch(() => {});
}

/**
 * Eksekusi panggilan JSON LLM memakai API key BYOK milik tenant.
 * TIDAK pernah fallback ke key platform PT saat gagal.
 */
export async function executeByokLlmJson<T>(
  record: TenantByokRecord,
  request: LlmJsonRequest,
): Promise<LlmCallResult<T>> {
  let apiKey = "";
  try {
    apiKey = await decryptStorageSecret(record.apiKeyEnc);
  } catch {
    return {
      ok: false,
      provider: record.provider,
      model: record.model,
      usage: { promptTokens: 0, candidatesTokens: 0, totalTokens: 0 },
      latencyMs: 0,
      statusCode: 500,
      error: "API key BYOK gagal didekripsi. Simpan ulang API key Anda di pengaturan.",
    };
  }
  const target = {
    provider: record.provider,
    model: record.model,
    baseUrl: record.baseUrl,
  };
  if (record.provider === "google") {
    return callGoogleJson<T>(target, request, apiKey);
  }
  if (record.provider === "anthropic") {
    return callAnthropicJson<T>(target, request, apiKey);
  }
  return callOpenAiCompatJson<T>(target, request, apiKey);
}
