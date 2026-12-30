import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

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

import {
  createGenericRestClient,
  validateCommerceBaseUrl,
} from "./genericRestClient";

describe("genericRestClient", () => {
  beforeEach(() => {
    kvStore.clear();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("enforces anti-SSRF rules for nalaniaga and generic_rest", () => {
    expect(validateCommerceBaseUrl("https://api.nalaniaga.id", "nalaniaga")).toBe(true);
    expect(validateCommerceBaseUrl("https://shop.nalaniaga.id", "nalaniaga")).toBe(true);
    expect(validateCommerceBaseUrl("https://shop.example.com", "nalaniaga")).toBe(false);
    expect(validateCommerceBaseUrl("http://api.nalaniaga.id", "nalaniaga")).toBe(false);

    expect(validateCommerceBaseUrl("https://shop.example.com", "generic_rest")).toBe(true);
    expect(validateCommerceBaseUrl("http://shop.example.com", "generic_rest")).toBe(false);
    expect(validateCommerceBaseUrl("https://localhost", "generic_rest")).toBe(false);
    expect(validateCommerceBaseUrl("https://127.0.0.1", "generic_rest")).toBe(false);
    expect(validateCommerceBaseUrl("https://10.0.0.5", "generic_rest")).toBe(false);
    expect(validateCommerceBaseUrl("https://172.16.0.1", "generic_rest")).toBe(false);
    expect(validateCommerceBaseUrl("https://192.168.1.10", "generic_rest")).toBe(false);
  });

  it("sends Authorization: Bearer and hits standard /api/v1/commerce/* endpoints", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ categories: [] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const client = createGenericRestClient({
      provider: "generic_rest",
      apiBaseUrl: "https://store.example.com/",
      apiKey: "tok_test_123",
      cacheScope: "store-1",
    });

    const catRes = await client.listCategories();
    expect(catRes.ok).toBe(true);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://store.example.com/api/v1/commerce/categories");
    expect(init.method).toBe("GET");
    expect((init.headers as Record<string, string>).authorization).toBe(
      "Bearer tok_test_123",
    );
  });

  it("caches categories (300s), best-sellers (300s), and product detail (30s) in KV", async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes("/categories")) {
        return new Response(JSON.stringify({ categories: [{ id: "c1" }] }), { status: 200 });
      }
      if (url.includes("/products/sepatu-bayi")) {
        return new Response(JSON.stringify({ id: "p1" }), { status: 200 });
      }
      if (url.includes("/products")) {
        return new Response(JSON.stringify({ products: [{ id: "p1" }] }), { status: 200 });
      }
      if (url.includes("/shipping/quote")) {
        return new Response(JSON.stringify({ rates: [] }), { status: 200 });
      }
      if (url.includes("/discounts/validate")) {
        return new Response(JSON.stringify({ valid: true }), { status: 200 });
      }
      return new Response("Not found", { status: 404 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const client = createGenericRestClient({
      provider: "generic_rest",
      apiBaseUrl: "https://store.example.com",
      apiKey: "tok_test_123",
    });

    await client.listCategories();
    await client.listCategories();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await client.searchProducts({ sort: "terlaris" });
    await client.searchProducts({ sort: "terlaris" });
    expect(fetchMock).toHaveBeenCalledTimes(2);

    await client.searchProducts({ query: "sepatu" });
    await client.searchProducts({ query: "sepatu" });
    expect(fetchMock).toHaveBeenCalledTimes(4);

    await client.getProductDetail({ slug: "sepatu-bayi" });
    await client.getProductDetail({ slug: "sepatu-bayi" });
    expect(fetchMock).toHaveBeenCalledTimes(5);

    await client.checkShipping({ cityQuery: "Jakarta" });
    await client.checkShipping({ cityQuery: "Jakarta" });
    expect(fetchMock).toHaveBeenCalledTimes(7);

    await client.validateDiscount({ code: "HEMAT", subtotal: 50000 });
    await client.validateDiscount({ code: "HEMAT", subtotal: 50000 });
    expect(fetchMock).toHaveBeenCalledTimes(9);
  });

  it("retries once on 503 and TimeoutError without throwing", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response("Unavailable", { status: 503 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: true }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    const client = createGenericRestClient({
      provider: "generic_rest",
      apiBaseUrl: "https://store.example.com",
      apiKey: "tok_test_123",
    });

    const res = await client.searchProducts({ query: "baju" });
    expect(res).toEqual({ ok: true, data: { ok: true } });
    expect(fetchMock).toHaveBeenCalledTimes(2);

    const timeoutMock = vi
      .fn()
      .mockRejectedValue(new DOMException("Timed out", "TimeoutError"));
    vi.stubGlobal("fetch", timeoutMock);

    const failRes = await client.checkShipping({ cityQuery: "Bandung" });
    expect(failRes.ok).toBe(false);
    expect(timeoutMock).toHaveBeenCalledTimes(2);
  });
});
