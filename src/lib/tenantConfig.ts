// Tenant config cache — KV-backed, menghilangkan Neon queries di hot path.
//
// Sebelum: setiap POST /v1/messages memicu 5 Neon round-trips:
//   1. Device lookup (queryOne Device)
//   2. getTenantQuota (Tenant→Plan JOIN)
//   3. countMessagesThisMonth (MessageLog COUNT)
//   4. getTenantDelayInfo (Tenant→Plan + TenantAddon EXISTS)
//   5. tenantHasRemoveWatermark (TenantAddon SELECT)
//
// Sesudah: 0 Neon queries — semua dibaca dari KV cache (TTL 60s) atau D1.
// KV diisi dari Neon sekali saat cache miss, lalu dipakai berulang tanpa
// koneksi database. Cache di-invalidate saat config diubah (admin panel).

import { getBinding } from "@/lib/cf";
import { query } from "@/lib/db";
import { readMessageCount } from "./quotaCounter";
import {
  AI_CHAT_ASSISTANT_ADDON_KEY,
  AI_MEDIA_REPLY_ADDON_KEY,
  BYOK_ADDON_KEY,
  CAMPAIGN_ADDON_KEY,
  OCR_BASIC_ADDON_KEY,
  OCR_SMART_ADDON_KEY,
  OCR_STANDARD_ADDON_KEY,
  RANDOM_DELAY_ADDON_KEY,
  REMOVE_WATERMARK_ADDON_KEY,
} from "@/lib/addonKeys";

// ── KV types ────────────────────────────────────────────────────────────────

interface KvLike {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, opts?: { expirationTtl?: number }): Promise<void>;
  delete(key: string): Promise<void>;
}

// TTL KV (detik) — minimum 60 dtk. TTL logis dijaga via field `ts` embedded.
const KV_TTL_S = 60;

// ── Config shape ────────────────────────────────────────────────────────────

export interface TenantPlanConfig {
  maxDevices: number;
  maxUsers: number;
  maxMessagesPerMonth: number | null;
  maxAiRepliesPerDay?: number | null;
  includesDelay: boolean;
  includesWatermarkRemoval?: boolean;
  includesCampaign?: boolean;
  includesAiAssistant?: boolean;
  waiveActivationFee?: boolean;
  /** Jenis plan: "subscription" | "prepaid" | null (tanpa plan). */
  kind: string | null;
}

export interface TenantAddonConfig {
  removeWatermark: boolean;
  randomDelay: boolean;
  /** Modul WA Campaign (blast massal) — fitur berbayar per tenant. */
  campaign: boolean;
  /** Modul AI Chat Assistant — wajib aktif utk auto-reply AI non-demo. */
  aiChatAssistant?: boolean;
  /** Modul AI Media Reply — membuka balasan AI bergambar dari KB. */
  aiMediaReply?: boolean;
  ocrBasic?: boolean;
  ocrStandard?: boolean;
  ocrSmart?: boolean;
  byok?: boolean;
}

export interface TenantFeatureConfig {
  delayEnabled: boolean;
}

export interface CachedTenantConfig {
  plan: TenantPlanConfig;
  addons: TenantAddonConfig;
  features: TenantFeatureConfig;
  /** Message count bulan berjalan (WIB) — di-cache 60s. */
  messageCount: number;
  /** Timestamp pertama kali tenant berstatus paid (untuk promo bulan ke-1 Medium 1×). */
  firstPaidAt?: string | null;
  ts: number;
}

// Default: tanpa plan, tanpa addon, tanpa delay, count 0.
const EMPTY_CONFIG: Omit<CachedTenantConfig, "ts"> = {
  plan: {
    maxDevices: 0,
    maxUsers: 0,
    maxMessagesPerMonth: null,
    maxAiRepliesPerDay: null,
    includesDelay: false,
    includesWatermarkRemoval: false,
    includesCampaign: false,
    includesAiAssistant: false,
    waiveActivationFee: false,
    kind: null,
  },
  addons: {
    removeWatermark: false,
    randomDelay: false,
    campaign: false,
    aiChatAssistant: false,
    aiMediaReply: false,
    ocrBasic: false,
    ocrStandard: false,
    ocrSmart: false,
    byok: false,
  },
  features: { delayEnabled: false },
  messageCount: 0,
};

/**
 * Kondisi WHERE addon tenant yang AKTIF & belum kedaluwarsa — disentralisasi
 * agar semua query TenantAddon konsisten. `activeUntil` null = grant permanen
 * (platform manual); timestamp = kedaluwarsa (addon mandiri via billing).
 * Alias opsional utk query ber-join (mis. `tenantAddonActiveWhere("a")`).
 */
export function tenantAddonActiveWhere(alias = ""): string {
  const p = alias ? `${alias}.` : "";
  return `${p}active = true AND (${p}"activeUntil" IS NULL OR ${p}"activeUntil" > now())`;
}

// ── KV helpers ──────────────────────────────────────────────────────────────

function cacheKey(tenantId: string): string {
  return `tenant:${tenantId}:config`;
}

async function readCache(tenantId: string): Promise<CachedTenantConfig | null> {
  try {
    const kv = await getBinding<KvLike>("PINTSEND_CACHE");
    const raw = await kv.get(cacheKey(tenantId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedTenantConfig;
    if (Date.now() - parsed.ts > KV_TTL_S * 1000) return null;
    return parsed;
  } catch {
    return null;
  }
}

async function writeCache(tenantId: string, config: CachedTenantConfig): Promise<void> {
  try {
    const kv = await getBinding<KvLike>("PINTSEND_CACHE");
    await kv.put(cacheKey(tenantId), JSON.stringify(config), {
      expirationTtl: KV_TTL_S,
    });
  } catch {
    // KV tidak tersedia (dev/test) — ignore.
  }
}

// ── Neon fetch (sekali saat cache miss) ─────────────────────────────────────

async function fetchFromNeon(tenantId: string): Promise<CachedTenantConfig> {
  // Satu query gabungan: Tenant→Plan + addons + delay (tanpa COUNT MessageLog).
  // Quota message count dibaca dari counter D1 (lihat quotaCounter.readMessageCount).


  const rows = await query<{
    maxDevices: number | null;
    maxUsers: number | null;
    maxMessagesPerMonth: number | null;
    maxAiRepliesPerDay: number | null;
    includesDelay: boolean | null;
    includesWatermarkRemoval: boolean | null;
    includesCampaign: boolean | null;
    includesAiAssistant: boolean | null;
    waiveActivationFee: boolean | null;
    kind: string | null;
    delayEnabled: boolean | null;
    firstPaidAt: string | Date | null;
    removeWm: boolean | null;
    randomDelay: boolean | null;
    campaignAddon: boolean | null;
    aiChatAssistant: boolean | null;
    aiMediaReply: boolean | null;
    ocrBasic: boolean | null;
    ocrStandard: boolean | null;
    ocrSmart: boolean | null;
    byok: boolean | null;
  }>(
    `SELECT
       p."maxDevices", p."maxUsers", p."maxMessagesPerMonth", p."maxAiRepliesPerDay",
       p."includesDelay", p."includesWatermarkRemoval", p."includesCampaign",
       p."includesAiAssistant", p."waiveActivationFee", p.kind,
       t."delayEnabled",
       t."firstPaidAt",
       EXISTS(SELECT 1 FROM "TenantAddon" a WHERE a."tenantId" = t.id AND a.key = '${REMOVE_WATERMARK_ADDON_KEY}' AND ${tenantAddonActiveWhere("a")}) AS "removeWm",
       EXISTS(SELECT 1 FROM "TenantAddon" a WHERE a."tenantId" = t.id AND a.key = '${RANDOM_DELAY_ADDON_KEY}' AND ${tenantAddonActiveWhere("a")}) AS "randomDelay",
       EXISTS(SELECT 1 FROM "TenantAddon" a WHERE a."tenantId" = t.id AND a.key = '${CAMPAIGN_ADDON_KEY}' AND ${tenantAddonActiveWhere("a")}) AS "campaignAddon",
       EXISTS(SELECT 1 FROM "TenantAddon" a WHERE a."tenantId" = t.id AND a.key = '${AI_CHAT_ASSISTANT_ADDON_KEY}' AND ${tenantAddonActiveWhere("a")}) AS "aiChatAssistant",
       EXISTS(SELECT 1 FROM "TenantAddon" a WHERE a."tenantId" = t.id AND a.key = '${AI_MEDIA_REPLY_ADDON_KEY}' AND ${tenantAddonActiveWhere("a")}) AS "aiMediaReply",
       EXISTS(SELECT 1 FROM "TenantAddon" a WHERE a."tenantId" = t.id AND a.key = '${OCR_BASIC_ADDON_KEY}' AND ${tenantAddonActiveWhere("a")}) AS "ocrBasic",
       EXISTS(SELECT 1 FROM "TenantAddon" a WHERE a."tenantId" = t.id AND a.key = '${OCR_STANDARD_ADDON_KEY}' AND ${tenantAddonActiveWhere("a")}) AS "ocrStandard",
       EXISTS(SELECT 1 FROM "TenantAddon" a WHERE a."tenantId" = t.id AND a.key = '${OCR_SMART_ADDON_KEY}' AND ${tenantAddonActiveWhere("a")}) AS "ocrSmart",
       EXISTS(SELECT 1 FROM "TenantAddon" a WHERE a."tenantId" = t.id AND a.key = '${BYOK_ADDON_KEY}' AND ${tenantAddonActiveWhere("a")}) AS "byok"
     FROM "Tenant" t LEFT JOIN "Plan" p ON p.id = t."planId"
     WHERE t.id = $1`,
    [tenantId],

  );

  const row = rows[0];
  if (!row) return { ...EMPTY_CONFIG, ts: Date.now() };

  const includesWatermarkRemoval = row.includesWatermarkRemoval ?? false;
  const includesCampaign = row.includesCampaign ?? false;
  const includesAiAssistant = row.includesAiAssistant ?? false;

  return {
    plan: {
      maxDevices: row.maxDevices ?? 0,
      maxUsers: row.maxUsers ?? 0,
      maxMessagesPerMonth: row.maxMessagesPerMonth ?? null,
      maxAiRepliesPerDay: row.maxAiRepliesPerDay ?? null,
      includesDelay: row.includesDelay ?? false,
      includesWatermarkRemoval,
      includesCampaign,
      includesAiAssistant,
      waiveActivationFee: row.waiveActivationFee ?? false,
      kind: row.kind ?? null,
    },
    addons: {
      removeWatermark: includesWatermarkRemoval || (row.removeWm ?? false),
      randomDelay: row.randomDelay ?? false,
      campaign: includesCampaign || (row.campaignAddon ?? false),
      aiChatAssistant: includesAiAssistant || (row.aiChatAssistant ?? false),
      aiMediaReply: row.aiMediaReply ?? false,
      ocrBasic: row.ocrBasic ?? false,
      ocrStandard: row.ocrStandard ?? false,
      ocrSmart: row.ocrSmart ?? false,
      byok: row.byok ?? false,
    },
    features: {
      delayEnabled: row.delayEnabled ?? false,
    },
    // Self-healing: baris D1 ada = 0 query Neon; belum ada = COUNT dari Neon + seed.
    messageCount: await readMessageCount(tenantId),
    firstPaidAt: row.firstPaidAt ? new Date(row.firstPaidAt).toISOString() : null,
    ts: Date.now(),
  };
}

// ── Public API ──────────────────────────────────────────────────────────────

/** Dapatkan config tenant — KV cache first, fallback Neon. */
export async function getTenantConfig(tenantId: string): Promise<CachedTenantConfig> {
  const cached = await readCache(tenantId);
  if (cached) return cached;
  const config = await fetchFromNeon(tenantId);
  await writeCache(tenantId, config);
  return config;
}

/** Invalidate cache saat config diubah (admin panel). */
export async function invalidateTenantConfig(tenantId: string): Promise<void> {
  try {
    const kv = await getBinding<KvLike>("PINTSEND_CACHE");
    await kv.delete(cacheKey(tenantId));
  } catch {
    // ignore
  }
}
