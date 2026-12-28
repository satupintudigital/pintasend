import { requireInboxPrincipal } from "@/app/api/inbox/_access";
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
    const summary = await runOcrRetryBatch(20);
    const pendingCount = await countPendingOcrRetryJobs();
    return Response.json({ ok: true, hasMore: pendingCount > 0, data: summary });
  } catch (err) {
    console.error("api/internal/ocr-retry/process POST:", err);
    return Response.json({ error: "Gagal memproses antrean retry OCR" }, { status: 500 });
  }
}
