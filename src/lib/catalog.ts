// ─── Katalog publik (halaman harga & checkout) ──────────────────────────────
// Sumber data: tabel Plan + Addon + PlatformSetting. Dipakai di endpoint
// /api/public/catalog (tanpa auth), halaman Pricing, Register, dan Checkout.
// Harga dihitung server-side dari katalog — jangan pernah percaya client.

import { query } from "@/lib/db";
import { getPlatformSetting } from "@/lib/platformSettings";

export type CatalogScope = "umkm" | "campus";

export function normalizeCatalogScope(raw: unknown): CatalogScope {
  return raw === "campus" ? "campus" : "umkm";
}

export interface PublicPlan {
  id: string;
  name: string;
  tagline: string;
  kind: string; // "subscription" | "prepaid"
  catalogScope?: CatalogScope;
  priceMonthly: number | null;
  pricePerMessage: number | null; // hanya untuk kind=prepaid
  maxMessagesPerMonth: number | null;
  maxDevices: number;
  maxUsers: number;
  maxStorageMb: number;
  maxFaq: number | null;
  maxMonthlyActiveUsers: number | null;
  maxContacts: number | null;
  maxAiRepliesPerMonth: number | null;
  maxCampaignsPerMonth: number | null;
  maxBroadcastRecipients: number | null;
  includedInsightsStandardPerMonth?: number;
  includedInsightsDeepPerMonth?: number;
  includesDelay: boolean;
  includesWatermarkRemoval?: boolean;
  includesCampaign?: boolean;
  includesAiAssistant?: boolean;
  waiveActivationFee?: boolean;
  isPublic?: boolean;
  features: string[];
}

export interface PublicAddon {
  key: string;
  name: string;
  tagline: string;
  priceMonthly: number | null;
}

export interface PublicCatalogSettings {
  activationFeeRp: number;
  creditPerMessageRp: number;
  creditMinTopupRp: number;
  orderExpiryMinutes: number;
}

export interface PublicCatalog {
  plans: PublicPlan[];
  addons: PublicAddon[];
  settings: PublicCatalogSettings;
  scope?: CatalogScope;
}

function limitLabel(n: number | null | undefined): string {
  return n == null ? "Unlimited" : n.toLocaleString("id-ID");
}

interface FeatureSource {
  kind: string;
  maxDevices?: number | null;
  maxUsers?: number | null;
  maxMessagesPerMonth?: number | null;
  maxStorageMb?: number | null;
  maxFaq?: number | null;
  maxMonthlyActiveUsers?: number | null;
  maxAiRepliesPerMonth?: number | null;
  includedInsightsStandardPerMonth?: number;
  includedInsightsDeepPerMonth?: number;
  includesDelay?: boolean;
  includesWatermarkRemoval?: boolean;
  includesAiAssistant?: boolean;
  waiveActivationFee?: boolean;
}

/** Fitur ringkas kartu paket landing — dihitung dari limit Plan aktif. */
export function buildPlanFeatures(p: FeatureSource): string[] {
  const features: string[] = [];
  if (p.kind === "prepaid") {
    features.push("Fleksibel sesuai pemakaian");
  } else if (p.maxMessagesPerMonth != null) {
    features.push(`${p.maxMessagesPerMonth.toLocaleString("id-ID")} pesan/bulan`);
  } else {
    features.push("Unlimited pesan");
  }
  if (p.maxDevices != null) {
    features.push(`${p.maxDevices.toLocaleString("id-ID")} perangkat WhatsApp`);
  }
  if (p.maxUsers != null) {
    features.push(`${p.maxUsers.toLocaleString("id-ID")} user`);
  }
  if (p.maxAiRepliesPerMonth != null && p.includesAiAssistant) {
    features.push(`${p.maxAiRepliesPerMonth.toLocaleString("id-ID")} Kredit AI/bulan`);
  }
  const insightStd = Number(p.includedInsightsStandardPerMonth ?? 0);
  const insightDeep = Number(p.includedInsightsDeepPerMonth ?? 0);
  if (insightStd > 0 && insightDeep > 0) {
    features.push(`Gratis ${insightStd}× AI Insight Standar + ${insightDeep}× Mendalam/bln`);
  } else if (insightStd > 0) {
    features.push(`Gratis ${insightStd}× AI Insight Standar/bln`);
  } else if (insightDeep > 0) {
    features.push(`Gratis ${insightDeep}× AI Insight Mendalam/bln`);
  }
  if (p.maxStorageMb != null && p.waiveActivationFee) {
    const gb = Math.round((p.maxStorageMb / 1024) * 10) / 10;
    features.push(p.maxStorageMb >= 1024 ? `${gb} GB storage media` : `${p.maxStorageMb.toLocaleString("id-ID")} MB storage media`);
  }
  if (p.maxFaq != null || p.maxMonthlyActiveUsers != null) {
    features.push(`${limitLabel(p.maxFaq)} FAQ · ${limitLabel(p.maxMonthlyActiveUsers)} MAU`);
  }
  if (p.includesWatermarkRemoval) features.push("Hapus watermark termasuk");
  if (p.includesDelay) features.push("Random delay termasuk");
  if (p.waiveActivationFee) features.push("Bebas biaya aktivasi (min. 3 bln)");
  return features;
}

export async function getCatalog(opts?: {
  includeNonPublic?: boolean;
  scope?: CatalogScope;
}): Promise<PublicCatalog> {
  const includeNonPublic = opts?.includeNonPublic === true;
  const scope = opts?.scope;
  const whereClause =
    scope === "campus"
      ? `WHERE "isActive" = true AND "catalogScope" = 'campus' ORDER BY "sortOrder" ASC, name ASC`
      : scope === "umkm"
        ? `WHERE "isActive" = true AND "isPublic" = true AND "catalogScope" = 'umkm' ORDER BY "sortOrder" ASC, name ASC`
        : includeNonPublic
          ? 'WHERE "isActive" = true ORDER BY "sortOrder" ASC, name ASC'
          : 'WHERE "isActive" = true AND "isPublic" = true ORDER BY "sortOrder" ASC, name ASC';
  const planRows = await query<{
    id: string;
    name: string;
    tagline: string;
    kind: string;
    catalogScope?: CatalogScope;
    isPublic: boolean;
    priceMonthly: number | null;
    maxMessagesPerMonth: number | null;
    maxDevices: number;
    maxUsers: number;
    maxStorageMb: number;
    maxFaq: number | null;
    maxMonthlyActiveUsers: number | null;
    maxContacts: number | null;
    maxAiRepliesPerMonth: number | null;
    maxCampaignsPerMonth: number | null;
    maxBroadcastRecipients: number | null;
    includedInsightsStandardPerMonth?: number;
    includedInsightsDeepPerMonth?: number;
    includesDelay: boolean;
    includesWatermarkRemoval: boolean;
    includesCampaign: boolean;
    includesAiAssistant: boolean;
    waiveActivationFee: boolean;
  }>(
    'SELECT id, name, tagline, kind, "catalogScope", "isPublic", "priceMonthly", "maxMessagesPerMonth", "maxDevices", "maxUsers", ' +
      '"maxStorageMb", "maxFaq", "maxMonthlyActiveUsers", "maxContacts", "maxAiRepliesPerMonth", ' +
      '"maxCampaignsPerMonth", "maxBroadcastRecipients", "includedInsightsStandardPerMonth", "includedInsightsDeepPerMonth", "includesDelay", ' +
      '"includesWatermarkRemoval", "includesCampaign", "includesAiAssistant", "waiveActivationFee" FROM "Plan" ' +
      whereClause,
  );
  const addonRows = await query<{
    key: string;
    name: string;
    tagline: string;
    priceMonthly: number | null;
  }>(
    'SELECT key, name, tagline, "priceMonthly" FROM "Addon" WHERE "isActive" = true ORDER BY name ASC',
  );
  const num = async (k: string, d: number) => {
    const v = await getPlatformSetting(k);
    return typeof v === "number" ? v : d;
  };
  const settings: PublicCatalogSettings = {
    activationFeeRp: await num("activation_fee_rp", 350000),
    creditPerMessageRp: await num("credit_price_per_message", 600),
    creditMinTopupRp: await num("credit_min_topup_rp", 20000),
    orderExpiryMinutes: await num("order_expiry_minutes", 1440),
  };
  return {
    plans: planRows.map((p) => ({
      ...p,
      catalogScope: normalizeCatalogScope(p.catalogScope),
      pricePerMessage: p.kind === "prepaid" ? settings.creditPerMessageRp : null,
      features: buildPlanFeatures(p),
    })),
    addons: addonRows,
    settings,
    ...(scope ? { scope } : {}),
  };
}

export async function getCatalogForScope(scope: CatalogScope): Promise<PublicCatalog> {
  return getCatalog({ scope });
}

export async function getPublicCatalog(): Promise<PublicCatalog> {
  return getCatalog({ includeNonPublic: false, scope: "umkm" });
}

/** Katalog billing server-side — mencakup plan non-publik (Kampus Starter/Pro) yang isActive. */
export async function getBillingCatalog(): Promise<PublicCatalog> {
  return getCatalog({ includeNonPublic: true });
}