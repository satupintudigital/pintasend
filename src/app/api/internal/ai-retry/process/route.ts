import { requireInboxPrincipal } from "@/app/api/inbox/_access";
import { queryChatD1 } from "@/lib/d1Chat";
import { processDueAiRetryJobs } from "@/lib/ai/retryQueue";

export async function POST(req: Request) {
  const cronSecret = process.env.CRON_SECRET || process.env.INTERNAL_CRON_SECRET;
  const headerSecret = req.headers.get("x-cron-secret");
  if (!cronSecret || headerSecret !== cronSecret) {
    const authResult = await requireInboxPrincipal();
    if (!authResult.ok) return authResult.response;
  }

  try {
    const summary = await processDueAiRetryJobs(20);
    const pendingRows = await queryChatD1<{ cnt: number }>(
      'SELECT COUNT(*) AS cnt FROM "AiRetryJob" WHERE "status" = \'pending\'',
    ).catch(() => []);
    const pendingCount = Number(pendingRows[0]?.cnt ?? 0);
    return Response.json({ ok: true, hasMore: pendingCount > 0, data: summary });
  } catch (err) {
    console.error("api/internal/ai-retry/process POST:", err);
    return Response.json({ error: "Gagal memproses antrean retry AI" }, { status: 500 });
  }
}
