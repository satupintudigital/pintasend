import { z } from "zod";
import { callGeminiJson, recordAiUsage } from "@/lib/ai/gemini";
import type { CommerceConnectorClient } from "../commerce/types";
import type { NalaniagaConnectorConfig } from "./connectorStore";
import {
  createNalaniagaClient,
  type NalaniagaResult,
} from "./nalaniagaClient";

const MAX_PLANNED_ACTIONS = 2;
const MAX_CONTEXT_CHARS = 3500;

const SKIP_EXACT_SET = new Set([
  "halo",
  "hai",
  "hi",
  "hello",
  "p",
  "ping",
  "oke",
  "ok",
  "okay",
  "siap",
  "terima kasih",
  "makasih",
  "thanks",
  "thank you",
  "ya",
  "iya",
  "y",
  "tidak",
  "no",
  "engga",
  "enggak",
  "gak",
  "baik",
  "sip",
  "mantap",
  "noted",
]);

export function shouldSkipPlanner(text: string): boolean {
  const normalized = (text ?? "")
    .trim()
    .toLowerCase()
    .replace(/[!.,]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();

  if (!normalized) return true;
  if (normalized.length > 15) return false;
  if (/\d/.test(normalized) || normalized.includes("?")) return false;

  if (SKIP_EXACT_SET.has(normalized)) return true;

  return false;
}

const lineItemSchema = z.object({
  productId: z.string().trim().min(1).optional(),
  variantId: z.string().trim().min(1).optional(),
  quantity: z.number().int().positive().max(999).default(1),
});

export const plannedActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("list_categories"),
  }),
  z.object({
    action: z.literal("search_products"),
    query: z.string().trim().min(1).max(120).optional(),
    category: z.string().trim().min(1).max(100).optional(),
    minPrice: z.number().nonnegative().optional(),
    maxPrice: z.number().nonnegative().optional(),
    onSale: z.boolean().optional(),
    sort: z.string().trim().min(1).max(40).optional(),
    limit: z.number().int().min(1).max(10).optional(),
  }),
  z.object({
    action: z.literal("get_best_sellers"),
    category: z.string().trim().min(1).max(100).optional(),
    limit: z.number().int().min(1).max(10).optional(),
  }),
  z.object({
    action: z.literal("get_product_detail"),
    slug: z.string().trim().min(1).max(160).optional(),
    productId: z.string().trim().min(1).max(120).optional(),
  }),
  z.object({
    action: z.literal("check_shipping"),
    cityQuery: z.string().trim().min(1).max(100).optional(),
    city: z.string().trim().min(1).max(100).optional(),
    items: z.array(lineItemSchema).max(20).optional(),
  }),
  z.object({
    action: z.literal("validate_discount"),
    code: z.string().trim().min(1).max(64),
    subtotal: z.number().nonnegative().optional(),
    items: z.array(lineItemSchema).max(20).optional(),
  }),
]);

export type PlannedAction = z.infer<typeof plannedActionSchema>;

export interface ActionExecutionResult {
  action: PlannedAction["action"];
  ok: boolean;
  data?: unknown;
  error?: string;
}

export interface PlannerInput {
  tenantId: string;
  conversationId?: string | null;
  question: string;
  historyText?: string;
  config?: NalaniagaConnectorConfig;
  client?: CommerceConnectorClient;
}

export interface PlannerOutput {
  context: string;
  connectorError: boolean;
  executedActions: string[];
}

export function parsePlannedActions(raw: unknown): PlannedAction[] {
  const candidates = Array.isArray(raw)
    ? raw
    : raw && typeof raw === "object" && Array.isArray((raw as { actions?: unknown }).actions)
      ? (raw as { actions: unknown[] }).actions
      : [];

  const valid: PlannedAction[] = [];
  for (const item of candidates) {
    if (valid.length >= MAX_PLANNED_ACTIONS) break;
    const parsed = plannedActionSchema.safeParse(item);
    if (parsed.success) {
      valid.push(parsed.data);
    }
  }
  return valid;
}

function formatRupiah(value: unknown): string {
  const num = Number(value);
  if (!Number.isFinite(num)) return String(value ?? "");
  return `Rp${Math.round(num).toLocaleString("id-ID")}`;
}

function formatCategories(data: unknown): string {
  const obj = (data ?? {}) as {
    categories?: Array<{ name?: string; slug?: string; productCount?: number }>;
    subcategories?: Array<{ name?: string; slug?: string }>;
  };
  const cats = Array.isArray(obj.categories) ? obj.categories : [];
  if (cats.length === 0) return "Kategori: (tidak ada)";
  const lines = cats.slice(0, 20).map((c) => {
    const count =
      typeof c.productCount === "number" ? ` (${c.productCount} produk)` : "";
    return `- ${c.name ?? c.slug ?? "Kategori"}${count}`;
  });
  return `Kategori Toko:\n${lines.join("\n")}`;
}

function formatProductLine(p: Record<string, unknown>): string {
  const name = String(p.name ?? p.title ?? "Produk");
  const price = p.price !== undefined ? formatRupiah(p.price) : "-";
  const stock =
    typeof p.totalStock === "number"
      ? `stok ${p.totalStock}`
      : p.inStock === false
        ? "stok habis"
        : p.inStock === true
          ? "tersedia"
          : "";
  const url = typeof p.url === "string" && p.url ? ` | ${p.url}` : "";
  return `- ${name} | ${price}${stock ? ` | ${stock}` : ""}${url}`;
}

function formatProducts(data: unknown, label: string): string {
  const obj = (data ?? {}) as { products?: Array<Record<string, unknown>> };
  const products = Array.isArray(obj.products) ? obj.products : [];
  if (products.length === 0) return `${label}: (tidak ditemukan)`;
  const lines = products.slice(0, 10).map(formatProductLine);
  return `${label}:\n${lines.join("\n")}`;
}

function formatProductDetail(data: unknown): string {
  const obj = (data ?? {}) as {
    product?: Record<string, unknown>;
    related?: Array<Record<string, unknown>>;
  };
  const p = obj.product;
  if (!p) return "Detail Produk: (tidak ditemukan)";

  const parts: string[] = [`Detail Produk: ${formatProductLine(p).slice(2)}`];
  if (typeof p.description === "string" && p.description.trim()) {
    parts.push(`Deskripsi: ${p.description.trim().slice(0, 280)}`);
  }
  const variants = Array.isArray(p.variants)
    ? (p.variants as Array<Record<string, unknown>>)
    : [];
  if (variants.length > 0) {
    const vLines = variants.slice(0, 8).map((v) => {
      const attrs = [v.size, v.color].filter(Boolean).join("/") || String(v.sku ?? "varian");
      const price = v.price !== undefined ? ` ${formatRupiah(v.price)}` : "";
      const stock = typeof v.stock === "number" ? ` stok ${v.stock}` : "";
      return `  * ${attrs}:${price}${stock}`;
    });
    parts.push(`Varian:\n${vLines.join("\n")}`);
  }
  const related = Array.isArray(obj.related) ? obj.related : [];
  if (related.length > 0) {
    parts.push(
      `Rekomendasi Terkait:\n${related.slice(0, 3).map(formatProductLine).join("\n")}`,
    );
  }
  return parts.join("\n");
}

function formatShipping(data: unknown): string {
  const obj = (data ?? {}) as {
    matchedCities?: Array<{ name?: string; city?: string }>;
    rates?: Array<{
      courier?: string;
      service?: string;
      cost?: number;
      etd?: string;
    }>;
  };
  const rates = Array.isArray(obj.rates) ? obj.rates : [];
  if (rates.length === 0) return "Ongkir: (tarif belum ditemukan)";
  const lines = rates.slice(0, 10).map((r) => {
    const label = [r.courier, r.service].filter(Boolean).join(" ") || "Kurir";
    const cost = r.cost !== undefined ? formatRupiah(r.cost) : "-";
    const etd = r.etd ? ` (${r.etd})` : "";
    return `- ${label}: ${cost}${etd}`;
  });
  return `Estimasi Ongkir:\n${lines.join("\n")}`;
}

function formatDiscount(data: unknown): string {
  const obj = (data ?? {}) as {
    valid?: boolean;
    code?: string;
    discountType?: string;
    value?: number;
    discountAmount?: number;
    reason?: string;
  };
  const code = obj.code ?? "";
  if (!obj.valid) {
    return `Diskon ${code}: TIDAK VALID (${obj.reason ?? "syarat tidak terpenuhi"})`;
  }
  const amount =
    obj.discountAmount !== undefined
      ? `, potongan ${formatRupiah(obj.discountAmount)}`
      : "";
  const desc =
    obj.discountType === "PERCENTAGE"
      ? `${obj.value}%`
      : obj.value !== undefined
        ? formatRupiah(obj.value)
        : "";
  return `Diskon ${code}: VALID${desc ? ` (${desc})` : ""}${amount}`;
}

export function formatLiveCommerceContext(
  results: ActionExecutionResult[],
): string {
  const sections: string[] = [];

  for (const res of results) {
    if (!res.ok) continue;
    switch (res.action) {
      case "list_categories":
        sections.push(formatCategories(res.data));
        break;
      case "search_products":
        sections.push(formatProducts(res.data, "Hasil Produk"));
        break;
      case "get_best_sellers":
        sections.push(formatProducts(res.data, "Produk Terlaris"));
        break;
      case "get_product_detail":
        sections.push(formatProductDetail(res.data));
        break;
      case "check_shipping":
        sections.push(formatShipping(res.data));
        break;
      case "validate_discount":
        sections.push(formatDiscount(res.data));
        break;
    }
  }

  const combined = sections.join("\n\n").trim();
  if (combined.length <= MAX_CONTEXT_CHARS) return combined;
  return `${combined.slice(0, MAX_CONTEXT_CHARS - 3)}...`;
}

function buildPlannerPrompt(question: string, historyText?: string): string {
  const historyBlock = historyText?.trim()
    ? `Riwayat singkat:\n${historyText.trim().slice(-800)}\n\n`
    : "";

  return [
    "Anda adalah planner JSON untuk memilih maksimal 2 aksi baca data toko online NalaNiaga.",
    "Aksi yang diizinkan (hanya boleh ini):",
    '- {"action":"list_categories"}',
    '- {"action":"search_products","query"?:string,"category"?:string,"minPrice"?:number,"maxPrice"?:number,"onSale"?:boolean,"sort"?:string,"limit"?:number}',
    '- {"action":"get_best_sellers","category"?:string,"limit"?:number}',
    '- {"action":"get_product_detail","slug"?:string,"productId"?:string}',
    '- {"action":"check_shipping","cityQuery"?:string,"city"?:string,"items"?:[{"productId"?:string,"variantId"?:string,"quantity":number}]}',
    '- {"action":"validate_discount","code":string,"subtotal"?:number,"items"?:[{"productId"?:string,"variantId"?:string,"quantity":number}]}',
    "Balas HANYA JSON valid: {\"actions\": [...]} (maksimal 2 aksi, kosongkan [] jika tidak perlu data live).",
    "",
    `${historyBlock}Pesan pelanggan: ${question.trim()}`,
  ].join("\n");
}

function executeAction(
  client: CommerceConnectorClient,
  action: PlannedAction,
): Promise<NalaniagaResult<unknown>> {
  switch (action.action) {
    case "list_categories":
      return client.listCategories();
    case "search_products":
      return client.searchProducts({
        query: action.query,
        category: action.category,
        minPrice: action.minPrice,
        maxPrice: action.maxPrice,
        onSale: action.onSale,
        sort: action.sort,
        limit: action.limit,
      });
    case "get_best_sellers":
      return client.searchProducts({
        category: action.category,
        sort: "terlaris",
        limit: action.limit ?? 5,
      });
    case "get_product_detail":
      return client.getProductDetail({
        slug: action.slug,
        productId: action.productId,
      });
    case "check_shipping":
      return client.checkShipping({
        cityQuery: action.cityQuery,
        city: action.city,
        items: action.items,
      });
    case "validate_discount":
      return client.validateDiscount({
        code: action.code,
        subtotal: action.subtotal ?? 0,
        items: action.items,
      });
  }
}

export async function runNalaniagaPlanner(
  input: PlannerInput,
): Promise<PlannerOutput> {
  if (shouldSkipPlanner(input.question)) {
    return { context: "", connectorError: false, executedActions: [] };
  }

  const prompt = buildPlannerPrompt(input.question, input.historyText);
  const llmRes = await callGeminiJson<{ actions?: unknown[] }>({
    prompt,
    temperature: 0,
    tenantId: input.tenantId,
    feature: "auto_reply_planner",
  });

  await recordAiUsage({
    tenantId: input.tenantId,
    conversationId: input.conversationId ?? null,
    feature: "auto_reply_planner",
    provider: llmRes.provider,
    model: llmRes.model,
    usage: llmRes.usage,
    latencyMs: llmRes.latencyMs,
    status: llmRes.ok ? "success" : "error",
    errorMessage: llmRes.error ?? null,
    inputPreview: input.question,
    outputPreview: llmRes.ok ? JSON.stringify(llmRes.data ?? {}) : null,
  });

  if (!llmRes.ok || !llmRes.data) {
    return { context: "", connectorError: false, executedActions: [] };
  }

  const actions = parsePlannedActions(llmRes.data);
  if (actions.length === 0) {
    return { context: "", connectorError: false, executedActions: [] };
  }

  const client =
    input.client ??
    (input.config ? createNalaniagaClient(input.config) : null);
  if (!client) {
    return { context: "", connectorError: true, executedActions: [] };
  }
  const settled = await Promise.allSettled(
    actions.map((action) => executeAction(client, action)),
  );

  const executionResults: ActionExecutionResult[] = settled.map((res, idx) => {
    const actionName = actions[idx].action;
    if (res.status === "rejected") {
      return {
        action: actionName,
        ok: false,
        error: res.reason instanceof Error ? res.reason.message : "Failed",
      };
    }
    if (!res.value.ok) {
      return {
        action: actionName,
        ok: false,
        error: res.value.error,
      };
    }
    return {
      action: actionName,
      ok: true,
      data: res.value.data,
    };
  });

  const anySuccess = executionResults.some((r) => r.ok);
  if (!anySuccess) {
    return {
      context: "",
      connectorError: true,
      executedActions: executionResults.map((r) => r.action),
    };
  }

  return {
    context: formatLiveCommerceContext(executionResults),
    connectorError: false,
    executedActions: executionResults.map((r) => r.action),
  };
}
