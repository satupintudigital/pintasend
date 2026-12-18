import { requireInboxPrincipal } from "@/app/api/inbox/_access";
import { queryOne } from "@/lib/db";
import { gateway, GatewayError } from "@/lib/gateway";

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const authResult = await requireInboxPrincipal();
  if (!authResult.ok) return authResult.response;
  const { principal } = authResult;
  const { id } = await context.params;

  const device = await queryOne<{ sessionId: string }>(
    'SELECT "sessionId" FROM "Device" WHERE id = $1 AND "tenantId" = $2 LIMIT 1',
    [id, principal.tenantId],
  );
  if (!device) return Response.json({ error: "Device tidak ditemukan" }, { status: 404 });

  try {
    const products = await gateway.listCatalogProducts(device.sessionId, 50);
    return Response.json({ ok: true, data: products });
  } catch (err) {
    if (err instanceof GatewayError) {
      return Response.json({ error: err.message }, { status: err.status === 501 ? 501 : 502 });
    }
    return Response.json({ error: "Gagal memuat katalog WhatsApp" }, { status: 500 });
  }
}
