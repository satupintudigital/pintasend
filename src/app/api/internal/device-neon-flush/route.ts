import { requireInboxPrincipal } from "@/app/api/inbox/_access";
import { flushDeviceNeonSync } from "@/lib/deviceNeonSync";

export async function POST(req: Request) {
  const cronSecret = process.env.CRON_SECRET || process.env.INTERNAL_CRON_SECRET;
  const headerSecret = req.headers.get("x-cron-secret");
  if (!cronSecret || headerSecret !== cronSecret) {
    const authResult = await requireInboxPrincipal();
    if (!authResult.ok) return authResult.response;
  }

  try {
    const { flushed, hasMore } = await flushDeviceNeonSync();
    return Response.json({ ok: true, flushed, hasMore });
  } catch (err) {
    console.error("api/internal/device-neon-flush POST:", err);
    return Response.json({ error: "Gagal memproses antrean sinkronisasi device" }, { status: 500 });
  }
}
