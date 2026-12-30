import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NalaniagaConnectorConfig } from "./connectorStore";

const mockCallGeminiJson = vi.fn();
const mockRecordAiUsage = vi.fn();
const mockClient = {
  listCategories: vi.fn(),
  searchProducts: vi.fn(),
  getProductDetail: vi.fn(),
  checkShipping: vi.fn(),
  validateDiscount: vi.fn(),
};

vi.mock("@/lib/ai/gemini", () => ({
  callGeminiJson: (...args: unknown[]) => mockCallGeminiJson(...args),
  recordAiUsage: (...args: unknown[]) => mockRecordAiUsage(...args),
}));

vi.mock("./nalaniagaClient", () => ({
  createNalaniagaClient: () => mockClient,
}));

import {
  formatLiveCommerceContext,
  parsePlannedActions,
  runNalaniagaPlanner,
  shouldSkipPlanner,
} from "./nalaniagaPlanner";

const TEST_CONFIG: NalaniagaConnectorConfig = {
  storeId: "01a00243-57f4-7267-a05c-6d38ec43cad1",
  storeSlug: "babykita",
  storefrontBaseUrl: "https://babykita.nalaniaga.id",
  apiBaseUrl: "https://api.nalaniaga.id",
  attachToPersonaKeys: ["toko_online"],
};

describe("shouldSkipPlanner", () => {
  it("skips short greetings and acknowledgements", () => {
    for (const msg of ["halo", "hai", "p", "oke", "ok", "siap", "makasih", "terima kasih", "ya", "tidak"]) {
      expect(shouldSkipPlanner(msg)).toBe(true);
    }
  });

  it("does not skip product, shipping, discount, or question messages", () => {
    expect(shouldSkipPlanner("ada stok baju?")).toBe(false);
    expect(shouldSkipPlanner("ongkir ke Bandung?")).toBe(false);
    expect(shouldSkipPlanner("kode promo DISKON10")).toBe(false);
    expect(shouldSkipPlanner("harga 2 pcs")).toBe(false);
  });
});

describe("parsePlannedActions", () => {
  it("strips unknown action names and caps at max 2 actions", () => {
    const parsed = parsePlannedActions({
      actions: [
        { action: "delete_all_orders" },
        { action: "list_categories" },
        { action: "search_products", query: "baju bayi", limit: 5 },
        { action: "get_best_sellers", limit: 3 },
      ],
    });

    expect(parsed).toHaveLength(2);
    expect(parsed[0]).toEqual({ action: "list_categories" });
    expect(parsed[1]).toEqual({
      action: "search_products",
      query: "baju bayi",
      limit: 5,
    });
  });
});

describe("formatLiveCommerceContext", () => {
  it("formats results concisely and truncates to <= 3500 chars", () => {
    const manyProducts = Array.from({ length: 10 }, (_, idx) => ({
      name: `Produk ${idx + 1} `.repeat(40),
      price: 150000 + idx * 1000,
      totalStock: 10 + idx,
      url: `https://babykita.nalaniaga.id/produk/produk-${idx + 1}`,
    }));

    const out = formatLiveCommerceContext([
      {
        action: "search_products",
        ok: true,
        data: { products: manyProducts },
      },
      {
        action: "validate_discount",
        ok: true,
        data: {
          valid: true,
          code: "DISKON10",
          discountType: "PERCENTAGE",
          value: 10,
          discountAmount: 15000,
        },
      },
    ]);

    expect(out.length).toBeLessThanOrEqual(3500);
    expect(out).toContain("Hasil Produk:");
  });
});

describe("runNalaniagaPlanner", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRecordAiUsage.mockResolvedValue(undefined);
  });

  it("executes up to 2 planned actions in parallel and logs auto_reply_planner usage", async () => {
    mockCallGeminiJson.mockResolvedValue({
      ok: true,
      model: "gemini-2.5-flash",
      provider: "gemini",
      usage: { promptTokens: 100, candidatesTokens: 30, totalTokens: 130 },
      latencyMs: 120,
      data: {
        actions: [
          { action: "search_products", query: "baju", limit: 3 },
          { action: "check_shipping", cityQuery: "Bandung" },
        ],
      },
    });
    mockClient.searchProducts.mockResolvedValue({
      ok: true,
      data: {
        products: [
          {
            name: "Baju Bayi Cotton",
            price: 85000,
            totalStock: 5,
            url: "https://babykita.nalaniaga.id/produk/baju-bayi-cotton",
          },
        ],
      },
    });
    mockClient.checkShipping.mockResolvedValue({
      ok: true,
      data: {
        rates: [{ courier: "JNE", service: "REG", cost: 18000, etd: "2-3 hari" }],
      },
    });

    const result = await runNalaniagaPlanner({
      tenantId: "tenant-1",
      conversationId: "conv-1",
      question: "ada baju bayi? ongkir ke Bandung berapa?",
      config: TEST_CONFIG,
    });

    expect(mockRecordAiUsage).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: "tenant-1",
        conversationId: "conv-1",
        feature: "auto_reply_planner",
        status: "success",
      }),
    );
    expect(mockClient.searchProducts).toHaveBeenCalledTimes(1);
    expect(mockClient.checkShipping).toHaveBeenCalledTimes(1);
    expect(result.connectorError).toBe(false);
    expect(result.executedActions).toEqual(["search_products", "check_shipping"]);
    expect(result.context).toContain("Baju Bayi Cotton");
    expect(result.context).toContain("JNE REG");
  });

  it("sets connectorError: true when all NalaNiaga fetches fail", async () => {
    mockCallGeminiJson.mockResolvedValue({
      ok: true,
      model: "gemini-2.5-flash",
      provider: "gemini",
      usage: { promptTokens: 50, candidatesTokens: 20, totalTokens: 70 },
      latencyMs: 90,
      data: {
        actions: [{ action: "list_categories" }],
      },
    });
    mockClient.listCategories.mockResolvedValue({
      ok: false,
      error: "HTTP 503",
      statusCode: 503,
    });

    const result = await runNalaniagaPlanner({
      tenantId: "tenant-1",
      question: "jual kategori apa saja?",
      config: TEST_CONFIG,
    });

    expect(result.connectorError).toBe(true);
    expect(result.context).toBe("");
    expect(result.executedActions).toEqual(["list_categories"]);
  });
});
