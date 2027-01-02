import { describe, expect, it } from "vitest";
import type {
  AiInsightSnapshotRecord,
  InsightModeBillingSummary,
} from "@/lib/ai/insightsEngine";
import {
  DAY_LABELS_FULL_ID,
  DAY_LABELS_ID,
  buildInsightsCsv,
  escapeCsvCell,
  formatChannelLabel,
  formatFirstResponse,
  formatInsightBillingBadge,
  formatSnapshotBillingTag,
  formatWibHourLabel,
  groupChannelBreakdownForDisplay,
  heatmapLevel,
} from "./insightsHelpers";

function makeSnapshot(overrides: Partial<AiInsightSnapshotRecord> = {}): AiInsightSnapshotRecord {
  const emptyMatrix = () => Array.from({ length: 7 }, () => Array.from({ length: 24 }, () => 0));
  return {
    id: "snap-1",
    tenantId: "tenant-1",
    scope: "tenant",
    periodStart: "2026-12-01",
    periodEnd: "2026-12-30",
    rangeDays: 30,
    sampleCount: 50,
    totalConversations: 120,
    totalMessages: 640,
    creditCost: 3,
    model: "gemini-test",
    createdByUserId: "user-1",
    mode: "standard",
    billingSource: "plan_credit",
    walletChargedIdr: 0,
    monthKey: "2026-12",
    createdAt: "2026-12-31T01:00:00.000Z",
    metrics: {
      rangeDays: 30,
      periodStart: "2026-12-01",
      periodEnd: "2026-12-30",
      totalConversations: 120,
      totalIncomingMessages: 320,
      totalOutgoingMessages: 320,
      uniqueContacts: 90,
      returningContacts: 20,
      handoffCount: 15,
      handoffRatePct: 12.5,
      avgFirstResponseSec: 125,
      csatAvg: 4.5,
      csatCount: 12,
      leadCount: 8,
      heatmap7x24: emptyMatrix(),
      handoffHeatmap7x24: emptyMatrix(),
      peakHours: [{ dayIndex: 4, hour: 9, label: "Jumat 09:00 WIB", count: 14 }],
      handoffPeakSlots: [],
      dailyTrend: [],
      channelBreakdown: [],
    },
    insights: {
      executiveSummary: "Ringkasan",
      topIntents: [
        {
          name: "=HYPERLINK(\"http://evil\")",
          countEstimate: 42,
          sharePct: 35,
          sentiment: "positive",
          resolutionQuality: "good",
          sampleQuestions: ["+SUM(1,2)", "harga paket?"],
          sampleConversationIds: ["c-1"],
          impactNote: "Dampak tinggi",
        },
        {
          name: "Jam operasional, weekend",
          countEstimate: 18,
          sharePct: 15,
          sentiment: "neutral",
          resolutionQuality: "mixed",
          sampleQuestions: ["Buka jam \"berapa\"?"],
          sampleConversationIds: ["c-2"],
          impactNote: "Perlu konsistensi",
        },
      ],
      sentimentSummary: {
        positivePct: 60,
        neutralPct: 30,
        negativePct: 10,
        topComplaints: ["Lambat"],
      },
      knowledgeGaps: [
        {
          topic: "@CMD('calc')",
          question: "-2+3 apa ini?",
          frequencyEstimate: 9,
          reason: "Belum ada di FAQ",
          suggestedKb: {
            title: "Info Refund",
            category: "Kebijakan",
            content: "Refund diproses 3 hari kerja.",
            keywords: "refund, batal",
          },
          sampleConversationIds: ["c-3"],
        },
      ],
      peakHourInsight: "Puncak Jumat pagi",
      actionRecommendations: [],
    },
    ...overrides,
  };
}

describe("insightsHelpers", () => {
  it("exports Indonesian day labels", () => {
    expect(DAY_LABELS_ID).toEqual(["Sen", "Sel", "Rab", "Kam", "Jum", "Sab", "Min"]);
    expect(DAY_LABELS_FULL_ID).toEqual([
      "Senin",
      "Selasa",
      "Rabu",
      "Kamis",
      "Jumat",
      "Sabtu",
      "Minggu",
    ]);
  });

  describe("formatWibHourLabel", () => {
    it("formats day index and padded hour in WIB", () => {
      expect(formatWibHourLabel(4, 9)).toBe("Jumat 09:00 WIB");
      expect(formatWibHourLabel(0, 0)).toBe("Senin 00:00 WIB");
      expect(formatWibHourLabel(6, 23)).toBe("Minggu 23:00 WIB");
    });

    it("clamps out-of-range dayIndex and hour", () => {
      expect(formatWibHourLabel(-3, -5)).toBe("Senin 00:00 WIB");
      expect(formatWibHourLabel(12, 30)).toBe("Minggu 23:00 WIB");
      expect(formatWibHourLabel(2.7, 14.9)).toBe("Rabu 14:00 WIB");
    });
  });

  describe("heatmapLevel", () => {
    it("returns 0 when value or max is <= 0", () => {
      expect(heatmapLevel(0, 10)).toBe(0);
      expect(heatmapLevel(5, 0)).toBe(0);
      expect(heatmapLevel(0, 0)).toBe(0);
      expect(heatmapLevel(-2, 10)).toBe(0);
    });

    it("returns 4 at max and above", () => {
      expect(heatmapLevel(10, 10)).toBe(4);
      expect(heatmapLevel(15, 10)).toBe(4);
    });

    it("maps intermediate values into quartiles 1..3", () => {
      expect(heatmapLevel(1, 100)).toBe(1);
      expect(heatmapLevel(25, 100)).toBe(1);
      expect(heatmapLevel(26, 100)).toBe(2);
      expect(heatmapLevel(50, 100)).toBe(2);
      expect(heatmapLevel(51, 100)).toBe(3);
      expect(heatmapLevel(75, 100)).toBe(3);
      expect(heatmapLevel(76, 100)).toBe(4);
    });
  });

  describe("escapeCsvCell", () => {
    it("returns empty string for null and undefined", () => {
      expect(escapeCsvCell(null)).toBe("");
      expect(escapeCsvCell(undefined)).toBe("");
    });

    it("prefixes formula-injection characters with single quote", () => {
      expect(escapeCsvCell("=CMD()")).toBe("'=CMD()");
      expect(escapeCsvCell("+1+1")).toBe("'+1+1");
      expect(escapeCsvCell("-2")).toBe("'-2");
      expect(escapeCsvCell("@SUM")).toBe("'@SUM");
      expect(escapeCsvCell("\tfoo")).toBe("'\tfoo");
      expect(escapeCsvCell("\rfoo")).toBe("\"'\\rfoo\"".replace("\\r", "\r"));
    });

    it("escapes double quotes and wraps values containing commas, quotes, or newlines", () => {
      expect(escapeCsvCell('a,b')).toBe('"a,b"');
      expect(escapeCsvCell('say "hi"')).toBe('"say ""hi"""');
      expect(escapeCsvCell("line1\nline2")).toBe('"line1\nline2"');
      expect(escapeCsvCell('=1,"2"')).toBe('"\'=1,""2"""');
    });

    it("passes plain strings and positive numbers through", () => {
      expect(escapeCsvCell("Halo")).toBe("Halo");
      expect(escapeCsvCell(42)).toBe("42");
      expect(escapeCsvCell(0)).toBe("0");
    });
  });

  describe("buildInsightsCsv", () => {
    it("includes header row, intent rows, and knowledge gap rows sanitized against formulas", () => {
      const csv = buildInsightsCsv(makeSnapshot());
      const lines = csv.split("\n");
      expect(lines[0]).toBe(
        "Section,Title,Count,SharePct,Sentiment,QualityOrCategory,Detail,SampleOrKeywords",
      );
      expect(csv).toContain("Intent,\"'=HYPERLINK(\"\"http://evil\"\")\",42,35,positive,good,");
      expect(csv).toContain("'+SUM(1,2)");
      expect(csv).toContain("\"Jam operasional, weekend\"");
      expect(csv).toContain("\"Buka jam \"\"berapa\"\"?\"");
      expect(csv).toContain(
        'Knowledge Gap,\'@CMD(\'calc\'),9,,,Kebijakan,\'-2+3 apa ini? | Belum ada di FAQ,"refund, batal"',
      );
    });
  });

  describe("formatFirstResponse", () => {
    it("formats null, seconds, minutes, and hours in Indonesian", () => {
      expect(formatFirstResponse(null)).toBe("—");
      expect(formatFirstResponse(0)).toBe("0 dtk");
      expect(formatFirstResponse(45)).toBe("45 dtk");
      expect(formatFirstResponse(120)).toBe("2 mnt");
      expect(formatFirstResponse(125)).toBe("2 mnt 5 dtk");
      expect(formatFirstResponse(3600)).toBe("1 jam");
      expect(formatFirstResponse(3900)).toBe("1 jam 5 mnt");
      expect(formatFirstResponse(7325)).toBe("2 jam 2 mnt");
    });
  });

  describe("formatChannelLabel & groupChannelBreakdownForDisplay", () => {
    it("masks all internal WhatsApp gateway engine slugs as WhatsApp", () => {
      expect(formatChannelLabel("whatsapp_baileys")).toBe("WhatsApp");
      expect(formatChannelLabel("whatsapp_openwa")).toBe("WhatsApp");
      expect(formatChannelLabel("whatsapp_gowa")).toBe("WhatsApp");
      expect(formatChannelLabel("whatsapp_cloud")).toBe("WhatsApp");
      expect(formatChannelLabel("whatsapp")).toBe("WhatsApp");
      expect(formatChannelLabel("wa")).toBe("WhatsApp");
      expect(formatChannelLabel("livechat")).toBe("Livechat");
      expect(formatChannelLabel("webchat")).toBe("Web Chat");
      expect(formatChannelLabel("telegram")).toBe("Telegram");
      expect(formatChannelLabel("unknown")).toBe("Lainnya");
      expect(formatChannelLabel("")).toBe("Lainnya");
    });

    it("merges duplicate internal WhatsApp engine entries into a single WhatsApp row", () => {
      const grouped = groupChannelBreakdownForDisplay([
        { channelType: "whatsapp_baileys", conversations: 30, sharePct: 60 },
        { channelType: "whatsapp_openwa", conversations: 10, sharePct: 20 },
        { channelType: "livechat", conversations: 10, sharePct: 20 },
      ]);
      expect(grouped).toEqual([
        { label: "WhatsApp", conversations: 40, sharePct: 80 },
        { label: "Livechat", conversations: 10, sharePct: 20 },
      ]);
    });
  });

  describe("formatInsightBillingBadge", () => {
    const baseSummary: InsightModeBillingSummary = {
      included: 4,
      usedFree: 1,
      remainingFree: 3,
      creditCost: 5,
      nextBillingSource: "included_free",
      estimatedWalletIdr: 1200,
      estimatedPpuIdr: 1850,
    };

    it("returns sandbox label when isSandbox is true", () => {
      expect(formatInsightBillingBadge(null, true)).toBe("Sandbox (Gratis)");
      expect(formatInsightBillingBadge(baseSummary, true)).toBe("Sandbox (Gratis)");
    });

    it("returns empty string when summary is null or undefined and not sandbox", () => {
      expect(formatInsightBillingBadge(null, false)).toBe("");
      expect(formatInsightBillingBadge(undefined, false)).toBe("");
    });

    it("formats included_free remaining quota", () => {
      expect(
        formatInsightBillingBadge({ ...baseSummary, nextBillingSource: "included_free" }, false),
      ).toBe("Gratis (sisa 3/4 bln ini)");
    });

    it("formats plan_credit cost with explicit value and default fallback of 5", () => {
      expect(
        formatInsightBillingBadge(
          { ...baseSummary, nextBillingSource: "plan_credit", creditCost: 3 },
          false,
        ),
      ).toBe("3 Kredit AI");
      expect(
        formatInsightBillingBadge(
          { ...baseSummary, nextBillingSource: "plan_credit", creditCost: null },
          false,
        ),
      ).toBe("5 Kredit AI");
    });

    it("formats ai_wallet estimated charge with discount label", () => {
      expect(
        formatInsightBillingBadge(
          { ...baseSummary, nextBillingSource: "ai_wallet", estimatedWalletIdr: 1200 },
          false,
        ),
      ).toBe(`Est. ~Rp ${(1200).toLocaleString("id-ID")} (Wallet −35%)`);
    });

    it("formats pay_per_use estimated charge", () => {
      expect(
        formatInsightBillingBadge(
          { ...baseSummary, nextBillingSource: "pay_per_use", estimatedPpuIdr: 1850 },
          false,
        ),
      ).toBe(`Est. ~Rp ${(1850).toLocaleString("id-ID")} (Pay-per-Use)`);
    });
  });

  describe("formatSnapshotBillingTag", () => {
    it("maps deep mode to Mendalam and everything else to Standar", () => {
      expect(formatSnapshotBillingTag("deep", "included_free").modeLabel).toBe("Mendalam");
      expect(formatSnapshotBillingTag("standard", "included_free").modeLabel).toBe("Standar");
      expect(formatSnapshotBillingTag(null, "included_free").modeLabel).toBe("Standar");
      expect(formatSnapshotBillingTag(undefined, "included_free").modeLabel).toBe("Standar");
      expect(formatSnapshotBillingTag("other", "included_free").modeLabel).toBe("Standar");
    });

    it("maps all billingSource values to whitelabeled labels with Kredit default", () => {
      expect(formatSnapshotBillingTag("standard", "included_free")).toEqual({
        modeLabel: "Standar",
        sourceLabel: "Gratis",
      });
      expect(formatSnapshotBillingTag("standard", "plan_credit")).toEqual({
        modeLabel: "Standar",
        sourceLabel: "Kredit",
      });
      expect(formatSnapshotBillingTag("deep", "ai_wallet")).toEqual({
        modeLabel: "Mendalam",
        sourceLabel: "Wallet",
      });
      expect(formatSnapshotBillingTag("deep", "pay_per_use")).toEqual({
        modeLabel: "Mendalam",
        sourceLabel: "PPU",
      });
      expect(formatSnapshotBillingTag("deep", "sandbox")).toEqual({
        modeLabel: "Mendalam",
        sourceLabel: "Sandbox",
      });
      expect(formatSnapshotBillingTag("standard", null)).toEqual({
        modeLabel: "Standar",
        sourceLabel: "Kredit",
      });
      expect(formatSnapshotBillingTag("standard", undefined)).toEqual({
        modeLabel: "Standar",
        sourceLabel: "Kredit",
      });
      expect(formatSnapshotBillingTag("standard", "unknown_source")).toEqual({
        modeLabel: "Standar",
        sourceLabel: "Kredit",
      });
    });
  });
});
