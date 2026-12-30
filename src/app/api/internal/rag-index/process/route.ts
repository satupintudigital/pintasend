import { requireInboxPrincipal } from "@/app/api/inbox/_access";
import { processDueRagIndexJobs } from "@/lib/ai/kbIndexer";

export async function POST(req: Request) {
  const cronSecret = process.env.CRON_SECRET || process.env.INTERNAL_CRON_SECRET;
  const headerSecret = req.headers.get("x-cron-secret");
  if (!cronSecret || headerSecret !== cronSecret) {
    const authResult = await requireInboxPrincipal();
    if (!authResult.ok) return authResult.response;
  }

  try {
    const summary = await processDueRagIndexJobs(20);
    return Response.json({
      ok: true,
      hasMore: summary.hasMore,
      data: summary,
    });
  } catch (err) {
    console.error("api/internal/rag-index/process POST:", err);
    return Response.json({ error: "Gagal memproses antrean indeks FAQ" }, { status: 500 });
  }
}
