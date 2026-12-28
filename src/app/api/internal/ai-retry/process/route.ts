import { requireInboxPrincipal } from "@/app/api/inbox/_access";
import { queryChatD1 } from "@/lib/d1Chat";
import { processDueAiRetryJobs } from "@/lib/ai/retryQueue";
import { countPendingOcrRetryJobs } from "@/lib/ocr/retryQueue";
import { runOcrRetryBatch } from "@/lib/ocr/retryRunner";

export async function POST(req: Request) {
  const cronSecret = process.env.CRON_SECRET || process.env.INTERNAL_CRON_SECRET;
  const headerSecret = req.headers.get("x-cron-secret");
  if (!cronSecret || headerSecret !== cronSecret) {
    const authResult = await requireInboxPrincipal();
    if (!authResult.ok) return authResult.response;
  }

  try {
    const [summary, ocrSummary] = await Promise.all([
      processDueAiRetryJobs(20),
      runOcrRetryBatch(20),
    ]);
    const [pendingRows, ocrPending] = await Promise.all([
      queryChatD1<{ cnt: number }>(
        'SELECT COUNT(*) AS cnt FROM "AiRetryJob" WHERE "status" = \'pending\'',
      ).catch(() => []),
      countPendingOcrRetryJobs({ dueOnly: true }),
    ]);
    const aiPending = Number(pendingRows[0]?.cnt ?? 0);
    return Response.json({
      ok: true,
      hasMore: aiPending > 0 || ocrPending > 0,
      data: { ...summary, ocr: ocrSummary },
    });
  } catch (err) {
    console.error("api/internal/ai-retry/process POST:", err);
    return Response.json({ error: "Gagal memproses antrean retry AI" }, { status: 500 });
  }
}
