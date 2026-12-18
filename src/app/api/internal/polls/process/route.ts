import { requireInboxPrincipal } from "@/app/api/inbox/_access";
import { processDuePollDispatches } from "@/lib/polls";

export async function POST(req: Request) {
  const cronSecret = process.env.CRON_SECRET || process.env.INTERNAL_CRON_SECRET;
  const headerSecret = req.headers.get("x-cron-secret");
  if (!cronSecret || headerSecret !== cronSecret) {
    const authResult = await requireInboxPrincipal();
    if (!authResult.ok) return authResult.response;
  }

  try {
    const summary = await processDuePollDispatches(30);
    return Response.json({ ok: true, data: summary });
  } catch (err) {
    console.error("api/internal/polls/process POST:", err);
    return Response.json({ error: "Gagal memproses jadwal polling" }, { status: 500 });
  }
}
