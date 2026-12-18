import { auth } from "@/lib/auth";
import { forbidden, unauthorized } from "@/lib/abac";
import { syncAllMonthlyAiSpendSnapshots } from "@/lib/ai/spendCap";

export async function POST(req: Request) {
  const cronSecret = process.env.CRON_SECRET || process.env.INTERNAL_CRON_SECRET;
  const headerSecret = req.headers.get("x-cron-secret");
  if (!cronSecret || headerSecret !== cronSecret) {
    const session = await auth();
    if (!session?.user) return unauthorized();
    if (session.user.role !== "platform_admin") {
      return forbidden("Forbidden — khusus cron internal / platform admin");
    }
  }

  try {
    const summary = await syncAllMonthlyAiSpendSnapshots();
    return Response.json({ ok: true, hasMore: false, data: summary });
  } catch (err) {
    console.error("api/internal/ai-spend/sync POST:", err);
    return Response.json({ error: "Gagal menyinkronkan snapshot spend AI" }, { status: 500 });
  }
}
