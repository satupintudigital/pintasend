import { kvGetRaw, kvPutRaw } from "@/lib/cache/kv";
import type {
  CheckShippingParams,
  CommerceConnectorClient,
  CommerceConnectorProvider,
  CommerceConnectorResult,
  ProductDetailParams,
  SearchProductsParams,
  ValidateDiscountParams,
} from "./types";

const REQUEST_TIMEOUT_MS = 3500;
const RETRYABLE_STATUSES = new Set([502, 503, 504]);
const CATEGORIES_CACHE_TTL_S = 300;
const BEST_SELLERS_CACHE_TTL_S = 300;
const PRODUCT_DETAIL_CACHE_TTL_S = 30;

interface CachedEnvelope<T> {
  ts: number;
  data: T;
}

export interface GenericRestClientOptions {
  provider: CommerceConnectorProvider;
  apiBaseUrl: string;
  apiKey: string;
  cacheScope?: string;
}

function isPrivateOrLocalHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  if (
    host === "localhost" ||
    host === "127.0.0.1" ||
    host === "::1" ||
    host === "0.0.0.0" ||
    host.endsWith(".local")
  ) {
    return true;
  }

  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const a = Number(ipv4Match[1]);
    const b = Number(ipv4Match[2]);
    if (a === 10) return true;
    if (a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 0) return true;
  }

  return false;
}

function getNalaniagaAllowedHosts(): string[] {
  const raw = process.env.NALANIAGA_ALLOWED_HOSTS ?? "";
  return raw
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

/**
 * Anti-SSRF HTTPS base URL validator for commerce connectors.
 * - `nalaniaga`: allows `api.nalaniaga.id`, `*.nalaniaga.id`, and `NALANIAGA_ALLOWED_HOSTS`.
 * - `generic_rest`: allows any public HTTPS host (rejects localhost/RFC1918/link-local).
 */
export function validateCommerceBaseUrl(
  url: string,
  provider: CommerceConnectorProvider,
): boolean {
  if (!url || typeof url !== "string") return false;
  let parsed: URL;
  try {
    parsed = new URL(url.trim());
  } catch {
    return false;
  }

  if (parsed.protocol !== "https:") return false;

  const hostname = parsed.hostname.toLowerCase();
  if (!hostname) return false;

  if (isPrivateOrLocalHost(hostname)) {
    return false;
  }

  if (provider === "nalaniaga") {
    if (hostname === "api.nalaniaga.id" || hostname.endsWith(".nalaniaga.id")) {
      return true;
    }
    return getNalaniagaAllowedHosts().includes(hostname);
  }

  return true;
}

function isTimeoutOrAbortError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const name = (err as { name?: unknown }).name;
  return name === "TimeoutError" || name === "AbortError";
}

function extractErrorMessage(err: unknown): string {
  if (err instanceof Error && err.message) return err.message;
  return "Unknown network error";
}

function parseCachedEnvelope<T>(raw: string | null, ttlSeconds: number): T | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<CachedEnvelope<T>>;
    if (
      parsed &&
      typeof parsed.ts === "number" &&
      Date.now() - parsed.ts <= ttlSeconds * 1000 &&
      "data" in parsed
    ) {
      return parsed.data as T;
    }
  } catch {
    // ignore malformed cache entry
  }
  return null;
}

function buildProductsQueryString(params: SearchProductsParams): string {
  const qs = new URLSearchParams();
  if (params.query) qs.set("query", params.query);
  if (params.category) qs.set("category", params.category);
  if (params.subcategory) qs.set("subcategory", params.subcategory);
  if (typeof params.minPrice === "number") qs.set("minPrice", String(params.minPrice));
  if (typeof params.maxPrice === "number") qs.set("maxPrice", String(params.maxPrice));
  if (typeof params.onSale === "boolean") qs.set("onSale", String(params.onSale));
  if (params.sort) qs.set("sort", params.sort);
  if (typeof params.limit === "number") qs.set("limit", String(params.limit));
  const str = qs.toString();
  return str ? `?${str}` : "";
}

export function createGenericRestClient(
  options: GenericRestClientOptions,
): CommerceConnectorClient {
  const baseUrl = (options.apiBaseUrl ?? "").trim().replace(/\/+$/, "");
  const scope = (options.cacheScope || baseUrl || options.provider).trim();
  const apiKey = (options.apiKey ?? "").trim();

  async function request<T>(
    method: "GET" | "POST",
    endpointPath: string,
    body?: Record<string, unknown>,
  ): Promise<CommerceConnectorResult<T>> {
    if (!validateCommerceBaseUrl(baseUrl, options.provider)) {
      return {
        ok: false,
        error: `Invalid or disallowed ${options.provider} API base URL`,
      };
    }

    if (!apiKey) {
      return {
        ok: false,
        error: `Missing ${options.provider} API key`,
      };
    }

    const url = `${baseUrl}${endpointPath}`;
    const headers: Record<string, string> = {
      authorization: `Bearer ${apiKey}`,
      accept: "application/json",
    };
    const initBase: RequestInit = { method, headers };
    if (method === "POST") {
      headers["content-type"] = "application/json";
      initBase.body = JSON.stringify(body ?? {});
    }

    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const res = await fetch(url, {
          ...initBase,
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });

        if (res.ok) {
          const data = (await res.json()) as T;
          return { ok: true, data };
        }

        if (attempt === 0 && RETRYABLE_STATUSES.has(res.status)) {
          continue;
        }

        let errorText = `HTTP ${res.status}`;
        try {
          const errBody = await res.text();
          if (errBody) errorText = `HTTP ${res.status}: ${errBody.slice(0, 200)}`;
        } catch {
          // ignore body read errors
        }

        return {
          ok: false,
          error: errorText,
          statusCode: res.status,
        };
      } catch (err) {
        if (attempt === 0 && isTimeoutOrAbortError(err)) {
          continue;
        }
        return {
          ok: false,
          error: extractErrorMessage(err),
        };
      }
    }

    return { ok: false, error: "Request failed after retry" };
  }

  async function cachedGet<T>(
    cacheKey: string,
    ttlSeconds: number,
    endpointPath: string,
  ): Promise<CommerceConnectorResult<T>> {
    const raw = await kvGetRaw(cacheKey);
    const hit = parseCachedEnvelope<T>(raw, ttlSeconds);
    if (hit !== null) {
      return { ok: true, data: hit };
    }

    const result = await request<T>("GET", endpointPath);
    if (result.ok) {
      const envelope: CachedEnvelope<T> = { ts: Date.now(), data: result.data };
      await kvPutRaw(cacheKey, JSON.stringify(envelope), ttlSeconds);
    }
    return result;
  }

  return {
    listCategories<T = unknown>() {
      return cachedGet<T>(
        `commerce:cache:${options.provider}:${scope}:categories`,
        CATEGORIES_CACHE_TTL_S,
        "/api/v1/commerce/categories",
      );
    },

    searchProducts<T = unknown>(params: SearchProductsParams = {}) {
      const qs = buildProductsQueryString(params);
      const endpoint = `/api/v1/commerce/products${qs}`;
      if (params.sort === "terlaris" && !params.query) {
        return cachedGet<T>(
          `commerce:cache:${options.provider}:${scope}:best_sellers`,
          BEST_SELLERS_CACHE_TTL_S,
          endpoint,
        );
      }
      return request<T>("GET", endpoint);
    },

    getProductDetail<T = unknown>(params: ProductDetailParams) {
      const slugOrId = (params.slug || params.productId || "").trim();
      if (!slugOrId) {
        return Promise.resolve({
          ok: false,
          error: "Missing product slug or productId",
        });
      }
      const endpoint = `/api/v1/commerce/products/${encodeURIComponent(slugOrId)}`;
      return cachedGet<T>(
        `commerce:cache:${options.provider}:${scope}:product:${slugOrId}`,
        PRODUCT_DETAIL_CACHE_TTL_S,
        endpoint,
      );
    },

    checkShipping<T = unknown>(params: CheckShippingParams) {
      return request<T>("POST", "/api/v1/commerce/shipping/quote", { ...params });
    },

    validateDiscount<T = unknown>(params: ValidateDiscountParams) {
      return request<T>("POST", "/api/v1/commerce/discounts/validate", { ...params });
    },
  };
}
