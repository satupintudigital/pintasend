import { kvDelete, kvGetRaw, kvPutRaw } from "@/lib/cache/kv";
import { getOptionalBinding } from "@/lib/cf";
import { getChatD1, queryChatD1 } from "@/lib/d1Chat";
import { query, queryOne } from "@/lib/db";
import { uuidv7 } from "@/lib/uuidv7";

export const SUPPORTED_FX_BANKS = ["bca", "bri", "mandiri"] as const;
export type FxBankCode = (typeof SUPPORTED_FX_BANKS)[number];

const FX_CACHE_TTL_S = 36 * 60 * 60; // 36 jam
const FX_LOCK_TTL_S = 60; // 60 detik
const FX_FETCH_TIMEOUT_MS = 6000;
const PRICING_RULES_CACHE_KEY = "platform:ai:pricing_rules";
const DEFAULT_FALLBACK_RATE = 16000;
const PRIORITY_RATE_BUCKETS = ["e-rate", "tt-counter", "bank-notes"] as const;
const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;

const fxRateCacheKey = (wibDate: string, bankCode: FxBankCode) =>
  `platform:ai:fx_rate:${wibDate}:${bankCode}`;
const fxLockKey = (wibDate: string, bankCode: FxBankCode) =>
  `platform:ai:fx_fetch_lock:${wibDate}:${bankCode}`;

export interface FxRateResult {
  rate: number;
  rateType: string | null;
  bankCode: FxBankCode;
  fetchedDate: string | null;
  fetchedAt: string | null;
  source: "cache" | "db" | "api" | "fallback";
  warning?: string;
}

export interface GetDailyFxRateOptions {
  bankCode?: FxBankCode;
  forceRefresh?: boolean;
  fallbackRate?: number;
  fallbackRateType?: string | null;
  fallbackFetchedDate?: string | null;
  fallbackFetchedAt?: string | null;
}

interface CachedFxPayload {
  rate: number;
  rateType: string;
  bankCode: FxBankCode;
  fetchedDate: string;
  fetchedAt: string;
}

/** Mengembalikan tanggal `YYYY-MM-DD` saat ini dalam zona waktu WIB (UTC+7). */
export function getCurrentWibDate(now: Date = new Date()): string {
  const wibTime = new Date(now.getTime() + WIB_OFFSET_MS);
  return wibTime.toISOString().slice(0, 10);
}

function isValidSellRate(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 1000;
}

/**
 * Mengekstrak kurs jual USD/IDR dari payload api.co.id/api/bank-rates.
 * Prioritas: `e-rate` -> `tt-counter` -> `bank-notes` -> bucket pertama dengan `USD.sell > 1000`.
 */
export function extractUsdSellRate(payload: unknown): { rate: number; rateType: string } | null {
  if (!payload || typeof payload !== "object") return null;
  const root = payload as { is_success?: unknown; data?: { rate?: unknown } };
  if (root.is_success !== true) return null;
  const rateObj = root.data?.rate;
  if (!rateObj || typeof rateObj !== "object" || Array.isArray(rateObj)) return null;

  const buckets = rateObj as Record<string, unknown>;
  for (const key of PRIORITY_RATE_BUCKETS) {
    const bucket = buckets[key] as { USD?: { sell?: unknown } } | undefined;
    if (isValidSellRate(bucket?.USD?.sell)) {
      return { rate: bucket.USD.sell, rateType: key };
    }
  }

  for (const [key, value] of Object.entries(buckets)) {
    const bucket = value as { USD?: { sell?: unknown } } | undefined;
    if (isValidSellRate(bucket?.USD?.sell)) {
      return { rate: bucket.USD.sell, rateType: key };
    }
  }

  return null;
}

function buildFallback(
  bankCode: FxBankCode,
  options: GetDailyFxRateOptions | undefined,
  warning: string,
): FxRateResult {
  const fallbackRate =
    typeof options?.fallbackRate === "number" &&
    Number.isFinite(options.fallbackRate) &&
    options.fallbackRate > 0
      ? options.fallbackRate
      : DEFAULT_FALLBACK_RATE;

  return {
    rate: fallbackRate,
    rateType: options?.fallbackRateType ?? null,
    bankCode,
    fetchedDate: options?.fallbackFetchedDate ?? null,
    fetchedAt: options?.fallbackFetchedAt ?? null,
    source: "fallback",
    warning,
  };
}

/**
 * Mengambil kurs jual USD/IDR harian (maksimal 1x per hari WIB per bank).
 * Tidak pernah throw dan tidak pernah menimpa DB jika fetch gagal.
 */
export async function getDailyFxRate(options?: GetDailyFxRateOptions): Promise<FxRateResult> {
  const bankCode: FxBankCode =
    options?.bankCode && SUPPORTED_FX_BANKS.includes(options.bankCode)
      ? options.bankCode
      : "bca";
  const forceRefresh = options?.forceRefresh === true;
  const todayWib = getCurrentWibDate();
  const cacheKey = fxRateCacheKey(todayWib, bankCode);
  const lockKey = fxLockKey(todayWib, bankCode);

  if (!forceRefresh) {
    const cachedRaw = await kvGetRaw(cacheKey);
    if (cachedRaw) {
      try {
        const cached = JSON.parse(cachedRaw) as Partial<CachedFxPayload>;
        if (isValidSellRate(cached.rate) && typeof cached.rateType === "string") {
          return {
            rate: cached.rate,
            rateType: cached.rateType,
            bankCode,
            fetchedDate: cached.fetchedDate ?? todayWib,
            fetchedAt: cached.fetchedAt ?? null,
            source: "cache",
          };
        }
      } catch {
        // Cache rusak, lanjut ke DB guard / API
      }
    }

    if (
      options?.fallbackFetchedDate === todayWib &&
      typeof options.fallbackRate === "number" &&
      Number.isFinite(options.fallbackRate) &&
      options.fallbackRate > 0
    ) {
      return {
        rate: options.fallbackRate,
        rateType: options.fallbackRateType ?? null,
        bankCode,
        fetchedDate: todayWib,
        fetchedAt: options.fallbackFetchedAt ?? null,
        source: "db",
      };
    }

    // Extra DB guard against double-fetch when KV is cold or fallbackFetchedDate wasn't passed
    try {
      const existingRaw = await queryOne<{
        usdSellRate: number | null;
        rateType: string | null;
        fetchedAt: string | Date | null;
      }>(
        'SELECT "usdSellRate", "rateType", "fetchedAt" FROM "AiFxRateRawLog" ' +
          'WHERE "wibDate" = $1 AND "bankCode" = $2 AND "usdSellRate" IS NOT NULL LIMIT 1',
        [todayWib, bankCode],
      );
      if (existingRaw && isValidSellRate(existingRaw.usdSellRate)) {
        const fetchedAtIso =
          existingRaw.fetchedAt instanceof Date
            ? existingRaw.fetchedAt.toISOString()
            : (existingRaw.fetchedAt ?? null);
        await kvPutRaw(
          cacheKey,
          JSON.stringify({
            rate: existingRaw.usdSellRate,
            rateType: existingRaw.rateType ?? "e-rate",
            bankCode,
            fetchedDate: todayWib,
            fetchedAt: fetchedAtIso ?? new Date().toISOString(),
          }),
          FX_CACHE_TTL_S,
        );
        return {
          rate: existingRaw.usdSellRate,
          rateType: existingRaw.rateType ?? null,
          bankCode,
          fetchedDate: todayWib,
          fetchedAt: fetchedAtIso,
          source: "db",
        };
      }
    } catch {
      // Best-effort guard; fall through to API fetch if table not yet migrated
    }
  }

  const existingLock = await kvGetRaw(lockKey);
  if (existingLock) {
    return buildFallback(bankCode, options, "FX fetch already in progress");
  }

  const apiKey =
    (process.env.API_CO_ID_KEY ?? (await getOptionalBinding<string>("API_CO_ID_KEY")))?.trim() ??
    "";
  if (!apiKey) {
    return buildFallback(bankCode, options, "API_CO_ID_KEY is not configured");
  }

  await kvPutRaw(lockKey, "1", FX_LOCK_TTL_S);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FX_FETCH_TIMEOUT_MS);

  try {
    const response = await fetch(
      `https://use.api.co.id/api/bank-rates?bank_code=${encodeURIComponent(bankCode)}`,
      {
        method: "GET",
        headers: { "x-api-co-id": apiKey },
        signal: controller.signal,
      },
    );

    if (!response.ok) {
      return buildFallback(bankCode, options, `FX API returned HTTP ${response.status}`);
    }

    const rawText = await response.text();
    let payload: unknown;
    try {
      payload = JSON.parse(rawText);
    } catch {
      return buildFallback(bankCode, options, "Invalid FX API JSON payload");
    }
    const extracted = extractUsdSellRate(payload);
    if (!extracted) {
      return buildFallback(bankCode, options, "Invalid FX API payload");
    }

    const fetchedAt = new Date().toISOString();
    const rawId = uuidv7();

    await query(
      'UPDATE "AiPricingRule" ' +
        'SET "baseUsdToIdrRate" = $1, "fxRateType" = $2, "fxBankCode" = $3, "fxFetchedDate" = $4, "fxFetchedAt" = NOW(), "updatedAt" = NOW() ' +
        'WHERE "tenantId" IS NULL',
      [extracted.rate, extracted.rateType, bankCode, todayWib],
    );

    // Save raw JSON response to Neon Postgres (best-effort)
    await query(
      'INSERT INTO "AiFxRateRawLog" (id, "wibDate", "bankCode", "rateType", "usdSellRate", "httpStatus", "rawResponseJson", "fetchedAt") ' +
        "VALUES ($1, $2, $3, $4, $5, $6, $7, NOW()) " +
        'ON CONFLICT ("wibDate", "bankCode") DO UPDATE SET ' +
        '"rateType" = EXCLUDED."rateType", "usdSellRate" = EXCLUDED."usdSellRate", ' +
        '"httpStatus" = EXCLUDED."httpStatus", "rawResponseJson" = EXCLUDED."rawResponseJson", "fetchedAt" = NOW()',
      [rawId, todayWib, bankCode, extracted.rateType, Math.round(extracted.rate), response.status, rawText],
    ).catch((err) => {
      console.error("[fxRate] failed to save raw log to Neon:", err);
    });

    // Save raw JSON response to D1 pintasend-chat (best-effort)
    try {
      const d1 = await getChatD1();
      if (d1) {
        await queryChatD1(
          'INSERT INTO "AiFxRateRawLog" (id, "wibDate", "bankCode", "rateType", "usdSellRate", "httpStatus", "rawResponseJson", "fetchedAt") ' +
            "VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8) " +
            'ON CONFLICT ("wibDate", "bankCode") DO UPDATE SET ' +
            '"rateType" = excluded."rateType", "usdSellRate" = excluded."usdSellRate", ' +
            '"httpStatus" = excluded."httpStatus", "rawResponseJson" = excluded."rawResponseJson", "fetchedAt" = excluded."fetchedAt"',
          [rawId, todayWib, bankCode, extracted.rateType, Math.round(extracted.rate), response.status, rawText, fetchedAt],
          d1,
        );
      }
    } catch (err) {
      console.error("[fxRate] failed to save raw log to D1:", err);
    }

    await kvDelete(PRICING_RULES_CACHE_KEY);

    const cachePayload: CachedFxPayload = {
      rate: extracted.rate,
      rateType: extracted.rateType,
      bankCode,
      fetchedDate: todayWib,
      fetchedAt,
    };
    await kvPutRaw(cacheKey, JSON.stringify(cachePayload), FX_CACHE_TTL_S);

    return {
      rate: extracted.rate,
      rateType: extracted.rateType,
      bankCode,
      fetchedDate: todayWib,
      fetchedAt,
      source: "api",
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : "FX fetch failed";
    return buildFallback(bankCode, options, message);
  } finally {
    clearTimeout(timer);
    await kvDelete(lockKey);
  }
}
