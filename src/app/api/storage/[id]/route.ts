import { deleteMediaAsset } from "@/lib/storage";
import { requireInboxPrincipal } from "@/app/api/inbox/_access";

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const authResult = await requireInboxPrincipal();
  if (!authResult.ok) return authResult.response;
  const { principal } = authResult;

  const { id } = await context.params;
  if (!id) return Response.json({ error: "ID media wajib diisi" }, { status: 400 });

  try {
    const result = await deleteMediaAsset(principal.tenantId, id);
    if (!result.ok) {
      return Response.json({ error: "Media tidak ditemukan" }, { status: 404 });
    }
    return Response.json({ ok: true, data: { id: result.asset.id } });
  } catch (err) {
    console.error("api/storage/[id] DELETE:", err);
    return Response.json({ error: "Gagal menghapus media" }, { status: 500 });
  }
}
