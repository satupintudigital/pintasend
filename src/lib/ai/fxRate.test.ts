import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/cache/kv", () => ({
  kvGetRaw: vi.fn(),
  kvPutRaw: vi.fn(),
  kvDelete: vi.fn(),
}));

vi.mock("@/lib/db", () => ({
  query: vi.fn(),
  queryOne: vi.fn(),
}));

vi.mock("@/lib/d1Chat", () => ({
  getChatD1: vi.fn(),
  queryChatD1: vi.fn(),
}));

vi.mock("@/lib/cf", () => ({
  getOptionalBinding: vi.fn(),
}));

import { kvDelete, kvGetRaw, kvPutRaw } from "@/lib/cache/kv";
import { getOptionalBinding } from "@/lib/cf";
import { getChatD1, queryChatD1 } from "@/lib/d1Chat";
import { query, queryOne } from "@/lib/db";
import {
  SUPPORTED_FX_BANKS,
  extractUsdSellRate,
  getCurrentWibDate,
  getDailyFxRate,
} from "./fxRate";

const mockKvGetRaw = vi.mocked(kvGetRaw);
const mockKvPutRaw = vi.mocked(kvPutRaw);
const mockKvDelete = vi.mocked(kvDelete);
const mockQuery = vi.mocked(query);
const mockQueryOne = vi.mocked(queryOne);
const mockGetChatD1 = vi.mocked(getChatD1);
const mockQueryChatD1 = vi.mocked(queryChatD1);
const mockGetOptionalBinding = vi.mocked(getOptionalBinding);

describe("SUPPORTED_FX_BANKS", () => {
  it("lists bca, bri, and mandiri", () => {
    expect(SUPPORTED_FX_BANKS).toEqual(["bca", "bri", "mandiri"]);
  });
});

describe("getCurrentWibDate", () => {
  it("converts UTC timestamp to YYYY-MM-DD in UTC+7", () => {
    // 2026-12-26T16:59:59Z -> 2026-12-26T23:59:59+07:00
    expect(getCurrentWibDate(new Date("2026-12-26T16:59:59Z"))).toBe("2026-12-26");
    // 2026-12-26T17:00:00Z -> 2026-12-27T00:00:00+07:00
    expect(getCurrentWibDate(new Date("2026-12-26T17:00:00Z"))).toBe("2026-12-27");
  });
});

describe("extractUsdSellRate", () => {
  it("prefers e-rate over tt-counter and bank-notes", () => {
    const payload = {
      is_success: true,
      data: {
        rate: {
          "bank-notes": { USD: { sell: 16500 } },
          "tt-counter": { USD: { sell: 16400 } },
          "e-rate": { USD: { sell: 16300 } },
        },
      },
    };
    expect(extractUsdSellRate(payload)).toEqual({ rate: 16300, rateType: "e-rate" });
  });

  it("falls back to tt-counter when e-rate is missing or invalid", () => {
    const payload = {
      is_success: true,
      data: {
        rate: {
          "e-rate": { USD: { sell: 0 } },
          "tt-counter": { USD: { sell: 16450 } },
          "bank-notes": { USD: { sell: 16600 } },
        },
      },
    };
    expect(extractUsdSellRate(payload)).toEqual({ rate: 16450, rateType: "tt-counter" });
  });

  it("falls back to bank-notes when e-rate and tt-counter are unavailable", () => {
    const payload = {
      is_success: true,
      data: {
        rate: {
          "bank-notes": { USD: { sell: 16550 } },
        },
      },
    };
    expect(extractUsdSellRate(payload)).toEqual({ rate: 16550, rateType: "bank-notes" });
  });

  it("falls back to the first bucket with finite USD.sell > 1000", () => {
    const payload = {
      is_success: true,
      data: {
        rate: {
          "invalid-bucket": { USD: { sell: 500 } },
          "special-rate": { USD: { sell: 16210 } },
        },
      },
    };
    expect(extractUsdSellRate(payload)).toEqual({ rate: 16210, rateType: "special-rate" });
  });

  it("returns null for invalid payloads", () => {
    expect(extractUsdSellRate(null)).toBeNull();
    expect(extractUsdSellRate({ is_success: false, data: { rate: { "e-rate": { USD: { sell: 16000 } } } } })).toBeNull();
    expect(extractUsdSellRate({ is_success: true, data: {} })).toBeNull();
    expect(extractUsdSellRate({ is_success: true, data: { rate: { "e-rate": { USD: { sell: 999 } } } } })).toBeNull();
    expect(extractUsdSellRate({ is_success: true, data: { rate: { "e-rate": { USD: { sell: Number.NaN } } } } })).toBeNull();
  });
});

describe("getDailyFxRate", () => {
  const originalApiKey = process.env.API_CO_ID_KEY;
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-27T02:00:00Z")); // 2026-12-27 09:00 WIB
    vi.clearAllMocks();
    vi.stubGlobal("fetch", fetchMock);
    process.env.API_CO_ID_KEY = "test-api-key";
    mockKvGetRaw.mockResolvedValue(null);
    mockKvPutRaw.mockResolvedValue(undefined);
    mockKvDelete.mockResolvedValue(undefined);
    mockQuery.mockResolvedValue([]);
    mockQueryOne.mockResolvedValue(undefined);
    mockGetChatD1.mockResolvedValue(null);
    mockQueryChatD1.mockResolvedValue([]);
    mockGetOptionalBinding.mockResolvedValue(null);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    if (originalApiKey === undefined) {
      delete process.env.API_CO_ID_KEY;
    } else {
      process.env.API_CO_ID_KEY = originalApiKey;
    }
  });

  it("returns KV cached rate without calling fetch", async () => {
    mockKvGetRaw.mockImplementation(async (key) => {
      if (key === "platform:ai:fx_rate:2026-12-27:bca") {
        return JSON.stringify({
          rate: 16325,
          rateType: "e-rate",
          bankCode: "bca",
          fetchedDate: "2026-12-27",
          fetchedAt: "2026-12-27T01:00:00.000Z",
        });
      }
      return null;
    });

    const result = await getDailyFxRate({ bankCode: "bca" });
    expect(result).toMatchObject({
      rate: 16325,
      rateType: "e-rate",
      bankCode: "bca",
      fetchedDate: "2026-12-27",
      source: "cache",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("uses DB guard when fallbackFetchedDate matches today WIB", async () => {
    const result = await getDailyFxRate({
      bankCode: "mandiri",
      fallbackRate: 16400,
      fallbackRateType: "tt-counter",
      fallbackFetchedDate: "2026-12-27",
      fallbackFetchedAt: "2026-12-27T00:30:00.000Z",
    });
    expect(result).toMatchObject({
      rate: 16400,
      rateType: "tt-counter",
      bankCode: "mandiri",
      fetchedDate: "2026-12-27",
      source: "db",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("returns fallback when KV fetch lock is already held", async () => {
    mockKvGetRaw.mockImplementation(async (key) => {
      if (key === "platform:ai:fx_fetch_lock:2026-12-27:bca") return "1";
      return null;
    });

    const result = await getDailyFxRate({
      bankCode: "bca",
      fallbackRate: 16100,
    });
    expect(result).toMatchObject({
      rate: 16100,
      bankCode: "bca",
      source: "fallback",
    });
    expect(result.warning).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("fetches API, updates DB, saves raw JSON to Neon and D1, invalidates pricing cache, and caches FX rate", async () => {
    const rawJson = JSON.stringify({
      is_success: true,
      data: {
        rate: {
          "e-rate": { USD: { sell: 16350 } },
        },
      },
    });
    mockGetChatD1.mockResolvedValue({} as never);
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => rawJson,
      json: async () => JSON.parse(rawJson),
    });

    const result = await getDailyFxRate({ bankCode: "bri" });

    expect(fetchMock).toHaveBeenCalledWith(
      "https://use.api.co.id/api/bank-rates?bank_code=bri",
      expect.objectContaining({
        method: "GET",
        headers: { "x-api-co-id": "test-api-key" },
      }),
    );
    expect(mockQuery).toHaveBeenCalledTimes(2);
    expect(mockQuery.mock.calls[0]?.[0]).toContain('UPDATE "AiPricingRule"');
    expect(mockQuery.mock.calls[1]?.[0]).toContain('INSERT INTO "AiFxRateRawLog"');
    expect(mockQuery.mock.calls[1]?.[1]).toContain(rawJson);
    expect(mockQueryChatD1).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO "AiFxRateRawLog"'),
      expect.arrayContaining(["2026-12-27", "bri", rawJson]),
      expect.anything(),
    );
    expect(mockKvDelete).toHaveBeenCalledWith("platform:ai:pricing_rules");
    expect(mockKvPutRaw).toHaveBeenCalledWith(
      "platform:ai:fx_rate:2026-12-27:bri",
      expect.any(String),
      129600,
    );
    expect(result).toMatchObject({
      rate: 16350,
      rateType: "e-rate",
      bankCode: "bri",
      fetchedDate: "2026-12-27",
      source: "api",
    });
  });

  it("returns fallback without throwing when API_CO_ID_KEY is missing", async () => {
    delete process.env.API_CO_ID_KEY;
    mockGetOptionalBinding.mockResolvedValue(null);

    const result = await getDailyFxRate({ bankCode: "bca", fallbackRate: 16000 });
    expect(result).toMatchObject({
      rate: 16000,
      bankCode: "bca",
      source: "fallback",
    });
    expect(result.warning).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it("returns fallback and does not overwrite DB on non-2xx response", async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      status: 502,
      json: async () => ({}),
    });

    const result = await getDailyFxRate({ bankCode: "bca", fallbackRate: 16050 });
    expect(result).toMatchObject({
      rate: 16050,
      bankCode: "bca",
      source: "fallback",
    });
    expect(result.warning).toBeTruthy();
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it("returns fallback and does not overwrite DB on invalid payload", async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ is_success: false }),
    });

    const result = await getDailyFxRate({ bankCode: "bca", fallbackRate: 16050 });
    expect(result).toMatchObject({
      rate: 16050,
      bankCode: "bca",
      source: "fallback",
    });
    expect(result.warning).toBeTruthy();
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it("returns fallback and does not overwrite DB on fetch error/timeout", async () => {
    fetchMock.mockRejectedValue(new Error("AbortError"));

    const result = await getDailyFxRate({ bankCode: "bca", fallbackRate: 16050 });
    expect(result).toMatchObject({
      rate: 16050,
      bankCode: "bca",
      source: "fallback",
    });
    expect(result.warning).toBeTruthy();
    expect(mockQuery).not.toHaveBeenCalled();
  });
});
