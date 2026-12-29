import { getStorageMigrationJobDetail } from "@/lib/storage/migration";
import { requirePlatformAdmin } from "../../_auth";

export async function GET(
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
    const detail = await getStorageMigrationJobDetail(id);
    if (!detail) {
      return Response.json(
        { error: "Job migrasi tidak ditemukan." },
        { status: 404 },
      );
    }
    return Response.json({ ok: true, ...detail });
  } catch (err) {
    console.error("api/platform/storage/migrations/[id] GET:", err);
    return Response.json(
      { error: "Gagal memuat detail job migrasi storage" },
      { status: 500 },
    );
  }
}
