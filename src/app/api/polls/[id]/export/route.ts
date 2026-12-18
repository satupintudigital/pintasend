import { requireInboxPrincipal } from "@/app/api/inbox/_access";
import { getPollResults } from "@/lib/polls";

function csvEscape(v: string): string {
  if (/[",\n\r]/.test(v)) return `"${v.replace(/"/g, '""')}"`;
  return v;
}

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const authResult = await requireInboxPrincipal();
  if (!authResult.ok) return authResult.response;
  const { principal } = authResult;
  const { id } = await context.params;

  const res = await getPollResults(principal.tenantId, id);
  if (!res) return new Response("Not found", { status: 404 });

  const lines = [
    ["Voter ID", "Chat ID", "Pilihan Aktif", "Waktu Vote"].map(csvEscape).join(","),
    ...res.voters.map((v) =>
      [
        v.voterId,
        v.chatId,
        v.selectedOptions.join(" | ") || "(Dibatalkan)",
        v.votedAt,
      ]
        .map(csvEscape)
        .join(","),
    ),
  ];

  const filename = `poll-results-${id.slice(-8)}.csv`;
  return new Response(lines.join("\n"), {
    status: 200,
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="${filename}"`,
    },
  });
}
