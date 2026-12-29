import {
  runStorageMigrationStep,
  StorageMigrationError,
} from "@/lib/storage/migration";
import { requirePlatformAdmin } from "../../../_auth";

export async function POST(
  _req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const authRes = await requirePlatformAdmin();
  if (!authRes.ok) return authRes.response;

  const { id } = await context.params;
  if (!id?.trim()) {
    return Response.json({ error: "Job ID tidak valid." }, { status: 400 });
  }

  try {
    const result = await runStorageMigrationStep(id);
    return Response.json({ ok: true, ...result });
  } catch (err) {
    if (err instanceof StorageMigrationError) {
      return Response.json({ error: err.message }, { status: err.status });
    }
    console.error("api/platform/storage/migrations/[id]/step POST:", err);
    return Response.json(
      { error: "Gagal menjalankan batch migrasi storage" },
      { status: 500 },
    );
  }
}
