import { requireInboxPrincipal } from "@/app/api/inbox/_access";
import { queryOne } from "@/lib/db";
import { gateway, GatewayError } from "@/lib/gateway";

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ id: string; statusId: string }> },
) {
  const authResult = await requireInboxPrincipal();
  if (!authResult.ok) return authResult.response;
  const { principal } = authResult;
  const { id, statusId } = await context.params;

  const device = await queryOne<{ sessionId: string }>(
    'SELECT "sessionId" FROM "Device" WHERE id = $1 AND "tenantId" = $2 LIMIT 1',
    [id, principal.tenantId],
  );
  if (!device) return Response.json({ error: "Device tidak ditemukan" }, { status: 404 });
  const sid = typeof statusId === "string" ? statusId.trim() : "";
  if (!sid) return Response.json({ error: "ID status wajib diisi" }, { status: 400 });

  try {
    const res = await gateway.deleteStatus(device.sessionId, sid);
    return Response.json({ ok: true, data: res });
  } catch (err) {
    if (err instanceof GatewayError) {
      return Response.json(
        { error: err.status === 501 ? "Gateway belum mendukung fitur ini." : err.message },
        { status: err.status === 501 ? 501 : 502 },
      );
    }
    return Response.json({ error: "Gagal menghapus status WhatsApp" }, { status: 500 });
  }
}
