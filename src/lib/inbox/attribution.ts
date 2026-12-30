// Atribusi sumber percakapan: iklan Click-to-WhatsApp (CTWA) & UTM.
// Pure module — aman dipakai di server (webhook) maupun client (Inbox/analytics).

export type AttributionSource = "ctwa" | "utm";

export interface ConversationAttribution {
  source: AttributionSource;
  /** Label ringkas untuk badge UI, mis. headline iklan atau utm_campaign. */
  label: string;
  adId?: string;
  clickId?: string;
  headline?: string;
  sourceUrl?: string;
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
  utmContent?: string;
  utmTerm?: string;
  capturedAt: string;
}

function asString(v: unknown): string {
  return typeof v === "string" ? v.trim() : "";
}

function pickAdReferral(metadata: unknown): Record<string, unknown> | null {
  if (!metadata || typeof metadata !== "object") return null;
  const meta = metadata as Record<string, unknown>;
  if (meta.adReferral && typeof meta.adReferral === "object" && !Array.isArray(meta.adReferral)) {
    return meta.adReferral as Record<string, unknown>;
  }
  // Sebagian payload Gateway meneruskan adReferral langsung di root data.
  if (
    (typeof meta.sourceId === "string" || typeof meta.headline === "string" || typeof meta.clickId === "string") &&
    (typeof meta.sourceUrl === "string" || typeof meta.conversionSource === "string")
  ) {
    return meta;
  }
  return null;
}

/** Ekstrak URL pertama dari teks pesan. */
function firstUrl(text: string): URL | null {
  const match = text.match(/https?:\/\/[^\s<>"')\]]+/i);
  if (!match) return null;
  try {
    return new URL(match[0]);
  } catch {
    return null;
  }
}

export function extractAttribution(input: {
  body?: string | null;
  metadata?: unknown;
}): ConversationAttribution | null {
  const capturedAt = new Date().toISOString();

  const ad = pickAdReferral(input.metadata);
  if (ad) {
    const adId = asString(ad.sourceId) || asString(ad.id) || asString(ad.adId);
    const clickId = asString(ad.clickId) || asString(ad.ctwaClid) || asString(ad.sourceId);
    const headline = asString(ad.headline) || asString(ad.title);
    const sourceUrl = asString(ad.sourceUrl) || asString(ad.url) || asString(ad.link);
    const label = headline || sourceUrl || "Iklan CTWA";
    return {
      source: "ctwa",
      label: label.slice(0, 180),
      ...(adId ? { adId } : {}),
      ...(clickId ? { clickId } : {}),
      ...(headline ? { headline: headline.slice(0, 180) } : {}),
      ...(sourceUrl ? { sourceUrl: sourceUrl.slice(0, 500) } : {}),
      capturedAt,
    };
  }

  const body = typeof input.body === "string" ? input.body : "";
  if (!body) return null;
  const url = firstUrl(body);
  if (!url) return null;
  const params = url.searchParams;
  const utmSource = params.get("utm_source")?.trim() || "";
  const utmMedium = params.get("utm_medium")?.trim() || "";
  const utmCampaign = params.get("utm_campaign")?.trim() || "";
  const utmContent = params.get("utm_content")?.trim() || "";
  const utmTerm = params.get("utm_term")?.trim() || "";
  if (!utmSource && !utmMedium && !utmCampaign && !utmContent && !utmTerm) return null;

  return {
    source: "utm",
    label: (utmCampaign || utmSource || utmMedium || "UTM").slice(0, 180),
    ...(utmSource ? { utmSource } : {}),
    ...(utmMedium ? { utmMedium } : {}),
    ...(utmCampaign ? { utmCampaign } : {}),
    ...(utmContent ? { utmContent } : {}),
    ...(utmTerm ? { utmTerm } : {}),
    sourceUrl: url.toString().slice(0, 500),
    capturedAt,
  };
}

export function parseAttributionJson(raw: unknown): ConversationAttribution | null {
  if (!raw) return null;
  if (typeof raw === "object") {
    const obj = raw as Partial<ConversationAttribution>;
    if (obj.source === "ctwa" || obj.source === "utm") {
      return obj as ConversationAttribution;
    }
    return null;
  }
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed === "{}") return null;
  try {
    const parsed = JSON.parse(trimmed) as Partial<ConversationAttribution>;
    if (parsed && (parsed.source === "ctwa" || parsed.source === "utm")) {
      return parsed as ConversationAttribution;
    }
  } catch {
    /* ignore */
  }
  return null;
}

export function attributionSourceLabel(source: string): string {
  if (source === "ctwa") return "Iklan CTWA";
  if (source === "utm") return "UTM";
  if (source === "direct") return "Langsung";
  return source;
}

export function attributionBadgeText(attr: ConversationAttribution): string {
  if (attr.source === "ctwa") return "Iklan CTWA";
  return `UTM: ${attr.label}`;
}
