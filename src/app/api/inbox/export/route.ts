// Export CSV data tenant (P0.5): leads, riwayat percakapan, laporan performa agen.
// Kontak diexport dari /api/campaigns/contacts (ContactsPanel) — endpoint ini
// melengkapi Leads, Conversations, dan Agent Performance.

import { forbidden, hasPermission } from "@/lib/abac";
import { query } from "@/lib/db";
import { getChatD1, queryChatD1 } from "@/lib/d1Chat";
import { computeInboxAnalytics } from "@/lib/inbox/analytics";
import { requireInboxPrincipal } from "../_access";

function csvCell(v: unknown): string {
  const s = v === null || v === undefined ? "" : String(v);
  return `"${s.replace(/"/g, '""')}"`;
}

function toCsv(headers: string[], rows: unknown[][]): string {
  return `\uFEFF${[headers, ...rows].map((r) => r.map(csvCell).join(",")).join("\n")}`;
}

function csvResponse(filename: string, csv: string): Response {
  return new Response(csv, {
    status: 200,
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="${filename}"`,
      "cache-control": "no-store",
    },
  });
}

function toIso(v: unknown): string {
  if (v instanceof Date) return v.toISOString();
  if (typeof v === "string") return v;
  return "";
}

export async function GET(req: Request) {
  const authResult = await requireInboxPrincipal();
  if (!authResult.ok) return authResult.response;
  const { principal } = authResult;

  const url = new URL(req.url);
  const type = (url.searchParams.get("type") ?? "").trim();
  const daysRaw = Number(url.searchParams.get("days") ?? 30);
  const days = Number.isFinite(daysRaw) ? Math.min(365, Math.max(1, Math.trunc(daysRaw))) : 30;
  const today = new Date().toISOString().slice(0, 10);

  try {
    if (type === "leads") {
      if (!hasPermission(principal, "leads:manage")) return forbidden();
      const d1 = await getChatD1();
      type LeadExportRow = {
        id: string;
        name: string | null;
        phone: string | null;
        email: string | null;
        company: string | null;
        need: string | null;
        status: string;
        channelType: string;
        rawReply: string;
        createdAt: string | Date;
        updatedAt: string | Date;
      };
      const rows = d1
        ? await queryChatD1<LeadExportRow>(
            'SELECT id, name, phone, email, company, need, status, "channelType", "rawReply", "createdAt", "updatedAt" ' +
              'FROM "MarketingLead" WHERE "tenantId" = ?1 ORDER BY "createdAt" DESC LIMIT 5000',
            [principal.tenantId],
            d1,
          )
        : await query<LeadExportRow>(
            'SELECT id, name, phone, email, company, need, status, "channelType", "rawReply", "createdAt", "updatedAt" ' +
              'FROM "MarketingLead" WHERE "tenantId" = $1 ORDER BY "createdAt" DESC LIMIT 5000',
            [principal.tenantId],
          );
      const csv = toCsv(
        ["ID", "Nama", "Telepon", "Email", "Perusahaan", "Kebutuhan", "Status", "Kanal", "Balasan Mentah", "Dibuat", "Diperbarui"],
        rows.map((r) => [
          r.id,
          r.name ?? "",
          r.phone ?? "",
          r.email ?? "",
          r.company ?? "",
          r.need ?? "",
          r.status,
          r.channelType,
          r.rawReply ?? "",
          toIso(r.createdAt),
          toIso(r.updatedAt),
        ]),
      );
      return csvResponse(`leads-pintasend-${today}.csv`, csv);
    }

    if (type === "conversations") {
      if (!hasPermission(principal, "inbox:manage")) return forbidden();
      const rows = await query<{
        id: string;
        status: string;
        priority: string;
        channelType: string;
        contactName: string | null;
        contactChatId: string | null;
        externalThreadId: string;
        assignedAgentName: string | null;
        teamName: string | null;
        lastMessagePreview: string | null;
        lastMessageAt: string | Date;
        createdAt: string | Date;
        firstResponseAt: string | Date | null;
        operatorHandledAt: string | Date | null;
        resolvedAt: string | Date | null;
      }>(
        'SELECT c.id, c.status, c.priority, ca.type AS "channelType", ct.name AS "contactName", ' +
          'ct."chatId" AS "contactChatId", c."externalThreadId", u.name AS "assignedAgentName", ' +
          'tm.name AS "teamName", c."lastMessagePreview", c."lastMessageAt", c."createdAt", ' +
          'c."firstResponseAt", c."operatorHandledAt", c."resolvedAt" ' +
          'FROM "Conversation" c ' +
          'LEFT JOIN "ChannelAccount" ca ON ca.id = c."channelAccountId" ' +
          'LEFT JOIN "Contact" ct ON ct.id = c."contactId" ' +
          'LEFT JOIN "User" u ON u.id = c."assignedAgentId" ' +
          'LEFT JOIN "Team" tm ON tm.id = c."teamId" ' +
          'WHERE c."tenantId" = $1 AND c."createdAt" >= NOW() - ($2::int * INTERVAL \'1 day\') ' +
          'ORDER BY c."createdAt" DESC LIMIT 5000',
        [principal.tenantId, days],
      );
      const csv = toCsv(
        [
          "ID",
          "Dibuat",
          "Kanal",
          "Kontak",
          "Chat ID",
          "Status",
          "Prioritas",
          "Agen",
          "Tim",
          "Pesan Terakhir",
          "Waktu Pesan Terakhir",
          "Respons AI",
          "Ditangani Operator",
          "Selesai",
        ],
        rows.map((r) => [
          r.id,
          toIso(r.createdAt),
          r.channelType ?? "",
          r.contactName ?? r.externalThreadId ?? "",
          r.contactChatId ?? r.externalThreadId ?? "",
          r.status,
          r.priority,
          r.assignedAgentName ?? "",
          r.teamName ?? "",
          r.lastMessagePreview ?? "",
          toIso(r.lastMessageAt),
          toIso(r.firstResponseAt),
          toIso(r.operatorHandledAt),
          toIso(r.resolvedAt),
        ]),
      );
      return csvResponse(`percakapan-pintasend-${today}.csv`, csv);
    }

    if (type === "performance") {
      if (!hasPermission(principal, "inbox:manage")) return forbidden();
      const analytics = await computeInboxAnalytics(principal.tenantId, days);
      const csv = toCsv(
        [
          "Agen",
          "Total Percakapan",
          "Selesai",
          "Rata-rata Respons AI (detik)",
          "Rata-rata Penanganan Operator (detik)",
          "Rata-rata Total Selesai (detik)",
          "SLA Compliance (%)",
          "Rata-rata CSAT",
          "Jumlah Penilaian CSAT",
        ],
        analytics.agents.map((a) => [
          a.name,
          a.conversations,
          a.resolved,
          a.avgFrtSec ?? "",
          a.avgOperatorSec ?? "",
          a.avgResolutionSec ?? "",
          a.slaCompliancePct ?? "",
          a.csatAvg ?? "",
          a.csatCount,
        ]),
      );
      return csvResponse(`performa-agen-pintasend-${today}.csv`, csv);
    }

    return Response.json(
      { error: "Parameter type harus leads, conversations, atau performance" },
      { status: 400 },
    );
  } catch (err) {
    console.error("api/inbox/export GET:", err);
    return Response.json({ error: "Gagal mengekspor data" }, { status: 500 });
  }
}
