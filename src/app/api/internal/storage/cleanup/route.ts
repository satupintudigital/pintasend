import { runStorageAutoCleanupAllTenants } from "@/lib/storage";

export async function POST(req: Request) {
  const cronSecret = process.env.CRON_SECRET || process.env.INTERNAL_CRON_SECRET;
  const headerSecret = req.headers.get("x-cron-secret");
  if (!cronSecret || headerSecret !== cronSecret) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const summary = await runStorageAutoCleanupAllTenants();
    return Response.json({ ok: true, data: summary });
  } catch (err) {
    console.error("api/internal/storage/cleanup POST:", err);
    return Response.json({ error: "Gagal menjalankan pembersihan storage" }, { status: 500 });
  }
}
