import { runNextPendingStorageMigrationStep } from "@/lib/storage/migration";

export async function POST(req: Request) {
  const cronSecret = process.env.CRON_SECRET || process.env.INTERNAL_CRON_SECRET;
  const headerSecret = req.headers.get("x-cron-secret");
  if (!cronSecret || headerSecret !== cronSecret) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const result = await runNextPendingStorageMigrationStep();
    return Response.json({ ok: true, data: result });
  } catch (err) {
    console.error("api/internal/storage/migrate POST:", err);
    return Response.json(
      { error: "Gagal menjalankan step migrasi storage" },
      { status: 500 },
    );
  }
}
