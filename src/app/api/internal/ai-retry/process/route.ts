import { requireInboxPrincipal } from "@/app/api/inbox/_access";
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
    return Response.json({ ok: true, data: summary });
  } catch (err) {
    console.error("api/internal/ai-retry/process POST:", err);
    return Response.json({ error: "Gagal memproses antrean retry AI" }, { status: 500 });
  }
}
