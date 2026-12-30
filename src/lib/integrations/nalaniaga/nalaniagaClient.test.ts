import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_DEMO_NALANIAGA_CONFIG,
  type NalaniagaConnectorConfig,
} from "./connectorStore";

const kvStore = new Map<string, { value: string; ttl: number }>();

vi.mock("@/lib/cache/kv", () => ({
  kvGetRaw: vi.fn(async (key: string) => kvStore.get(key)?.value ?? null),
  kvPutRaw: vi.fn(async (key: string, value: string, ttl: number) => {
    kvStore.set(key, { value, ttl });
  }),
  kvDelete: vi.fn(async (key: string) => {
    kvStore.delete(key);
  }),
}));

import { createNalaniagaClient, validateNalaniagaBaseUrl } from "./nalaniagaClient";

const TEST_API_KEY = "nnk_live_test_bearer_token_12345";

function makeConfig(
  overrides: Partial<NalaniagaConnectorConfig> = {},
): NalaniagaConnectorConfig {
  return {
    ...DEFAULT_DEMO_NALANIAGA_CONFIG,
    ...overrides,
  };
}

describe("nalaniagaClient (delegating to genericRestClient)", () => {
  const originalEnv = process.env;

  beforeEach(() => {
    kvStore.clear();
    process.env = {
      ...originalEnv,
      NALANIAGA_API_KEY: TEST_API_KEY,
    };
    vi.restoreAllMocks();
  });

  afterEach(() => {
    process.env = originalEnv;
    vi.unstubAllGlobals();
  });

  it("sends Authorization: Bearer to /api/v1/commerce/* (no HMAC headers)", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ categories: [], subcategories: [] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const client = createNalaniagaClient(makeConfig(), { apiKey: TEST_API_KEY });
    const result = await client.listCategories();

    expect(result.ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.nalaniaga.id/api/v1/commerce/categories");
    expect(init.method).toBe("GET");

    const headers = init.headers as Record<string, string>;
    expect(headers.authorization).toBe(`Bearer ${TEST_API_KEY}`);
    expect(headers["x-ai-signature"]).toBeUndefined();
    expect(headers["x-ai-timestamp"]).toBeUndefined();
    expect(headers["x-ai-nonce"]).toBeUndefined();
  });

  it("rejects http:// and private IP URLs without calling fetch", async () => {
    expect(validateNalaniagaBaseUrl("http://api.nalaniaga.id")).toBe(false);
    expect(validateNalaniagaBaseUrl("http://127.0.0.1")).toBe(false);
    expect(validateNalaniagaBaseUrl("https://192.168.1.1")).toBe(false);
    expect(validateNalaniagaBaseUrl("https://api.nalaniaga.id")).toBe(true);

    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    for (const badUrl of [
      "http://api.nalaniaga.id",
      "http://127.0.0.1",
      "https://192.168.1.1",
    ]) {
      const client = createNalaniagaClient(makeConfig({ apiBaseUrl: badUrl }));
      const res = await client.listCategories();
      expect(res.ok).toBe(false);
    }

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("retries once on HTTP 503 and returns ok on second attempt", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response("Service Unavailable", { status: 503 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ products: [{ id: "p1" }] }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      );
    vi.stubGlobal("fetch", fetchMock);

    const client = createNalaniagaClient(makeConfig());
    const res = await client.searchProducts({ query: "baju" });

    expect(res).toEqual({ ok: true, data: { products: [{ id: "p1" }] } });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("returns { ok: false, error } without throwing on timeout / network failure", async () => {
    const timeoutErr = new DOMException("Timed out", "TimeoutError");
    const fetchMock = vi.fn().mockRejectedValue(timeoutErr);
    vi.stubGlobal("fetch", fetchMock);

    const client = createNalaniagaClient(makeConfig());
    const res = await client.checkShipping({ cityQuery: "Bandung" });

    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error).toContain("Timed out");
    }
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("caches listCategories in KV and never caches checkShipping or validateDiscount", async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url.endsWith("/categories")) {
        return new Response(JSON.stringify({ categories: [{ id: "c1" }] }), {
          status: 200,
        });
      }
      if (url.endsWith("/shipping/quote")) {
        return new Response(JSON.stringify({ rates: [{ cost: 15000 }] }), {
          status: 200,
        });
      }
      if (url.endsWith("/discounts/validate")) {
        return new Response(JSON.stringify({ valid: true, discountAmount: 10000 }), {
          status: 200,
        });
      }
      return new Response("Not found", { status: 404 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const client = createNalaniagaClient(makeConfig());

    const cat1 = await client.listCategories();
    const cat2 = await client.listCategories();
    expect(cat1.ok).toBe(true);
    expect(cat2.ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const ship1 = await client.checkShipping({ cityQuery: "Jakarta" });
    const ship2 = await client.checkShipping({ cityQuery: "Jakarta" });
    expect(ship1.ok).toBe(true);
    expect(ship2.ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(3);

    const disc1 = await client.validateDiscount({ code: "DISKON10", subtotal: 100000 });
    const disc2 = await client.validateDiscount({ code: "DISKON10", subtotal: 100000 });
    expect(disc1.ok).toBe(true);
    expect(disc2.ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(5);
  });
});
