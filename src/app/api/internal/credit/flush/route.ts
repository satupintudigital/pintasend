import { requireInboxPrincipal } from "@/app/api/inbox/_access";
import { flushCreditSyncToNeon } from "@/lib/creditSync";

export async function POST(req: Request) {
  const cronSecret = process.env.CRON_SECRET || process.env.INTERNAL_CRON_SECRET;
  const headerSecret = req.headers.get("x-cron-secret");
  if (!cronSecret || headerSecret !== cronSecret) {
    const authResult = await requireInboxPrincipal();
    if (!authResult.ok) return authResult.response;
  }

  try {
    const summary = await flushCreditSyncToNeon();
    return Response.json({ ok: true, flushed: summary.flushed, hasMore: summary.hasMore });
  } catch (err) {
    console.error("api/internal/credit/flush POST:", err);
    return Response.json({ error: "Gagal menyinkronkan kredit" }, { status: 500 });
  }
}
