import { getStatusMeta } from "@/lib/statusMeta";
import type {
  AiInsightSnapshotRecord,
  InsightModeBillingSummary,
} from "@/lib/ai/insightsEngine";

const PUBLIC_CHANNEL_LABELS: Record<string, string> = {
  whatsapp: "WhatsApp",
  wa: "WhatsApp",
  instagram: "Instagram",
  ig: "Instagram",
  messenger: "Messenger",
  fb: "Facebook",
  facebook: "Facebook",
  telegram: "Telegram",
  webchat: "Web Chat",
  web: "Web Chat",
  email: "Email",
  tiktok: "TikTok",
  livechat: "Livechat",
  unknown: "Lainnya",
};

export function formatChannelLabel(channelType: string | null | undefined): string {
  const key = (channelType ?? "").trim().toLowerCase();
  if (!key || key === "unknown") return "Lainnya";
  if (key === "wa" || key.startsWith("whatsapp")) return "WhatsApp";
  if (PUBLIC_CHANNEL_LABELS[key]) return PUBLIC_CHANNEL_LABELS[key];
  return getStatusMeta("channelType", key).label;
}

export function groupChannelBreakdownForDisplay(
  breakdown: ReadonlyArray<{ channelType: string; conversations: number; sharePct: number }>,
): Array<{ label: string; conversations: number; sharePct: number }> {
  const grouped = new Map<string, { label: string; conversations: number; sharePct: number }>();
  for (const item of breakdown) {
    const label = formatChannelLabel(item.channelType);
    const existing = grouped.get(label);
    const convs = Number.isFinite(item.conversations) ? item.conversations : 0;
    const share = Number.isFinite(item.sharePct) ? item.sharePct : 0;
    if (existing) {
      existing.conversations += convs;
      existing.sharePct = Math.round((existing.sharePct + share) * 10) / 10;
    } else {
      grouped.set(label, { label, conversations: convs, sharePct: Math.round(share * 10) / 10 });
    }
  }
  return Array.from(grouped.values()).sort((a, b) => b.conversations - a.conversations);
}

export const DAY_LABELS_ID = ["Sen", "Sel", "Rab", "Kam", "Jum", "Sab", "Min"] as const;
export const DAY_LABELS_FULL_ID = [
  "Senin",
  "Selasa",
  "Rabu",
  "Kamis",
  "Jumat",
  "Sabtu",
  "Minggu",
] as const;

const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/;
const CSV_QUOTE_RE = /[",\n\r]/;

export function formatWibHourLabel(dayIndex: number, hour: number): string {
  const safeDay = Number.isFinite(dayIndex)
    ? Math.max(0, Math.min(6, Math.floor(dayIndex)))
    : 0;
  const safeHour = Number.isFinite(hour)
    ? Math.max(0, Math.min(23, Math.floor(hour)))
    : 0;
  const hh = String(safeHour).padStart(2, "0");
  return `${DAY_LABELS_FULL_ID[safeDay]} ${hh}:00 WIB`;
}

export function heatmapLevel(value: number, max: number): 0 | 1 | 2 | 3 | 4 {
  if (!Number.isFinite(value) || !Number.isFinite(max) || value <= 0 || max <= 0) {
    return 0;
  }
  const ratio = value / max;
  if (ratio <= 0.25) return 1;
  if (ratio <= 0.5) return 2;
  if (ratio <= 0.75) return 3;
  return 4;
}

export function escapeCsvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return "";
  let str = String(value);
  if (FORMULA_PREFIX_RE.test(str)) {
    str = `'${str}`;
  }
  if (CSV_QUOTE_RE.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildInsightsCsv(snapshot: AiInsightSnapshotRecord): string {
  const header = [
    "Section",
    "Title",
    "Count",
    "SharePct",
    "Sentiment",
    "QualityOrCategory",
    "Detail",
    "SampleOrKeywords",
  ];
  const rows: Array<Array<string | number | null | undefined>> = [header];

  for (const intent of snapshot.insights.topIntents ?? []) {
    rows.push([
      "Intent",
      intent.name,
      intent.countEstimate,
      intent.sharePct,
      intent.sentiment,
      intent.resolutionQuality,
      intent.impactNote,
      (intent.sampleQuestions ?? []).join(" | "),
    ]);
  }

  for (const gap of snapshot.insights.knowledgeGaps ?? []) {
    const detail = [gap.question, gap.reason].filter(Boolean).join(" | ");
    rows.push([
      "Knowledge Gap",
      gap.topic,
      gap.frequencyEstimate,
      "",
      "",
      gap.suggestedKb?.category ?? "",
      detail,
      gap.suggestedKb?.keywords ?? "",
    ]);
  }

  return rows.map((row) => row.map(escapeCsvCell).join(",")).join("\n");
}

export function formatFirstResponse(sec: number | null): string {
  if (sec === null || !Number.isFinite(sec) || sec < 0) return "—";
  const total = Math.round(sec);
  if (total < 60) return `${total} dtk`;
  if (total < 3600) {
    const minutes = Math.floor(total / 60);
    const seconds = total % 60;
    return seconds > 0 ? `${minutes} mnt ${seconds} dtk` : `${minutes} mnt`;
  }
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  return minutes > 0 ? `${hours} jam ${minutes} mnt` : `${hours} jam`;
}

export function formatInsightBillingBadge(
  summary: InsightModeBillingSummary | null | undefined,
  isSandbox: boolean,
): string {
  if (isSandbox) return "Sandbox (Gratis)";
  if (!summary) return "";

  switch (summary.nextBillingSource) {
    case "included_free":
      return `Gratis (sisa ${summary.remainingFree}/${summary.included} bln ini)`;
    case "plan_credit":
      return `${summary.creditCost ?? 5} Kredit AI`;
    case "ai_wallet":
      return `Est. ~Rp ${summary.estimatedWalletIdr.toLocaleString("id-ID")} (Wallet −35%)`;
    case "pay_per_use":
      return `Est. ~Rp ${summary.estimatedPpuIdr.toLocaleString("id-ID")} (Pay-per-Use)`;
    case "sandbox":
      return "Sandbox (Gratis)";
    default:
      return "";
  }
}

export function formatSnapshotBillingTag(
  mode?: string | null,
  billingSource?: string | null,
): { modeLabel: string; sourceLabel: string } {
  const modeLabel = mode === "deep" ? "Mendalam" : "Standar";
  let sourceLabel = "Kredit";
  switch (billingSource) {
    case "included_free":
      sourceLabel = "Gratis";
      break;
    case "plan_credit":
      sourceLabel = "Kredit";
      break;
    case "ai_wallet":
      sourceLabel = "Wallet";
      break;
    case "pay_per_use":
      sourceLabel = "PPU";
      break;
    case "sandbox":
      sourceLabel = "Sandbox";
      break;
    default:
      sourceLabel = "Kredit";
      break;
  }
  return { modeLabel, sourceLabel };
}
